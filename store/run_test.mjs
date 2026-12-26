// Runs the India test from the store PC. The viewer only opens http://<store>:1984/?test and leaves the tab open.
// node run_test.mjs              full test, about 11 min: 1, 4, 8 cameras, webcam delay, Wi-Fi drop
// node run_test.mjs --long 120   same, then 4 cameras for 120 more minutes
// node run_test.mjs --rehearse   short dry run with a viewer on this PC: no webcam, pauses go2rtc instead of the Wi-Fi
// Results: lab-notebook/results/<date>/ (result.md, samples.json, webcam pictures). Start the store first (start.ps1).
import {execFile, execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const here = dirname(fileURLToPath(import.meta.url)), LOG = join(here, 'logs/go2rtc.err'), CTL = join(here, 'www/control.json');
const args = process.argv.slice(2), rehearse = args.includes('--rehearse'), long = args.includes('--long') ? +args[args.indexOf('--long') + 1] || 120 : 0;
const TS = 'C:/Program Files/Tailscale/tailscale.exe', sh = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => console.log(`${new Date().toTimeString().slice(0, 8)}  ${t}`);
const ACTION = t => console.log(`\x07\n>>> ${t}\n`);
const ps = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], {encoding: 'utf8'}).trim();
const cams = n => Array.from({length: n}, (_, i) => 'ch' + String(i + 1).padStart(2, '0'));

// --- control file and measurements ---
let stepNo = 0; const runId = Date.now().toString(36);
function control(name, list, text, more = {}) {
  const c = {id: `${runId}-${++stepNo}-${name}`, cams: list, text, ...more};
  writeFileSync(CTL + '.tmp', JSON.stringify(c));
  for (let i = 0; ; i++) { try { renameSync(CTL + '.tmp', CTL); break; } catch (e) { if (i > 50) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } } // the page may be reading it
  return c.id;
}
let pos = 0, rest = '', viewer = null; const samples = [], shots = [], seen = new Set();
function read() {
  const size = statSync(LOG).size; if (size <= pos) return;
  const buf = Buffer.alloc(size - pos), f = openSync(LOG, 'r'); const got = readSync(f, buf, 0, buf.length, pos); closeSync(f); pos += got;
  const lines = (rest + buf.toString('utf8', 0, got)).split('\n'); rest = lines.pop();
  for (const l of lines) {
    const m = l.match(/GET \/control\.json\?b=(\S+) (\S+):\d+\s*$/); if (!m) continue;
    let list; try { list = JSON.parse(decodeURIComponent(m[1])); } catch { continue; }
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      const key = x.shot ? `${x.v}${x.s}${x.shot}` : `${x.v}${x.i}`; if (seen.has(key)) continue; seen.add(key); // the page repeats what was not confirmed
      x.ip = m[2]; (x.shot ? shots : samples).push(x);
    }
  }
}
const of = id => samples.filter(x => x.s === id && x.ip === viewer);
const isOwn = ip => ip === '***' || Object.values(networkInterfaces()).flat().some(a => a.address === ip); // go2rtc prints *** for its own address
const online = () => Object.entries(networkInterfaces()).some(([n, a]) => !/vEthernet|Tailscale|VirtualBox|VMware|WARP|Loopback/i.test(n) && a.some(x => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.')));

async function link() {
  if (isOwn(viewer)) return {type: 'this PC'};
  const out = {type: 'unknown'};
  try { // guests of a shared device may be missing in the normal "tailscale status" list, so read the JSON
    const p = Object.values(JSON.parse((await sh(TS, ['status', '--json'], {timeout: 8000, maxBuffer: 1 << 24})).stdout).Peer ?? {}).find(p => p.TailscaleIPs?.includes(viewer));
    if (p) out.type = p.CurAddr ? 'direct' : p.PeerRelay ? 'peer relay' : p.Relay ? `relayed (${p.Relay})` : 'unknown';
  } catch {}
  try { out.ping = (await sh(TS, ['ping', '-c', '3', viewer], {timeout: 20000})).stdout.trim().split('\n').pop(); } catch (e) { out.ping = (e.stdout || 'no answer').trim().split('\n').pop(); }
  return out;
}

// --- numbers of one step ---
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null, r1 = x => x == null ? null : +x.toFixed(1);
const med = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null;
function summary(name, id, n) {
  const all = of(id), from = all.findIndex(x => x.total && x.loaded === x.total), s = from < 0 ? [] : all.slice(from + 2), last = all.at(-1);
  return {name, cams: n, seconds: all.length, loaded: Math.max(0, ...all.map(x => x.loaded)), load_s: from < 0 ? null : last.slowest_s,
    playing_pct: s.length ? r1(100 * s.filter(x => x.ok === x.total).length / s.length) : 0,
    fps_worst_tile: r1(avg(s.map(x => x.fps_min ?? 0))), mbps: r1(avg(s.map(x => x.mbps))), rtt_ms: med(s.map(x => x.rtt_ms).filter(x => x != null)),
    rtt_max: Math.max(0, ...s.map(x => x.rtt_ms ?? 0)), delay_ms: med(s.map(x => x.delay_ms).filter(x => x != null)),
    loss_pct: last?.recv ? +(100 * last.lost / (last.lost + last.recv)).toFixed(2) : null, freezes: last?.freezes ?? null, frozen_s: last?.frozen_s ?? null, hidden_s: all.filter(x => x.hid).length};
}
async function step(name, n, seconds, list = cams(n), more = {}) {
  const id = control(name, list, 'run', more); say(`${name}: started, ${seconds} s`);
  const t0 = Date.now(); let begin = 0, shown = 0;
  for (;;) {
    await sleep(500); read(); const s = of(id), x = s.at(-1);
    if (!begin && (x?.loaded === list.length || Date.now() - t0 > 40000)) begin = Date.now();
    if (x && Date.now() - shown > 15000) { shown = Date.now(); say(`  ${x.ok}/${x.total} playing, ${x.mbps} Mbps, worst tile ${x.fps_min ?? 0} fps, ping ${x.rtt_ms ?? '?'} ms, freezes ${x.freezes}`); }
    if (!x && Date.now() - t0 > 30000 && Date.now() - shown > 30000) { shown = Date.now(); say('  nothing from the viewer. Is the tab still open and the laptop awake?'); }
    if (begin && Date.now() - begin > seconds * 1000) break;
  }
  return summary(name, id, list.length);
}
async function pause(on) { // rehearsal only: freeze go2rtc so the page sees a dead connection
  const id = readFileSync(join(here, 'logs/pids.txt'), 'utf8').trim().split(/\s+/).pop();
  ps(`Add-Type -Name N -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int Nt${on ? 'Suspend' : 'Resume'}Process(IntPtr h);'; $p=Get-Process -Id ${+id} -ErrorAction Stop; if($p.Path -like '*\\bin\\go2rtc.exe'){ [void][W.N]::Nt${on ? 'Suspend' : 'Resume'}Process($p.Handle) }`);
}
async function drop() {
  const id = control('wifi-drop', cams(4), 'run'); say('wifi-drop: 4 cameras, waiting until they play');
  for (const t = Date.now(); Date.now() - t < 40000;) { await sleep(500); read(); if (of(id).filter(x => x.ok === 4).length > 5) break; }
  let off, on;
  if (rehearse) { await pause(true); off = Date.now(); say('  go2rtc paused'); try { await sleep(20000); } finally { await pause(false); } on = Date.now(); say('  go2rtc running again'); }
  else {
    ACTION('Switch the Wi-Fi OFF now, count to 20, switch it ON again.');
    for (const t = Date.now(); online() && Date.now() - t < 180000;) await sleep(200);
    if (online()) { say('  Wi-Fi was never switched off, step skipped'); return {name: 'wifi-drop', skipped: true}; }
    off = Date.now(); say('  Wi-Fi is off'); while (!online()) await sleep(200);
    on = Date.now(); say('  Wi-Fi is back, waiting for the video');
  }
  let back = null;
  for (const t = Date.now(); Date.now() - t < 150000;) {
    await sleep(500); read(); const s = of(id);
    const cut = s.findIndex(x => x.t > off && x.ok === 0); if (cut < 0) continue;
    const i = s.findIndex((x, i) => i > cut && x.ok === 4 && s[i + 1]?.ok === 4 && s[i + 2]?.ok === 4); if (i > 0) { back = s[i].t; break; }
  }
  const reloaded = new Set(of(id).map(x => x.v)).size > 1;
  say(back ? `  video is back` : '  video did not come back within 150 s (or it never stopped)');
  return {name: 'wifi-drop', off_s: r1((on - off) / 1000), back_s: back && r1(Math.max(0, (back - on) / 1000)), reloaded};
}

// --- result ---
const mark = (v, good, bad, up) => v == null ? 'no data' : (up ? v >= good : v <= good) ? 'good' : (up ? v < bad : v > bad) ? 'PROBLEM' : 'so-so';
function report(res, meta) {
  const L = [`# Arch 2 test ${meta.start}${rehearse ? ' (rehearsal, viewer on the store PC)' : ''}`, '',
    `- Viewer: ${isOwn(viewer) ? 'this PC' : viewer}, clock ${meta.viewerClock} ms away from the store PC`, `- Link: ${meta.links.map(l => `${l.step}: ${l.type}${l.ping ? `, ${l.ping}` : ''}`).join(' | ')}`, '',
    '| Step | Loaded | All playing | Worst tile | Mbps | Ping (max) | Network + browser delay | Loss | Freezes | Slowest tile |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
  for (const r of res.filter(r => r.cams)) L.push(`| ${r.name} | ${r.loaded}/${r.cams} ${mark(r.loaded, r.cams, r.cams, 1)} | ${r.playing_pct}% of the time | ${r.fps_worst_tile ?? '-'} fps ${mark(r.fps_worst_tile, 14, 10, 1)} | ${r.mbps ?? '-'} | ${r.rtt_ms ?? '-'} (${r.rtt_max}) ms ${mark(r.rtt_ms, 100, 250)} | ${r.delay_ms ?? '-'} ms ${mark(r.delay_ms, 1000, 2000)} | ${r.loss_pct ?? '-'}% ${mark(r.loss_pct, 1, 3)} | ${r.freezes ?? '-'} (${r.frozen_s ?? '-'} s) | ${r.load_s ?? '-'} s ${mark(r.load_s, 5, 10)} |`);
  const d = res.find(r => r.name === 'wifi-drop');
  if (d) L.push('', d.skipped ? 'Wi-Fi drop: skipped.' : `${rehearse ? 'Drop (go2rtc paused)' : 'Wi-Fi drop'}: off for ${d.off_s} s, ${d.back_s == null ? 'video did NOT come back by itself (PROBLEM)' : `video back ${d.back_s} s after ${rehearse ? 'it' : 'the Wi-Fi'} returned (${d.reloaded ? 'page was refreshed' : 'no refresh'}), ${mark(d.back_s, 30, 60)}`}.`);
  const hid = res.reduce((a, r) => a + (r.hidden_s || 0), 0); if (hid) L.push('', `Warning: the tab was hidden for ${hid} s. Numbers from that time are not reliable.`);
  const opened = new Set(samples.filter(x => x.ip === viewer).map(x => x.v)).size; if (opened > 1) L.push('', `Note: the page was opened ${opened} times (closed, refreshed or in two tabs), so a step can show a gap.`);
  if (shots.length) L.push('', `Webcam pictures: ${shots.length}. Real delay = clock printed under the picture ${meta.ntp == null ? '(store PC clock, not checked against internet time)' : `${meta.ntp < 0 ? '-' : '+'} ${Math.abs(meta.ntp).toFixed(2)} s (store PC clock error)`} - clock on the phone.`,
    'The six pictures of a burst (a to f) are 0.2 s apart: use the one where the phone has just changed to a new second.');
  return L.join('\n') + '\n';
}

// --- main ---
if (!existsSync(LOG) || !existsSync(CTL)) { console.log('The store is not running. Run start.ps1 first.'); process.exit(1); }
try {
  const w = ps(`$b=Get-CimInstance Win32_Battery; if($b -and $b.BatteryStatus -eq 1){'WARNING: laptop is on battery, plug it in.'}; $c='C:\\Program Files\\Cloudflare\\Cloudflare WARP\\warp-cli.exe'; if((Test-Path $c) -and ((& $c status) -match 'Connected') -and -not ((& $c status) -match 'Disconnected')){'WARNING: Cloudflare WARP is connected, disconnect it.'}`);
  if (w) console.log(w);
} catch {}
let ntp = null;
try { const m = execFileSync('w32tm', ['/stripchart', '/computer:time.windows.com', '/samples:3', '/dataonly'], {encoding: 'utf8', timeout: 20000}).match(/[+-]\d+\.\d+s/g); if (m) ntp = med(m.map(parseFloat)); } catch {}
say(ntp == null ? 'Could not check this PC\'s clock against internet time.' : `This PC's clock is ${Math.abs(ntp).toFixed(2)} s ${ntp < 0 ? 'ahead of' : 'behind'} internet time.`);

pos = statSync(LOG).size;
const res = [], meta = {start: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', links: [], ntp};
const idle = control('idle', ['ch01'], 'idle'); let stopped = false;
const finish = () => {
  if (stopped) return; stopped = true; control('done', [], 'done'); read();
  if (!viewer) return;
  const d = new Date(), p = x => String(x).padStart(2, '0'), dir = join(here, '../lab-notebook/results', `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${rehearse ? '-rehearsal' : ''}`);
  mkdirSync(dir, {recursive: true}); meta.viewerClock = -(samples.filter(x => x.ip === viewer).at(-1)?.off ?? 0);
  for (const x of shots) if (/^\d[a-f]$/.test(x.shot)) writeFileSync(join(dir, `webcam-${x.shot}.jpg`), Buffer.from(String(x.jpg), 'base64'));
  writeFileSync(join(dir, 'samples.json'), JSON.stringify({meta, res, samples})); // raw data first
  const text = report(res, meta); writeFileSync(join(dir, 'result.md'), text);
  console.log('\n' + text + '\nSaved in ' + dir);
};
process.on('SIGINT', () => { say('Stopped by hand, saving what there is.'); finish(); process.exit(0); });

say('Waiting for the viewer to open the ?test page and see video...');
while (!viewer) { await sleep(500); read(); viewer = samples.find(x => x.s === idle && x.loaded === 1 && (rehearse || !isOwn(x.ip)))?.ip ?? null; }
say(`Viewer ${isOwn(viewer) ? 'on this PC' : viewer} sees video.`);
const T = rehearse ? [15, 20, 20] : [60, 180, 180];
for (const [i, n] of [1, 4, 8].entries()) {
  const l = link(); res.push(await step(`${n} camera${n > 1 ? 's' : ''}`, n, T[i])); const k = {step: n, ...await l}; meta.links.push(k); say(`  link: ${k.type}${k.ping ? `, ${k.ping}` : ''}`);
}
if (!rehearse) ACTION('Hold the phone with time.is close to the webcam for one minute. The webcam light goes on now.');
res.push(await step(rehearse ? 'pictures (clip)' : 'webcam', 1, 58, [rehearse ? 'ch02' : 'webcam'], {shots: true}));
if (!rehearse) say('You can put the phone away.');
res.push(await drop());
if (long) res.push(await step('4 cameras long', 4, long * 60));
finish(); process.exit(0);

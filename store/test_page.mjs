// Opens the live page in a separate, temporary Chrome and prints what the page measures.
// node test_page.mjs <host> <query> [seconds] [screenshot.png]     e.g. node test_page.mjs 127.0.0.1 n=16 15 out.png
import {spawn, execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const [host, query = 'n=4', secs = '15', shot] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const pass = readFileSync(join(here, 'store.env'), 'utf8').match(/^STORE_PASS=(.+)$/m)[1].trim();
const dir = mkdtempSync(join(tmpdir(), 'arch2-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0',
  '--no-first-run', '--window-size=1600,900', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${dir}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  const pf = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 60 && !existsSync(pf); i++) await sleep(250);
  const port = readFileSync(pf, 'utf8').split('\n')[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0; const wait = new Map();
  const cmd = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { wait.get(m.id)?.(m.result ?? m.error); wait.delete(m.id); }
    else if (m.method === 'Fetch.requestPaused') cmd('Fetch.continueRequest', {requestId: m.params.requestId});
    else if (m.method === 'Fetch.authRequired') cmd('Fetch.continueWithAuth', {requestId: m.params.requestId,
      authChallengeResponse: {response: 'ProvideCredentials', username: 'ops', password: pass}});
    else if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') console.log('LOG', m.params.entry.text);
  };
  await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable');
  await cmd('Fetch.enable', {handleAuthRequests: true});
  await cmd('Page.navigate', {url: `http://${host}:1984/?${query}`});
  await sleep(+secs * 1000);
  const r = await cmd('Runtime.evaluate', {expression: 'JSON.stringify({...window.report,text:[...document.querySelectorAll(".tile span")].slice(0,4).map(s=>s.textContent)})'});
  console.log(query, r.result?.value);
  if (shot) writeFileSync(shot, Buffer.from((await cmd('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  await cmd('Browser.close');
} finally {
  await sleep(700);
  try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], {stdio: 'ignore'}); } catch {}
  for (let i = 0; i < 8; i++) { try { rmSync(dir, {recursive: true, force: true}); break; } catch { await sleep(400); } }
}
process.exit(0);

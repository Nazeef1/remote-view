// Test mode of the live page (/?test). The store PC decides what is shown (control.json, written by run_test.mjs).
// Measurements go back inside the address of the same request, so they end up in go2rtc's log. No extra port needed.
const TEXT = {
  idle: 'Connected. If you see a moving video below, you are done: tell the store it works. Leave this tab open and in front, and keep the laptop awake.',
  run: 'Test running. Nothing to do. Please leave this tab open and in front.',
  done: 'Test finished, thank you. You can close this tab.',
};
export async function run({show, tick, tiles}) {
  nav.hidden = true; msg.style.display = 'block';
  const viewer = Math.random().toString(36).slice(2, 8);
  let step = {id: '', cams: [], text: 'idle'}, seq = 0, queue = [], shots = [], lo = -Infinity, hi = Infinity;
  // The store PC's clock, worked out from the whole-second Date header of many replies
  const offset = () => isFinite(lo) && isFinite(hi) ? (lo + hi) / 2 : 0;
  const now = () => Date.now() + offset();
  setInterval(() => { clock.textContent = new Date(now()).toISOString().slice(11, 21) + ' UTC'; }, 50);

  setInterval(async () => {
    if (!step.id) return;
    const id = step.id, r = await tick();
    if (id !== step.id) return;
    queue.push({v: viewer, i: seq++, s: id, t: Math.round(now()), off: Math.round(offset()), hid: +document.hidden, ...r});
    if (queue.length > 600) queue.shift();
  }, 1000);

  // Webcam step: bursts of small pictures, each stamped with the store's clock
  async function shoot(id) {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 320; c.height = 264;
    for (let burst = 0; burst < 4; burst++) {
      await new Promise(r => setTimeout(r, 10000));
      for (let k = 0; k < 6 && step.id === id; k++) {
        const v = tiles()[0]?.v.video;
        if (v?.videoWidth) {
          const t = Math.round(now());
          g.fillStyle = '#000'; g.fillRect(0, 0, 320, 264); g.drawImage(v, 0, 0, 320, 240);
          g.fillStyle = '#fff'; g.font = '18px Consolas,monospace'; g.fillText(new Date(t).toISOString().slice(11, 21) + ' UTC', 6, 258);
          shots.push({v: viewer, s: id, t, shot: `${burst + 1}${'abcdef'[k]}`, jpg: c.toDataURL('image/jpeg', .6).split(',')[1]});
        }
        await new Promise(r => setTimeout(r, 200));
      }
    }
  }

  for (;;) {
    const part = queue.slice(0, 15), pic = part.length < 15 ? shots[0] : null;
    try {
      const t0 = Date.now();
      const res = await fetch('control.json?b=' + encodeURIComponent(JSON.stringify(pic ? [...part, pic] : part)), {cache: 'no-store', signal: AbortSignal.timeout(6000)});
      const t1 = Date.now(), d = Date.parse(res.headers.get('Date'));
      if (!res.ok) throw new Error(res.status);
      const next = await res.json();
      queue = queue.filter(x => !part.includes(x)); if (pic) shots.shift();
      if (d) { lo = Math.max(lo, d - t1); hi = Math.min(hi, d + 1000 - t0); if (lo > hi) { lo = d - t1; hi = d + 1000 - t0; } }
      if (next.id !== step.id) {
        step = next; show(next.cams); msg.textContent = TEXT[next.text] ?? '';
        if (next.shots) shoot(next.id);
      }
    } catch (e) { if (!step.id) msg.textContent = 'Waiting for the store to answer…'; }
    await new Promise(r => setTimeout(r, queue.length >= 15 || shots.length ? 100 : 1500 + Math.random() * 1000));
  }
}

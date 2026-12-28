/* The page in a real browser, with made-up bongos (fake.py) and a real mouse: it plays, the drums can be clicked, sets come and go, and it steers the
   sound when that is made elsewhere. About half a minute.
     node test/page.mjs DEVTOOLS [--autoplay] [--picture OUT.png]
   DEVTOOLS: where a Chrome started with --remote-debugging-port=9222 is, http://127.0.0.1:9222, or one tab's own ws:// address.
   --autoplay: that Chrome was started with --autoplay-policy=no-user-gesture-required, as bongos.py --open does; then the page must play by itself.
   Node 22 or later. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const [devtools, ...opts] = process.argv.slice(2), picture = opts.includes('--picture') && opts[opts.indexOf('--picture') + 1], wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, checks = 0; const check = (ok, what) => { checks++; if (!ok) bad++; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }), url = `http://127.0.0.1:${port}/`;
let server; const serve = async (...a) => {
  if (server) { const gone = new Promise(r => server.once('exit', r)); server.kill(); await gone; } if (!a.length) { server = null; return; }
  server = spawn('python3', [fileURLToPath(new URL('fake.py', import.meta.url)), ...a, '--port', port].map(String), { stdio: 'ignore' }); for (let i = 0; i < 80 && !await fetch(url).then(r => r.ok, () => false); i++) await wait(100);
};

const address = devtools.startsWith('ws') ? devtools : (await (await fetch(devtools + '/json/new?about:blank', { method: 'PUT' })).json()).webSocketDebuggerUrl;
const ws = new WebSocket(address), answers = new Map(), errors = []; let id = 0; await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data); answers.get(m.id)?.(m); const e = m.params;
  if (m.method === 'Runtime.exceptionThrown') errors.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text); if (m.method === 'Log.entryAdded' && e.entry.level === 'error' && !e.entry.url?.endsWith('/events')) errors.push(`${e.entry.text} ${e.entry.url ?? ''}`);
};
const send = (method, params = {}) => new Promise(r => { answers.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async expression => { const { result: r } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
const mouse = (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
const click = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y, 0); }, box = q => js(`(({ x, y, width, height }) => [x, y, width, height])(document.querySelector('${q}').getBoundingClientRect())`);
const press = async (q, part = 0.5) => { const [x, y, w, h] = await box(q); await click(x + 8 + (w - 16) * part, y + h / 2); }, half = async (n, i) => { const [x, y] = await box('#drums'), [dx, dy] = await js(`__view.where(${n}, ${i})`); return [x + dx, y + dy]; };
/** Red, green and blue of a point of the page, 0..255: the only one of a picture of one point. */
const pixel = async (x, y) => { const b = Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip: { x, y, width: 1, height: 1, scale: 1 } })).result.data, 'base64'), data = []; for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) if (b.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at))); return [...zlib.inflateSync(Buffer.concat(data))].slice(1, 4); };
const strike = async (n, i, times = 1) => { const at = await half(n, i); for (let k = 0; k < times; k++) { await click(...at); await wait(120); } };
const state = () => js('window.__state'), until = async (x, s = 5) => { for (let i = 0; i < s * 20; i++) { if (await js(x)) return true; await wait(50); } return false; }, text = q => js(`[...document.querySelectorAll('${q}')].map(e => e.textContent).join(', ')`);
const loudest = async s => { let m = 0; for (let i = 0; i < s * 20; i++) { m = Math.max(m, (await state()).loud); await wait(50); } return m; }, open = async (what = '', where = url) => { await send('Page.navigate', { url: where + what }); await until('window.__view'); await js('__view.ready.then(() => 1)'); };

try {
  await send('Page.enable'); await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__engines = 0; if (window.AudioWorkletNode) AudioWorkletNode = class extends AudioWorkletNode { constructor(...a) { super(...a); window.__engines++; } };' }); await send('Runtime.enable'); await send('Log.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false });
  // the page makes the sound; one set, which nobody strikes
  await serve(1, 0); await open(); await wait(600);
  check(await text('#labels span') === 'Set 1' && await text('#note') === '' && await text('#go') === 'Play', `it shows the set that is there (${await text('#labels span')})`);
  await js(`{ const go = document.getElementById('go'); go.addEventListener('click', () => go.click(), { once: true }); }`); await press('#go');      // a real click, and another before anything has come of it
  check(await until('window.__state?.going && __state.loud > 0.003') && await text('#go') === 'Stop' && await js('__engines') === 1, 'two quick clicks on Play, and it sounds, once');
  let s = await state(); check(s.runs.every(r => !r) && s.pull === 0.4 && /major|minor/.test(await text('#chord')), `nobody plays: no runs, at rest near D major (${s.pull}, ${s.chord})`);
  await strike(0, 1, 3); s = await state(); check(s.front[0] > 0.1 && !s.back[0] && s.runs[0] === 'up' && s.pull < 0, `three clicks on the left drum's front half: a run up, and B minor pulls (${s.runs[0]}, ${s.pull.toFixed(2)})`);
  await strike(0, 2, 4); s = await state(); check(s.back[2] > 0.1 && !s.front[2] && s.runs[2] === 'down' && s.pull > 0, `four on the right drum's back half: a run down, and D major pulls (${s.runs[2]}, ${s.pull.toFixed(2)})`);
  await wait(500); await js(`{ const own = requestAnimationFrame; window.requestAnimationFrame = f => { window.__next = f; }; window.__draw = ms => { __next(performance.now() + ms); }; window.__drawAgain = () => { window.requestAnimationFrame = own; own(__next); }; }`);
  // from here on it draws only when told to: the first picture 0.4 s after a strike, as on a slow computer, and the next one much later
  { const at = await Promise.all([0, 1, 2, 3].map(i => half(0, i))), [lf, ln, rf, rn] = at, lit = [], after = []; for (const [x, y] of at) { const blue = async () => (await pixel(x, y))[2], calm = await blue(); await click(x, y); await js('__draw(400)'); lit.push(calm - await blue()); await js('__draw(5000)'); after.push(calm - await blue()); } await js('__drawAgain()');
    check(lf[0] < rf[0] - 50 && ln[0] < rn[0] - 50 && lf[1] < ln[1] - 5 && rf[1] < rn[1] - 5 && lit.every(d => d > 40) && after.every(d => d === 0), `left is left, near is in front, and the half under the mouse lights up, and goes out (${lit}; ${after})`); }
  { const [x, y, w, h] = await box('#drums'), drag = async (a, b) => { await mouse('mousePressed', a, b); for (let i = 1; i < 9; i++) await mouse('mouseMoved', a + 15 * i, b); await mouse('mouseReleased', a + 120, b, 0); await wait(300); }, before = await half(0, 1), front = (await state()).front[0];
    await drag(...before); const same = await half(0, 1); await drag(x + w * 0.06, y + h * 0.9); const turned = await half(0, 1); check(Math.hypot(same[0] - before[0], same[1] - before[1]) < 0.5 && Math.hypot(turned[0] - before[0], turned[1] - before[1]) > 20 && (await state()).front[0] > front, 'dragged from a drum it is a strike, beside the drums it turns the view'); }
  await press('#at', 0.5); await wait(400); s = await state(); check(Math.abs(s.seconds - 450) < 12 && /^7:[23]\d \/ 15:00$/.test(await text('#t')), `the time line, pressed in the middle: ${await text('#t')}`);
  await press('#volume', 0); await wait(700); check(await loudest(0.5) < 1e-3, 'volume 0 is silent'); await press('#volume', 0.7);
  await press('#go'); await wait(1600); s = await state(); check(!s.going && await loudest(0.3) === 0 && await text('#go') === 'Play', 'Stop: it goes out');
  // bongos.py goes and comes back, with more bongos, which are struck
  await serve(); check(await until(`document.getElementById('note').textContent === 'bongos.py is not running.'`), 'bongos.py is gone: the page says so');
  await serve(3, 8, '--volume', 30); check(await until(`document.querySelectorAll('#labels span').length === 3 && !document.getElementById('note').textContent`, 12), `it is back, and so is the page: ${await text('#labels span')}`); check(Math.abs(await js(`document.getElementById('volume').value`) - 70) < 3, 'the volume it shows is still the one it plays with');
  await press('#go'); await wait(6000); s = await state(); check(s.runs.filter(Boolean).length > 4 && await loudest(1) > 0.05, `three sets are struck: ${s.runs.filter(Boolean).length} of 8 voices play runs`);
  if (picture) fs.writeFileSync(picture, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await js('__view.set({ sets: 9 })'); await wait(400);
  check(await js('document.documentElement.scrollWidth <= innerWidth') && await js(`[...document.querySelectorAll('#labels span')].every((e, i, all) => { const a = e.getBoundingClientRect(), { top, height } = document.getElementById('drums').getBoundingClientRect(); return a.left > 0 && a.right < 390 && a.bottom < top + height && all.every((o, n) => { const [x, y] = __view.where(n, 0); return !(x > a.left && x < a.right && y + top > a.top && y + top < a.bottom); }); })`), 'on a phone nothing is wider than it, nine sets are to be seen, and no name lies on a drum'); await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false });
  // the sound is made elsewhere: the page only shows and steers it
  await serve(1, 3, '--volume', 40, '--play'); await open(); check(await until('window.__state?.going && __state.loud > 0.003 && __state.runs.some(Boolean)', 8) && await js(`document.getElementById('volume').value`) === '40', 'made elsewhere: the page shows it playing, and how loud it is set');
  await press('#volume', 1); check(await until('__state.volume === 1'), 'it sets the volume there'); await press('#at', 0.5); check(await until('Math.abs(__state.seconds - 450) < 12'), 'and the time'); await press('#go'); check(await until('!__state.going'), 'and stops it');
  await serve(1, 0); await open('', url.replace('127.0.0.1', '0.0.0.0')); check(await js('!isSecureContext && document.getElementById("go").disabled') && /only watch/.test(await text('#note')), 'opened over the network it can only be watched, and says so');
  if (opts.includes('--autoplay')) { await serve(1, 0); await open('?go'); check(await until('window.__state?.going && __state.loud > 0.003', 8), 'opened as bongos.py --open does, it plays by itself'); }
  check(!errors.length, 'no errors in the page' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
} catch (e) { check(false, e.stack); } finally { await serve(); if (!devtools.startsWith('ws')) await send('Page.close'); ws.close(); }
console.log(`${checks - bad} of ${checks} checks`); process.exit(bad || checks < 21 ? 1 : 0);

/* panel.js: the page. bongos.py sends it what the bongos do. The sound is made here, by worklet.js, or where bongos.py runs, and then the page only shows
   and steers it. ?go in the address: play at once, where the browser allows that. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import { Stage } from './stage.js';

const $ = id => document.getElementById(id), CLICK = 60, QUIET = 10;      // how loud a click counts, as the microphone would hear it: CHOSEN
let audio, node, starting, here = false, going = false, sets = [], loud = 0, held = '', stage = { lineUp() {}, btn() {}, hit() {}, mic() {} };

/** To whatever makes the sound. */
function tell(m) {
  if (here) fetch('/do', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }).catch(() => {});
  else node?.port.postMessage(m);
}
async function engine() {
  audio = new AudioContext({ latencyHint: 'interactive' }); await audio.audioWorklet.addModule('/piece/worklet.js');
  node = new AudioWorkletNode(audio, 'piece', { numberOfInputs: 0, outputChannelCount: [2] }); node.port.onmessage = e => show(e.data); node.connect(audio.destination);
  tell({ sets, volume: $('volume').value / 100, to: +$('at').value });
}
async function play(go) {
  if (!here && !node) await (starting ??= engine().catch(e => { starting = null; throw e; }));      // one, however often and fast Play is pressed
  audio?.resume(); tell({ go });
}
function strike(n, half) { stage.hit(n, half); tell({ mic: [n, CLICK], hit: [n, half] }); setTimeout(() => tell({ mic: [n, QUIET] }), 60); }

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function show(s) {
  window.__state = s; going = s.going; $('go').textContent = going ? 'Stop' : 'Play'; $('chord').textContent = s.chord ?? '';
  if (held !== 'at') $('at').value = s.seconds; if (here && held !== 'volume') $('volume').value = 100 * s.volume;
  $('t').textContent = `${clock(held === 'at' ? $('at').value : s.seconds)} / 15:00`; $('pull').style.setProperty('--at', `${50 + 50 * s.pull}%`);
  loud = Math.max(s.loud ?? 0, loud * 0.8); $('loud').firstChild.style.width = `${Math.max(0, 100 + 40 * Math.log10(loud + 1e-9))}%`;     // from 50 dB down to full
}
function line(now) {
  const deaf = !here && !isSecureContext; $('go').disabled = $('volume').disabled = $('at').disabled = deaf;        // no browser has audioWorklet for a page that came over the network without https
  sets = now; stage.lineUp(sets.length ? sets : [0]); $('note').textContent = deaf ? 'You can only watch from here: it plays on the computer with the bongos.' : sets.length ? '' : 'No bongos plugged in. Click the drums.';
}

try { stage = new Stage($('drums'), $('labels'), strike); } catch (e) { console.warn(e); $('note').textContent = 'This browser cannot draw the drums. The sound works all the same.'; }
line([]); $('go').onclick = () => play(!going);
$('volume').oninput = e => { held = 'volume'; tell({ volume: e.target.value / 100 }); }; $('volume').onchange = () => { held = ''; };
$('at').oninput = e => { held = 'at'; $('t').textContent = `${clock(e.target.value)} / 15:00`; }; $('at').onchange = e => { held = ''; tell({ to: +e.target.value }); };

const events = new EventSource('/events' + location.search);
events.onmessage = ({ data }) => {
  const m = JSON.parse(data); if ('here' in m) { here = m.here; if (here || !node) $('volume').value = 100 * m.volume; }
  if (m.sets) line(m.sets); if (m.state) show(m.state); if (m.btn) stage.btn(...m.btn); if (m.hit) stage.hit(...m.hit); if (m.mic) stage.mic(...m.mic);
  if (!here && (m.sets || m.hit || m.mic)) node?.port.postMessage({ sets: m.sets, hit: m.hit, mic: m.mic });
};
events.onerror = () => { $('note').textContent = 'bongos.py is not running.'; };      // the browser tries again by itself
/** For test/page.mjs and for pictures of the page: any number of sets, without them. */
window.__view = { where: (n, half) => stage.where(n, half), ready: new Promise(r => addEventListener('load', () => setTimeout(r, 500))), choices: { sets: [1, 2, 3, 4, 5, 9] }, set: s => line(Array.from({ length: s.sets }, (_, i) => i)),
  views: [1, 2, 3, 4, 5, 9].map(sets => ({ name: `${sets} sets`, state: { sets } })) };
if (new URLSearchParams(location.search).has('go')) addEventListener('load', () => setTimeout(() => play(true), 300));

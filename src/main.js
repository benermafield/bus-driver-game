// Connects the simulation to the screen, the controls and the speakers.
import { MAX_SPEED, MAX_STEER, Sim } from './sim.js';
import { DIRS, N, S, clamp } from './world.js';
import { Renderer } from './render.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const STEP = 1 / 60, WHEEL_TURN = 400; // degrees the steering wheel turns at full lock

// --- Settings, remembered on this device --------------------------------------
const settings = { side: 1, spring: false, sound: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem('bus-driver'))); } catch { /* fine without */ }
const save = () => { try { localStorage.setItem('bus-driver', JSON.stringify(settings)); } catch { /* fine without */ } };

const sound = new Sound();
sound.enabled = settings.sound;
let renderer, sim, running = false, shake = 0;

// --- Speed lever and direction slider -----------------------------------------
/** A slider that reports 0..1 along its track while a finger is on it. */
function slider(el, vertical, onMove, onRelease = () => {}) {
  let finger = null;
  const move = (e) => {
    const r = el.getBoundingClientRect(), h = el.querySelector('.handle');
    const size = vertical ? h.offsetHeight : h.offsetWidth, room = (vertical ? r.height : r.width) - size;
    const at = vertical ? r.bottom - e.clientY : e.clientX - r.left;
    onMove(clamp((at - size / 2) / room, 0, 1));
  };
  el.addEventListener('pointerdown', (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    el.setPointerCapture(finger);
    move(e);
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === finger) move(e); });
  const end = (e) => { if (e.pointerId === finger) { finger = null; onRelease(); } };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

const setSpeed = (v) => {
  if (sim.doorsWanted && v > 0) return toast('Close the doors before driving off', true);
  sim.requestSpeed(v < 0.05 * MAX_SPEED ? 0 : v);
};
slider($('speed'), true, (t) => setSpeed(t * MAX_SPEED));
slider($('steer'), false, (t) => sim.requestSteer(t * 2 - 1), () => { if (settings.spring) sim.requestSteer(0); });

$('open').onclick = () => sim.openDoors();
$('close').onclick = () => sim.closeDoors();
$('horn').onpointerdown = () => sound.play('horn');
$('recover').onclick = () => sim.recover();

const keys = new Set();
addEventListener('keydown', (e) => {
  if (!running || e.ctrlKey || e.metaKey || e.altKey) return;
  const { key } = e;
  if (key.startsWith('Arrow')) { keys.add(key); e.preventDefault(); }
  else if (key === ' ') { e.preventDefault(); if (!e.repeat) sim.doorsWanted ? sim.closeDoors() : sim.openDoors(); }
  else if (key === 'h' && !e.repeat) sound.play('horn');
  else if (key === 'Escape') pause();
});
addEventListener('keyup', (e) => {
  if (keys.delete(e.key) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) sim.requestSteer(0);
});
function steerByKeys(dt) {
  if (keys.has('ArrowUp') && !sim.doorsWanted) sim.requestSpeed(sim.speedRequest + 6 * dt);
  if (keys.has('ArrowDown')) sim.requestSpeed(sim.speedRequest - 10 * dt);
  const way = keys.has('ArrowRight') - keys.has('ArrowLeft');
  if (way) sim.requestSteer(clamp((sim.steerRequest * way > 0 ? sim.steerRequest : way * 0.06) + way * 1.4 * dt, -1, 1));
}
// Stop iOS zooming or bouncing the page while driving.
document.addEventListener('gesturestart', (e) => e.preventDefault());
$('cab').addEventListener('touchmove', (e) => { if (running) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// --- Messages -------------------------------------------------------------------
let toastTimer;
function toast(text, bad = false) {
  $('toast').textContent = text;
  $('toast').className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').className = ''; }, 2600);
}
const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch { /* not allowed here */ } };

function onEvent(type, data) {
  sound.play(type);
  if (type === 'refuse') toast(data.text, true);
  if (type === 'kerb') { toast('Mind the kerb!', true); shake = 0.6; buzz(60); }
  if (type === 'crash') { toast('Crunch! Watch the traffic', true); shake = 1; buzz(150); }
  if (type === 'reroute') toast('Wrong turning. Finding another way');
  if (type === 'missed') toast(`You missed ${data.stop.name}`, true);
  if (type === 'nextStop' && sim.stats.served) toast(`Next stop: ${data.stop.name}`);
  if (type === 'finished') setTimeout(showResults, 1600);
}

// --- Dashboard display ------------------------------------------------------------
const ARROWS = {
  straight: 'M32 50V16M20 27 32 14l12 13', right: 'M20 50V32q0-7 7-7h19M36 14l11 11-11 11', left: 'M44 50V32q0-7-7-7H18M28 14 17 25l11 11',
  back: 'M20 50V28q0-10 12-10t12 10v18M34 38l10 10 10-10', stop: 'M20 15h24q3 0 3 3v24H17V18q0-3 3-3zM17 32h30M22 42v6M42 42v6',
  open: 'M16 16v32M48 16v32M29 32h-6M35 32h6M26 28l-4 4 4 4M38 28l4 4-4 4', close: 'M28 16v32M36 16v32M10 32h9M54 32h-9M16 27l5 5-5 5M48 27l-5 5 5 5', wait: 'M32 18v15l9 6M32 12a20 20 0 1 1-.1 0',
};
const VERBS = { straight: 'Straight on', left: 'Turn left', right: 'Turn right', back: 'Turn round' };
const set = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const mph = () => settings.side < 0;
const shown = (v) => Math.round(v * (mph() ? 2.237 : 3.6));

function advice() {
  const nav = sim.instruction(), at = sim.atStop(), { bus, stop, exchange } = sim;
  const metres = (d) => (d > 30 ? Math.round(d / 10) * 10 : Math.max(0, Math.round(d)));
  if (sim.finished) return { icon: 'stop', cls: 'go', now: 'End of the route', next: 'Well driven' };
  if (exchange?.done) return { icon: 'close', cls: 'go', now: 'Close the doors', next: 'Everyone is on board' };
  if (exchange) return { icon: 'wait', cls: 'stop', now: 'Please wait', next: 'Passengers boarding' };
  if (sim.doorsWanted) return { icon: 'close', cls: 'stop', now: 'Close the doors', next: at.why || 'You are not at a stop' };
  if (at.ok && bus.v < 0.05) return { icon: 'open', cls: 'go', now: 'Open the doors', next: stop.name };
  if (at.ok) return { icon: 'stop', cls: 'go', now: 'Stop here', next: stop.name };
  if (at.near && bus.v < 0.05) return { icon: 'stop', cls: 'stop', now: at.why, next: stop.name };
  if (nav.kind === 'stop') {
    if (nav.distance < 0) return { icon: 'stop', cls: 'stop', now: 'Gone past the stop', next: stop.name };
    return { icon: 'stop', cls: 'stop', now: `Stop in ${metres(nav.distance)} m`, next: stop.name };
  }
  const then = nav.then === 'stop' ? `then stop at ${stop.name}` : `then ${VERBS[nav.then].toLowerCase()}`;
  return { icon: nav.kind, cls: '', now: nav.distance < 6 ? `${VERBS[nav.kind]} now` : `${VERBS[nav.kind]} in ${metres(nav.distance)} m`, next: then };
}

let lastIcon;
function dashboard() {
  const a = advice(), { bus } = sim;
  if (a.icon !== lastIcon) { $('arrow').innerHTML = `<path d="${ARROWS[a.icon]}"/>`; lastIcon = a.icon; }
  $('sign').className = a.cls;
  set('now', a.now);
  set('next', a.next);
  set('tally', `${sim.onboard.length} on board · stop ${sim.stopIndex + 1}/${sim.stops.length}`);

  const speed = $('speed'), room = speed.clientHeight - 42;
  speed.querySelector('.handle').style.transform = `translateY(${-sim.speedRequest / MAX_SPEED * room}px)`;
  speed.querySelector('.actual').style.height = `${bus.v / MAX_SPEED * room}px`;
  speed.setAttribute('aria-valuenow', shown(sim.speedRequest));
  $('speedo').innerHTML = `<b>${shown(bus.v)}</b> ${mph() ? 'mph' : 'km/h'}`;
  const steer = $('steer');
  steer.querySelector('.handle').style.transform = `translateX(${sim.steerRequest * (steer.clientWidth - 72) / 2}px)`;
  steer.setAttribute('aria-valuenow', Math.round(sim.steerRequest * 100));
  $('wheel').style.transform = `rotate(${bus.steer / MAX_STEER * WHEEL_TURN}deg)`;

  $('open').classList.toggle('lit', sim.doors > 0.5);
  $('close').classList.toggle('lit', sim.doors <= 0.5);
  $('open').classList.toggle('hint', a.icon === 'open');
  $('close').classList.toggle('hint', a.icon === 'close');
  $('recover').hidden = sim.blockedFor < 1.5;
}

const map = $('map').getContext('2d');
function drawMap() {
  const g = map, { bus } = sim, k = 0.62;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, 176, 176);
  g.translate(88, 112);
  g.rotate(-bus.h);
  g.scale(k, k);
  g.translate(-bus.x, -bus.z);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = '#6d8d83';
  g.lineWidth = 17;
  g.beginPath();
  for (let i = 0; i < N; i++) { g.moveTo(i * S, 0); g.lineTo(i * S, (N - 1) * S); g.moveTo(0, i * S); g.lineTo((N - 1) * S, i * S); }
  g.stroke();
  const last = sim.path.length - 1, { stop } = sim;
  const at = [stop.edge.i * S + DIRS[stop.edge.d][0] * stop.s, stop.edge.j * S + DIRS[stop.edge.d][1] * stop.s];
  if (!sim.finished) {
    g.strokeStyle = '#4aa8ff';
    g.lineWidth = 13;
    g.beginPath();
    const here = sim.path[0], [dx, dz] = DIRS[here.d];
    g.moveTo(here.i * S + dx * sim.along, here.j * S + dz * sim.along);
    for (let q = 1; q <= last; q++) g.lineTo(sim.path[q].i * S, sim.path[q].j * S);
    g.lineTo(...at);
    g.stroke();
    g.fillStyle = '#ffc52e';
    g.beginPath(); g.arc(...at, 17, 0, 7); g.fill();
  }
  g.setTransform(1, 0, 0, 1, 88, 112);
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 13); g.lineTo(0, 7); g.lineTo(-12, 13); g.fill();
}

// --- Start, pause and results -------------------------------------------------------
function newRoute() {
  sim = new Sim({ seed: Math.floor(Math.random() * 1e9), side: settings.side });
  sim.onEvent = onEvent;
  renderer.setSim(sim);
  const top = mph() ? 30 : 50;
  $('speed').setAttribute('aria-valuemax', shown(MAX_SPEED));
  $('speed').querySelector('.ticks').innerHTML = Array.from({ length: top / 10 + 1 }, (_, k) => {
    const share = k * 10 / (MAX_SPEED * (mph() ? 2.237 : 3.6));
    return `<span style="bottom:calc(21px + (100% - 42px) * ${share})">${k * 10}</span>`;
  }).join('');
}

let resume = () => {};
function showPanel(title, lead, action, then) {
  running = false;
  keys.clear();
  $('title').textContent = title;
  $('lead').textContent = lead;
  $('go').textContent = action;
  resume = then;
  $('stars').hidden = $('results').hidden = true;
  $('panel').hidden = false;
}
function pause() {
  if (running && !sim.finished) showPanel('Paused', `Next stop: ${sim.stop.name}`, 'Carry on driving', () => {});
}
function showResults() {
  const { stats, stars } = sim;
  showPanel(['', 'Bumpy ride', 'Getting there', 'Good driving', 'Great driving', 'Perfect route'][stars], 'You have reached the end of the route.', 'Drive another route', newRoute);
  $('stars').innerHTML = Array.from({ length: 5 }, (_, k) => `<svg viewBox="0 0 24 24" class="${k < stars ? 'on' : ''}"><path d="m12 2 3 6.7 7.2.8-5.4 4.9 1.5 7.2L12 18l-6.3 3.6 1.5-7.2L1.8 9.5 9 8.700z"/></svg>`).join('');
  $('stars').setAttribute('aria-label', `${stars} out of 5 stars`);
  $('results').innerHTML = [['Passengers carried', stats.carried], ['Stops served', `${stats.served} of ${sim.stops.length}`], ['Kerbs hit', stats.bumps], ['Collisions', stats.crashes]]
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('stars').hidden = $('results').hidden = false;
}

$('menu').onclick = pause;
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
$('go').onclick = () => {
  sound.start();
  resume();
  $('panel').hidden = true;
  running = true;
  if (sim.time < 0.1) toast('Slide the speed lever up to pull away');
};
for (const input of document.querySelectorAll('[name=side]')) {
  input.checked = +input.value === settings.side;
  input.onchange = () => {
    settings.side = +input.value;
    save();
    // Changing sides mid-route would put the bus in the wrong lane, so start afresh.
    newRoute();
    showPanel('Bus Driver', 'New route ready. Follow the blue arrows and pull in at each stop.', 'Start driving', () => {});
  };
}
$('spring').checked = settings.spring;
$('spring').onchange = (e) => { settings.spring = e.target.checked; save(); };
$('sound').checked = settings.sound;
$('sound').onchange = (e) => { settings.sound = e.target.checked; sound.setEnabled(settings.sound); save(); };

// --- Main loop ------------------------------------------------------------------------
let last = 0, owed = 0, wasMoving = false;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  if (running) renderer.adapt(now - last);
  last = now;
  if (running) {
    steerByKeys(dt);
    for (owed += dt; owed >= STEP; owed -= STEP) sim.step(STEP);
    shake = Math.max(0, shake - dt * 1.8);
    if (wasMoving && sim.bus.v === 0) sound.play('brakes');
    wasMoving = sim.bus.v > 0;
  }
  sound.drive(sim.bus.v / MAX_SPEED, clamp(sim.bus.a / 1.7, 0, 1), running);
  renderer.frame(sim, shake);
  dashboard();
  drawMap();
  requestAnimationFrame(frame);
}

try {
  renderer = new Renderer($('view'));
  newRoute();
  requestAnimationFrame(frame);
} catch (error) {
  console.error(error);
  showPanel('Sorry', error.message, 'Try again', () => location.reload());
}

// For tests and tinkering in the console.
window.busGame = { get sim() { return sim; }, renderer };

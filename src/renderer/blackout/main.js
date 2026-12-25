// Rest-break screen. One of these runs on every display; the primary one also shows the countdown,
// the tip, the Skip control and the current character resting.
// The main process owns the clock, Esc and the safety timers; this page only draws.
import './blackout.css';
import { icon } from '../common/icons.js';
import { clamp } from '../common/util.js';

const api = window.buddy;
const $ = (id) => document.getElementById(id);
const body = document.body;

window.addEventListener('error', (e) => api.log('error', `${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => api.log('error', `unhandled: ${e.reason && e.reason.stack ? e.reason.stack : e.reason}`));

const R = 146;
const CIRC = 2 * Math.PI * R;
const arc = $('arc-path');
arc.style.strokeDasharray = `${CIRC}`;
arc.style.strokeDashoffset = '0';

let job = null;
let begun = false;
let ending = false;
let reduced = false;
let lastShown = null;
let stageLoop = null;

function isReduced(setting) {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatLeft(sec) {
  if (sec < 60) return String(sec);
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, '0')}`;
}

function showNumber(sec) {
  if (sec === lastShown) return;
  lastShown = sec;
  $('num').textContent = formatLeft(sec);
  const ui = job.ui || {};
  $('unit').textContent = sec >= 60 ? 'minutes' : sec === 1 ? (ui.second || 'second') : (ui.seconds || 'seconds');
}

/** Called every frame: the number and the arc follow the main-process clock. */
function drawClock() {
  if (!job || !job.endsAt || ending) return;
  const total = job.seconds * 1000;
  const left = clamp(job.endsAt - Date.now(), 0, total);
  showNumber(Math.ceil(left / 1000));
  arc.style.strokeDashoffset = `${CIRC * (1 - left / total)}`;
}

// ---- drifting motes ----------------------------------------------------------------------
function startMotes() {
  const canvas = $('motes');
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let W = 0; let H = 0;
  const fit = () => {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  window.addEventListener('resize', fit);

  // one soft dot, drawn once and stamped
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const sc = sprite.getContext('2d');
  const g = sc.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255, 236, 214, 1)');
  g.addColorStop(0.25, 'rgba(255, 226, 200, 0.55)');
  g.addColorStop(1, 'rgba(255, 220, 190, 0)');
  sc.fillStyle = g;
  sc.fillRect(0, 0, 64, 64);

  const count = Math.round(clamp((W * H) / 42000, 22, 64));
  const motes = [];
  for (let i = 0; i < count; i++) {
    const depth = Math.random();                       // far ones are small, dim and slow
    motes.push({
      x: Math.random() * W, y: Math.random() * H,
      r: 1.6 + depth * 5.2, a: 0.05 + depth * 0.2,
      vx: (4 + depth * 9) * (Math.random() < 0.5 ? -1 : 1) * 0.6, vy: -(3 + depth * 9),
      ph: Math.random() * 6.28, sp: 0.15 + Math.random() * 0.3, tw: 0.2 + Math.random() * 0.35
    });
  }
  let last = performance.now();
  let acc = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    drawClock();
    acc += dt;
    if (acc < 1 / 31) return;                           // thirty frames a second is plenty for slow dust
    const step = reduced ? 0 : acc;
    acc = 0;
    ctx.clearRect(0, 0, W, H);
    const t = now / 1000;
    for (const m of motes) {
      m.x += (m.vx + Math.sin(t * m.sp + m.ph) * 5) * step;
      m.y += m.vy * step;
      if (m.y < -20) { m.y = H + 20; m.x = Math.random() * W; }
      if (m.x < -20) m.x = W + 20; else if (m.x > W + 20) m.x = -20;
      ctx.globalAlpha = m.a * (0.72 + 0.28 * Math.sin(t * m.tw + m.ph));   // a slow shimmer, never a blink
      const d = m.r * 2;
      ctx.drawImage(sprite, m.x - m.r, m.y - m.r, d, d);
    }
    ctx.globalAlpha = 1;
  };
  requestAnimationFrame(frame);
}

// ---- the character, resting -----------------------------------------------------------------
// Setting up 3D (context, environment, shaders) can hold this page's thread for seconds the first time
// on a machine. It starts only after the dim is on its way, and breathes between the heavy steps, so
// the countdown and the sign of life the main process watches keep going; the character joins when ready.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

async function startCharacter() {
  const holder = $('buddy');
  const canvas = $('stage');
  const t0 = performance.now();
  const marks = [];
  const mark = (name) => marks.push(`${name} ${Math.round(performance.now() - t0)}`);
  try {
    const [{ Stage }, { loadCharacter }] = await Promise.all([
      import('../three/stage.js'),
      import('../three/loadCharacter.js')
    ]);
    mark('code');
    await breathe();
    if (ending) return;
    const stage = new Stage(canvas, { shadows: true });
    mark('stage');
    await breathe();
    let tall = 1;                                      // the character's height in world units, known once it is in
    const size = () => {
      const r = holder.getBoundingClientRect();
      stage.setSize(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height)), Math.min(window.devicePixelRatio || 1, 2));
      // feet a little above the bottom edge, and the whole figure inside the box however tall it is
      const px = Math.min(r.height * 0.64, (r.height * 0.73) / Math.max(0.5, tall));
      stage.setView({ pxPerUnit: px, anchorX: 0.5, groundPx: r.height * 0.2 });
    };
    size();
    window.addEventListener('resize', size);
    const { character } = await loadCharacter(job.character || { id: 'pip', kind: 'pip' });
    mark('loaded');
    tall = Number(character.height) > 0 ? character.height : 1;
    size();
    stage.scene.add(character.root);
    character.place(0, 0);
    if (character.setReducedMotion) character.setReducedMotion(reduced);
    // 'rest' once the character knows it; until then the calm, eyes-nearly-closed look
    const knowsRest = typeof character.hasMood === 'function' ? character.hasMood('rest') : false;
    character.setMood(knowsRest ? 'rest' : 'calm');
    stage.setMood('calm');
    // let the pose and the face settle before the first visible frame
    for (let i = 0; i < 60; i++) { character.update(1 / 30); stage.update(1 / 30); }
    mark('settled');
    await breathe();
    // shaders compile in the background where the driver can; the first frame then does not stall
    try { await stage.renderer.compileAsync(stage.scene, stage.camera); } catch { /* the first frame compiles them instead */ }
    mark('compiled');
    if (ending) return;
    let last = performance.now();
    let first = true;
    stageLoop = (now) => {
      if (!stageLoop) return;
      requestAnimationFrame(stageLoop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      character.update(dt);
      stage.update(dt);
      stage.render();
      if (first) { first = false; mark('drawn'); api.log('info', `resting character up (ms): ${marks.join(', ')}`); }
    };
    requestAnimationFrame(stageLoop);
    holder.classList.add('ready');
  } catch (err) {
    // The break works without the character.
    stageLoop = null;
    api.log('warn', `resting character unavailable: ${err && err.message ? err.message : err}`);
  }
}

// ---- life cycle ----------------------------------------------------------------------------
function begin(times) {
  if (!job || begun) return;
  begun = true;
  if (times) { job.startedAt = times.startedAt; job.endsAt = times.endsAt; }
  // two frames so the first paint is the invisible state and the fade always runs
  requestAnimationFrame(() => requestAnimationFrame(() => {
    body.classList.add('is-on');
    if (job.primary) setTimeout(startCharacter, 250);
  }));
}

function end(info) {
  if (ending) return;
  ending = true;
  const ms = (info && info.fadeOutMs) || (job && job.fadeOutMs) || 1000;
  if (info && info.reason === 'completed' && job) {
    arc.style.strokeDashoffset = `${CIRC}`;
    $('num').textContent = '0';
    if (job.done) $('title').textContent = job.done;
  }
  document.documentElement.style.setProperty('--fade-out', `${ms}ms`);
  body.classList.remove('is-on');
  body.classList.add('is-off');
  setTimeout(() => api.ended(), ms + 60);
}

async function boot() {
  api.onBegin((t) => begin(t));
  api.onEnd((info) => end(info));
  job = await api.getJob();
  if (!job) return;                                   // the break is already over
  reduced = isReduced(job.reducedMotion);
  body.classList.toggle('calm', reduced);
  body.classList.toggle('motion', job.reducedMotion === 'off');
  body.classList.toggle('secondary', !job.primary);
  document.documentElement.style.setProperty('--fade-in', `${reduced ? 700 : job.fadeInMs}ms`);
  document.documentElement.style.setProperty('--fade-out', `${job.fadeOutMs}ms`);

  const ui = job.ui || {};
  $('kicker-icon').innerHTML = icon(job.icon === 'eye' || job.icon === 'stretch' || job.icon === 'breath' ? job.icon : 'moon', 18, 1.6);
  $('kicker-text').textContent = ui.kicker || 'Rest break';
  $('title').textContent = job.title || 'Take a moment';
  $('tip').textContent = job.tip || '';
  $('skip-label').textContent = ui.skip || 'Skip';
  $('skip-key').textContent = ui.skipKey || 'Esc';
  showNumber(job.seconds);
  $('skip').addEventListener('click', () => { $('skip').disabled = true; api.skip(); });

  startMotes();
  if (job.endsAt) begin(null);                        // the main process started the clock before this page was up
}

boot().catch((err) => api.log('error', `boot: ${err && err.stack ? err.stack : err}`));

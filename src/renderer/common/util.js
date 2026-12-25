// Small animation helpers shared by the overlay, the settings preview and the trial loader.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const saturate = (v) => clamp(v, 0, 1);
export const smoothstep = (a, b, v) => { const t = saturate((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach. */
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; },
  outQuint: (t) => 1 - (1 - t) ** 5,
  smoother: (t) => t * t * t * (t * (t * 6 - 15) + 10)
};

/** Damped spring for one scalar. Stable at any frame time thanks to sub-stepping. */
export class Spring {
  constructor(value = 0, stiffness = 140, damping = 16) {
    this.value = value; this.target = value; this.velocity = 0;
    this.stiffness = stiffness; this.damping = damping;
  }
  set(v) { this.value = v; this.target = v; this.velocity = 0; return this; }
  kick(v) { this.velocity += v; return this; }
  update(dt) {
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      const a = (this.target - this.value) * this.stiffness - this.velocity * this.damping;
      this.velocity += a * h;
      this.value += this.velocity * h;
      left -= h;
    }
    return this.value;
  }
}

export class Cancelled extends Error {
  constructor() { super('cancelled'); this.name = 'Cancelled'; }
}

/** Timers and tweens driven by the render loop, so choreography can be written with async/await and cancelled as a whole. */
export class Sequencer {
  constructor() { this.items = new Set(); this.speed = 1; }
  wait(seconds) {
    return new Promise((resolve, reject) => { this.items.add({ t: 0, d: Math.max(0, seconds), resolve, reject, fn: null, ease: null }); });
  }
  /** Calls `fn` after `seconds` unless the returned function is called first. Nothing is left behind either way. */
  after(seconds, fn) {
    const it = { t: 0, d: Math.max(0, seconds), resolve: fn, reject: () => {}, fn: null, ease: null };
    this.items.add(it);
    return () => { this.items.delete(it); };
  }
  tween(seconds, fn, easing = ease.inOutCubic) {
    return new Promise((resolve, reject) => {
      fn(0);
      this.items.add({ t: 0, d: Math.max(1e-4, seconds), resolve, reject, fn, ease: easing });
    });
  }
  update(dt) {
    const step = dt * this.speed;
    for (const it of [...this.items]) {
      it.t += step;
      const k = Math.min(1, it.d > 0 ? it.t / it.d : 1);
      if (it.fn) { try { it.fn(it.ease ? it.ease(k) : k, k); } catch (err) { this.items.delete(it); it.reject(err); continue; } }
      if (k >= 1) { this.items.delete(it); it.resolve(); }
    }
  }
  cancel() {
    const all = [...this.items];
    this.items.clear();
    for (const it of all) it.reject(new Cancelled());
  }
  get busy() { return this.items.size > 0; }
}

/** Runs an async choreography and swallows only the cancellation error. */
export async function guarded(fn) {
  try { return await fn(); } catch (err) { if (err instanceof Cancelled) return undefined; throw err; }
}

export function makeEmitter() {
  const map = new Map();
  return {
    on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => map.get(name).delete(fn); },
    emit(name, payload) { const set = map.get(name); if (set) for (const fn of [...set]) { try { fn(payload); } catch (err) { console.error(err); } } },
    clear() { map.clear(); }
  };
}

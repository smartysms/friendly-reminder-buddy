// Overlay entry: one stage, one director. Renders only while a visit is on screen.
import './overlay.css';
import { Director } from './director.js';

const api = window.buddy;
const canvas = document.getElementById('stage');
const ui = document.getElementById('ui');

window.addEventListener('error', (e) => api.log('error', `${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => api.log('error', `unhandled: ${e.reason && e.reason.stack ? e.reason.stack : e.reason}`));

let director = null;
try {
  director = new Director({ canvas, ui, api });
} catch (err) {
  api.log('error', `stage could not start: ${err && err.stack ? err.stack : err}`);
}

async function boot() {
  if (!director) { api.ready({ ok: false }); return; }
  const config = await api.getConfig();
  if (config) await director.applyConfig(config);
  api.onVisit((v) => { director.runVisit(v); });
  api.onCancel((c) => director.cancel((c && c.reason) || 'cancelled'));
  api.onCursor((c) => director.setCursor(c));
  if (api.onHotkey) api.onHotkey((k) => director.hotkey(k && k.kind));
  if (api.onSound) api.onSound((s) => director.playSound(s && s.name));
  api.onRelease(() => { director.stop(); director.stage.dispose(); });
  api.onConfig((c) => { director.applyConfig(c).catch((err) => api.log('error', String(err))); });
  window.addEventListener('resize', () => director.resize(window.innerWidth, window.innerHeight));
  // Forwarded mouse moves keep working even if the main-process cursor feed is late.
  window.addEventListener('mousemove', (e) => director.setCursor({ x: e.clientX, y: e.clientY, inside: true }));
  document.addEventListener('mouseleave', () => director.setCursor({ x: director.cursor.x, y: director.cursor.y, inside: false }));
  window.__rb = {
    director,
    // Development aid: a whole visit against a pretend scheduler, so every reaction can be checked without waiting.
    sim({ level = 0, stayAtMax = true, combo = 0, side = 'right', scale = 1, icon = 'water', title = 'Drink some water', message = 'A few sips now keeps the afternoon headache away.', breakSec = 0 } = {}) {
      const st = { level, combo, points: 120, streak: 3 };
      const real = director.api;
      director.api = new Proxy({}, { get(_t, k) {
        if (k === 'answer') {
          return async (kind) => {
            if (kind === 'yes') {
              const prev = st.level; st.level = 0; st.combo += 1; st.points += 10;
              const ms = [3, 5, 10, 25].includes(st.combo) ? st.combo : 0;
              return { kind, level: 0, prevLevel: prev, pointsAwarded: 10 + ms * 5, points: st.points, streak: st.streak, combo: st.combo, milestone: ms };
            }
            if (kind === 'no') { st.level = Math.min(6, st.level + 1); st.combo = 0; return { kind, level: st.level, stay: stayAtMax && st.level >= 6, againInMin: 10 }; }
            return { kind, level: st.level, againInMin: 10 };
          };
        }
        if (k === 'visitDone') return () => { director.api = real; };
        if (k === 'takeBreak') return undefined;
        return real[k];
      } });
      director.runVisit({
        reminder: { id: 'sim', icon, title, message, breakSec, intervalMin: 45, type: 'interval' }, level, stay: stayAtMax && level >= 6,
        stage: { width: director.size.w, height: director.size.h, side }, config: { ...director.config, scale },
        progress: { points: st.points, streak: st.streak }, game: null, rest: { blackout: false }
      });
      return true;
    },
    press(kind) { director.bubble.choose(kind); return director.bubble.el.dataset.view; },
    // Development aid: play an activity on the stage character. mode: 'do' | 'no' | 'yes'. Resolves `at` seconds in.
    async act(id, { mode = 'do', at = 1.5, level = 3, side = 'right', scale = 1 } = {}) {
      const { getActivity } = await import('../../shared/activities.js');
      const d = director; const ch = d.character; const a = getActivity(id);
      d.side = side; d.applyView();
      ch.stopAction(); d.performer.calm(); d.effects.clear(); d.bubble.hide(); d.activity.stop();
      d.baseScale = scale; d.zoom = 1; d.zoomTarget = 1;
      if (ch.setScale) ch.setScale(scale);
      ch.pointDir = side === 'left' ? 1 : -1;
      ch.root.visible = true; ch.place(0, (ch.standTurn || 0) * ch.pointDir); ch.setMood(mode === 'no' ? `angry${Math.min(6, level)}` : 'neutral');
      d.stage.setMood('neutral');
      d.start();
      if (mode === 'no') d.activity.consequence(a, level).catch(() => {});
      else if (mode === 'yes') { ch.setMood('happy'); d.activity.reward(a).catch(() => {}); }
      else d.activity.perform(a).catch(() => {});
      await new Promise((r) => setTimeout(r, at * 1000));
      return `${id}:${mode}`;
    },
    // Development aid: show one prop on the stage at world (x, y) with a scale and a level 0..1.
    async prop(name, { x = -0.6, y = 0.7, scale = 0.3, level = 1, ry = 0, rz = 0, variant } = {}) {
      const { makeProp } = await import('../three/props.js');
      if (this._prop) { this._prop.removeFromParent(); if (this._prop.userData.dispose) this._prop.userData.dispose(); this._prop = null; }
      if (!name) return null;
      const p = makeProp(name, { variant });
      p.position.set(x, y, 0.2); p.scale.setScalar(scale); p.rotation.set(0, ry, rz);
      if (p.userData.setLevel) p.userData.setLevel(level);
      director.stage.scene.add(p);
      this._prop = p;
      director.start();
      return name;
    },
    // Development aid: load any character descriptor straight onto the stage.
    async use(descriptor) {
      director.cancel('replaced');
      await director.ensureCharacter(descriptor);
      const ch = director.character;
      return { kind: ch.kind, style: ch.style || null, height: ch.height, headRadius: ch.headRadius, info: ch.describe ? ch.describe() : null };
    },
    // Development aid: put the character into one named state and resolve at the moment worth a screenshot.
    async pose(name, { scale = 1, side = 'right' } = {}) {
      const d = director; const ch = d.character; const p = d.performer;
      const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
      d.side = side; d.applyView();
      ch.stopAction(); p.calm(); d.effects.clear(); d.bubble.hide();
      d.baseScale = scale; d.zoom = 1; d.zoomTarget = 1;
      if (ch.setScale) ch.setScale(scale);
      ch.pointDir = side === 'left' ? 1 : -1;
      ch.gesture = null; ch.reach.l = null; ch.reach.r = null;
      ch.root.visible = true;
      d.stage.setMood('neutral');
      d.start();
      const stand = (mood = 'neutral') => { ch.place(0, (ch.standTurn || 0) * ch.pointDir); ch.setMood(mood); };
      const m = /^angry([1-6])$/.exec(name);
      if (m) { stand(); p.anger(Number(m[1])).catch(() => {}); await wait([0, 1.25, 1.15, 2.2, 0.95, 1.1, 1.05][Number(m[1])]); return name; }
      switch (name) {
        case 'walk': ch.place(side === 'left' ? -0.9 : 0.9, side === 'left' ? Math.PI / 2 : -Math.PI / 2); ch.setMood('neutral'); ch.walkTo(-0.7 * (side === 'left' ? -1 : 1)).catch(() => {}); await wait(0.5 + 0.45 / Math.max(0.4, ch.walkSpeed || 1)); break;
        case 'greet': stand('greet'); ch.act('greet'); await wait(0.85); break;
        case 'ask': stand(); await wait(0.6); break;
        case 'happy': stand(); p.cheer().catch(() => {}); await wait(0.95); break;
        case 'celebrate': stand(); p.cheer({ milestone: 5 }).catch(() => {}); await wait(1.55); break;
        case 'relief': stand(); p.relief().catch(() => {}); await wait(1.2); break;
        case 'sad': stand(); p.sad().catch(() => {}); await wait(1.0); break;
        case 'snooze': stand(); p.snooze().catch(() => {}); await wait(0.4); break;
        case 'rest': stand('rest'); d.stage.setMood('calm'); await wait(1.2); break;
        case 'point': stand('angry6'); ch.act('point'); await wait(0.75); break;
        case 'leave': stand(); ch.turnTo(side === 'left' ? -Math.PI / 2 : Math.PI / 2, 0.3).then(() => ch.walkTo(side === 'left' ? -1.6 : 1.6)).catch(() => {}); await wait(1.0); break;
        default: stand(name); await wait(0.6);
      }
      return name;
    },
    // Development aid: put the character on stage without a visit. It never paints a backdrop, because this
    // window sits on the user's real desktop. To judge a shot on a colour, composite the transparent capture.
    lab({ scale = 1, mood = 'neutral', side = 'right', x = 0, yaw = 0 } = {}) {
      director.side = side;
      director.applyView();
      const ch = director.character;
      if (ch.setScale) ch.setScale(scale);
      ch.place(x, yaw);
      ch.setMood(mood);
      ch.root.visible = true;
      director.stage.setMood(mood.startsWith('angry') ? mood : mood === 'happy' ? 'happy' : 'neutral');
      director.start();
      return true;
    }
  };
  api.ready({ ok: true, character: director.character ? director.character.kind : null });
}

boot().catch((err) => {
  api.log('error', `boot: ${err && err.stack ? err.stack : err}`);
  api.ready({ ok: false });
});

// Hidden test load used by imports and for thumbnails: loads one character exactly the way the overlay
// would, renders a portrait and reports what the model can do. A model that fails here never reaches the overlay.
import { Stage } from '../three/stage.js';
import { loadCharacter } from '../three/loadCharacter.js';
import { portraitView, isLongBody } from '../settings/studio/frame.js';

const api = window.buddy;
const SIZE = 512;

/** Renders the portrait at twice the size and scales it down, which gives clean edges on a transparent picture. */
function snapshot(stage, canvas, character) {
  stage.setSize(SIZE, SIZE, 2);
  stage.setView(portraitView(character, SIZE));
  stage.setFocus(character.root.position.x);
  stage.update(1 / 60);
  stage.render();
  const out = document.createElement('canvas');
  out.width = SIZE; out.height = SIZE;
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, SIZE, SIZE);
  return out.toDataURL('image/png');
}

async function run() {
  const job = await api.getJob();
  if (!job) { api.result({ ok: false, message: 'Nothing to load.' }); return; }
  const canvas = document.getElementById('c');
  const stage = new Stage(canvas);
  try {
    const { character, error } = await loadCharacter(job, { renderer: stage.renderer, noFallback: true });
    if (!character) { api.result({ ok: false, message: error || 'This model could not be loaded.' }); return; }
    stage.scene.add(character.root);
    character.place(0, 0.32);
    if (isLongBody(character)) character.place(0, 0.95);
    character.setMood('happy');
    stage.setSize(SIZE, SIZE, 1);
    const warnings = [];
    let nan = false;
    for (let i = 0; i < 50; i++) {
      character.update(1 / 30);
      stage.setFocus(0);
      stage.update(1 / 30);
    }
    character.root.traverse((o) => { if (!Number.isFinite(o.position.x + o.quaternion.x + o.scale.x)) nan = true; });
    if (nan) { api.result({ ok: false, message: 'This model has broken animation data, so it was not added.' }); return; }
    const thumb = snapshot(stage, canvas, character);
    const summary = character.describe ? character.describe() : { format: 'built-in', humanoid: true, labels: {}, capabilities: { face: true, animation: true, rig: true } };
    if (character.asset && character.asset.blocked && character.asset.blocked.length) warnings.push('This model asked for files from the internet. They were not loaded.');
    if (summary.capabilities && !summary.capabilities.face) warnings.push('No face shapes found: emotions use body motion and effects instead.');
    if (summary.capabilities && !summary.capabilities.rig && !summary.capabilities.animation) warnings.push('No skeleton or animations found: it moves with body language (hops, leans, squash).');
    api.result({ ok: true, summary, thumb, warnings });
    character.dispose();
  } catch (err) {
    api.log('error', `trial: ${err && err.stack ? err.stack : err}`);
    api.result({ ok: false, message: (err && err.friendly) || 'This model could not be loaded. The file may be damaged or use features this app does not support.' });
  } finally {
    try { stage.dispose(); } catch { /* window is about to go */ }
  }
}

run().catch((err) => api.result({ ok: false, message: String((err && err.message) || err).slice(0, 300) }));

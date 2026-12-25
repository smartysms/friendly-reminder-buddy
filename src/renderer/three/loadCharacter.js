// Turns a character descriptor from the main process into a live character.
// Never leaves the stage empty: any failure falls back to Pip and reports a readable reason.
import { Pip } from './pip.js';

/**
 * @param {{ id: string, kind: 'pip'|'model', format?: string, url?: string, name?: string, mapping?: object }} descriptor
 * @returns {Promise<{ character: import('./characterBase.js').CharacterBase, fallback: boolean, error: string|null }>}
 */
export async function loadCharacter(descriptor, opts = {}) {
  if (!descriptor || descriptor.kind === 'pip' || !descriptor.url) {
    return { character: new Pip(), fallback: false, error: null };
  }
  try {
    const mod = await import('./modelCharacter.js');
    const character = await mod.loadModelCharacter(descriptor, opts);
    return { character, fallback: false, error: null };
  } catch (err) {
    console.error('[character] load failed', err);
    const message = friendlyLoadError(err);
    if (opts.noFallback) throw Object.assign(new Error(message), { cause: err });
    return { character: new Pip(), fallback: true, error: message };
  }
}

export function friendlyLoadError(err) {
  const raw = String((err && err.message) || err || '');
  if (err && err.friendly) return err.friendly;
  if (/timeout/i.test(raw)) return 'This model took too long to load.';
  if (/blocked|network|remote|https?:/i.test(raw)) return 'This model tried to load a file from somewhere else, which is not allowed.';
  if (/FBX|version/i.test(raw) && /support|version/i.test(raw)) return 'This FBX file uses a version or feature the loader cannot read. Exporting it as .glb usually works.';
  if (/JSON|Unexpected token|parse/i.test(raw)) return 'This file is damaged or is not really a 3D model.';
  if (/no mesh|empty/i.test(raw)) return 'This file has no visible 3D model in it.';
  return 'This model could not be loaded. It may be damaged or use a feature the loader does not support.';
}

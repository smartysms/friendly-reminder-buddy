// Framing helpers shared by the thumbnail renderer (trial window) and the settings previews.
import * as THREE from 'three';

const _box = new THREE.Box3();

/** World-space box of a character in its current pose (skinned meshes included). */
export function measureCharacter(ch, out = new THREE.Box3()) {
  const fallback = () => {
    const h = Math.max(0.2, ch.height || 1); const w = Math.max(0.2, ch.width || h * 0.8);
    const x = ch.root.position.x;
    return out.set(new THREE.Vector3(x - w / 2, 0, -w / 2), new THREE.Vector3(x + w / 2, h, w / 2));
  };
  if (ch.kind !== 'model') return fallback();
  try {
    ch.root.updateMatrixWorld(true);
    out.makeEmpty();
    ch.root.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      if (o.isSkinnedMesh) { o.computeBoundingBox(); _box.copy(o.boundingBox); } else {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        _box.copy(o.geometry.boundingBox);
      }
      if (_box.isEmpty()) return;
      _box.applyMatrix4(o.matrixWorld);
      if (Number.isFinite(_box.min.x + _box.max.x + _box.min.y + _box.max.y + _box.min.z + _box.max.z)) out.union(_box);
    });
    if (out.isEmpty() || !(out.max.y - out.min.y > 0.05)) return fallback();
    return out;
  } catch { return fallback(); }
}

/**
 * A portrait for cards: small and wide characters are shown whole, tall ones from about the knees up
 * so the face stays readable. Returns the Stage view for a square picture of `size` CSS pixels.
 */
export function portraitView(ch, size) {
  const box = measureCharacter(ch);
  const top = box.max.y;
  const h = Math.max(0.1, top - Math.max(0, box.min.y));
  const w = Math.max(0.1, box.max.x - box.min.x);
  const aspect = h / w;
  const show = aspect > 1.85 ? Math.min(1, Math.max(0.56, (1.85 / aspect) * 1.12)) : 1;      // part of the height that is in the picture
  const pad = size * 0.07;
  const whole = show >= 0.995;
  const visH = h * show;
  const P = Math.min((size - pad * (whole ? 2 : 1)) / visH, (size - pad * 2) / w);
  const cx = (box.min.x + box.max.x) / 2;
  const groundPx = whole ? Math.max(pad, (size - h * P) / 2 - Math.max(0, box.min.y) * P) : size - pad - top * P;
  return { pxPerUnit: P, anchorX: 0.5 - (cx * P) / size, groundPx, cropped: !whole };
}

/** True for long four-legged bodies, which read better turned to the side. */
export function isLongBody(ch) {
  if (ch.kind !== 'model' || (ch.info && ch.info.humanoid)) return false;
  const yaw = ch.root.rotation.y;
  ch.root.rotation.y = 0;
  const box = measureCharacter(ch);
  ch.root.rotation.y = yaw;
  return (box.max.z - box.min.z) > (box.max.x - box.min.x) * 1.35;
}

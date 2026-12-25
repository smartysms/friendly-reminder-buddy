// Where the character's window goes and how big it may be. Pure, so it can be tested without a screen.

export const STAGE = { width: 940, height: 700 };       // the normal stage on a 1920 x 1080 screen
export const COMPACT = { width: 520, height: 330 };     // the game-mode corner view
export const COMPACT_SCALE = 0.55;                      // character scale in the corner view
export const MAX_SCREEN_SHARE = 1 / 3;                  // the stage never covers more of the work area than this
const MAX_COMPACT_SHARE = 1 / 8;                        // the corner view stays small on small screens too

/**
 * Size of the normal stage on a work area: full size on 1920 x 1080, scaled down on smaller screens
 * so that it never covers more than a third of the work area and never pokes outside it.
 * @param {{ width: number, height: number }} workArea
 * @returns {{ width: number, height: number, fit: number }} fit: 1 at full size, smaller when scaled
 */
export function fitStage(workArea) {
  const w = Math.max(1, Number(workArea && workArea.width) || 1);
  const h = Math.max(1, Number(workArea && workArea.height) || 1);
  const fit = Math.min(
    1,
    Math.sqrt((w * h * MAX_SCREEN_SHARE) / (STAGE.width * STAGE.height)),
    w / STAGE.width,
    h / STAGE.height
  );
  return { width: Math.max(1, Math.floor(STAGE.width * fit)), height: Math.max(1, Math.floor(STAGE.height * fit)), fit };
}

/**
 * The corner view inside an area (the whole display over a fullscreen game, else the work area).
 * @param {{ x: number, y: number, width: number, height: number }} area
 * @param {string} corner 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
 */
export function compactRect(area, corner) {
  const c = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(corner) ? corner : 'bottom-right';
  const k = Math.min(1, Math.sqrt((area.width * area.height * MAX_COMPACT_SHARE) / (COMPACT.width * COMPACT.height)),
    area.width / COMPACT.width, area.height / COMPACT.height);
  const width = Math.max(1, Math.floor(COMPACT.width * k));
  const height = Math.max(1, Math.floor(COMPACT.height * k));
  const left = c.endsWith('left');
  const top = c.startsWith('top');
  return {
    x: left ? area.x : area.x + area.width - width,
    y: top ? area.y : area.y + area.height - height,
    width, height, side: left ? 'left' : 'right', corner: c, fit: COMPACT_SCALE * k
  };
}

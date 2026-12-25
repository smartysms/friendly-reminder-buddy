// buddy://app/... is the only origin the renderers can load from.
//   /character/<id>/<file>  -> userData/characters/<id>/   (imported models)
//   /pending/<id>/<file>    -> userData/pending/<id>/      (import being trial-loaded)
//   /builtin/<file>         -> assets/characters/          (bundled models)
//   /thumb/<id>.png         -> userData/thumbs/
//   everything else         -> dist/
// Every other request (http, https, ws, file, ftp...) is cancelled.
import { app, protocol, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

export const ORIGIN = 'buddy://app';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.bmp': 'image/bmp', '.tga': 'application/octet-stream', '.ktx2': 'image/ktx2',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.vrm': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream', '.fbx': 'application/octet-stream'
};

export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self' blob: data:",
  "media-src 'none'", "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'none'"
].join('; ');

export function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: 'buddy',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true }
  }]);
}

/** Joins and refuses anything that would leave `base`. */
function safeJoin(base, rel) {
  const target = path.resolve(base, rel);
  const root = path.resolve(base);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

export function installProtocol({ distDir, builtinDir, storeDir, userDir }) {
  const blocked = [];
  const ses = session.defaultSession;

  protocol.handle('buddy', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== 'app') return new Response('Not found', { status: 404 });
      let rel;
      try { rel = decodeURIComponent(url.pathname); } catch { return new Response('Bad request', { status: 400 }); }
      rel = rel.replace(/^\/+/, '');
      if (rel.includes('\0')) return new Response('Bad request', { status: 400 });

      let file = null;
      const seg = rel.split('/');
      if (seg[0] === 'character' && seg.length >= 3) {
        file = safeJoin(path.join(userDir, 'characters'), seg.slice(1).join('/'));
      } else if (seg[0] === 'pending' && seg.length >= 3) {
        file = safeJoin(path.join(userDir, 'pending'), seg.slice(1).join('/'));
      } else if (seg[0] === 'builtin' && seg.length >= 2) {
        file = safeJoin(builtinDir, seg.slice(1).join('/'));
      } else if (seg[0] === 'store' && seg.length >= 3 && storeDir) {
        file = safeJoin(storeDir, seg.slice(1).join('/'));
      } else if (seg[0] === 'thumb' && seg.length === 2) {
        file = safeJoin(path.join(userDir, 'thumbs'), seg[1]);
      } else {
        file = safeJoin(distDir, rel || 'settings.html');
      }
      if (!file) return new Response('Forbidden', { status: 403 });

      let stat;
      try { stat = await fs.promises.stat(file); } catch { return new Response('Not found', { status: 404 }); }
      if (!stat.isFile()) return new Response('Not found', { status: 404 });

      const ext = path.extname(file).toLowerCase();
      const headers = {
        'content-type': MIME[ext] || 'application/octet-stream',
        'content-length': String(stat.size),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      };
      if (ext === '.html') headers['content-security-policy'] = CSP;
      const body = Readable.toWeb(fs.createReadStream(file));
      return new Response(body, { status: 200, headers });
    } catch (err) {
      console.error('[protocol]', err);
      return new Response('Error', { status: 500 });
    }
  });

  // Network lock: nothing leaves this machine, whatever a model file asks for.
  ses.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url;
    const ok = u.startsWith('buddy://app/') || u.startsWith('blob:buddy://app') || u.startsWith('data:') ||
      u.startsWith('devtools://') || u.startsWith('chrome-extension://');
    if (!ok) {
      blocked.push({ url: u.slice(0, 200), at: Date.now() });
      if (blocked.length > 200) blocked.shift();
      console.warn('[network-lock] blocked', u.slice(0, 120));
    }
    callback({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);

  app.on('web-contents-created', (_e, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, navUrl) => {
      if (!navUrl.startsWith('buddy://app/')) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  return { blocked };
}

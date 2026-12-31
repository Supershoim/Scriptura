// Static server for previewing dist/, plus the editing API used by the app's "Editează" and "Regenerează".
// Usage: node tools/serve.mjs [port]
//
// API (answers only requests from this computer; everything but the first three also needs the author's password, as the
// session given by unlock or password in the header X-Scriptura-Editor):
//   GET  /api/status                 { edit: true, password: is one set?, open: is this session valid? }
//   POST /api/unlock {password}      { session }
//   POST /api/password {password}    sets the password the first time, or changes it (with a session): { session }
//   GET  /api/file?path=data/...     the file's text
//   PUT  /api/file?path=data/...     saves it, rebuilds; if the build fails the old file is put back
//   POST /api/files {files: [{ path, text }]}   the same for several files at once: all are saved, or none
//   GET  /api/summary/engine         is Claude Code there, and which models may write a summary (tools/summary.mjs)
//   POST /api/summary {b, c, model, effort}   starts writing the summary of a study; GET ?b=&c= tells how far it is and
//                                    gives the text (nothing is saved), DELETE ?b=&c= stops it
//   GET  /api/publish                the content saved here and not yet on GitHub (tools/publish.mjs)
//   POST /api/publish {message, token?}   commits and pushes it
//   POST /api/regenerate {id, note}  adds a study ("DAN-5") or book ("DAN") to data/studies/regenerate.json
// The password is kept only as a scrypt hash, in .editor.json (outside git). Forgotten: delete that file and set another.
// Editable: data/studies/<BOOK>/*.md and *.json, data/atlas/{people,places,events,images}.json, data/comments/<BOOK>.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { addToQueue } from './visuals.mjs';
import { engine, startSummary, summaryJob, stopSummary } from './summary.mjs';
import { pending, publish } from './publish.mjs';

const projectRoot = path.resolve(import.meta.dirname, '..');
const root = path.join(projectRoot, 'dist');
const port = +process.argv[2] || 8080;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const EDITABLE = /^data\/(studies\/[1-3A-Z]{3}\/[\w.-]+\.(md|json)|atlas\/(people|places|events|images)\.json|comments\/[1-3A-Z]{3}\.json)$/;

const local = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};
const readBody = req => new Promise((ok, fail) => {
  const chunks = [];
  let size = 0;
  req.on('data', c => { size += c.length; if (size > 5e6) { fail(new Error('too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
  req.on('error', fail);
});
function editablePath(rel) {
  if (!rel || !EDITABLE.test(rel) || rel.includes('..')) return null;
  const file = path.join(projectRoot, rel);
  return file.startsWith(path.join(projectRoot, 'data')) ? file : null;
}
// ---------- The author's password ----------

const LOCK = path.join(projectRoot, '.editor.json'), MIN_PASSWORD = 8;
const readLock = () => { try { return JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch { return null; } };
const hash = (password, salt) => crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32).toString('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// The session follows from the stored hash and a secret: it survives a restart and ends when the password changes.
const sessionOf = lock => crypto.createHmac('sha256', lock.secret).update(lock.hash).digest('hex');
const isOpen = (req, lock) => !!lock && same(String(req.headers['x-scriptura-editor'] || ''), sessionOf(lock));

async function password(req, res, url, lock) {
  let given;
  try { given = JSON.parse(await readBody(req)).password; } catch { return send(res, 400, { error: 'JSON invalid' }); }
  if (typeof given !== 'string') return send(res, 400, { error: 'Lipsește parola.' });
  if (url.pathname === '/api/unlock') {
    if (!lock) return send(res, 409, { error: 'Nu este setată nicio parolă.' });
    if (same(hash(given, lock.salt), lock.hash)) return send(res, 200, { session: sessionOf(lock) });
    await new Promise(ok => setTimeout(ok, 700));   // slows down guessing
    return send(res, 403, { error: 'Parola nu este corectă.' });
  }
  if (lock && !isOpen(req, lock)) return send(res, 403, { error: 'Parola se schimbă numai după deblocare.' });
  if (given.length < MIN_PASSWORD) return send(res, 400, { error: `Parola are cel puțin ${MIN_PASSWORD} caractere.` });
  const salt = crypto.randomBytes(16).toString('hex'), next = { salt, hash: hash(given, salt), secret: crypto.randomBytes(32).toString('hex') };
  fs.writeFileSync(LOCK, JSON.stringify(next) + '\n', { mode: 0o600 });
  return send(res, 200, { session: sessionOf(next) });
}

// Saves the files, rebuilds, and puts everything back if the build finds a problem.
function saveAll(files, res) {
  const paths = files.map(f => editablePath(f.path));
  if (!files.length || paths.includes(null)) return send(res, 400, { error: 'Fișierul nu poate fi editat: ' + (files.find((f, i) => !paths[i])?.path ?? '') });
  for (const f of files) if (f.path.endsWith('.json')) { try { JSON.parse(f.text); } catch (e) { return send(res, 200, { ok: false, error: 'JSON invalid: ' + e.message }); } }
  const before = paths.map(p => fs.existsSync(p) ? fs.readFileSync(p) : null);
  paths.forEach((p, i) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, files[i].text); });
  const out = build();
  if (out.status !== 0) {
    paths.forEach((p, i) => { if (before[i] === null) fs.unlinkSync(p); else fs.writeFileSync(p, before[i]); });
    build();
    return send(res, 200, { ok: false, problems: (out.stderr || out.stdout).trim() });
  }
  return send(res, 200, { ok: true, stale: /s-a schimbat după ce a fost făcută vizualizarea/.test(out.stderr) && files.some(f => f.path.endsWith('.md')), output: out.stdout.trim() });
}

const build = () => spawnSync(process.execPath, [path.join(projectRoot, 'tools/build.mjs')], { cwd: projectRoot, encoding: 'utf8' });

async function api(req, res, url) {
  if (!local(req)) return send(res, 403, { error: 'Editarea este permisă doar de pe acest calculator.' });
  const lock = readLock();
  if (url.pathname === '/api/status') return send(res, 200, { edit: true, password: !!lock, open: isOpen(req, lock) });
  if (req.method === 'POST' && (url.pathname === '/api/unlock' || url.pathname === '/api/password')) return password(req, res, url, lock);
  if (!isOpen(req, lock)) return send(res, 401, { error: 'Editarea cere parola.' });
  if (url.pathname === '/api/files' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'JSON invalid' }); }
    if (!Array.isArray(body.files) || body.files.some(f => typeof f?.path !== 'string' || typeof f?.text !== 'string')) return send(res, 400, { error: 'files invalid' });
    return saveAll(body.files, res);
  }
  if (url.pathname === '/api/file') {
    const rel = url.searchParams.get('path'), file = editablePath(rel);
    if (!file) return send(res, 400, { error: 'Fișierul nu poate fi editat: ' + rel });
    if (req.method === 'GET') return fs.existsSync(file) ? send(res, 200, fs.readFileSync(file, 'utf8'), 'text/plain; charset=utf-8') : send(res, 404, { error: 'Nu există: ' + rel });
    if (req.method === 'PUT') return saveAll([{ path: rel, text: await readBody(req) }], res);
  }
  if (url.pathname === '/api/summary/engine' && req.method === 'GET') return send(res, 200, engine());
  if (url.pathname === '/api/summary') {
    let ask = Object.fromEntries(url.searchParams);
    if (req.method === 'POST') { try { ask = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'JSON invalid' }); } }
    const { b, c, model, effort } = ask ?? {};
    if (!/^[1-3A-Z]{3}$/.test(b || '') || !/^\d{1,3}$/.test(c ?? '')) return send(res, 400, { error: 'Studiu invalid' });
    if (req.method === 'GET') return send(res, 200, summaryJob(`${b}:${+c}`));
    if (req.method === 'DELETE') return send(res, 200, stopSummary(`${b}:${+c}`));
    if (req.method === 'POST') { try { return send(res, 200, startSummary(b, +c, model, effort)); } catch (e) { return send(res, 400, { error: e.message }); } }
  }
  if (url.pathname === '/api/publish' && req.method === 'GET') return send(res, 200, await pending(EDITABLE));
  if (url.pathname === '/api/publish' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'JSON invalid' }); }
    if (typeof body?.message !== 'string' || !['string', 'undefined'].includes(typeof body.token)) return send(res, 400, { error: 'Cerere invalidă' });
    try { return send(res, 200, await publish(EDITABLE, body.message, body.token)); } catch (e) { return send(res, 200, { ok: false, error: e.message, ...e.more }); }
  }
  if (url.pathname === '/api/regenerate' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'JSON invalid' }); }
    if (!/^[1-3A-Z]{3}(-\d+)?$/.test(body.id || '')) return send(res, 400, { error: 'id invalid' });
    return send(res, 200, { ok: true, queue: addToQueue(body.id, body.note || '') });
  }
  return send(res, 404, { error: 'Necunoscut' });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    try { return await api(req, res, url); } catch (e) { return send(res, 500, { error: e.message }); }
  }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end('Bad request'); return; }
  const file = path.join(root, rel.endsWith('/') ? rel + 'index.html' : rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).on('clientError', (e, socket) => socket.destroy()).listen(port, () => console.log(`Serving dist/ on http://localhost:${port} (editing enabled for this computer)`));

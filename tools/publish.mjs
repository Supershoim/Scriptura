// "Commit și push" from the app on the author's computer: sends the content (studies, comments, atlas) to GitHub, which
// publishes the site. Used by serve.mjs. Changes to anything else (code, tools) are only counted, never sent.
//
// The order: fetch; take what was saved on GitHub from the site (comments); build; commit; merge if both sides have
// commits; push. A step that fails stops there, and nothing is forced: a merge with conflicts is undone.
// Git signs in as on this computer. A server started in the background may not reach that sign-in: the answer is then
// { auth: true }, and the page asks again with the GitHub token of the author's lock, used for that request only.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const projectRoot = path.resolve(import.meta.dirname, '..');
const BRANCH = 'main';
const readJson = rel => { try { return JSON.parse(fs.readFileSync(path.join(projectRoot, rel), 'utf8')); } catch { return null; } };

class Problem extends Error { constructor(message, more = {}) { super(message); this.more = more; } }

const run = (cmd, args, { env, timeout = 60000, input } = {}) => new Promise((ok, fail) => {
  const child = execFile(cmd, args, { cwd: projectRoot, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 16e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C', ...env } },
    (e, out, err) => e ? fail(Object.assign(new Error((err || out || e.message).trim()), { late: e.killed })) : ok(out));
  if (input !== undefined) child.stdin.end(input);
});
const git = (args, options) => run('git', args, options);

// ---------- What would be sent ----------

const ATLAS = { people: 'personaje', places: 'locuri', events: 'evenimente', images: 'imagini' };
function nameOf(rel, books) {
  const [, kind, b, file] = rel.match(/^data\/(\w+)\/([\w-]+)(?:\.json)?(?:\/(.+))?$/) ?? [], book = books.get(b) || b;
  if (kind === 'atlas') return `Atlas: ${ATLAS[b] || b}`;
  if (kind === 'comments') return `${book}: comentarii`;
  if (file === 'studies.json') return `${book}: lista studiilor`;
  if (file === 'book.visual.json') return `${book}: vizualizarea cărții`;
  const s = (readJson(`data/studies/${b}/studies.json`) ?? []).find(x => x.sumar === file || x.visual === file || x.parts?.some(p => p.file === file));
  const what = s?.sumar === file ? 'sumarul' : s?.visual === file || /\.visual\.json$/.test(file) ? 'vizualizarea' : 'studiul';
  return s ? `${book}${s.chapter ? ' ' + s.chapter : ''}: ${what}` : `${book}: ${file}`;
}

// The commit message proposed in the dialog, from the names of the changed files ("1 Corinteni 2: sumarul").
function messageFor(names) {
  return names.length > 3 ? `${names.slice(0, 2).join('; ')} și încă ${names.length - 2}` : names.join('; ');
}

const aheadBehind = async () => (await git(['rev-list', '--left-right', '--count', `HEAD...origin/${BRANCH}`])).trim().split(/\s+/).map(Number);

export async function pending(editable) {
  const [branch, status, log] = await Promise.all([git(['branch', '--show-current']), git(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']),
    git(['log', '--format=%h%x09%s', `origin/${BRANCH}..HEAD`])]);
  const books = new Map(readJson('data/books.json').map(b => [b.id, b.name]));
  const all = status.split('\0').filter(Boolean).map(line => ({ state: /[?A]/.test(line.slice(0, 2)) ? 'nou' : line.slice(0, 2).includes('D') ? 'șters' : 'modificat', path: line.slice(3) }));
  const files = all.filter(f => editable.test(f.path)).map(f => ({ ...f, name: nameOf(f.path, books) }));
  // The list of studies changes together with a study: it is named only when it changed alone.
  const names = [...new Set(files.map(f => f.name))], main = names.filter(n => !n.endsWith(': lista studiilor'));
  return { branch: branch.trim(), files, others: all.length - files.length, message: files.length ? messageFor(main.length ? main : names) : '',
    commits: log.split('\n').filter(Boolean).map(l => { const [hash, subject] = l.split('\t'); return { hash, subject }; }) };
}

// ---------- Sending ----------

const AUTH = /could not read (Username|Password)|Authentication failed|terminal prompts disabled|Invalid username or token|Permission to .* denied|returned error: 40[13]|logon session|Cannot prompt|user interactivity/i;

// The token travels in the environment (not on a command line, not in a file), and only to github.com.
export const signIn = token => token ? { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '',
  GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_1: 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64') } : {};

async function online(args, token) {
  try { return await git(args, { env: signIn(token) }); } catch (e) {
    if (AUTH.test(e.message)) throw new Problem(token ? 'GitHub nu acceptă tokenul: verifică să nu fie expirat și să aibă Contents: Read and write.' : 'Git nu e conectat la GitHub pe serverul local.', { auth: true });
    if (/\[rejected\]|non-fast-forward|fetch first/.test(e.message)) throw new Problem('Între timp a apărut ceva nou pe GitHub. Încearcă din nou.');
    throw new Problem(e.late || /Could not resolve|unable to access|timed out/i.test(e.message) ? 'GitHub nu răspunde; verifică conexiunea.' : 'Git: ' + e.message.slice(-400));
  }
}

const build = () => run(process.execPath, [path.join(projectRoot, 'tools/build.mjs')], { timeout: 180000 })
  .catch(e => { throw new Problem('Build-ul a găsit probleme, așa că nu s-a trimis nimic.', { details: e.message.slice(-1500) }); });

let busy = false;
export async function publish(editable, message, token) {
  if (busy) throw new Problem('O trimitere este deja în curs.');
  busy = true;
  try {
    const { branch, files } = await pending(editable);
    if (branch !== BRANCH) throw new Problem(`Proiectul este pe ramura „${branch || 'fără nume'}”, nu pe ${BRANCH}. Nu s-a trimis nimic.`);
    if (files.length && !message.trim()) throw new Problem('Scrie un mesaj pentru commit.');
    await online(['fetch', 'origin', BRANCH], token);
    // What was saved from the site; refused, and left for the merge, when the same files are changed here too.
    let [waiting, behind] = await aheadBehind();
    if (behind) await git(['merge', '--ff-only', `origin/${BRANCH}`]).catch(() => {});
    if (files.length || waiting || behind) await build();
    if (files.length) {
      const paths = files.map(f => f.path);
      await git(['add', '--', ...paths]);
      await git(['commit', '-F', '-', '--', ...paths], { input: message.trim() + '\n' });
    }
    const received = behind;
    [, behind] = await aheadBehind();
    if (behind) {
      try { await git(['merge', '--no-edit', `origin/${BRANCH}`]); } catch (e) {
        await git(['merge', '--abort']).catch(() => {});
        // Git refuses before it starts when changed files that are not content (code) are in its way.
        if (/would be overwritten/.test(e.message)) throw new Problem('Pe GitHub sunt commituri noi, iar pe calculator sunt fișiere de cod modificate care împiedică unirea. Commitul a rămas pe calculator; se poate trimite după ce sunt salvate în git și acelea.', { details: e.message.slice(-800) });
        throw new Problem('Aceleași fișiere s-au schimbat și pe site, și aici, iar Git nu le poate uni singur. Commitul a rămas pe calculator, dar nu s-a trimis; cere-i lui Claude Code să le unească.', { details: e.message.slice(-800) });
      }
      await build();
    }
    const [ahead] = await aheadBehind();
    if (ahead) await online(['push', 'origin', BRANCH], token);
    const repo = (await git(['remote', 'get-url', 'origin'])).trim().match(/github\.com[/:](.+?)(?:\.git)?$/)?.[1] ?? null;
    return { ok: true, sent: ahead, received, commit: (await git(['rev-parse', '--short', 'HEAD'])).trim(), repo };
  } finally { busy = false; }
}

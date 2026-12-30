// The user's comments on verses: data/comments/<BOOK>.json, written by the app (through tools/serve.mjs on
// this computer, or through the GitHub API from any device; see app/js/comments.js).
//
//   { "3:16": [ { "date": "2026-10-25", "text": "…", "format": "md", "refs": ["ISA 29:14", "1CO 3:19-20"], "t": "nkjv" } ] }
// Keys are canonical verses (the rows of the reader). "format" (optional): "md" for a text with formatting, in Markdown as in the
// studies; without it the text is plain, line breaks are kept. For "md" the build adds "html", so that readers need no Markdown library.
// "refs" (optional): the verses under "Alte referințe", canonical; the app adds those named in the text by itself.
// "t" (optional): the translation the comment applies to; without it, it applies to all of them.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { marked } = createRequire(import.meta.url)('./vendor/marked.min.js');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_COMMENT = 12000;   // MAX in app/js/comments.js

// Returns { comments: { BOOK: { "c:v": [...] } }, problems }. exists(b, c, v): the verse has text somewhere;
// translationIds: the ids a comment's "t" may name.
export function loadComments(dir, books, exists, translationIds = []) {
  const comments = {}, problems = [];
  if (!fs.existsSync(dir)) return { comments, problems };
  const ids = new Set(books.map(b => b.id));
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const b = file.slice(0, -5), at = `comments/${file}`;
    if (!ids.has(b)) { problems.push(`${at}: file name must be a book code from data/books.json`); continue; }
    let verses;
    try { verses = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (e) { problems.push(`${at}: ${e.message}`); continue; }
    if (!verses || typeof verses !== 'object' || Array.isArray(verses)) { problems.push(`${at}: must be an object { "c:v": [...] }`); continue; }
    for (const [k, list] of Object.entries(verses)) {
      const m = /^(\d+):(\d+)$/.exec(k);
      if (!m || !exists(b, +m[1], +m[2])) { problems.push(`${at}: "${k}" is not a verse of ${b}`); continue; }
      if (!Array.isArray(list) || !list.length) { problems.push(`${at} ${k}: must be a non-empty list`); continue; }
      list.forEach((c, i) => {
        if (!DATE.test(c?.date || '')) problems.push(`${at} ${k} #${i + 1}: "date" must look like 2026-10-25`);
        if (typeof c?.text !== 'string' || !c.text.trim() || c.text.length > MAX_COMMENT) problems.push(`${at} ${k} #${i + 1}: "text" must be 1–${MAX_COMMENT} characters`);
        if (c && 'format' in c && c.format !== 'md') problems.push(`${at} ${k} #${i + 1}: "format" can only be "md"`);
        for (const r of c?.refs || []) {
          const v = /^([1-3A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/.exec(r);
          if (!v || !exists(v[1], +v[2], +v[3]) || (v[4] && (+v[4] <= +v[3] || !exists(v[1], +v[2], +v[4])))) problems.push(`${at} ${k} #${i + 1}: "refs" has "${r}", which is not a verse ("ISA 29:14", "1CO 3:19-20")`);
        }
        if (c?.format === 'md' && typeof c.text === 'string') c.html = marked.parse(c.text);
        if (c && 't' in c && !translationIds.includes(c.t)) problems.push(`${at} ${k} #${i + 1}: "t" must be a translation id (${translationIds.join(', ')})`);
      });
    }
    if (Object.keys(verses).length) comments[b] = verses;
  }
  return { comments, problems };
}

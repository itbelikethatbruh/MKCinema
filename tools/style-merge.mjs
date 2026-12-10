// style-merge.mjs <deploy dir> [--dry] : release step, after lazy-split.mjs, before csp-hash.mjs.
// The page has ~280 separate inline <style> blocks. The browser keeps one rule set per sheet and walks every one of them for
// every element on every style recalculation. Merging them (same rules, same order) makes a full recalculation ~40% cheaper
// on the TV Home (measured 18-20 -> 11-12 ms at 1x). Only "static" sheets merge: a sheet whose id appears anywhere else in
// the page or lz/ code (filled by lz/, toggled, read) stays where it is, and so does anything that could change the cascade
// (@import/@charset/@namespace/@layer, unbalanced text, other attributes). Merging happens only between siblings with
// no stylesheet link or kept sheet in between, so the relative order of every rule against every other sheet is unchanged.
// The merged text goes where the run's FIRST sheet was. Rollback: build without this step.
import fs from 'fs'; import path from 'path';
const dir = process.argv[2], dry = process.argv.includes('--dry');
const file = path.join(dir, 'index.html'); const html = fs.readFileSync(file, 'utf8');
const lzRaw = fs.existsSync(path.join(dir, 'lz')) ? fs.readdirSync(path.join(dir, 'lz')).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(dir, 'lz', f), 'utf8')).join('\n') : '';
// code that could name a sheet: every inline script body + every lz/ file
const code = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n') + '\n' + lzRaw;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = id => new RegExp('(["\'`#]|\\bid=)' + esc(id) + '(?![\\w-])').test(code);
// tokenize just enough: tags, with raw-text skipping for script/style/textarea/title and comments
const toks = []; // {type:'style'|'break'|'open'|'close', s, e, ...}
let i = 0; const L = html.length;
while (i < L) {
  const lt = html.indexOf('<', i); if (lt < 0) break;
  if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); i = e < 0 ? L : e + 3; continue; }
  const m = /^<(\/?)([a-zA-Z][\w-]*)([^>]*)>/.exec(html.slice(lt, lt + 4000));
  if (!m) { i = lt + 1; continue; }
  const close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3], tagEnd = lt + m[0].length;
  if (!close && /^(script|style|textarea|title|template|xmp|noscript)$/.test(tag)) {
    const ce = html.toLowerCase().indexOf('</' + tag, tagEnd); const end = html.indexOf('>', ce) + 1;
    if (tag === 'style') toks.push({ type: 'style', s: lt, e: end, attrs, css: html.slice(tagEnd, ce) });
    else toks.push({ type: 'opaque', tag, s: lt, e: end });
    i = end; continue;
  }
  if (!close && tag === 'link' && /rel=["']?stylesheet/i.test(attrs)) toks.push({ type: 'break', s: lt, e: tagEnd });
  else if (!/^(br|img|input|meta|link|hr|source|wbr|area|base|col|embed|param|track)$/.test(tag)) toks.push({ type: close ? 'close' : 'open', tag, s: lt, e: tagEnd });
  i = tagEnd;
}
function balanced(css) {
  let d = 0;
  for (let k = 0; k < css.length; k++) {
    const c = css[k];
    if (c === '/' && css[k + 1] === '*') { const e = css.indexOf('*/', k + 2); if (e < 0) return false; k = e + 1; continue; }
    if (c === '"' || c === "'") { let j = k + 1; for (; j < css.length && css[j] !== c; j++) { if (css[j] === '\\') j++; if (css[j] === '\n') return false; } if (j >= css.length) return false; k = j; continue; }
    if (c === '\\') { k++; continue; }
    if (c === '{') d++; else if (c === '}') { d--; if (d < 0) return false; }
  }
  return d === 0;
}
const why = {};
function staticSheet(t) {
  const a = t.attrs.trim(); let id = null, media = null;
  const rest = a.replace(/\bid=("([^"]*)"|'([^']*)'|([^\s"'>]+))/, (_, __, x, y, z) => { id = x || y || z; return ''; })
    .replace(/\bmedia=("([^"]*)"|'([^']*)'|([^\s"'>]+))/, (_, __, x, y, z) => { media = x || y || z; return ''; }).trim();
  const no = r => { why[r] = (why[r] || 0) + 1; return null; };
  if (rest) return no('other attribute');
  if (!t.css.trim()) return no('empty (filled later)');
  if (id && named(id)) return no('id used by code');
  if (/@(import|charset|namespace|layer)\b/i.test(t.css)) return no('@import/@charset/@namespace/@layer');
  if (!balanced(t.css)) return no('unbalanced');
  return { media };
}
// group runs of static sheets that are siblings (same depth, same parent) with no kept sheet / link between
const runs = []; let cur = null, depth = 0, parentKey = 0, pc = 0; const stack = [];
for (const t of toks) {
  if (t.type === 'open') { stack.push(++pc); cur = null; continue; }
  if (t.type === 'close') { stack.pop(); cur = null; continue; }
  if (t.type === 'opaque') continue; // scripts etc. between sheets do not break a run
  if (t.type === 'break') { cur = null; continue; }
  const st = staticSheet(t); const par = stack[stack.length - 1] || 0;
  if (!st) { cur = null; continue; }
  if (cur && cur.par === par) cur.items.push({ t, media: st.media });
  else { cur = { par, items: [{ t, media: st.media }] }; runs.push(cur); }
}
const styles = toks.filter(t => t.type === 'style').length;
const merging = runs.filter(r => r.items.length > 1);
const after = styles - merging.reduce((a, r) => a + r.items.length - 1, 0);
console.log(`style-merge: ${styles} <style> blocks -> ${after} (${merging.length} runs merged); kept as they are:`, why);
const plan = process.argv.find(a => a.startsWith('--plan='));
if (plan) fs.writeFileSync(plan.slice(7), JSON.stringify(merging.map(r => r.items.map(({ t, media }) => ({ css: t.css, media })))));
if (dry) process.exit(0);
// rebuild
const edits = []; // [start,end,replacement]
for (const r of merging) {
  const text = r.items.map(({ t, media }) => media && media !== 'all' ? `@media ${media}{${t.css}}` : t.css).join('\n');
  edits.push([r.items[0].t.s, r.items[0].t.e, `<style>${text}</style>`]);
  for (const { t } of r.items.slice(1)) edits.push([t.s, t.e, '']);
}
edits.sort((a, b) => b[0] - a[0]); let out = html;
for (const [s, e, rep] of edits) out = out.slice(0, s) + rep + out.slice(e);
fs.writeFileSync(file, out);

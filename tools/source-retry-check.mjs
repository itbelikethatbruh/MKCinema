// node tools/source-retry-check.mjs — local synthetic sources, no credentials or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({
  engine: { addons: [] }, IS_TV: false, PLATFORM: 'android', navigator: { userAgent: '' }, window: {},
  performance, setTimeout: () => 0, clearTimeout, video: { addEventListener() {}, pause() {} },
  Failover: { tried: new Set(), candidates: () => [], next() {} }, CFG: {}, P: {}, S: {},
  closePlayer() {}, playStream() {}, toast() {}, Loader: { show() {}, hide() {} },
  $: () => ({ hidden: false }), MKLog: { add() {} }
});
for (const name of ['mkc-preflight-checked-sources-while', 'mkc-sourcing-sourcing-working-copy']) {
  vm.runInContext(fs.readFileSync(new URL('../src/app/js/' + name + '.js', import.meta.url), 'utf8'), ctx);
}
const pf = vm.runInContext('Preflight', ctx), sx = ctx.MkSourcing = ctx.window.MkSourcing;
const a = { url: 'https://example.invalid/a.m3u8' }, b = { url: 'https://example.invalid/b.m3u8' };
pf.mark(a, 'bad');
pf.res.get(a).at -= 610000;
assert.equal(pf.bad(a), false);
pf.mark(a, 'bad');
a.url += '?renewed=1';
assert.equal(pf.bad(a), false);
let finish;
pf.hls = () => new Promise(resolve => { finish = resolve; });
const pending = sx.probe(a);
pf.resetChecks([a]);
finish(['bad', 'superseded']);
await pending;
assert.equal(pf.bad(a), false);
assert.equal(sx.res.has(a), false);
pf.probe = async s => s === a ? 'unknown' : 'ok';
assert.equal(await pf.pick([a, b], () => true), b);
pf.probe = async () => 'bad';
const list = Array.from({ length: pf.K + 2 }, () => ({}));
assert.equal(await pf.pick(list, () => true), list.at(-1));
ctx.P.ctx = { streams: [a, b] };
ctx.P.stream = a;
ctx.Failover.candidates = () => [b];
let choose;
pf.pick = () => new Promise(resolve => { choose = resolve; });
let starts = 0;
ctx.playStream = () => { starts++; };
ctx.Failover.next(a, 'network error', 0);
ctx.P.stream = b;
choose(b);
await new Promise(resolve => setImmediate(resolve));
assert.equal(starts, 0);
console.log('Source retry and switch checks passed');


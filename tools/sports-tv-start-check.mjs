// Run with node tools/sports-tv-start-check.mjs. No network or external dependencies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = name => fs.readFileSync(new URL('../src/app/js/' + name + '.js', import.meta.url), 'utf8');
const title = 'Cincinnati Bengals vs Kansas City Chiefs';
const game = { id: '18', lg: 'football/nfl', home: { name: 'Cincinnati Bengals', short: 'Bengals' }, away: { name: 'Kansas City Chiefs', short: 'Chiefs' } };
const ctx = vm.createContext({
  window: {}, document: { addEventListener() {} }, remember: m => m,
  engine: {
    catalogs: () => [{ type: 'tv', id: 'NFL', name: 'NFL', required: [], addon: { manifest: { name: 'Test' } } }],
    fetchCatalog: async () => [{ id: '1', genre: 'Football', name: 'Other' }, { id: '2', genre: 'NFL', name: title }]
  }
});
vm.runInContext(source('mkc-sports-sports-hub-live').split('SportsHub.init();')[0], ctx);
vm.runInContext(source('mk-296-sports-sports-match-centre'), ctx);
const sl = ctx.window.SportsLive;
await vm.runInContext('SportsHub.refresh(true)', ctx);
assert.equal(sl.watch(game)[0].it.meta.id, '2');
ctx.Channels = {
  lists: () => [{ id: 1 }], data: new Map(),
  all: () => [{ list: 1, name: title, url: 'ok' }, { list: 2, name: title, url: 'hidden' },
    { list: 1, name: 'Bengals vs Jaguars', url: 'wrong' }]
};
assert.deepEqual(Array.from(sl.watch(game), x => x.ch.url || x.it.meta.id), ['2', 'ok']);
assert.equal(sl.matchTeams({ home: { name: 'New York Jets' }, away: { name: 'New York Giants' } })('New York Jets vs Bengals'), false);
const calls = [];
Object.assign(ctx, { IS_TV: true, MKAndroid: { version: () => '1.19.8' }, Updater: { newer: () => true },
  CFG: {}, P: { ctx: { meta: { type: 'movie' } } }, Failover: { arm() {} }, styleCues() {},
  setTimeout, clearTimeout, performance });
ctx.document.documentElement = { classList: { add() {} } };
vm.runInContext(source('mkc-270nv-native-player-windows').split('MkNative.init();')[0], ctx);
const n = ctx.window.MkNative;
let generation = 0;
Object.assign(n, { under: [], bridge: () => ({ droid: true }), attach() { this.active = true; },
  cmd: async op => { calls.push(op); return op === 'open' ? JSON.stringify({ gen: ++generation }) : ''; },
  subClear() {}, alang() {}, picture() {}, sound() {}, vol() {}, fire() {} });
const start = async () => { n.open({ url: 'https://example.invalid/movie' }, 0); await Promise.resolve(); await Promise.resolve(); };
await start();
assert.ok(calls.indexOf('pause') > calls.indexOf('open'));
n.ev({ gen: 999, w: 1920, pic: 20 });
n.ev({ gen: 1, paused: false, pic: 4000 });
assert.equal(calls.includes('play'), false);
n.ev({ gen: 1, w: 1920 });
n.ev({ gen: 1, pic: 4300 });
assert.equal(calls.filter(c => c === 'play').length, 1);
await start();
n.clearStart();
n.ev({ gen: 2, w: 1920, pic: 150 });
assert.equal(calls.filter(c => c === 'play').length, 1);
// Simulate a late error from the old source and an early picture from the new source.
n.gen = 0;
const opened = start();
n.ev({ gen: 2, end: 'error', err: 'previous stream' });
n.ev({ gen: 3, w: 1920, pic: 50 });
await opened;
assert.equal(n.err, null);
assert.equal(calls.filter(c => c === 'play').length, 2);
// Prioritize both home and away favorites within a league, preserving feed order.
const preferred = [{lg:'football/nfl', id:'1'}];
ctx.SportsPlus = { follows: () => preferred };
const fixtures = [
  {lg:'basketball/nba', home:{id:'1'}}, {lg:'football/nfl', away:{id:'1'}},
  {lg:'football/nfl', home:{id:'2'}}, {lg:'football/nfl', home:{id:'1'}}
];
sl.days[0] = { games:fixtures };
sl.st.day = 0;
assert.deepEqual(Array.from(sl.games()), [fixtures[1],fixtures[3],fixtures[0],fixtures[2]]);
ctx.IS_TV = false;
ctx.innerWidth = 390;
ctx.SportsPlus.isF = (id, lg) => preferred.some(t => t.id === id && t.lg === lg);
sl.st.tab = 'facts';
const facts = { ...game, date:0, home:{...game.home,id:'1'}, away:{...game.away,id:'2'} };
assert.equal((sl.body(facts, {}).match(/Following/g) || []).length, 1);
assert.doesNotMatch(sl.body({...facts,lg:'basketball/nba'}, {}), /Following/);
preferred.length = 0;
assert.deepEqual(Array.from(sl.games()), fixtures);

console.log('Sports matching and TV startup checks passed');

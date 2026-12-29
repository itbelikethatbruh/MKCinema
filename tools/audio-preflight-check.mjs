// Exercise the real automatic-selection wrapper and in-player gate on synthetic media.
// The virtual clock advances at the chosen media rate; no source URLs are fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const names = ['mkc-preflight-checked-sources-while', 'mkc-sourcing-sourcing-working-copy'];
const blocks = names.map(name => fs.readFileSync(new URL('../src/app/js/' + name + '.js', import.meta.url), 'utf8'));

async function run({ quarter = true, audioAt = Infinity, stalled = false, seeking = false, manual = false, resume = 0, goodBackup = true } = {}) {
  const timers = new Map(), events = new Map(), attempts = [];
  let now = 0, id = 0, settled = false;
  const schedule = (fn, delay, repeat = false) => {
    const key = ++id;
    timers.set(key, { fn, at: now + delay, delay, repeat });
    return key;
  };
  const clear = key => timers.delete(key);
  const video = {
    muted: false, paused: true, playbackRate: 1, currentTime: resume, duration: 600, videoWidth: 640, videoHeight: 360,
    readyState: 4, seeking, webkitVideoDecodedByteCount: 1024, webkitAudioDecodedByteCount: 0,
    addEventListener(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); },
    removeEventListener(name, fn) { events.get(name)?.delete(fn); },
    pause() { this.paused = true; },
    play() { this.paused = false; return Promise.resolve(); },
  };
  const a = { url: 'https://example.invalid/synthetic-a.mp4' }, b = { url: 'https://example.invalid/synthetic-b.mp4' };
  const title = { meta: { id: 'synthetic-title', name: 'Synthetic' }, streams: [a, b] };
  const player = { hidden: false };
  const pfConfig = { quarter };
  const context = vm.createContext({
    engine: { addons: [] }, IS_TV: false, PLATFORM: 'android', navigator: { userAgent: '' },
    window: { __mkPF: pfConfig }, __mkPF: pfConfig,
    performance: { now: () => now }, video, localStorage: { getItem: () => null },
    setTimeout: (fn, delay) => schedule(fn, delay), clearTimeout: clear,
    setInterval: (fn, delay) => schedule(fn, delay, true), clearInterval: clear,
    Failover: { tried: new Set(), candidates: () => [b], next() {}, arm() {} },
    CFG: { failover: true, speed: 1 }, P: {}, S: { progress: {} },
    Telemetry: { parse: () => ({ kind: 'direct' }) }, extPlayer: () => false,
    pickBest: () => manual ? b : a, pNow: () => video.currentTime,
    closePlayer() {}, toast() {}, Loader: { show() {}, hide() {} },
    $: name => name === '#player' ? player : null, MKLog: { add() {} },
    playStream(c, s) { attempts.push(s); context.P.ctx = c; context.P.stream = s; video.currentTime = resume; },
  });
  for (const block of blocks) vm.runInContext(block, context);
  const sx = context.MkSourcing = context.window.MkSourcing;
  const pf = vm.runInContext('Preflight', context);
  sx.res.set(b, { st: goodBackup ? 'ok' : 'bad', at: Date.now(), url: b.url });
  pf.mark(b, goodBackup ? 'ok' : 'bad');
  const result = context.playStream(title, a, { startAt: resume }).then(() => { settled = true; });
  // Let the first start hand off to the actual gate before advancing virtual time.
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  await flush();
  while (!settled && now < 10000) {
    const next = Math.min(...Array.from(timers.values(), timer => timer.at));
    assert.ok(Number.isFinite(next), 'pending selection must have a timer');
    if (!video.paused && !stalled) video.currentTime += (next - now) / 1000 * video.playbackRate;
    now = next;
    if (now >= audioAt) video.webkitAudioDecodedByteCount = 1024;
    for (const [key, timer] of [...timers]) {
      if (!timers.has(key) || timer.at > now) continue;
      if (timer.repeat) timer.at += timer.delay; else timers.delete(key);
      timer.fn();
    }
    await flush();
  }
  assert.ok(settled, 'automatic choice must settle within the bounded check');
  await result;
  return { attempts: attempts.map(s => s === a ? 'a' : 'b'), status: sx.read(a)?.st, confirmed: pf.good(a), elapsed: now,
    rate: video.playbackRate, muted: video.muted, hold: context.Loader.hold, pendingPolls: [...timers.values()].filter(t => t.repeat).length };
}

let r = await run();
assert.deepEqual(r.attempts, ['a', 'b'], 'quarter-speed zero-audio copy must switch to confirmed backup');
assert.equal(r.status, 'bad'); assert.equal(r.confirmed, false);
assert.ok(r.elapsed > 3000 && r.elapsed <= 6000);
assert.equal(r.rate, 1); assert.equal(r.muted, false); assert.equal(r.hold, false); assert.equal(r.pendingPolls, 0);
console.log('PASS quarter-speed unsupported audio switches to known-good backup');

r = await run({ audioAt: 4200 });
assert.deepEqual(r.attempts, ['a'], 'late but valid audio must keep original copy');
assert.equal(r.status, 'ok'); assert.equal(r.confirmed, true);
assert.equal(r.rate, 1); assert.equal(r.hold, false); assert.equal(r.pendingPolls, 0);
console.log('PASS quarter-speed late audio stays on selected copy');

r = await run({ quarter: false, resume: 120 });
assert.deepEqual(r.attempts, ['a', 'b']); assert.equal(r.status, 'bad');
assert.ok(r.elapsed <= 3000, 'normal-speed silence must not wait for quarter-speed deadline');
console.log('PASS normal-speed unsupported audio at resume point');

for (const scenario of [{ stalled: true }, { seeking: true }]) {
  r = await run(scenario);
  assert.deepEqual(r.attempts, ['a', 'b']); assert.equal(r.status, 'unknown'); assert.equal(r.confirmed, false);
  assert.ok(r.elapsed <= 6000, 'inconclusive test must end within its bounded window');
}
console.log('PASS stalled/seeking source stays inconclusive, prefers a confirmed backup');

r = await run({ stalled: true, goodBackup: false });
assert.deepEqual(r.attempts, ['a', 'a'], 'without a confirmed backup, try inconclusive original normally');
assert.equal(r.status, 'unknown'); assert.equal(r.confirmed, false);
console.log('PASS inconclusive original remains retryable when no viable backup is known');

r = await run({ manual: true });
assert.deepEqual(r.attempts, ['a']); assert.equal(r.status, undefined); assert.equal(r.rate, 1);
console.log('PASS manual selection bypasses automatic audio check');

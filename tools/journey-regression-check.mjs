#!/usr/bin/env node
/* Offline regression check for command feedback and Playback Info. No app accounts, sources, or network access.
   NODE_PATH=/tmp/mkc-tools/node_modules node tools/journey-regression-check.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { actionStep, fixtureSelector } from './journey-features.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const source = readFileSync(new URL('../src/app/js/mkc-283-music-music-room-home.js', import.meta.url), 'utf8');
const start = source.indexOf('const PlayInfo =');
const end = source.indexOf('/* ---------------- What this device plays', start);
assert(start >= 0 && end > start, 'Playback Info definition must be present');
const cmd = source.match(/COMMANDS\.push\(\{ label: 'Playback info'.*?\}\);/);
assert(cmd, 'Playback Info command must be registered');
const browser = await chromium.launch({ args: ['--disable-background-networking', '--no-proxy-server'] });
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', (r) => r.abort('blockedbyclient'));
  await context.routeWebSocket('**/*', (ws) => ws.close());
  const page = await context.newPage();
  await page.setContent('<div id="toasts"></div><div id="player" hidden><video id="video"></video></div><input type="file" id="file">');
  await page.addScriptTag({ content: `
    const $ = (s) => document.querySelector(s);
    const video = $('#video'), P = {}, COMMANDS = [];
    const esc = (x) => String(x);
    const toast = (msg) => { const div = document.createElement('div'); div.textContent = msg; $('#toasts').append(div); setTimeout(() => div.remove(), 50); };
    ${source.slice(start,end)}
    ${cmd[0]}
  ` });
  const r = { p: page, ev: (fn, a) => page.evaluate(fn, a), step: async (_label, act) => { await act(); await page.waitForTimeout(200); return { ok: true }; } };
  const cmdResult = await actionStep(r, 'Playback Info from Home', () => page.evaluate(() => COMMANDS[0].run()), {});
  assert.equal(cmdResult.feedback, true, 'Home command should show a toast even if it expires');
  assert.deepEqual(await page.evaluate(() => [PlayInfo.on, PlayInfo.t]), [false, 0]);
  await page.evaluate(() => PlayInfo.toggle(true));
  assert.deepEqual(await page.evaluate(() => [PlayInfo.on, PlayInfo.t]), [false, 0], 'Hidden player must not start an interval');
  await page.evaluate(() => { $('#player').hidden = false; COMMANDS[0].run(); });
  assert.deepEqual(await page.evaluate(() => [PlayInfo.on, PlayInfo.t > 0, !!$('#pInfo')]), [true, true, true]);
  await page.evaluate(() => { $('#player').hidden = true; PlayInfo.draw(); });
  assert.deepEqual(await page.evaluate(() => [PlayInfo.on, PlayInfo.t, !!$('#pInfo')]), [false, 0, false]);
  console.log('PASS Playback Info command, toggle, and cleanup');

  await page.evaluate(() => { const div = document.createElement('div'); div.textContent='old toast'; $('#toasts').append(div); });
  assert.equal((await actionStep(r, 'no-op', async () => {}, {})).feedback, false, 'An old toast cannot hide a no-op');
  assert.equal((await actionStep(r, 'quick toast', () => page.evaluate(() => toast('short-lived')), {})).feedback, true, 'A new, expired toast counts');
  assert.equal((await actionStep(r, 'file picker', () => page.click('#file'), {})).feedback, true, 'A native file chooser counts');
  assert.equal((await actionStep(r, 'no-op after file picker', async () => {}, {})).feedback, false, 'Picker feedback must not leak into subsequent steps');
  console.log('PASS short toast, native picker, and true no-op detection');
  const fixture = 'http://localhost:12345';
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div id="detail"><button data-si="0" hidden>Fixture</button><button id="dSmart">Smart Play</button></div>'));
  await page.evaluate((base) => {
    window.D = {status:{pending:false},streams:[{url:base+'/media/film.webm'}]};
    window.__jc = {op: () => 1};
  }, fixture);
  assert.equal(await page.evaluate(fixtureSelector, fixture), '#dSmart', 'hidden row may use Smart Play only for the known fixture');
  await page.evaluate(() => document.querySelector('[data-si]').hidden = false);
  assert.equal(await page.evaluate(fixtureSelector, fixture), '[data-jc-src]');
  await page.evaluate(() => D.streams.push({url:'https://unrelated.invalid/video.mp4'}));
  assert.equal(await page.evaluate(fixtureSelector, fixture), null, 'unexpected sources must never be played');
  await page.evaluate(() => { D.streams.pop(); D.status.pending = true; });
  assert.equal(await page.evaluate(fixtureSelector, fixture), null, 'wait for a settled source list');
  console.log('PASS fixture-only playback control');

  const journey = readFileSync(new URL('./journey-check.mjs', import.meta.url), 'utf8');
  const banner = journey.match(/  J\.banner = \(\) => \{[\s\S]*?\n  \};/);
  assert(banner, 'Banner probe must be present');
  await page.addScriptTag({content: 'window.J = {};\n'+banner[0]});
  const banners = await page.evaluate(() => {
    document.documentElement.classList.add('pv-home');
    document.body.insertAdjacentHTML('beforeend','<main style="position:fixed;left:0;top:0;width:412px"><div id="hero" style="display:block;visibility:hidden;width:412px;height:66px;margin-left:16px"></div></main>');
    const hero = document.getElementById('hero');
    hero.hidden = true; // CSS can retain a box on an intentionally hidden banner
    const hidden = J.banner();
    hero.hidden = false;
    hero.style.visibility = 'visible';
    const visibleBoxed = J.banner();
    hero.style.marginLeft = '0';
    const edgeToEdge = J.banner();
    hero.parentElement.remove();
    document.documentElement.classList.remove('pv-home');
    delete window.J;
    return {hidden,visibleBoxed,edgeToEdge};
  });
  assert.equal(banners.hidden, '', 'An invisible reserved banner box must not trigger a visual failure');
  assert.match(banners.visibleBoxed, /Home banner spans/, 'A visible boxed banner must still fail');
  assert.equal(banners.edgeToEdge, '', 'An edge-to-edge visible banner must pass');
  console.log('PASS hidden banner skeleton and visible edge-to-edge checks');

  await page.evaluate(() => { delete window.__jc; });
  const probePrefix = journey.slice(journey.indexOf('function probe() {'), journey.indexOf('  J.top ='));
  const floating = journey.match(/  J\.floating = \(\) => \{[\s\S]*?\n  \};/);
  assert(probePrefix.startsWith('function probe() {') && floating);
  await page.addScriptTag({content: probePrefix + floating[0] + '\n}\nprobe();'});
  const observed = await page.evaluate(() => {
    // Two half-visible full-screen layers must still be recorded for the double-exposure check.
    const a = document.createElement('div'), b = document.createElement('div');
    a.id = 'dialog-a'; b.id = 'menu-b';
    for (const layer of [a,b]) {
      layer.style.cssText = 'position:fixed;inset:0;opacity:0.6;z-index:9';
      layer.innerHTML = '<button>Action</button>';
      document.body.append(layer);
    }
    const hidden = document.createElement('div'); hidden.hidden = true; hidden.id = 'hidden-panel'; hidden.style.cssText = a.style.cssText; document.body.append(hidden);
    const style = document.createElement('style'); document.body.append(style);
    const original = window.getComputedStyle, reads = [];
    window.getComputedStyle = (el,...rest) => { reads.push(el.tagName + ':' + el.id); return original(el,...rest); };
    const layers = __jc.layers();
    const layerReads = reads.slice();
    const panels = __jc.floating();
    window.getComputedStyle = original;
    a.remove(); b.remove(); hidden.remove(); style.remove();
    return {layers, panels, layerReads};
  });
  assert.deepEqual(observed.layers.filter(l=>l.id === 'dialog-a'||l.id === 'menu-b'),[
    {id:'dialog-a',o:0.6,z:9},{id:'menu-b',o:0.6,z:9}
  ]);
  assert(observed.panels.some(p=>p.includes('dialog-a')) && observed.panels.some(p=>p.includes('menu-b')));
  assert(!observed.layers.some(l=>l.id==='hidden-panel'));
  assert(!observed.layerReads.some(tag=>/^(STYLE|SCRIPT):/.test(tag)), 'Nonvisual markup must not trigger a per-frame style read');
  console.log('PASS overlapping visible-layer coverage without nonvisual style reads');
  await page.evaluate(() => { delete window.D; delete window.__jc; document.getElementById('detail').remove(); });

  const linesSource = readFileSync(new URL('../src/app/js/mkc-235-script-clock-already.js', import.meta.url), 'utf8');
  const linesStart = linesSource.indexOf('const Lines =');
  const linesEnd = linesSource.indexOf('/* ---------------- 4 Phone subtitles', linesStart);
  assert(linesStart >= 0 && linesEnd > linesStart);
  await page.addScriptTag({ content: `
    const $$ = (s, n = document) => [...n.querySelectorAll(s)], IS_TV = false, icons = () => {};
    const pending = [], subtitleRequests = [], CFG = {};
    const ScriptClock = { cues: () => new Promise(resolve => pending.push(resolve)), subKey: s => s.id, text: async s => [{s: 0, e: 1, t: s.id}] };
    const X8 = {
      layer(id) { let e = $('#'+id); if (!e) { e = document.createElement('div'); e.id = id; e.hidden = true; document.body.append(e); } return e; },
      body(id) { return $('#'+id); },
      open(id) { this.layer(id).hidden = false; }
    };
    const D = {}, engine = { fetchSubtitles: (...args) => new Promise(resolve => subtitleRequests.push(resolve)) };
    ${linesSource.slice(linesStart, linesEnd)}
  ` });
  const race = await page.evaluate(async () => {
    P.ctx = {meta:{name:'A'}}; P.stream = {};
    const a = Lines.openPlayer();
    P.ctx = {meta:{name:'B'}}; P.stream = {};
    const b = Lines.openPlayer();
    pending[1]({list:[{s:0,e:1,t:'B'}],sub:{id:'B'}});
    await b;
    pending[0]({list:[{s:0,e:1,t:'A'}],sub:{id:'A'}});
    await a;
    const player = Lines.list[0].t;
    Lines.q = 'old query';
    D.meta = {type:'movie',id:'tt1',name:'C'};
    const c = Lines.openDetail();
    const cleared = Lines.q === '' && Lines.list.length === 0 && Lines.su === '';
    D.meta = {type:'movie',id:'tt2',name:'D'};
    const d = Lines.openDetail();
    subtitleRequests[1]([{id:'D',url:'https://test.invalid/sub.d',lang:'eng'}]);
    await d;
    subtitleRequests[0]([{id:'C',url:'https://test.invalid/sub.c',lang:'eng'}]);
    await c;
    const detail = Lines.list[0].t;
    D.meta = {type:'movie',id:'tt3',name:'E'};
    const e = Lines.openDetail();
    $('#findLine').hidden = true;
    subtitleRequests[2]([{id:'E',url:'https://test.invalid/sub.e',lang:'eng'}]);
    await e;
    return {player,detail,cleared,closed:Lines.list.length};
  });
  assert.deepEqual(race,{player:'B',detail:'D',cleared:true,closed:0},'Find a line ignores stale subtitle requests and clears old state');
  console.log('PASS Find a line overlapping playback/detail requests and close');
  await context.close();
} finally { await browser.close(); }

#!/usr/bin/env node
/* Verify the mobile More pill stays reachable and avoids unnecessary layout for paint-only changes.
   NODE_PATH=/tmp/mkc-tools/node_modules node tools/nav-fit-regression-check.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright');
const css = readFileSync(new URL('../src/app/css/mk-phone-more-media-max-width.css', import.meta.url), 'utf8');
const script = readFileSync(new URL('../src/app/js/mk-phone-more-js-phones-sections-pill.js', import.meta.url), 'utf8');
const labels=['Home','Movies','Series','Live TV','Library','Anime','Music'], views=['home','movie','series','tv','library','anime','music'];
const browser = await chromium.launch({args:['--disable-background-networking','--no-proxy-server']});
try {
  const context = await browser.newContext({viewport:{width:412,height:900},serviceWorkers:'block'});
  await context.route('**/*',r=>r.abort('blockedbyclient'));
  const page = await context.newPage();
  await page.setContent('<html class="ezb-bar"><head><style>body{margin:0;font-family:sans-serif}#tabs{display:flex;gap:6px;width:calc(100vw - 20px);margin:10px;box-sizing:border-box}.tab{white-space:nowrap;font-size:calc(14px*var(--ts,1));border:0}'+css+'</style></head><body><div id="tabs">'+labels.map((l,i)=>'<button class="tab '+(i===0?'on':'')+'" data-view="'+views[i]+'"><span class="lbl">'+l+'</span></button>').join('')+'</div></body></html>');
  await page.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(Element.prototype,'scrollWidth');window.fitReads=0;Object.defineProperty(Element.prototype,'scrollWidth',{configurable:true,get(){if(this.id==='tabs')window.fitReads++;return d.get.call(this);}})});
  await page.addScriptTag({content:script});
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const state=()=>page.evaluate(()=>({hidden:[...document.querySelectorAll('.tab.mk-pm-out')].map(t=>t.dataset.view),activeHidden:!!document.querySelector('.tab.on.mk-pm-out'),fits:document.getElementById('tabs').scrollWidth<=document.getElementById('tabs').clientWidth+1,more:document.querySelector('.mk-pm-btn').classList.contains('mk-pm-show')}));
  for(const width of [320,375,412,600,800]) {
    await page.setViewportSize({width,height:900});await frame();await frame();
    const s=await state();assert(!s.activeHidden,'active tab must remain visible');
    if(width<=760)assert(s.fits,'no overflow at '+width);
    if(width===800)assert.equal(s.more,false,'desktop does not use the More pill');
  }
  await page.setViewportSize({width:375,height:900});await frame();
  await page.evaluate(()=>{document.querySelector('.tab.on').classList.remove('on');document.querySelector('[data-view=music]').classList.add('on');document.querySelector('[data-view=movie] .lbl').textContent='Lange Fassung';document.documentElement.style.setProperty('--ts','1.19')});
  await frame();await frame();const changed=await state();assert(!changed.activeHidden&&changed.fits&&changed.more,'updated labels, scaling and active tab still fit');
  const reads=await page.evaluate(async()=>{window.fitReads=0;for(let i=0;i<20;i++){document.documentElement.style.setProperty('--mk-amb',i+',40,50');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}return window.fitReads;});
  assert.equal(reads,0,'backdrop paint updates must not force nav layout reads');
  await page.click('#tabs .mk-pm-btn');assert.equal(await page.locator('#mkPmMenu [role=menuitem]').count(),changed.hidden.length,'all hidden sections in menu');
  console.log('PASS mobile widths, active tab, label and scale changes, no paint-only layout reads, accessible More menu');
  await context.close();
} finally {await browser.close();}

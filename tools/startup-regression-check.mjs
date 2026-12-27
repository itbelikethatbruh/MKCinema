#!/usr/bin/env node
/* Fast deterministic guards for nonblocking startup and bounded artwork color caching.
   node tools/startup-regression-check.mjs (no media or network access). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fixtureRange } from './journey-features.mjs';
const read = name => readFileSync(new URL('../src/app/js/' + name, import.meta.url), 'utf8');
const app = read('application-views-detail-player-studio.js'), core = read('core-utilities-storage-audio-stremio.js');
const loadSrc = app.slice(app.indexOf('async function loadAddons()'), app.indexOf('async function boot()'));
const fetchSrc = core.slice(core.indexOf('  async fetchSubtitles(type, id, extra)'), core.indexOf('  /* Any supported subtitle text'));
assert(loadSrc && fetchSrc, 'source functions present');
const BASE = 'https://fixture.invalid/subtitles';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function startup({disabled=false, failure=false}={}) {
  let resolveSubs, rejectSubs; const pending = new Promise((resolve,reject)=>{resolveSubs=resolve;rejectSubs=reject;});
  const calls = [], notices = {offlineNotice:{},addons:{hidden:true}}, disabledList = disabled ? [BASE] : [];
  const engine = {
    addons: [], offline: false, booting: false,
    mount(baseUrl, manifest, opts={}) {
      const ex = this.addons.find(a=>a.baseUrl===baseUrl);
      if(ex){ex.manifest=manifest;ex.error=null;return ex;}
      const a={baseUrl,manifest,enabled:opts.enabled!==false,error:null};this.addons.push(a);return a;
    },
    placeholder(baseUrl,name,error,builtin){let a=this.addons.find(x=>x.baseUrl===baseUrl);if(!a){a={baseUrl,manifest:{id:baseUrl,name,version:'?',resources:[],catalogs:[]},enabled:true,builtin};this.addons.push(a)}a.error=error;return a},
    async install(url,opts){const base=url.replace('/manifest.json','');const m=base===BASE?await pending:{name:'Cinemeta',id:'cinemeta',version:'1',resources:['catalog'],catalogs:[]};return this.mount(base,m,opts)},
    mountVirtual(){},applyOrder(){},persist(){},emit(){},refresh:async()=>{},
    supports(a,resource){return a.enabled && a.manifest.resources.includes(resource)},
    async call(a){calls.push(a.baseUrl);return {subtitles:[{url:a.baseUrl+'/fixture.vtt'}]}}
  };
  const ctx=vm.createContext({engine,Store:{get:(k,def)=>k==='disabled'?disabledList:def,set(){}},ManifestMemo:{get(){return null}},StremioEngine:{normalize:u=>u.replace('/manifest.json','')},CINEMETA:'https://fixture.invalid/catalog/manifest.json',OPENSUBS:BASE+'/manifest.json',trailersAddon:()=>({manifest:{},handlers:{}}),mountStudio(){},MetaBackup:{sync(){}},S:{booted:false},$:(q)=>notices[q.replace('#','')],renderAddons(){},setTimeout,clearTimeout,Promise});
  vm.runInContext(loadSrc + '; engine.fetchSubtitles=({' + fetchSrc + '}).fetchSubtitles;',ctx);
  const boot=vm.runInContext('loadAddons()',ctx);
  const ready=await Promise.race([boot.then(()=>true),wait(100).then(()=>false)]);
  assert(ready,'Home must not wait for delayed optional subtitles');
  assert(engine._bootSubs,'pending subtitle manifest retained');
  const placeholder=engine.addons.find(a=>a.baseUrl===BASE);
  assert.equal(placeholder.enabled,!disabled,'stored enabled/disabled state preserved');
  engine.addons.push({baseUrl:'https://fixture.invalid/other',enabled:true,manifest:{name:'Other',resources:['subtitles']}});
  ctx.S.booted=true;
  const request=engine.fetchSubtitles('movie','tt1',{}); await Promise.resolve();
  assert.deepEqual(calls,['https://fixture.invalid/other'],'other subtitle addons start immediately');
  if(disabled){const rows=await Promise.race([request,wait(100).then(()=>null)]);assert(rows&&rows.length===1,'disabled optional addon never blocks subtitles')}
  if(failure)rejectSubs(new Error('offline'));else resolveSubs({name:'OpenSubtitles',id:'os',version:'1',resources:['subtitles'],catalogs:[]});
  const rows=await request;await boot;await wait(1);
  assert.equal(rows.length,disabled||failure?1:2,'subtitle sources retained and optional source loaded exactly once');
  assert.equal(engine._bootSubs,null,'pending state clears after ready/error');
  if(disabled)assert.equal(engine.addons.find(a=>a.baseUrl===BASE).enabled,false);
  if(failure)assert.equal(engine.addons.find(a=>a.baseUrl===BASE).error,'offline');
}
await startup();
await startup({disabled:true});
await startup({failure:true});
console.log('PASS nonblocking optional subtitles, disabled state, parallel requests, and failure recovery');

const art=read('wallpapers-banner-parallax-idle-screensaver.js');
const artSrc=art.slice(art.indexOf('const AmbientArt ='),art.indexOf('const AMBIENT_STYLES'));
let draws=0, creates=0;const doc={createElement(){creates++;let img;return {getContext(){return {clearRect(){},drawImage(i){if(i.invalid)throw Error('bad image');img=i;draws++},getImageData(){return {data:new Uint8Array([...img.rgb,255])}}}}}}};
const ac=vm.createContext({document:doc});vm.runInContext(artSrc+'; globalThis.art=AmbientArt;',ac);
const img={tagName:'IMG',complete:true,naturalWidth:100,naturalHeight:100,currentSrc:'https://fixture.invalid/art.jpg',rgb:[120,70,170]};
const initial=ac.art.colors(img);assert(initial);for(let i=0;i<20;i++)assert.equal(JSON.stringify(ac.art.colors(img)),JSON.stringify(initial));
assert.equal(draws,1,'repeat immutable images avoid canvas readback');assert.equal(creates,1);
initial[0][0]=0;assert.notEqual(ac.art.colors(img)[0][0],0,'cached palette not mutable by callers');
const canvas={tagName:'CANVAS',rgb:[20,120,80]};const a=ac.art.colors(canvas);canvas.rgb=[180,90,55];const b=ac.art.colors(canvas);assert.notEqual(JSON.stringify(a),JSON.stringify(b),'mutable canvas sampled each time');
assert.equal(ac.art.colors({invalid:true}),null);assert(ac.art.colors({tagName:'CANVAS',rgb:[80,90,100]}),'invalid readback does not poison later canvas');assert.equal(creates,2);
for(let i=0;i<110;i++)ac.art.colors({...img,currentSrc:'https://fixture.invalid/'+i+'.jpg'});
assert(ac.art.colorCache.size<=96,'image color cache bounded');
console.log('PASS identical colors, mutable canvases, recovery and bounded cache');


// The source probe may re-arm the metadata watchdog after the real playing event.
const failSrc = read('player-extras-title-logo-loading.js');
const armSrc = failSrc.slice(failSrc.indexOf('const Failover = {'), failSrc.indexOf('  candidates(failed) {'));
assert(armSrc.includes('arm(stream)'));
function watchdog({at=0,now=at,ready=3,paused=false,seeking=false,other=false}={}) {
  let calls=0, timers=new Map(), id=0;
  const stream={}, video={currentTime:at,paused:false,readyState:3,seeking:false};
  const P={stream,ctx:{meta:{id:'fixture'}},startAt:0};
  const env=vm.createContext({P,video,CFG:{failover:true},$:(q)=>({hidden:q==='#pMsg'}),setTimeout:(f,ms)=>{timers.set(++id,{f,ms});return id},clearTimeout:n=>timers.delete(n),Set});
  vm.runInContext(armSrc+'next(){ globalThis.failed=(globalThis.failed||0)+1; }};globalThis.arm=Failover.arm.bind(Failover);',env);
  env.arm(stream);
  Object.assign(video,{currentTime:now,readyState:ready,paused,seeking});
  if(other) P.stream={};
  for(const {f,ms} of timers.values()) if(ms===8000) f();
  calls=env.failed||0;
  return calls;
}
assert.equal(watchdog({at:0.05,now:7.9}),0,'Already playing when re-armed must not show failure');
assert.equal(watchdog({at:0,now:0,ready:1}),1,'Metadata-only stall still fails');
assert.equal(watchdog({at:0,now:0,ready:4}),1,'Buffered but nonadvancing playback still fails');
assert.equal(watchdog({at:0,now:2,seeking:true}),1,'Seek in progress is not proof of playback');
assert.equal(watchdog({paused:true}),0,'Pause does not fail startup');
assert.equal(watchdog({other:true}),0,'Old stream timeout must not affect replacement');
console.log('PASS re-armed playing watchdog and real startup stalls');

assert.deepEqual(fixtureRange('bytes=12077783-12143318',12079555),{start:12077783,end:12079554});
assert.deepEqual(fixtureRange('bytes=-50',100),{start:50,end:99});
assert.deepEqual(fixtureRange('bytes=25-',100),{start:25,end:99});
assert.equal(fixtureRange('bytes=100-120',100),false);
assert.equal(fixtureRange('bytes=-0',100),false);
assert.equal(fixtureRange('bytes=90-10',100),false);
assert.equal(fixtureRange('bytes=0-5,20-30',100),false);
assert.equal(fixtureRange('',100),null);
console.log('PASS fixture HTTP range bounds, suffixes and invalid ranges');

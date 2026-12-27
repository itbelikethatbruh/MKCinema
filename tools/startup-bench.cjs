#!/usr/bin/env node
/* Deterministic startup benchmark. No external requests or real media.
   NODE_PATH=/tmp/mkc-tools/node_modules node tools/startup-bench.cjs <app-folder> <optional-subtitle-delay-ms> <runs> [output.json] [compare-folder] */
// With compare-folder, alternate the order of each A/B pair in one browser using fresh contexts.
const fs=require('fs'),path=require('path'),http=require('http');
const {chromium}=require('playwright');
const ROOT=path.resolve(process.argv[2]||'app'), COMPARE=process.argv[6]?path.resolve(process.argv[6]):null; let root=ROOT; const DELAY=Number(process.argv[3]||0), RUNS=Number(process.argv[4]||3);
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://local');let f=path.resolve(root,'.'+decodeURIComponent(u.pathname));if(f===root) f=path.join(root,'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.setHeader('Content-Type',MIME[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#526877"/></svg>';
const metas=(type,n=40)=>Array.from({length:n},(_,i)=>({id:'tt'+(1000000+i),type,name:'Synthetic title '+i,poster:'https://fixture.invalid/poster/'+i+'.svg',background:'https://fixture.invalid/bg/'+i+'.svg',description:'Synthetic metadata fixture',releaseInfo:'2025',genres:['Drama']}));
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const b=await chromium.launch({args:['--disable-background-networking','--no-proxy-server']});
const out=[];
try {
const plan=Array.from({length:RUNS},(_,i)=>COMPARE?(i%2?[['after',COMPARE],['before',ROOT]]:[['before',ROOT],['after',COMPARE]]):[['test',ROOT]]).flat();
for(let i=0;i<plan.length;i++){
 const [label,folder]=plan[i];root=folder;
 const c=await b.newContext({viewport:{width:412,height:915},deviceScaleFactor:2.625,isMobile:true,hasTouch:true,serviceWorkers:'block',userAgent:'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0 Mobile Safari/537.36 MKCinema/1.17.16'});
 await c.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin===origin)return route.continue();
  const json=o=>route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(o)});
  if(u.hostname==='fixture.invalid')return route.fulfill({status:200,contentType:'image/svg+xml',body:svg});
  if(u.hostname==='v3-cinemeta.strem.io'){
   if(u.pathname==='/manifest.json')return json({id:'com.linvo.cinemeta',name:'Cinemeta',version:'1.0.0',resources:['catalog','meta'],types:['movie','series'],idPrefixes:['tt'],catalogs:[{id:'top',type:'movie',name:'Popular'},{id:'top',type:'series',name:'Popular Series'}]});
   if(u.pathname.startsWith('/catalog/'))return json({metas:metas(u.pathname.includes('/series/')?'series':'movie')});
   if(u.pathname.startsWith('/meta/'))return json({meta:metas(u.pathname.includes('/series/')?'series':'movie',1)[0]});
  }
  if(u.hostname==='opensubtitles-v3.strem.io'&&u.pathname==='/manifest.json'){if(DELAY)await sleep(DELAY);return json({id:'opensubtitles.v3',name:'OpenSubtitles v3',version:'1.0.0',resources:['subtitles'],types:['movie','series'],catalogs:[]})}
  await route.abort('blockedbyclient');
 });
 await c.routeWebSocket('**/*',ws=>ws.close());
 await c.addInitScript(()=>{['toured','langAsked','whatsNewOff','playerAsked','prompt'].forEach(k=>localStorage.setItem('mkc:'+k,k==='langAsked'||k==='playerAsked'||k==='prompt'?'1':'true'));localStorage.setItem('mkc:seenVer','"9.99.99"');window.__benchFirstCard=null;const cardFrame=()=>{try{const card=document.querySelector('#homeRows [data-card]');if(typeof S!=='undefined'&&S.booted&&card&&card.getClientRects().length){window.__benchFirstCard=Math.round(performance.now());return}}catch{}if(performance.now()<60000)requestAnimationFrame(cardFrame)};requestAnimationFrame(cardFrame);window.__benchTasks=[];try{new PerformanceObserver(l=>window.__benchTasks.push(...l.getEntries().map(x=>({start:x.startTime,duration:x.duration})))).observe({type:'longtask',buffered:true})}catch{};});
 const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message.slice(0,160)));const cdp=await c.newCDPSession(p);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});await cdp.send('Profiler.enable');await cdp.send('Profiler.start');
 await p.goto(origin+'/',{waitUntil:'commit',timeout:60000});
 let first=null;try{await p.waitForFunction(()=>window.__benchFirstCard!=null,null,{timeout:45000});first=await p.evaluate(()=>window.__benchFirstCard);}catch{}
 await p.waitForLoadState('domcontentloaded',{timeout:60000}).catch(()=>{});
 const state=await p.evaluate(()=>({booted:typeof S!=='undefined'&&S.booted,cards:document.querySelectorAll('#homeRows [data-card]').length,nav:performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd,paint:performance.getEntriesByType('paint').map(x=>({name:x.name,start:Math.round(x.startTime)})),longTasks:(window.__benchTasks||[]).filter(t=>t.start<(window.__benchFirstCard||Infinity)).length,longTaskMs:Math.round((window.__benchTasks||[]).filter(t=>t.start<(window.__benchFirstCard||Infinity)).reduce((s,x)=>s+Math.min(x.duration, Math.max(0,(window.__benchFirstCard||Infinity)-x.start)),0))}));
 const {profile}=await cdp.send('Profiler.stop');let hot=new Map();const nodes=new Map(profile.nodes.map(n=>[n.id,n.callFrame]));for(let j=0;j<profile.samples.length;j++){const f=nodes.get(profile.samples[j]);if(!f)continue;const k=f.functionName+'@'+f.url+':'+f.lineNumber;hot.set(k,(hot.get(k)||0)+(profile.timeDeltas[j]||0)/1000)}const top=[...hot.entries()].sort((a,b)=>b[1]-a[1]).slice(0,18).map(([name,ms])=>({name,ms:Math.round(ms)}));
 const row={run:i+1,label,delay:DELAY,firstCardMs:first,...state,errors:errors.slice(0,8),top};out.push(row);console.log(JSON.stringify(row));if(process.argv[5])fs.writeFileSync(process.argv[5],JSON.stringify(out,null,2));await c.close();
}
}finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exit(1)})

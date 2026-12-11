(function () {
  var BASE = '__BASE__';
  var n = 900000;
  function note(t) { try { window.webkit.messageHandlers.mkd.postMessage({ id: String(++n), cmd: 'note', text: String(t).slice(0, 3000) }); } catch (e) {} }
  function quit() { try { window.webkit.messageHandlers.mkd.postMessage({ id: String(++n), cmd: 'ping', json: '{"playtest":"done"}' }); } catch (e) {} }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function env() {
    var M = window.ManagedMediaSource, MS = window.MediaSource, v = document.createElement('video');
    var types = ['video/mp4; codecs="avc1.640028"', 'audio/mp4; codecs="ec-3"', 'audio/mp4; codecs="ac-3"', 'audio/mp4; codecs="mp4a.40.2"', 'video/mp4; codecs="hvc1.1.6.L120.90"'];
    var r = { ua: navigator.userAgent, vendor: navigator.vendor, secure: window.isSecureContext, mms: !!M, ms: !!MS, mkv: v.canPlayType('video/x-matroska'), wk: !!(window.MKSafari && MKSafari.on), eng: !!(window.MkEngine && MkEngine.ok), managed: window.MkEngine && MkEngine.managed, pass: !!(window.MKDesktop && MKDesktop.pass), ver: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?' };
    types.forEach(function (t) { r[t] = [M ? M.isTypeSupported(t) : null, MS ? MS.isTypeSupported(t) : null, v.canPlayType(t)]; });
    note('env ' + JSON.stringify(r));
    try { var x = await fetch(BASE + '/c/eac3.mkv', { headers: { Range: 'bytes=0-99' } }); note('page fetch cors range: ' + x.status + ' ' + x.headers.get('content-range')); } catch (e) { note('page fetch cors range FAIL ' + e); }
    try { var y = await fetch(BASE + '/n/eac3.mkv', { headers: { Range: 'bytes=0-99' } }); note('page fetch nocors: ' + y.status); } catch (e) { note('page fetch nocors FAIL ' + e); }
    try {
      var b = await MKDesktop.pass.start(); note('pass base ' + String(b).replace(/[0-9a-f]{32}/, 'TOKEN'));
      try { var z = await fetch(b + '/r?u=' + encodeURIComponent(BASE + '/n/eac3.mkv'), { headers: { Range: 'bytes=0-99' } }); note('page fetch via pass: ' + z.status + ' ' + z.headers.get('content-range')); } catch (e) { note('page fetch via pass FAIL ' + e); }
      var wsrc = 'onmessage=async function(e){try{var r=await fetch(e.data,{headers:{Range:"bytes=0-99"}});postMessage("ok "+r.status)}catch(x){postMessage("FAIL "+x)}}';
      var w = new Worker(URL.createObjectURL(new Blob([wsrc], { type: 'text/javascript' })));
      var res = await new Promise(function (ok) { w.onmessage = function (e) { ok(e.data); }; w.onerror = function (e) { ok('worker error ' + e.message); }; w.postMessage(b + '/r?u=' + encodeURIComponent(BASE + '/n/eac3.mkv')); setTimeout(function () { ok('timeout'); }, 8000); });
      note('worker(blob) fetch via pass: ' + res);
      if (MKDesktop.pass.page) {
        var pb = await MKDesktop.pass.page(); note('pass page base ' + String(pb).replace(/[0-9a-f]{32}/, 'TOKEN'));
        var pu = pb + '/r?u=' + encodeURIComponent(BASE + '/n/eac3.mkv');
        await probe('scheme page range', pu, { headers: { Range: 'bytes=0-99' } });
        try { var big = await fetch(pu, { headers: { Range: 'bytes=0-' } }); var bl = await big.arrayBuffer(); note('scheme page whole file: ' + big.status + ' ' + bl.byteLength + ' bytes, content-range ' + big.headers.get('content-range')); } catch (e) { note('scheme whole FAIL ' + e); }
        var w2 = new Worker(URL.createObjectURL(new Blob([wsrc], { type: 'text/javascript' })));
        var r2 = await new Promise(function (ok) { w2.onmessage = function (e) { ok(e.data); }; w2.onerror = function (e) { ok('worker error ' + e.message); }; w2.postMessage(pu); setTimeout(function () { ok('timeout'); }, 8000); });
        note('worker(blob) fetch via scheme: ' + r2);
        var ws3 = 'onmessage=async function(e){try{var r=await fetch(e.data,{headers:{Range:"bytes=0-99"}});postMessage("ok "+r.status+" "+r.headers.get("content-range"))}catch(x){postMessage("FAIL "+x)}}';
        try { var w3 = new Worker('engine/mkv-engine.worker.js?rigprobe=1'); w3.terminate(); } catch (e) {}
      }
    } catch (e) { note('pass FAIL ' + e); }
  }
  async function probe(label, u, opt) {
    var t = Date.now();
    try { var r = await fetch(u, opt || {}); note(label + ': ' + r.status + ' type=' + r.type + ' ' + (Date.now() - t) + 'ms'); } catch (e) { note(label + ' FAIL ' + e + ' ' + (Date.now() - t) + 'ms'); }
  }
  async function loop() {
    await probe('loop 127 cors', 'http://127.0.0.1:8099/c/aac.mkv', { headers: { Range: 'bytes=0-9' } });
    await probe('loop 127 cors norange', 'http://127.0.0.1:8099/c/aac.mkv?x=1');
    await probe('loop 127 nocors-mode', 'http://127.0.0.1:8099/c/aac.mkv?x=2', { mode: 'no-cors' });
    await probe('loop localhost cors', 'http://localhost:8099/c/aac.mkv?x=3', { headers: { Range: 'bytes=0-9' } });
    await probe('loop localhost norange', 'http://localhost:8099/c/aac.mkv?x=4');
    await new Promise(function (ok) { var x = new XMLHttpRequest(); x.open('GET', 'http://127.0.0.1:8099/c/aac.mkv?x=5'); x.setRequestHeader('Range', 'bytes=0-9'); x.onload = function () { note('xhr 127: ' + x.status); ok(); }; x.onerror = function () { note('xhr 127 error'); ok(); }; x.send(); });
    await probe('tls 127 page range', 'https://127.0.0.1:8443/c/aac.mkv?t=1', { headers: { Range: 'bytes=0-9' } });
    await probe('tls 127 page nocors path', 'https://127.0.0.1:8443/n/aac.mkv?t=2', { headers: { Range: 'bytes=0-9' } });
    var wsrcT = 'onmessage=async function(e){try{var r=await fetch(e.data,{headers:{Range:"bytes=0-99"}});var b=await r.arrayBuffer();postMessage("ok "+r.status+" "+b.byteLength+" "+r.headers.get("content-range"))}catch(x){postMessage("FAIL "+x)}}';
    var wt = new Worker(URL.createObjectURL(new Blob([wsrcT], { type: 'text/javascript' })));
    var rt = await new Promise(function (ok) { wt.onmessage = function (e) { ok(e.data); }; wt.onerror = function (e) { ok('worker error ' + e.message); }; wt.postMessage('https://127.0.0.1:8443/c/aac.mkv?t=3'); setTimeout(function () { ok('timeout'); }, 8000); });
    note('tls 127 worker: ' + rt);
    try { var tb = await fetch('https://127.0.0.1:8443/c/eac3.mkv?t=4'); var tl = await tb.arrayBuffer(); note('tls whole file ' + tb.status + ' ' + tl.byteLength); } catch (e) { note('tls whole FAIL ' + e); }
    var img = await new Promise(function (ok) { var i = new Image(); i.onload = function () { ok('load'); }; i.onerror = function () { ok('error'); }; i.src = 'http://127.0.0.1:8099/c/aac.mkv?x=6'; setTimeout(function () { ok('timeout'); }, 4000); });
    note('img 127: ' + img);
  }
  async function one(name, path, title) {
    var url = BASE + path;
    var s = { name: 'Rig\n1080p', title: title + '\n' + 'Cached', url: url, behaviorHints: { filename: title, bingeGroup: 'rig' } };
    try { s._tel = Telemetry.parse(s); } catch (e) {}
    var meta = { id: 'tt9999999', type: 'movie', name: 'Rig ' + name };
    note('case ' + name + ' start');
    try { playStream({ meta: meta, video: null, streams: [s] }, s, { startAt: 0 }); } catch (e) { note('playStream threw ' + e); }
    var v = document.getElementById('video'); try { v.muted = true; } catch (e) {}
    var t0 = Date.now(), last = '';
    while (Date.now() - t0 < 40000) {
      await sleep(1000);
      var m = document.getElementById('pMsg'), msg = m && !m.hidden ? (m.innerText || '').replace(/\s+/g, ' ').slice(0, 200) : '';
      if (v.currentTime > 2 || msg) break;
    }
    var E = window.MkEngine;
    var out = { rs: v.readyState, ct: +v.currentTime.toFixed(2), vw: v.videoWidth, err: v.error && v.error.code, src: (v.currentSrc || '').slice(0, 30), engActive: E && E.active, label: E && E.label, reason: E && E.reason && E.reason.get(s), engNo: s._engNo, engBlocked: s._engBlocked, wkBad: s._tel && s._tel._wkBad, msg: msg, secs: Math.round((Date.now() - t0) / 1000) };
    try { var a = (E && E.sb && E.sb.a); out.audioSB = !!a; out.aMime = E && E.aMime; } catch (e) {}
    note('case ' + name + ' result ' + JSON.stringify(out));
    try { var L = MKLog.buf.slice(-14).map(function (x) { return typeof x === 'string' ? x : JSON.stringify(x); }); note('case ' + name + ' log ' + L.join(' || ').slice(0, 2800)); } catch (e) { note('log read fail ' + e); }
    try { await closePlayer(); } catch (e) {}
    await sleep(2500);
  }
  async function run() {
    for (var i = 0; i < 60 && !(typeof playStream === 'function' && window.MkEngine && window.MKSafari && typeof Telemetry !== 'undefined'); i++) await sleep(1000);
    await sleep(6000);
    try { localStorage.removeItem('mkc.engHosts'); } catch (e) {}
    try { await env(); } catch (e) { note('env fail ' + e); }
    try { var t0 = Date.now(), rr = await MKDesktop.pass.read(BASE + '/n/eac3.mkv', 'bytes=0-1048575'); note('pass.read ' + rr.s + ' ' + rr.cr + ' b64len ' + (rr.b || '').length + ' in ' + (Date.now() - t0) + 'ms'); } catch (e) { note('pass.read FAIL ' + e); }
    try { var t1 = Date.now(), r4 = await MKDesktop.pass.read(BASE + '/n/eac3.mkv', 'bytes=0-'); note('pass.read open-ended ' + r4.s + ' ' + r4.cr + ' b64len ' + (r4.b || '').length + ' in ' + (Date.now() - t1) + 'ms'); } catch (e) { note('pass.read2 FAIL ' + e); }
    note('page at ' + location.host + ' engine src ' + ((document.querySelector('script[src*="mkv-engine.js"]') || {}).src || '?'));
    var cases = [['eac3-cors', '/c/eac3.mkv', 'Show.S04E01.1080p.WEB-DL.DDP2.0.H.264-RIG.mkv'], ['eac3-nocors', '/n/eac3.mkv', 'Show.S04E01.1080p.WEB-DL.DDP2.0.H.264-RIG.mkv'], ['aac-cors', '/c/aac.mkv', 'Show.S04E01.720p.WEB.H264-RIG.mkv'], ['eac3-redirect', '/r/eac3.mkv', 'Show.S04E01.1080p.WEB-DL.DDP2.0.H.264-RIG2.mkv'], ['mp4-cors', '/c/aac.mp4', 'Show.S04E01.720p.WEB.H264-RIG.mp4']];
    for (var j = 0; j < cases.length; j++) { try { await one(cases[j][0], cases[j][1], cases[j][2]); } catch (e) { note('case fail ' + e); } }
    try { var hk = new URL(BASE).host, mm = {}; mm[hk] = { v: 'blocked', t: Date.now() }; localStorage.setItem('mkc.engHosts', JSON.stringify(mm)); } catch (e) {}
    try { await one('aac-nocors-remembered-blocked', '/n/aac.mkv', 'Show.S04E02.720p.WEB.H264-RIG.mkv'); } catch (e) { note('case fail ' + e); }
    try { var v = document.getElementById('video'); note('final engHosts ' + localStorage.getItem('mkc.engHosts')); } catch (e) {}
    note('playtest: done'); quit();
  }
  if (document.readyState === 'complete') run(); else addEventListener('load', run, { once: true });
})();

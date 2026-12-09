/* 3.27 Block ads and pop-ups: the apps' request filter and pop-up guard (blocklist/, native Filter, mk-3202-frame-guard)
   as a switch in Settings › Data › Privacy, on by default, with what it has stopped on this device.
   - The switch is localStorage 'mkc:guardOff', the flag every app already reads at start. Android applies it at once
     (MKAndroid.guard, app 1.19.6+); the computer apps through MKDesktop.filter.set (apps with MKDesktop.filter only).
   - Counts come from the app (MKAndroid.filterStats, MKDesktop.filter.stats) and are added up across app starts in
     'mkc:adCount': the app's own numbers start again at 0 each time it starts. The Mac and Linux apps can't count
     (WebKit content rules don't report), so they show no count line.
   - Browsers can't filter other sites' requests, so the row is only shown in the apps.
   - The official YouTube, Twitch and Kick players are never filtered (blocklist/keep.txt).
   Rollback: localStorage 'mkc:adRowOff'='1' hides the row and stops the counting. */
const AdBlock = {
  KEY: 'mkc:adCount',
  rowOff() { try { return localStorage.getItem('mkc:adRowOff') === '1'; } catch (e) { return false; } },
  off() { try { return localStorage.getItem('mkc:guardOff') === '1'; } catch (e) { return false; } },
  and() { const a = window.MKAndroid; return a && typeof a.filterStats === 'function' && typeof a.guard === 'function' ? a : null; },
  desk() { const d = window.MKDesktop; return d && d.filter && typeof d.filter.stats === 'function' && typeof d.filter.set === 'function' ? d.filter : null; },
  has() { return !this.rowOff() && !!(this.and() || this.desk()); },
  /* the app's own numbers since it started: {list, blocked, stopped} (blocked/stopped -1 = can't count) or null */
  raw() {
    const a = this.and();
    if (a) { let x = null; try { x = JSON.parse(a.filterStats() || 'null'); } catch (e) { /* old app */ } return Promise.resolve(x); }
    const d = this.desk(); if (!d) return Promise.resolve(null);
    return Promise.resolve().then(() => d.stats()).then((x) => (typeof x === 'string' ? JSON.parse(x || 'null') : x)).catch(() => null);
  },
  read() { try { const c = JSON.parse(localStorage.getItem(this.KEY) || 'null'); if (c && typeof c === 'object') return c; } catch (e) { /* bad value */ } return { b: 0, s: 0, lb: 0, ls: 0 }; },
  /* adds what the app stopped since the last look; a smaller number than last time means the app started again */
  take(x) {
    const c = this.read(); if (!x) return c;
    const step = (now, last) => (now >= last ? now - last : now);
    if (x.blocked >= 0) { c.b = (c.b || 0) + step(x.blocked, c.lb || 0); c.lb = x.blocked; }
    if (x.stopped >= 0) { c.s = (c.s || 0) + step(x.stopped, c.ls || 0); c.ls = x.stopped; }
    c.cc = x.blocked >= 0; // this app can count
    try { localStorage.setItem(this.KEY, JSON.stringify(c)); } catch (e) { /* storage full or blocked */ }
    return c;
  },
  busy: false,
  look() {
    if (this.busy || !this.has()) return Promise.resolve(null);
    this.busy = true;
    return this.raw().then((x) => { this.busy = false; return x ? this.take(x) : null; },
      () => { this.busy = false; return null; });
  },
  set(on) {
    try { if (on) localStorage.removeItem('mkc:guardOff'); else localStorage.setItem('mkc:guardOff', '1'); } catch (e) { /* storage blocked */ }
    const a = this.and(), d = this.desk();
    try { if (a) a.guard(window.top === window && !!(window.navigation && window.navigation.addEventListener), !on); } catch (e) { /* old app */ }
    try { if (!a && d) Promise.resolve(d.set(!!on)).catch(() => {}); } catch (e) { /* old app */ }
    this.show();
  },
  tr(s) { try { return typeof I18N !== 'undefined' && I18N.t ? I18N.t(s) || s : s; } catch (e) { return s; } },
  line(c) {
    if (!c || !c.cc || this.off()) return '';
    const n = (v) => { try { return Number(v || 0).toLocaleString(); } catch (e) { return String(v || 0); } };
    return this.tr(`Stopped on this device: ${n(c.b)} ads and trackers, ${n(c.s)} pop-ups`);
  },
  /* fills the count line under the switch, if Settings is open */
  show() {
    const el = document.getElementById('ab-count'); if (!el) return;
    const put = (t) => { el.textContent = t; el.style.display = t ? 'block' : 'none'; };
    if (this.off()) { put(''); return; }
    this.look().then((c) => put(this.line(c)));
  },
  /* the line as it stands, without waiting (Android answers at once; the computer apps show the last count first) */
  now() {
    const a = this.and(); let c = null;
    if (a) { try { c = this.take(JSON.parse(a.filterStats() || 'null')); } catch (e) { /* old app */ } } else c = this.read();
    return this.line(c);
  },
  rows() {
    if (!this.has()) return [];
    const first = this.now();
    if (!this.and()) setTimeout(() => this.show(), 0);
    return [{ key: 'adBlock', label: 'Block ads and pop-ups', type: 'toggle',
      help: `<span id="ab-count" style="display:${first ? 'block' : 'none'};margin-bottom:2px;color:var(--text,var(--keeeeee,#eee))">${esc(first)}</span>${esc(this.tr('Stops ads, trackers, pop-ups and redirects from known ad sites. The official YouTube, Twitch and Kick players are left as they are.'))}`,
      get: () => !this.off(), set: (v) => this.set(!!v) }];
  },
  start() {
    if (!this.has()) return;
    const tick = () => { if (!document.hidden) this.look(); };
    setInterval(tick, 300000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.look(); });
    addEventListener('pagehide', () => this.look());
    setTimeout(tick, 60000);
  },
};
try { AdBlock.start(); } catch (e) { /* never stops the page */ }

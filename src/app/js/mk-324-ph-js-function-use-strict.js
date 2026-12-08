
(function () {
  'use strict';
  var R = document.documentElement, off = false;
  try { off = localStorage.getItem('mkc:portraitOff') === '1'; } catch (e) {}
  var padOff = false; try { padOff = localStorage.getItem('mkc:padPhOff') === '1'; } catch (e) {}
  var P = window.MkPortrait = { on: false };
  var SVG = function (d) { return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var IC = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    explore: '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/>',
    tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    library: '<path d="M19 21 12 16 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  };
  var TABS = [['home', 'Home'], ['explore', 'Discover'], ['tv', 'Live TV'], ['search', 'Search'], ['library', 'Library']];
  var label = function (v, d) { try { var b = document.querySelector('#tabs .tab[data-view="' + v + '"] .lbl'); return (b && b.textContent.trim()) || (typeof t === 'function' ? t(d) : d); } catch (e) { return d; } };
  var tr = function (s) { try { return typeof t === 'function' ? t(s) : s; } catch (e) { return s; } };
  var esc2 = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function fit() {
    var b = document.body; if (!b) return;
    var on = !off && (b.classList.contains('mk-phone') || (R.classList.contains('mk-pad') && !padOff)) && R.classList.contains('mk-pill') && !R.classList.contains('tv'); /* 3.25.7 tablets too */
    if (on !== P.on) { P.on = on; R.classList.toggle('mk-ph', on); if (on) build(); seatMiko(); }
  }

  var built = false;
  function seatMiko() { var f = document.getElementById('mikoFab'), pill = document.getElementById('mkPill'); if (!f || !pill) return; if (P.on && built) { if (f.parentNode !== pill) pill.insertBefore(f, pill.firstChild); } else if (f.parentNode === pill) document.body.appendChild(f); }
  function build() {
    if (built) return; var pill = document.getElementById('mkPill'); if (!pill) return; built = true;
    // bottom bar
    var nav = document.createElement('nav'); nav.id = 'mkTabs'; nav.setAttribute('aria-label', label('home', 'Sections'));
    nav.innerHTML = TABS.map(function (x) { var l = esc2(x[0] === 'search' ? tr('Search') : label(x[0], x[1])); return '<button type="button" data-nav data-ph="' + x[0] + '" aria-label="' + l + '">' + SVG(IC[x[0]]) + '<span aria-hidden="true">' + l + '</span></button>'; }).join('');
    document.body.appendChild(nav);
    nav.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-ph]'); if (!b) return;
      var v = b.getAttribute('data-ph'); closeNt();
      if (v === 'search') { var s = document.getElementById('mkPillSearch'); if (s) s.click(); return; }
      try { if (typeof S !== 'undefined' && S.view === v) { scrollTo({ top: 0, behavior: 'smooth' }); return; } go(v); } catch (er) {}
    });
    // corner pill: updates bell before the menu button
    pillBell(); /* 3.26.2 the pill's bell is made by core(), on every screen that has the pill */
    // 3.26.3 the seat in use shows as its picture at the end of the pill; a tap opens Who's watching (only with 2+ seats)
    seatBtn(); document.addEventListener('mkc:seats', seatBtn);
    // Miko joins the pill, left of the bell (it comes back to the page when the phone layout is off)
    seatMiko(); new MutationObserver(seatMiko).observe(document.body, { childList: true });
    var menu = document.getElementById('mkPillMenu'); if (menu) menu.addEventListener('click', closeNt, true);
    // the brand mark on the banner
    var hero = document.getElementById('hero'), brand = document.querySelector('.dock .brand svg');
    if (hero && brand && !document.getElementById('mkPhMark')) { var mk = document.createElement('span'); mk.id = 'mkPhMark'; mk.setAttribute('aria-hidden', 'true'); mk.appendChild(brand.cloneNode(true)); document.body.appendChild(mk); }
    // pause / play for the banner
    var ctl = function () {
      var hero = document.getElementById('hero'), dots = document.getElementById('heroDots'); if (!hero || !dots) return;
      var w = document.getElementById('mkHeroCtl');
      if (!w) {
        w = document.createElement('div'); w.id = 'mkHeroCtl';
        var h = document.createElement('button'); h.type = 'button'; h.id = 'heroHold'; h.setAttribute('aria-label', tr('Pause')); h.innerHTML = SVG(IC.pause); w.appendChild(h);
        h.addEventListener('click', function (e) { e.stopPropagation(); var hold = !S.heroHold; S.heroHold = hold; var hr = document.getElementById('hero'); if (hr) hr.classList.toggle('mk-hold', hold); h.innerHTML = SVG(hold ? IC.play : IC.pause); h.setAttribute('aria-label', tr(hold ? 'Play' : 'Pause')); });
      }
      if (dots.parentNode !== w) { dots.parentNode.insertBefore(w, dots); w.appendChild(dots); }
      if (!hero.contains(w)) hero.appendChild(w);
    };
    ctl(); if (hero && window.MutationObserver) new MutationObserver(ctl).observe(hero, { childList: true });
    // highlight follows the open section
    var tabs = document.getElementById('tabs');
    var mark = function () { var v = (typeof S !== 'undefined' && S.view) || 'home'; [].forEach.call(nav.querySelectorAll('button'), function (b) { var k = b.getAttribute('data-ph'); var on = k === v || (k === 'explore' && (v === 'discover' || v === 'movie' || v === 'series' || v === 'browse')); b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); R.classList.toggle('mk-ph-home', v === 'home'); };
    if (tabs && window.MutationObserver) new MutationObserver(mark).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'] });
    mark();
    // banner colour
    var bg = document.getElementById('heroBg');
    if (bg && window.MutationObserver) { new MutationObserver(amb).observe(bg, { childList: true }); amb(); }
    core(); paintBadge(); /* 3.26.2 the panel itself is made for every device (core) */
    setTimeout(check, 4000);
  }

  var ambUrl = '';
  function amb() {
    var bg = document.getElementById('heroBg'), im = bg && bg.lastElementChild; if (!im || !im.src || im.src === ambUrl || /^data:/.test(im.src)) return;
    ambUrl = im.src; var u = im.src, x = new Image(); x.crossOrigin = 'anonymous'; x.decoding = 'async';
    x.onload = function () {
      if (u !== ambUrl) return; var c = null;
      try { if (typeof AmbientArt !== 'undefined' && AmbientArt.colors) c = AmbientArt.colors(x); } catch (e) {}
      if (!c || !c[0]) return; var k = c[0], m = Math.max(k[0], k[1], k[2]) || 1, f = Math.min(.42, 96 / m);
      R.style.setProperty('--mk-amb', Math.round(k[0] * f) + ',' + Math.round(k[1] * f) + ',' + Math.round(k[2] * f));
    };
    x.src = u.replace(/\/t\/p\/(w1280|original|w780)\//, '/t/p/w300/');
  }

  /* updates for series you follow: new episodes and new seasons from the last 14 days. Uses the catalog's own details
     (engine.fetchMeta), checked at most every 6 hours; nothing leaves the device except those detail requests. */
  var nt = null, KEY = 'mkc:ntCache', SEEN = 'mkc:ntSeen', DAY = 864e5;
  var get = function (k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  var put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  function follows() {
    var out = [], seen = {};
    var add = function (id, name, poster) { if (!id || seen[id] || out.length >= 24) return; seen[id] = 1; out.push({ id: id, name: name, poster: poster }); };
    try { Object.keys(S.progress || {}).map(function (k) { return S.progress[k]; }).filter(function (p) { return p && p.type === 'series'; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).forEach(function (p) { add(p.metaId, p.name, p.poster); }); } catch (e) {}
    try { (S.watchlist || []).forEach(function (m) { if (m && m.type === 'series') add(m.id, m.name, m.poster); }); } catch (e) {}
    return out;
  }
  function epItems(now) {
    var list = follows(), items = [], i = 0;
    return new Promise(function (done) {
      var next = function () {
        if (i >= list.length) return done(items);
        var f = list[i++];
        Promise.resolve(engine.fetchMeta('series', f.id)).then(function (m) {
          var vs = (m && m.videos) || [], best = null;
          vs.forEach(function (v) {
            var at = Date.parse(v.released || v.firstAired || ''); if (!at || at > now || now - at > 14 * DAY || !v.season) return;
            if (!best || at > best.at) best = { at: at, v: v };
          });
          if (best) {
            var v = best.v, first = +v.episode === 1 && +v.season > 1;
            items.push({ kind: first ? 'season' : 'ep', id: f.id, name: (m && m.name) || f.name, poster: (m && m.poster) || f.poster, vid: v.id || (f.id + ':' + v.season + ':' + v.episode), s: +v.season, e: +v.episode, title: v.name || v.title || '', at: best.at, season: first });
          }
        }).catch(function () {}).then(function () { setTimeout(next, 250); });
      };
      next();
    });
  }
  /* films you watched, are watching or saved (newest first, up to 20) */
  function films() {
    var out = [], seen = {};
    var add = function (id, name) { if (!/^tt\d{5,10}$/.test(id || '') || seen[id] || out.length >= 20) return; seen[id] = 1; out.push({ id: id, name: name || '' }); };
    try { Object.keys(S.progress || {}).map(function (k) { return S.progress[k]; }).filter(function (p) { return p && p.type === 'movie'; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).forEach(function (p) { add(p.metaId, p.name); }); } catch (e) {}
    try { (S.watchlist || []).forEach(function (m) { if (m && m.type === 'movie') add(m.id, m.name); }); } catch (e) {}
    try { var w = watchedMap(); Object.keys(w).filter(function (k) { return /^tt\d+$/.test(k); }).sort(function (a, b) { return w[b] - w[a]; }).forEach(function (k) { add(k); }); } catch (e) {}
    return out;
  }
  /* the other films in a film's series: your own TMDB key if you have one, else MKCinema's shared lookup */
  function coll(tt) {
    var cache = get('mkc:ntColl', {}), hit = cache[tt];
    if (hit && Date.now() - hit.at < 3 * DAY) return Promise.resolve(hit);
    var save = function (r) { cache = get('mkc:ntColl', {}); cache[tt] = { at: Date.now(), name: r.name || '', parts: r.parts || [] }; var ks = Object.keys(cache); if (ks.length > 80) ks.sort(function (a, b) { return cache[a].at - cache[b].at; }).slice(0, ks.length - 80).forEach(function (k) { delete cache[k]; }); put('mkc:ntColl', cache); return cache[tt]; };
    var p;
    if (typeof TMDB !== 'undefined' && TMDB.key()) {
      p = TMDB.find(tt).then(function (f) {
        var mv = f && (f.movie_results || [])[0]; if (!mv) return { name: '', parts: [] };
        return TMDB.get('movie/' + mv.id).then(function (d) {
          var c = d && d.belongs_to_collection; if (!c) return { name: '', parts: [] };
          return TMDB.get('collection/' + c.id).then(function (col) {
            var now = Date.now(), parts = ((col && col.parts) || []).slice(0, 40).map(function (x) { return { id: x.id, title: x.title || '', date: x.release_date || '', poster: x.poster_path || '', tt: '' }; });
            var recent = parts.filter(function (x) { var at = Date.parse(x.date); return at && at > now - 120 * DAY && at < now + 60 * DAY; }).slice(0, 4);
            return Promise.all(recent.map(function (x) { return TMDB.get('movie/' + x.id + '/external_ids').then(function (e) { if (e && /^tt\d+$/.test(e.imdb_id || '')) x.tt = e.imdb_id; }, function () {}); })).then(function () { return { name: (col && col.name) || '', parts: parts }; });
          });
        });
      });
    } else if (typeof MetaBackup !== 'undefined' && MetaBackup.relay) p = MetaBackup.relay('coll', { tt: tt }).then(function (j) { return j && Array.isArray(j.parts) ? j : { name: '', parts: [] }; });
    else return Promise.resolve(null);
    // an older shared lookup without this answer, or no network: try again in 3 days
    return p.then(save, function () { return save({ name: '', parts: [] }); });
  }
  function filmItems(now) {
    var list = films(), items = [], got = {}, i = 0;
    return new Promise(function (done) {
      var next = function () {
        if (i >= list.length) return done(items);
        var f = list[i++];
        coll(f.id).then(function (c) {
          ((c && c.parts) || []).forEach(function (x) {
            var at = Date.parse(x.date); if (!x.tt || got[x.tt] || x.tt === f.id || !at || at > now || now - at > 60 * DAY) return;
            try { if (isWatched(x.tt)) return; } catch (e) {}
            got[x.tt] = 1; items.push({ kind: 'film', id: x.tt, name: x.title, poster: x.poster ? 'https://image.tmdb.org/t/p/w185' + x.poster : '', sub: c.name || '', at: at });
          });
        }).catch(function () {}).then(function () { setTimeout(next, 200); });
      };
      next();
    });
  }
  /* 4K copies: saved films you haven't watched, asked of your own stream addons once a day (up to 8 films). The first
     look only notes what is there; a 4K copy that turns up later is news. */
  var K4 = /(^|[^a-z0-9])(2160p|4k|uhd)([^a-z0-9]|$)/i;
  function fourK(now) {
    if (typeof engine === 'undefined' || !engine.fetchStreams || !(engine.addons || []).length) return Promise.resolve([]);
    var st = get('mkc:nt4k', {}), list = [], items = [];
    try { (S.watchlist || []).forEach(function (m) { if (m && m.type === 'movie' && /^tt\d+$/.test(m.id) && list.length < 8 && !isWatched(m.id) && !(st[m.id] && st[m.id].k)) list.push(m); }); } catch (e) {}
    list = list.filter(function (m) { return !st[m.id] || now - st[m.id].at > DAY; });
    var i = 0;
    return new Promise(function (done) {
      var next = function () {
        if (i >= list.length) { var ks = Object.keys(st); if (ks.length > 120) ks.sort(function (a, b) { return st[a].at - st[b].at; }).slice(0, ks.length - 120).forEach(function (k) { delete st[k]; }); put('mkc:nt4k', st); return done(items); }
        var m = list[i++];
        Promise.resolve(engine.fetchStreams('movie', m.id)).then(function (r) {
          var ss = (r && r.streams) || [], has = ss.some(function (x) { return K4.test([x.name, x.title, x.description].join(' ')); });
          if (!ss.length) return; // nothing answered: ask again tomorrow, no verdict
          var was = st[m.id]; st[m.id] = { k: has ? 1 : 0, at: Date.now() };
          if (has && was && !was.k) items.push({ kind: '4k', id: m.id, name: m.name, poster: m.poster, at: Date.now() });
        }).catch(function () {}).then(function () { setTimeout(next, 1500); });
      };
      next();
    });
  }
  function check(force) {
    if (typeof engine === 'undefined' || !engine.fetchMeta || check.busy) return;
    var c = get(KEY, { at: 0, items: [] }); if (!force && Date.now() - c.at < 6 * 36e5) { paintBadge(); return; }
    check.busy = true; var now = Date.now(), items = [];
    var add = function (a) { items = items.concat(a || []); };
    epItems(now).then(add).then(function () { return filmItems(now).then(add); }).then(function () { return fourK(now).then(add); }).catch(function () {}).then(function () {
      // a 4K copy or a new film is news once: keep it for 14 days
      (c.items || []).forEach(function (x) { if ((x.kind === '4k' || x.kind === 'film') && now - x.at < 14 * DAY && !items.some(function (y) { return y.kind === x.kind && y.id === x.id; })) items.push(x); });
      items.sort(function (a, b) { return b.at - a.at; }); put(KEY, { at: Date.now(), items: items.slice(0, 30) }); check.busy = false;
      if (nt && nt.classList.contains('open')) { paint(); put(SEEN, Math.max.apply(null, [get(SEEN, 0)].concat(items.map(function (x) { return x.at; })))); }
      paintBadge();
    });
  }
  /* 3.26.2 one place for news: notices that used to pop up on screen by themselves (friend messages, Out now reminders,
     app updates, What's new, score alerts, finished recordings, the owner's notice, effects turned down) land here, in
     the same panel as the series updates, and light the bell until it is opened. The bell is in the corner pill on
     phones and tablets, in the side menu on TVs and computers, and in the top bar's menu (Easy bar) when the top menu is used.
     Pop-ups that need you now (errors, calls, the answer to something you just did) are unchanged.
     Rollback on one device: localStorage mkc:ntInboxOff=1 (every notice pops up again). */
  var NOTES = 'mkc:ntNotes', inboxOff = false;
  try { inboxOff = localStorage.getItem('mkc:ntInboxOff') === '1'; } catch (e) {}
  var isTv = function () { try { return !!IS_TV; } catch (e) { return R.classList.contains('tv'); } };
  function notes() { var l = get(NOTES, []), now = Date.now(); return (Array.isArray(l) ? l : []).filter(function (x) { return x && x.at && now - x.at < 14 * DAY; }); }
  /* n: { key, ic (icon name), tag, text, sub, poster, go: { a: 'wn'|'set'|'friends'|'detail'|'view', ... }, renew }.
     The same key replaces the older note; it lights the bell again only with renew (a new score), so a check that runs
     every half hour never re-lights it for the same update. */
  function take(n) {
    if (inboxOff || !n || !n.text) return false;
    try {
      var l = notes(), k = String(n.key || n.text), old = null;
      l = l.filter(function (x) { if (x.key === k) { old = x; return false; } return true; });
      var it = { kind: n.kind === 'ep' ? 'ep' : 'note', key: k, ic: n.ic || 'bell', tag: n.tag || '', text: String(n.text).slice(0, 300), sub: String(n.sub || '').slice(0, 200), name: n.name || '', poster: n.poster || '', go: n.go || null, at: old && !n.renew ? old.at : Date.now() };
      if (it.kind === 'ep') { it.id = n.id; it.vid = n.vid; it.s = n.s; it.e = n.e; it.title = n.title || ''; it.season = +n.e === 1 && +n.s > 1; }
      l.unshift(it); l.sort(function (a, b) { return b.at - a.at; }); put(NOTES, l.slice(0, 40));
    } catch (e) { return false; }
    if (shown()) { paint(); markSeen(); } else paintBadge();
    return true;
  }
  function all() {
    var c = get(KEY, { items: [] }), it = (c.items || []).slice(), vids = {};
    it.forEach(function (x) { if (x.vid) vids[x.vid] = 1; });
    notes().forEach(function (x) { if (x.kind === 'ep' && vids[x.vid]) return; it.push(x); });
    return it.sort(function (a, b) { return b.at - a.at; });
  }
  var lastSeen = 0; // what was seen before this opening: rows newer than it keep their dot while the panel is open
  function markSeen() { put(SEEN, Math.max.apply(null, [get(SEEN, 0)].concat(all().map(function (x) { return x.at; })))); }
  function shown() { var L = document.getElementById('mkNtL'); return !!(nt && nt.classList.contains('open')) || !!(L && !L.hidden); }
  function core() {
    if (nt) return; nt = document.createElement('div'); nt.id = 'mkNt'; nt.setAttribute('role', 'dialog'); nt.setAttribute('aria-label', tr('Notifications')); document.body.appendChild(nt);
    document.addEventListener('click', function (e) { if (nt.classList.contains('open') && !nt.contains(e.target) && !(e.target.closest && e.target.closest('.mk-ntb'))) closeNt(); }, true);
    addEventListener('keydown', function (e) { if (e.key !== 'Escape' || !nt.classList.contains('open')) return; var b = document.querySelector('.mk-ntb[aria-expanded=true]'); closeNt(); e.stopPropagation(); try { if (b && b.getClientRects().length) b.focus(); } catch (x) {} }, true);
    addEventListener('popstate', closeNt);
    pillBell(); paintBadge();
  }
  // the bell in the corner pill (phones, tablets) and at the start of the bottom pill of narrow windows
  function pillBell() {
    var pill = document.getElementById('mkPill'); if (!pill || document.getElementById('mkNtBtn')) return;
    var bell = document.createElement('button'); bell.type = 'button'; bell.id = 'mkNtBtn'; bell.className = 'mk-ntb'; bell.setAttribute('data-nav', ''); bell.setAttribute('aria-haspopup', 'dialog'); bell.setAttribute('aria-expanded', 'false'); bell.setAttribute('aria-label', tr('Notifications'));
    bell.innerHTML = SVG(IC.bell); pill.insertBefore(bell, pill.firstChild);
    bell.addEventListener('click', function (e) { e.stopPropagation(); toggle(bell); });
  }
  function seatBtn() {
    var pill = document.getElementById('mkPill'); if (!pill) return;
    var b = document.getElementById('mkSeatBtn'), s = null, av = '';
    try { if (typeof Seats !== 'undefined' && Seats.list().length) { s = Seats.cur(); av = Seats.avatar(s); } } catch (e) { av = ''; }
    if (!b) {
      if (!av) return;
      b = document.createElement('button'); b.type = 'button'; b.id = 'mkSeatBtn'; b.setAttribute('data-nav', ''); b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', function (e) { e.stopPropagation(); closeNt(); try { Seats.pick({ force: true }); } catch (x) {} });
      pill.appendChild(b);
    }
    b.hidden = !av; if (!av) return;
    b.innerHTML = av; b.setAttribute('aria-label', (s.name || '') + ' · ' + tr('Who’s watching?')); b.title = s.name || '';
  }
  function toggle(from) { if (shown()) closeNt(); else openNt(from); }
  var MK = window.MkNt = { take: take, open: function (f) { core(); openNt(f); }, close: function () { closeNt(); }, toggle: function (f) { core(); toggle(f); }, has: function () { return unseen(); }, badge: function () { paintBadge(); }, check: function () { check(true); } };
  function unseen() { var s = get(SEEN, 0); return all().some(function (x) { return x.at > s; }); }
  function paintBadge() {
    var has = unseen(); MK.unseen = has;
    [].forEach.call(document.querySelectorAll('.mk-ntb'), function (b) { b.classList.toggle('has', has); });
  }
  function when(at) { var d = Math.round((Date.now() - at) / DAY); return d <= 0 ? tr('Today') : d === 1 ? tr('Yesterday') : new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function row(x, k, s) {
    var dot = x.at > s ? '<i class="nt-new" aria-hidden="true"></i>' : '';
    if (x.kind === 'note') {
      return '<button type="button" class="nt-it nt-note" data-nav data-k="' + k + '"><span class="nt-ic"><i data-lucide="' + esc2(x.ic || 'bell') + '"></i></span>' +
        '<span class="nt-tx">' + (x.tag ? '<em>' + esc2(tr(x.tag)) + '</em>' : '') + '<b>' + esc2(tr(x.text)) + '</b>' + (x.sub ? '<span class="nt-sub">' + esc2(tr(x.sub)) + '</span>' : '') + '<span>' + esc2(when(x.at)) + '</span></span>' + dot + '</button>';
    }
    return '<button type="button" class="nt-it" data-nav data-k="' + k + '">' + (x.poster ? '<img src="' + esc2(x.poster) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '<img alt="">') +
      '<span class="nt-tx"><em>' + esc2(x.kind === '4k' ? tr('Now in 4K') : x.kind === 'film' ? tr('New film in a series') : x.season ? tr('New season') : tr('New episode')) + '</em><b>' + esc2(x.name) + '</b><span>' + esc2(x.kind === '4k' ? when(x.at) : x.kind === 'film' ? (x.sub ? x.sub + ' · ' : '') + when(x.at) : 'S' + x.s + ' · E' + x.e + (x.title ? ' · ' + x.title : '') + ' · ' + when(x.at)) + '</span></span>' + dot + '</button>';
  }
  function act(x) {
    var g = x.go || {};
    try {
      if (x.kind === '4k' || x.kind === 'film') { openDetail({ id: x.id, type: 'movie', name: x.name, poster: x.poster }); return true; }
      if (x.kind !== 'note') { openDetail({ id: x.id, type: 'series', name: x.name, poster: x.poster }, { videoId: x.vid }); return true; }
      if (g.a === 'wn' && typeof WhatsNew !== 'undefined') { (WhatsNew.card || WhatsNew.open).call(WhatsNew, g.p || ''); return true; }
      if (g.a === 'set') { openSettings(g.s); return true; }
      if (g.a === 'friends' && typeof Friends !== 'undefined') { Friends.open(g.id || undefined); return true; }
      if (g.a === 'detail' && g.id) { openDetail({ id: g.id, type: g.t || 'movie', name: x.name || '' }); return true; }
      if (g.a === 'view' && g.v) { go(g.v); return true; }
    } catch (e) {}
    return false;
  }
  function paint(into) {
    var box = into || (document.getElementById('mkNtL') && !document.getElementById('mkNtL').hidden ? X8.body('mkNtL') : nt); if (!box) return;
    var s = into || shown() ? lastSeen : get(SEEN, 0), it = all();
    var h = '<h2' + (box === nt ? '' : ' class="x8-h"') + '>' + esc2(tr('Notifications')) + '</h2>';
    if (!it.length) h += '<div class="nt-empty">' + SVG(IC.bell) + '<b>' + esc2(tr('Nothing new')) + '</b>' + esc2(tr('New episodes, new seasons, 4K copies and new films in a series, for the titles you watch or saved.')) + '</div>';
    else h += '<div class="nt-list">' + it.map(function (x, k) { return row(x, k, s); }).join('') + '</div>';
    box.innerHTML = h; try { icons(); } catch (e) {}
    [].forEach.call(box.querySelectorAll('.nt-it'), function (b) { b.addEventListener('click', function () { var x = it[+b.getAttribute('data-k')]; if (!x) return; var can = x.kind !== 'note' || (x.go && x.go.a); if (!can) return; closeNt(); act(x); }); });
  }
  function openNt(from) {
    core(); if (!nt) return; lastSeen = get(SEEN, 0);
    if (isTv() && typeof X8 !== 'undefined') {
      // TVs: the house pop-up, so the remote, OK and Back work as in every other panel
      var L = X8.layer('mkNtL', { label: 'Notifications', icon: 'bell' }); var m = L.querySelector('.x8-modal'); if (m) m.classList.add('nt-x8');
      paint(X8.body('mkNtL')); X8.open('mkNtL'); markSeen(); setTimeout(paintBadge, 600);
      setTimeout(function () { var f = document.querySelector('#mkNtL .nt-it') || document.querySelector('#mkNtL [data-x8close]'); try { if (f) Nav.focus(f, true); } catch (e) {} }, 80);
    } else {
      R.classList.toggle('mk-nt-side', !!(from && from.closest && from.closest('#mkSide')));
      R.classList.toggle('mk-nt-dock', !!(from && from.closest && from.closest('.dock-wrap')));
      R.classList.toggle('mk-nt-pill', !!(from && from.closest && from.closest('#mkPill')) && !R.classList.contains('mk-ph'));
      paint(nt); nt.classList.add('open');
      [].forEach.call(document.querySelectorAll('.mk-ntb'), function (b) { b.setAttribute('aria-expanded', 'true'); });
      markSeen(); setTimeout(paintBadge, 600);
      var f = nt.querySelector('.nt-it'); if (f && (document.body.classList.contains('kbd') || R.classList.contains('mk-kb'))) f.focus();
    }
    if (Date.now() - (get(KEY, { at: 0 }).at || 0) > 36e5) check(true);
  }
  function closeNt() {
    var L = document.getElementById('mkNtL'); if (L && !L.hidden) try { X8.close('mkNtL'); } catch (e) {}
    if (!nt || !nt.classList.contains('open')) return; nt.classList.remove('open');
    [].forEach.call(document.querySelectorAll('.mk-ntb'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  var go2 = function () { fit(); core(); addEventListener('resize', fit); setTimeout(fit, 1500); setTimeout(fit, 5000); setTimeout(function () { if (!P.on) check(); }, isTv() ? 30000 : 20000); }; /* 3.26.2 updates on every device */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go2); else go2();
})();

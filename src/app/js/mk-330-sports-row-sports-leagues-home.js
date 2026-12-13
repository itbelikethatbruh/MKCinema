/* 3.30 Sports row on Home: a row of leagues (NFL, NBA, MLB, NHL, Formula 1, UFC, the big football leagues and more).
   A tile opens the Sports match centre on that league: its games, live scores, tables, and Watch, which finds the
   game on the person's own channels. MKCinema ships no streams; scores come from the public scoreboard feed the
   match centre already uses. Pictures are drawn here (field lines per sport), no league logos.
   - Leagues in season come first; leagues of the viewer's own country come first in that group (cricket first of all
     where cricket is the big sport).
   - A Live tag shows on a league with a game on now (any league shown, in season or not). Checked only while the row is on screen, at most every
     5 minutes, after the lazy Sports code is in, never in Snappy mode.
   - Choose (the sliders button) hides single leagues (CFG.srHide, synced with the account).
   - The row switches off in Settings › Home ("Sports") and moves, renames or hides in Arrange Home (key "sports").
   - Kids seats get no row (the match centre is not on kids seats).
   Rollback: localStorage mkc:sportsRowOff=1. */
(() => {
  if (window.MkSportsRow) return;
  try { if (localStorage.getItem('mkc:sportsRowOff') === '1') return; } catch (e) { /* storage off */ }
  if (typeof CFG === 'undefined' || typeof Store === 'undefined') return;
  if (typeof CFG_DEFAULTS === 'object' && !('srHide' in CFG_DEFAULTS)) CFG_DEFAULTS.srHide = [];
  if (!Array.isArray(CFG.srHide)) CFG.srHide = [];
  const ok = (fn, d) => { try { return fn(); } catch (e) { return d; } };
  const h = (s) => ok(() => esc(s), String(s == null ? '' : s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
  const lite = () => document.documentElement.classList.contains('lite');
  /* [scoreboard path, name, sport, colour, months in season, country (or a list of countries)] */
  const CRICKET_LANDS = ['in', 'pk', 'bd', 'lk', 'af', 'np', 'au', 'nz', 'za', 'zw', 'gb', 'ie', 'ae', 'jm', 'tt', 'bb', 'gy'];
  const L = [
    ['football/nfl', 'NFL', 'af', '#1f3a7c', [9, 10, 11, 12, 1, 2], 'us'],
    ['basketball/nba', 'NBA', 'bb', '#a3441d', [10, 11, 12, 1, 2, 3, 4, 5, 6], 'us'],
    ['baseball/mlb', 'MLB', 'base', '#1d5c45', [3, 4, 5, 6, 7, 8, 9, 10], 'us'],
    ['hockey/nhl', 'NHL', 'ih', '#245a82', [10, 11, 12, 1, 2, 3, 4, 5, 6], 'us'],
    ['racing/f1', 'Formula 1', 'mot', '#9a1414', [3, 4, 5, 6, 7, 8, 9, 10, 11], ''],
    ['mma/ufc', 'UFC', 'mma', '#6e1218', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], ''],
    ['soccer/eng.1', 'Premier League', 'fb', '#4a1f6e', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'gb'],
    ['soccer/uefa.champions', 'Champions League', 'fb', '#10306a', [9, 10, 11, 12, 1, 2, 3, 4, 5], ''],
    ['soccer/esp.1', 'LaLiga', 'fb', '#8a1f2c', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'es'],
    ['soccer/ita.1', 'Serie A', 'fb', '#124c86', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'it'],
    ['soccer/ger.1', 'Bundesliga', 'fb', '#8c1d1d', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'de'],
    ['soccer/fra.1', 'Ligue 1', 'fb', '#1e3270', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'fr'],
    ['soccer/usa.1', 'MLS', 'fb', '#1f4f72', [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'us'],
    ['soccer/mex.1', 'Liga MX', 'fb', '#165a3b', [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12], 'mx'],
    ['soccer/uefa.europa', 'Europa League', 'fb', '#7a4a10', [9, 10, 11, 12, 2, 3, 4, 5], ''],
    ['basketball/wnba', 'WNBA', 'bb', '#b85a1f', [5, 6, 7, 8, 9, 10], 'us'],
    ['football/college-football', 'College football', 'af', '#5a2b6e', [8, 9, 10, 11, 12, 1], 'us'],
    ['basketball/mens-college-basketball', 'College basketball', 'bb', '#7a3c17', [11, 12, 1, 2, 3, 4], 'us'],
    ['soccer/eng.2', 'Championship', 'fb', '#383e86', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'gb'],
    ['soccer/ned.1', 'Eredivisie', 'fb', '#ac521c', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'nl'],
    ['soccer/por.1', 'Primeira Liga', 'fb', '#105a3e', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'pt'],
    ['soccer/sco.1', 'Scottish Premiership', 'fb', '#2b306e', [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], 'gb'],
    // 3.30.1: cricket is played all year somewhere; it leads in the countries that play it most
    ['cricket', 'Cricket', 'cr', '#2f5f22', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], CRICKET_LANDS],
  ];
  /* most watched first; outside the US and Canada football leads */
  const US = ['football/nfl', 'basketball/nba', 'baseball/mlb', 'hockey/nhl', 'football/college-football', 'basketball/mens-college-basketball', 'racing/f1', 'mma/ufc', 'soccer/usa.1', 'soccer/eng.1', 'soccer/uefa.champions', 'basketball/wnba', 'soccer/mex.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1', 'soccer/fra.1', 'soccer/uefa.europa', 'soccer/eng.2', 'soccer/ned.1', 'soccer/por.1', 'soccer/sco.1', 'cricket'];
  const WORLD = ['soccer/eng.1', 'soccer/uefa.champions', 'soccer/esp.1', 'racing/f1', 'basketball/nba', 'soccer/ita.1', 'soccer/ger.1', 'soccer/fra.1', 'mma/ufc', 'football/nfl', 'soccer/uefa.europa', 'baseball/mlb', 'hockey/nhl', 'soccer/usa.1', 'soccer/mex.1', 'soccer/ned.1', 'soccer/por.1', 'soccer/eng.2', 'soccer/sco.1', 'basketball/wnba', 'football/college-football', 'basketball/mens-college-basketball'];
  WORLD.splice(WORLD.indexOf('mma/ufc'), 0, 'cricket');
  const SPORT = { af: 'American football', bb: 'Basketball', ih: 'Ice hockey', base: 'Baseball', fb: 'Football', mma: 'Fight sports', mot: 'Motorsport', cr: 'Cricket' };
  /* field lines, drawn in a 320 x 180 box */
  const yard = []; for (let x = 40; x <= 280; x += 24) yard.push(`M${x} 20v140`);
  const hash = []; for (let x = 52; x < 280; x += 24) hash.push(`M${x} 66v6M${x} 108v6`);
  const ART = {
    af: `<rect x="10" y="20" width="300" height="140" rx="2"/><path d="${yard.join('')}"/><path d="${hash.join('')}" opacity=".7"/><path d="M10 20h30v140H10zM280 20h30v140h-30z" fill="currentColor" fill-opacity=".07"/>`,
    bb: '<rect x="10" y="18" width="300" height="144" rx="2"/><path d="M160 18v144"/><circle cx="160" cy="90" r="22"/><circle cx="160" cy="90" r="7"/><path d="M10 64h58v52H10M310 64h-58v52h58"/><circle cx="68" cy="90" r="20"/><circle cx="252" cy="90" r="20"/><path d="M10 30h24a64 64 0 0 1 0 120H10M310 30h-24a64 64 0 0 0 0 120h24"/>',
    ih: '<rect x="10" y="18" width="300" height="144" rx="46"/><path d="M160 18v144"/><path d="M118 18v144M202 18v144" stroke-width="3" opacity=".8"/><circle cx="160" cy="90" r="20"/><circle cx="62" cy="56" r="15"/><circle cx="62" cy="124" r="15"/><circle cx="258" cy="56" r="15"/><circle cx="258" cy="124" r="15"/><path d="M30 18v144M290 18v144" opacity=".7"/><path d="M30 80a10 10 0 0 1 0 20M290 80a10 10 0 0 0 0 20"/>',
    base: '<path d="M160 168 98 106l62-62 62 62z"/><path d="M160 168 30 38M160 168 290 38"/><path d="M30 38A184 184 0 0 1 290 38" opacity=".8"/><circle cx="160" cy="112" r="9"/><path d="M155 163h10v10h-10zM93 101h10v10H93zM155 39h10v10h-10zM217 101h10v10h-10z" fill="currentColor" fill-opacity=".35"/>',
    fb: '<rect x="10" y="18" width="300" height="144" rx="2"/><path d="M160 18v144"/><circle cx="160" cy="90" r="24"/><circle cx="160" cy="90" r="2.5" fill="currentColor"/><path d="M10 48h46v84H10M10 70h16v40H10M310 48h-46v84h46M310 70h-16v40h16"/><path d="M56 76a16 16 0 0 1 0 28M264 76a16 16 0 0 0 0 28"/>',
    mma: '<path d="M131 20h58l41 41v58l-41 41h-58l-41-41V61z"/><path d="M135 30h50l35 35v50l-35 35h-50l-35-35V65z" opacity=".7"/><path d="M160 20v10M160 150v10M90 90h10M220 90h10" opacity=".7"/>',
    cr: '<ellipse cx="160" cy="90" rx="150" ry="80"/><ellipse cx="160" cy="90" rx="86" ry="52" stroke-dasharray="5 6" opacity=".7"/><rect x="150" y="62" width="20" height="56" fill="currentColor" fill-opacity=".1"/><path d="M146 70h28M146 110h28"/><path d="M156 64v-6M160 64v-6M164 64v-6M156 116v6M160 116v6M164 116v6" stroke-width="2"/>',
    mot: '<path d="M-10 150C40 150 60 60 120 60s70 70 120 70 60-80 100-80" stroke-width="16" stroke-opacity=".35" stroke-linecap="round"/><path d="M-10 150C40 150 60 60 120 60s70 70 120 70 60-80 100-80" stroke-dasharray="6 8"/><path d="M262 14h12v12h-12zM286 14h12v12h-12zM274 26h12v12h-12zM298 26h12v12h-12zM262 38h12v12h-12zM286 38h12v12h-12z" fill="currentColor" fill-opacity=".45" stroke="none"/>',
  };
  const SR = window.MkSportsRow = {
    live: {}, at: 0, busy: false, io: null, seen: false, ioT: 0,
    on() { return typeof Layout === 'undefined' || Layout.shows('sports'); },
    kids() { return ok(() => typeof Seats !== 'undefined' && Seats.kids(), false); },
    hidden() { return Array.isArray(CFG.srHide) ? CFG.srHide : []; },
    region() { const l = ok(() => (navigator.languages && navigator.languages[0]) || navigator.language, '') || ''; const m = /[-_]([a-z]{2})\b/i.exec(l); return m ? m[1].toLowerCase() : ''; },
    inSeason(lg, m) { return lg[4].indexOf(m) >= 0; },
    /* leagues in season first, the viewer's country first in each group, then the base order */
    list(all) {
      const r = this.region(), base = r === 'us' || r === 'ca' ? US : WORLD, m = new Date().getMonth() + 1, hide = all ? [] : this.hidden();
      const near = (lg) => (Array.isArray(lg[5]) ? (lg[5].indexOf(r) >= 0 ? -1 : 1) : (lg[5] && lg[5] === r ? 0 : 1));
      return L.filter((lg) => hide.indexOf(lg[0]) < 0).sort((a, b) => ((this.inSeason(b, m) ? 1 : 0) - (this.inSeason(a, m) ? 1 : 0)) || (near(a) - near(b)) || (base.indexOf(a[0]) - base.indexOf(b[0])));
    },
    tile(lg, i) {
      const [path, name, sp, c] = lg, long = name.length > 12;
      return `<button type="button" class="uni-card br-tile br-word-tile sr-tile sr-${sp}${long ? ' sr-long' : ''}" style="--i:${i};--sr:${c}" data-nav data-srlg="${h(path)}" aria-label="${h(name)}">`
        + `<svg class="sr-art" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${ART[sp] || ''}</svg>`
        + `<span class="sr-live${this.live[path] ? ' on' : ''}" aria-hidden="${this.live[path] ? 'false' : 'true'}"><i></i>Live</span>`
        + `<span class="br-float"><span class="br-word" translate="no">${h(name)}</span></span><span class="br-cap"><i>${h(SPORT[sp] || '')}</i><b translate="no">${h(name)}</b></span></button>`;
    },
    section() {
      const sec = document.createElement('section');
      sec.className = 'row br-row sr-row'; sec.id = 'srRow'; sec.dataset.rk = 'sports'; sec.dataset.brRank = '3.6';
      sec.innerHTML = `<div class="row-head"><h2 class="row-title">Sports</h2><button class="row-more br-edit" type="button" data-nav data-sr-edit aria-label="Choose what shows" title="Choose what shows"><i data-lucide="sliders-horizontal"></i></button><button class="row-more" type="button" data-nav data-sr-all>See all<i data-lucide="chevron-right"></i></button></div>`
        + `<div class="rail br-rail">${this.list().map((lg, i) => this.tile(lg, i)).join('')}</div>`;
      sec.addEventListener('click', (e) => {
        const t = e.target.closest && e.target.closest('[data-srlg],[data-sr-all],[data-sr-edit]'); if (!t || !sec.contains(t)) return;
        if (t.hasAttribute('data-sr-edit')) this.choose(); else this.open(t.dataset.srlg || '');
      });
      ok(() => icons());
      if (typeof HomeLazy !== 'undefined' && HomeLazy.park) ok(() => HomeLazy.park(sec));
      this.watch(sec);
      return sec;
    },
    place() {
      const rows = document.getElementById('homeRows'); if (!rows) return;
      let sec = document.getElementById('srRow');
      if (this.kids() || !this.on() || !this.list().length) { if (sec) sec.remove(); return; }
      if (!sec) sec = this.section();
      if (!sec.isConnected) {
        /* go straight to its own slot (after Universes) without re-sorting every other row */
        const rk = (el) => ok(() => SimpleHome.rank(el, false), 20);
        const at = [...rows.children].find((el) => el !== sec && rk(el) > 3.6);
        rows.insertBefore(sec, at || null);
        if (typeof Arrange !== 'undefined') ok(() => Arrange.apply(true));
        if (ok(() => IS_TV, false) && typeof Nav !== 'undefined') ok(() => Nav.settle());
      }
    },
    refresh() {
      const old = document.getElementById('srRow'); if (!old) { this.place(); return; }
      if (!this.list().length) { old.remove(); return; }
      const sec = this.section(); old.replaceWith(sec);
      if (typeof Arrange !== 'undefined') ok(() => Arrange.apply(true));
    },
    /* the match centre is lazy code: wait for it when a tile is pressed early */
    open(path) {
      try { Usage.add('feat', 'sportsRow'); } catch (e) { /* counts off */ }
      const go2 = () => {
        if (window.SportsLive) SportsLive.open(path || 'live');
        else if (typeof SportsPlus !== 'undefined') SportsPlus.open(path || undefined);
        else return false;
        return true;
      };
      if (go2()) return;
      ok(() => toast('Loading…', '', 1600));
      addEventListener('mkc:lazy', () => { go2(); }, { once: true });
    },
    /* Live tags: one scoreboard call per league shown, only while the row is on screen */
    watch(sec) {
      if (typeof IntersectionObserver === 'undefined') return;
      if (this.io) this.io.disconnect();
      // only once the row has stayed on screen for a moment and the page is idle: a quick scroll past, or a tap that opens
      // a title, never starts the calls
      this.io = new IntersectionObserver((es) => {
        this.seen = es.some((e) => e.isIntersecting); clearTimeout(this.ioT); if (!this.seen) return;
        this.ioT = setTimeout(() => { if (!this.seen) return; const go2 = () => { if (this.seen && this.quiet()) this.check(); }; if (window.requestIdleCallback) requestIdleCallback(go2, { timeout: 4000 }); else go2(); }, 2500);
      });
      this.io.observe(sec);
    },
    /* Home is on top: no title page, panel or player over it */
    quiet() { return ok(() => S.view === 'home', true) && ['detail', 'epSheet', 'player'].every((id) => { const e = document.getElementById(id); return !e || e.hidden; }); },
    check() {
      if (lite() || this.busy || Date.now() - this.at < 300000 || document.hidden) return;
      const run = () => {
        if (typeof SportsPlus === 'undefined' || !SportsPlus.j || !SportsPlus.API || this.busy || Date.now() - this.at < 300000) return;
        this.busy = true; this.at = Date.now();
        const want = this.list();
        // no date asked: the feed answers with each league's current game day, so a late game still counts after midnight
        // three at a time, the tags filling in as answers come; stops early if a title opens over Home
        const one = (lg) => (lg[0] === 'cricket' && SportsPlus.cricket ? SportsPlus.cricket(0).then((gs) => ({ events: gs.map((g) => ({ status: { type: { state: g.state } } })) })) : SportsPlus.j(`${SportsPlus.API}${lg[0]}/scoreboard`)).then((d) => { this.live[lg[0]] = (d.events || []).some((e) => e && e.status && e.status.type && e.status.type.state === 'in'); this.paint(); }, () => { /* this league keeps its tag */ });
        let i = 0; const lane = () => (i < want.length && this.quiet() ? one(want[i++]).then(lane) : Promise.resolve());
        Promise.all([lane(), lane(), lane()]).then(() => { this.busy = false; if (i < want.length) this.at = 0; });
      };
      if (typeof SportsPlus !== 'undefined') run(); else addEventListener('mkc:lazy', run, { once: true });
    },
    paint() {
      const sec = document.getElementById('srRow'); if (!sec) return;
      [...sec.querySelectorAll('[data-srlg]')].forEach((b) => { const t = b.querySelector('.sr-live'), on = !!this.live[b.dataset.srlg]; if (t) { t.classList.toggle('on', on); t.setAttribute('aria-hidden', on ? 'false' : 'true'); } });
    },
    /* Choose what shows: each league as a switch, like the Browse rows */
    choose() {
      if (typeof X8 === 'undefined') return;
      const el = X8.layer('srChoose', { label: 'Choose what shows', icon: 'sliders-horizontal', eyebrow: 'Home' }); if (!el) return;
      const draw = () => {
        const b = X8.body('srChoose'); if (!b) return;
        const off = this.hidden();
        b.innerHTML = '<h2 class="x8-h">Choose what shows</h2><p class="arr-sub">Tap a tile to hide it from Home or bring it back. Whole rows switch off in Settings › Home or in Arrange Home.</p>'
          + `<section class="br-pick-row"><h3>Sports<button class="btn btn-ghost btn-sm" type="button" data-nav data-sr-allon${off.length ? '' : ' disabled'}>Show all</button></h3><div class="br-pick">${this.list(true).map((lg) => `<button type="button" class="chip" data-nav data-sr-tg="${h(lg[0])}" aria-pressed="${off.indexOf(lg[0]) < 0}" translate="no">${h(lg[1])}</button>`).join('')}</div></section>`
          + '<div class="inrow arr-foot"><button class="btn btn-prime btn-sm" type="button" data-nav data-x8close><i data-lucide="check"></i>Done</button></div>';
        [...b.querySelectorAll('[data-sr-tg]')].forEach((c) => c.addEventListener('click', () => {
          const s = new Set(this.hidden()), k = c.dataset.srTg;
          if (s.has(k)) s.delete(k); else s.add(k);
          this.save([...s]); c.setAttribute('aria-pressed', String(!s.has(k)));
          const all = b.querySelector('[data-sr-allon]'); if (all) all.disabled = !s.size;
        }));
        const all = b.querySelector('[data-sr-allon]'); if (all) all.addEventListener('click', () => { this.save([]); draw(); });
        ok(() => icons());
        if (ok(() => IS_TV, false)) setTimeout(() => { const f = b.querySelector('[data-sr-tg]'); if (f) ok(() => Nav.focus(f, true)); }, 60);
      };
      draw(); X8.open('srChoose');
    },
    save(list) {
      ok(() => setCfg('srHide', list, { silent: true }), null); CFG.srHide = list;
      if (typeof Account !== 'undefined' && Account.schedule) ok(() => Account.schedule());
      this.refresh();
    },
    init() {
      if (typeof HOME_ROWS !== 'undefined' && !HOME_ROWS.some((r) => r[0] === 'sports')) HOME_ROWS.push(['sports', 'Sports']);
      if (typeof S !== 'undefined' && S.view === 'home') this.place();
    },
  };
  SR.init();
})();

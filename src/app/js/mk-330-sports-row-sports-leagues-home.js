/* 3.30 Sports row on Home: a row of leagues (NFL, NBA, MLB, NHL, Formula 1, UFC, the big football leagues and more).
   A tile opens the Sports match centre on that league: its games, live scores, tables, and Watch, which finds the
   game on the person's own channels. MKCinema ships no streams; scores come from the public scoreboard feed the
   match centre already uses. Pictures are drawn here (sport-specific illustrations), no league logos.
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
  /* Cropped, side-lit equipment. Each gradient belongs to one league, including when the row is reordered. */
  const seam = '<path fill="none" d="M-44-78Q26 0-44 78M44-78Q-26 0 44 78"/>';
  const art = {
    bb: '<circle r="90"/><path fill="none" d="M-90 0H90M0-90V90M-60-67Q-8 0-60 67M60-67Q8 0 60 67"/>',
    base: '<circle r="90"/>' + seam + '<g stroke-dasharray="2 5" stroke-width="12">' + seam + '</g>',
    cr: '<circle r="90"/><path fill="none" d="M-18-88Q42 0-18 88" stroke-width="18" stroke-dasharray="2 4"/><path fill="none" d="M-18-88Q42 0-18 88"/>',
    fb: '<circle r="90"/><path fill="currentColor" d="M0-38 36-12 22 30H-22L-36-12ZM-22-87 0-69 22-87Q0-93-22-87M-89-9-66-21-62-48-79-43ZM89-9 66-21 62-48 79-43ZM-72 54-44 57-33 83ZM72 54 44 57 33 83Z"/><path fill="none" d="M0-38V-69M36-12 66-21M-36-12-66-21M22 30 44 57M-22 30-44 57M-62-48-30-79M62-48 30-79M-86 0-72 54M86 0 72 54M-33 83H33"/>',
    af: '<path d="M-112 0Q-3-118 112 0Q-3 118-112 0Z"/><path fill="none" d="M-112 0Q0-38 112 0M-112 0Q0 46 112 0"/><path fill="none" d="M-73-32Q-60 0-73 32M73-32Q60 0 73 32" stroke="white" stroke-opacity=".66" stroke-width="11"/><path fill="none" d="M-32-17Q0-21 32-17M-27-27V-9M-16-28V-10M-5-28V-10M6-28V-10M17-28V-10M28-27V-9" stroke="white" stroke-width="5" stroke-linecap="round"/>',
    ih: '<path d="M-89-13V24A89 48 0 0 0 89 24V-13Z"/><path fill="none" d="M-89 12A89 48 0 0 0 89 12" stroke-dasharray="2 3" stroke-width="16"/><ellipse cy="-14" rx="89" ry="48"/><ellipse cy="-14" rx="78" ry="39" fill="none"/>',
    mma: '<path d="M-84-35-35-84H35L84-35V35L35 84H-35L-84 35Z"/><path fill="none" d="M-73-30-30-73H30L73-30V30L30 73H-30L-73 30Z" fill="none" stroke-width="6"/><path fill="none" d="M-59-24-24-59H24L59-24V24L24 59H-24L-59 24Z" stroke="white" stroke-opacity=".55"/>',
    mot: '<path d="M-108-60Q-60-86 0-60T108-60V60Q60 86 0 60T-108 60Z"/><path fill="currentColor" stroke="none" d="M-108-60q27-13 54-10v40q-27-3-54 10ZM-54-30q27 0 54 10v40q-27-10-54-10ZM0-60q27 12 54 12v40Q27-8 0-20ZM54-8q27 0 54-12v40q-27 12-54 12ZM0 20q27 12 54 12v40Q27 72 0 60ZM-108 20q27-13 54-10v40q-27-3-54 10Z"/>',
  };
  function artwork(sp, path) {
    const id = 'srLight-' + path.replace(/[^a-z0-9]/g, '-');
    return `<svg class="sr-art" viewBox="0 0 320 180" aria-hidden="true" focusable="false">
      <defs><radialGradient id="${id}" cx=".26" cy=".12" r=".86">
        <stop stop-color="white"/><stop offset=".35" stop-color="white" stop-opacity=".43"/>
        <stop offset=".82" stop-color="white" stop-opacity=".03"/><stop offset="1" stop-color="white" stop-opacity=".27"/>
      </radialGradient></defs>
      <g transform="translate(258 83) rotate(${sp === 'af' ? -49 : -26})" stroke="currentColor" stroke-width="4" stroke-linejoin="round" fill="url(#${id})">${art[sp]}</g>
    </svg>`;
  }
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
      const [path, name, sp, c] = lg, size = name.length > 12 ? ' sr-long' : name.length > 4 ? ' sr-medium' : '';
      return `<button type="button" class="uni-card br-tile sr-tile sr-${sp}" style="--i:${i};--sr:${c}" data-nav data-srlg="${h(path)}">`
        + artwork(sp, path)
        + `<span class="sr-live${this.live[path] ? ' on' : ''}" aria-hidden="${this.live[path] ? 'false' : 'true'}"><i></i>Live</span>`
        + `<span class="sr-copy"><span class="sr-name${size}" translate="no">${h(name)}</span>${name === SPORT[sp] ? '' : `<span class="sr-kind">${h(SPORT[sp])}</span>`}</span></button>`;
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
      if (sec.querySelector('[data-srlg]')) {
        // park replaces real buttons with skeletons until the row approaches the viewport.
        if (typeof HomeLazy !== 'undefined' && HomeLazy.park) ok(() => HomeLazy.park(sec));
        this.watch(sec);
      } else {
        sec.querySelector('.rail').remove();
        sec.querySelector('[data-sr-all]').remove();
        sec.querySelector('[data-sr-edit]').textContent = 'Choose what shows';
        if (this.io) this.io.disconnect();
        this.seen = false; clearTimeout(this.ioT);
      }
      return sec;
    },
    place() {
      const rows = document.getElementById('homeRows'); if (!rows) return;
      let sec = document.getElementById('srRow');
      if (this.kids() || !this.on()) { if (sec) sec.remove(); return; }
      if (!sec) sec = this.section();
      if (!sec.isConnected) {
        /* go straight to its own slot (after Universes) without re-sorting every other row */
        const rk = (el) => ok(() => SimpleHome.rank(el, false), 20);
        const at = [...rows.children].find((el) => el !== sec && rk(el) > 3.6);
        rows.insertBefore(sec, at || null);
        ok(() => icons());
        if (typeof Arrange !== 'undefined') ok(() => Arrange.apply(true));
        if (ok(() => IS_TV, false) && typeof Nav !== 'undefined') ok(() => Nav.settle());
      }
    },
    refresh() {
      const old = document.getElementById('srRow'); if (!old) { this.place(); return; }
      if (this.kids() || !this.on()) { old.remove(); return; }
      const sec = this.section(); old.replaceWith(sec);
      ok(() => icons());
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
        this.seen = sec.isConnected && es.some((e) => e.isIntersecting); clearTimeout(this.ioT); if (!this.seen) return;
        this.ioT = setTimeout(() => { if (!this.seen) return; const go2 = () => { if (this.seen && this.quiet()) this.check(); }; if (window.requestIdleCallback) requestIdleCallback(go2, { timeout: 4000 }); else go2(); }, 2500);
      });
      this.io.observe(sec);
    },
    /* Home is on top: no title page, panel or player over it */
    quiet() { return ok(() => S.view === 'home', true) && ['detail', 'epSheet', 'player'].every((id) => { const e = document.getElementById(id); return !e || e.hidden; }); },
    check() {
      if (lite() || this.busy || Date.now() - this.at < 300000 || document.hidden) return;
      const run = () => {
        if (!this.seen || !this.quiet() || document.hidden || lite() || this.kids() || !this.on()) return;
        if (typeof SportsPlus === 'undefined' || !SportsPlus.j || !SportsPlus.API || this.busy || Date.now() - this.at < 300000) return;
        this.busy = true; this.at = Date.now();
        const want = this.list();
        // no date asked: the feed answers with each league's current game day, so a late game still counts after midnight
        // three at a time, the tags filling in as answers come; stops early if a title opens over Home
        const one = async (lg) => {
          try {
            const path = lg[0], cricket = path === 'cricket' && SportsPlus.cricket;
            const events = cricket ? await SportsPlus.cricket(0) : (await SportsPlus.j(`${SportsPlus.API}${path}/scoreboard`)).events;
            if (!Array.isArray(events)) return;
            this.live[path] = events.some((e) => e && (cricket ? e.state : e.status && e.status.type && e.status.type.state) === 'in');
            this.paint();
          } catch (e) { /* keep this league's last tag and continue the lane */ }
        };
        let i = 0; const lane = () => (i < want.length && this.seen && !document.hidden && this.quiet() ? one(want[i++]).then(lane) : Promise.resolve());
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

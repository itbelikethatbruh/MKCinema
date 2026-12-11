
'use strict';
/* =====================================================================
   3.29 Arrange Live TV: the Live TV page is arranged the way Arrange Home arranges Home.
   - Channel groups of each playlist: move up or down, hide, give your own name. The guide and its group menu follow
     the order; hidden groups use the existing hidden-groups list (so the channel menu's "Hide group" and the Hidden
     view stay the same thing). Channel up/down zapping follows the guide.
   - Live streams rows (Twitch and Kick, when on): move, hide, rename.
   - The next big game on top of the page (countdown and Up next): show or hide.
   Saved in the playlists' own data (Channels.get(): gOrder, gNames, lvArr), so it travels with the playlists to the
   person's other devices like hidden groups do. Nothing leaves the device otherwise.
   The functions that draw the page call LiveArrange where they are defined; nothing here wraps them.
   Rollback: localStorage['mkc:liveArrOff']='1' (no button, no reordering, no renames; hidden groups stay hidden).
   ===================================================================== */
const LiveArrange = {
  off() { try { return localStorage.getItem('mkc:liveArrOff') === '1'; } catch (e) { return false; } },
  /* ---- saved choices, read once per change of the stored playlists data ---- */
  _raw: null, _c: null,
  cur() {
    let raw = null; try { raw = localStorage.getItem(Store.key('channels')); } catch (e) { /* blocked */ }
    if (this._c && raw === this._raw) return this._c;
    const d = Channels.get(), a = d.lvArr && typeof d.lvArr === 'object' && !Array.isArray(d.lvArr) ? d.lvArr : {};
    const st = a.st && typeof a.st === 'object' ? a.st : {};
    const names = new Map((Array.isArray(d.gNames) ? d.gNames : []).filter((x) => Array.isArray(x) && x.length === 2 && x[1]).map((x) => [String(x[0]), String(x[1])]));
    const order = (Array.isArray(d.gOrder) ? d.gOrder : []).map(String);
    this._raw = raw;
    this._c = { order, rank: new Map(order.map((k, i) => [k, i])), names, top: a.top !== false,
      st: { order: Array.isArray(st.order) ? st.order.map(String) : [], hide: Array.isArray(st.hide) ? st.hide.map(String) : [], names: st.names && typeof st.names === 'object' && !Array.isArray(st.names) ? st.names : {} } };
    return this._c;
  },
  save(fn) { const d = Channels.get(); fn(d); Channels.save(d); this._c = null; },
  /* ---- channel groups ---- */
  gname(listId, g) {
    if (this.off() || !g) return g;
    const n = this.cur().names; if (!n.size) return g;
    if (listId && listId !== 'all') return n.get(Channels.gkey(listId, g)) || g;
    for (const [k, v] of n) if (k.slice(k.indexOf('|') + 1) === g) return v;
    return g;
  },
  /* the groups of each playlist in the person's order: a group they placed takes a slot such groups hold now, in their
     order; every other group stays where its playlist put it (the same rule as Arrange Home) */
  seq(chs) {
    const c = this.cur(), lists = [], per = new Map();
    chs.forEach((ch) => { let s = per.get(ch.list); if (!s) { s = { keys: [], seen: new Set() }; per.set(ch.list, s); lists.push(ch.list); } const k = Channels.gkey(ch.list, ch.group); if (!s.seen.has(k)) { s.seen.add(k); s.keys.push(k); } });
    const pos = new Map(); let placed = false;
    lists.forEach((id, li) => {
      const keys = per.get(id).keys, slots = [], mine = [];
      keys.forEach((k, i) => { if (c.rank.has(k)) { slots.push(i); mine.push(k); } });
      if (mine.length) { placed = true; mine.sort((x, y) => c.rank.get(x) - c.rank.get(y)); slots.forEach((s, i) => { keys[s] = mine[i]; }); }
      keys.forEach((k, i) => pos.set(k, li * 100000 + i));
    });
    return placed ? pos : null;
  },
  /* channels in the guide (and zapping), grouped in the person's order; untouched when nothing was moved */
  sort(out) {
    if (this.off() || !out || out.length < 2 || !this.cur().order.length) return out;
    const pos = this.seq(out); if (!pos) return out;
    return out.map((ch, i) => [ch, pos.get(Channels.gkey(ch.list, ch.group)), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
  },
  /* the guide's group menu: the person's order, or null for the usual A to Z */
  groups(chs) {
    if (this.off() || !this.cur().order.length) return null;
    const pos = this.seq(chs); if (!pos) return null;
    const out = [], seen = new Set();
    [...pos.entries()].sort((a, b) => a[1] - b[1]).forEach(([k]) => { const g = k.slice(k.indexOf('|') + 1); if (!seen.has(g)) { seen.add(g); out.push(g); } });
    return out;
  },
  /* ---- the next big game on top ---- */
  top() { return this.off() || this.cur().top; },
  /* ---- Live streams rows ---- */
  ST: ['recent', 'fol', 'toptw', 'topkk', 'cats'],
  sk: (k) => (String(k).indexOf('cat:') === 0 ? 'cats' : String(k)),
  stTitle(k) { return { recent: 'Streamers you watched', fol: 'Following', toptw: 'Top on Twitch', topkk: 'Top on Kick', cats: 'Rows by kind of stream' }[k] || k; },
  stShown(k) { return this.off() || this.cur().st.hide.indexOf(this.sk(k)) < 0; },
  /* the streams tab's rows, in the person's order with hidden ones gone (called where the tab draws them) */
  stPlace(box) {
    if (this.off() || !box) return;
    const c = this.cur().st, rank = new Map(c.order.map((k, i) => [k, i]));
    const kids = [...box.children].filter((el) => el.dataset && el.dataset.stk);
    kids.forEach((el) => {
      const k = this.sk(el.dataset.stk); el.hidden = c.hide.indexOf(k) >= 0;
      const h = el.querySelector('.row-title'), tn = h && [...h.childNodes].find((n) => n.nodeType === 3);
      if (k !== 'cats' && tn) { if (!el.dataset.laT) el.dataset.laT = tn.textContent.trim(); const want = c.names[k] || el.dataset.laT; if (tn.textContent.trim() !== want) tn.textContent = want; if (c.names[k]) h.setAttribute('translate', 'no'); }
    });
    if (!rank.size) return;
    const slots = [], mine = [];
    kids.forEach((el, i) => { if (rank.has(this.sk(el.dataset.stk))) { slots.push(i); mine.push(el); } });
    const sorted = mine.slice().sort((x, y) => rank.get(this.sk(x.dataset.stk)) - rank.get(this.sk(y.dataset.stk)));
    if (!sorted.some((el, i) => el !== mine[i])) return;
    const final = kids.slice(); slots.forEach((s, i) => { final[s] = sorted[i]; });
    const anchor = kids[kids.length - 1].nextSibling;
    final.forEach((el) => box.insertBefore(el, anchor));
  },
  stOn() { try { return !!(window.MkStreamers && MkStreamers.on()); } catch (e) { return false; } },
  /* ---- the editor ---- */
  pick: '',
  async open() {
    const run = async () => {
      const el = X8.layer('arrangeLive', { label: 'Arrange Live TV', icon: 'layout-list', eyebrow: 'Arrange Live TV' });
      el.querySelector('.x8-modal').classList.add('arr-modal', 'la-modal');
      const f = String(S.tvFilter || ''), ls = Channels.lists();
      this.pick = f.indexOf('iptv:') === 0 && ls.some((l) => `iptv:${l.id}` === f) ? f.slice(5) : (ls.some((l) => l.id === this.pick) ? this.pick : (ls[0] ? ls[0].id : ''));
      await this.render(); X8.open('arrangeLive');
      if (IS_TV) setTimeout(() => { const n = $('#arrangeLive [data-la-act]:not([disabled])'); if (n) Nav.focus(n, true); }, 60);
    };
    if (typeof Seats !== 'undefined' && Seats.kids()) Seats.guard(run); else run();
  },
  async groupsOf(id) {
    const l = Channels.lists().find((x) => x.id === id); if (!l) return [];
    let d = Channels.data.get(id);
    if (!d) { try { d = await Channels.load(l); } catch (e) { return null; } }
    const chs = (d && d.channels) || [], hg = Channels.hiddenGroups(), keys = [], seen = new Set();
    const pos = this.seq(chs);
    chs.forEach((c) => { const k = Channels.gkey(c.list, c.group); if (!seen.has(k)) { seen.add(k); keys.push(k); } });
    if (pos) keys.sort((a, b) => pos.get(a) - pos.get(b));
    return keys.map((k) => ({ k: `g:${k}`, gk: k, t: k.slice(k.indexOf('|') + 1), off: hg.has(k) }));
  },
  stItems() {
    if (!this.stOn()) return [];
    const c = this.cur().st, rank = new Map(c.order.map((k, i) => [k, i]));
    const base = this.ST.filter((k) => k !== 'toptw' || CFG.stTwitch === true).filter((k) => k !== 'topkk' || CFG.stKick === true).filter((k) => k !== 'fol' || CFG.stTwitch === true);
    const slots = [], mine = []; base.forEach((k, i) => { if (rank.has(k)) { slots.push(i); mine.push(k); } });
    mine.sort((x, y) => rank.get(x) - rank.get(y)); slots.forEach((s, i) => { base[s] = mine[i]; });
    return base.map((k) => ({ k: `s:${k}`, sk: k, t: this.stTitle(k), off: c.hide.indexOf(k) >= 0 }));
  },
  item(it, i, n, acts) {
    const name = it.name;
    return `<li class="arr-item${it.off ? ' off' : ''}${n === 1 && !acts.length ? ' la-one' : ''}" data-k="${esc(it.k)}">
      <span class="arr-n tnum">${i + 1}</span>
      <div class="arr-t"><b${name || it.raw ? ' translate="no"' : ''}>${esc(name || it.t)}</b>${name ? `<small translate="no">${esc(it.t)}</small>` : it.off ? '<small>Hidden</small>' : it.sub ? `<small>${esc(it.sub)}</small>` : ''}</div>
      <div class="arr-acts">
        ${acts.indexOf('move') >= 0 ? `<button class="ibtn" type="button" data-nav data-la-act="up" aria-label="Move up" title="Move up"${i ? '' : ' disabled'}><i data-lucide="chevron-up"></i></button>
        <button class="ibtn" type="button" data-nav data-la-act="down" aria-label="Move down" title="Move down"${i < n - 1 ? '' : ' disabled'}><i data-lucide="chevron-down"></i></button>` : ''}
        ${acts.indexOf('name') >= 0 ? '<button class="ibtn" type="button" data-nav data-la-act="name" aria-label="Rename" title="Rename"><i data-lucide="pencil"></i></button>' : ''}
        <button class="ibtn" type="button" data-nav data-la-act="hide" aria-label="${it.off ? 'Show' : 'Hide'}" title="${it.off ? 'Show' : 'Hide'}" aria-pressed="${!!it.off}"><i data-lucide="${it.off ? 'eye-off' : 'eye'}"></i></button>
      </div></li>`;
  },
  async render(focusKey, focusAct) {
    const b = X8.body('arrangeLive'); if (!b) return;
    const c = this.cur(), ls = Channels.lists();
    const gs = this.pick ? await this.groupsOf(this.pick) : [];
    if (!X8.body('arrangeLive')) return;
    (gs || []).forEach((g) => { g.name = c.names.get(g.gk) || ''; g.raw = true; });
    const ss = this.stItems(); ss.forEach((s) => { s.name = c.st.names[s.sk] || ''; });
    const kids = typeof SportsHub !== 'undefined' && (() => { try { return SportsHub.kids(); } catch (e) { return false; } })();
    const top = kids ? [] : [{ k: 'top', t: 'Next big game', sub: 'Countdown and Up next', off: !c.top }];
    const changed = c.order.length || c.names.size || !c.top || c.st.order.length || c.st.hide.length || Object.keys(c.st.names).length || Channels.hiddenGroups().size;
    const pl = ls.length > 1 ? `<div class="segc la-pl" role="radiogroup" aria-label="Playlist">${ls.map((l) => `<button type="button" role="radio" data-nav data-la-pl="${esc(l.id)}" class="${l.id === this.pick ? 'on' : ''}" aria-checked="${l.id === this.pick}" translate="no">${esc(l.name)}</button>`).join('')}</div>` : '';
    b.innerHTML = `<h2 class="x8-h">Arrange Live TV</h2>
      <p class="arr-sub">Move channel groups and rows up or down, hide the ones you never use, or give one your own name.</p>
      ${top.length ? `<h3 class="la-h">Top of the page</h3><ol class="arr-list">${top.map((it, i) => this.item(it, i, top.length, [])).join('')}</ol>` : ''}
      <h3 class="la-h">Channel groups</h3>${pl}
      ${!ls.length ? '<p class="tour-note">Add a playlist to arrange its channel groups.</p>' : gs === null ? '<p class="tour-note">This playlist could not be read right now. Try again in a moment.</p>' : gs.length ? `<ol class="arr-list">${gs.map((it, i) => this.item(it, i, gs.length, ['move', 'name'])).join('')}</ol>` : '<p class="tour-note">This playlist has no channel groups.</p>'}
      ${ss.length ? `<h3 class="la-h">Live streams</h3><ol class="arr-list">${ss.map((it, i) => this.item(it, i, ss.length, it.sk === 'cats' ? ['move'] : ['move', 'name'])).join('')}</ol>` : ''}
      <div class="inrow arr-foot"><button class="btn btn-ghost btn-sm" type="button" data-nav data-la-reset${changed ? '' : ' disabled'}><i data-lucide="rotate-ccw"></i>Reset Live TV</button><button class="btn btn-prime btn-sm" type="button" data-nav data-x8close><i data-lucide="check"></i>Done</button></div>
      <p class="tour-note">Your order and names follow your playlists to your other devices.</p>`;
    icons();
    $$('[data-la-act]', b).forEach((btn) => btn.addEventListener('click', () => this.act(btn.closest('.arr-item').dataset.k, btn.dataset.laAct, gs || [], ss)));
    $$('[data-la-pl]', b).forEach((btn) => btn.addEventListener('click', () => { if (this.pick === btn.dataset.laPl) return; this.pick = btn.dataset.laPl; this.render().then(() => { const n = $(`#arrangeLive [data-la-pl="${btn.dataset.laPl}"]`); if (n) { if (IS_TV) Nav.focus(n, true); else n.focus({ preventScroll: true }); } }); }));
    const r = $('[data-la-reset]', b);
    if (r) r.onclick = () => {
      this.save((d) => { d.gOrder = []; d.gNames = []; d.lvArr = {}; d.hiddenGroups = []; });
      this.redraw(); this.render(); toast('Live TV is back to normal', 'ok');
    };
    if (focusKey) {
      const li = [...$$('.arr-item', b)].find((x) => x.dataset.k === focusKey);
      let f = li && $(`[data-la-act="${focusAct}"]`, li);
      if (f && f.disabled) f = $('[data-la-act]:not([disabled])', li);
      if (f) { if (IS_TV) Nav.focus(f, true); else f.focus({ preventScroll: false }); }
    }
  },
  act(k, what, gs, ss) {
    if (k === 'top') { if (what === 'hide') { this.save((d) => { const a = d.lvArr && typeof d.lvArr === 'object' ? d.lvArr : {}; a.top = a.top === false; d.lvArr = a; }); this.redraw('top'); this.render(k, what); } return; }
    const g = k.indexOf('g:') === 0, list = g ? gs : ss, i = list.findIndex((x) => x.k === k); if (i < 0) return;
    if (what === 'up' || what === 'down') {
      const j = what === 'up' ? i - 1 : i + 1; if (j < 0 || j >= list.length) return;
      const keys = list.map((x) => (g ? x.gk : x.sk)); [keys[i], keys[j]] = [keys[j], keys[i]];
      if (g) this.save((d) => { const pre = `${this.pick}|`; d.gOrder = (Array.isArray(d.gOrder) ? d.gOrder : []).filter((x) => String(x).indexOf(pre) !== 0).concat(keys); });
      else this.save((d) => { const a = d.lvArr && typeof d.lvArr === 'object' ? d.lvArr : {}; a.st = Object.assign({}, a.st, { order: keys }); d.lvArr = a; });
      this.redraw(g ? 'guide' : 'st'); this.render(k, what); return;
    }
    if (what === 'hide') {
      if (g) { Channels.flip('hiddenGroups', list[i].gk); this._c = null; }
      else this.save((d) => { const a = d.lvArr && typeof d.lvArr === 'object' ? d.lvArr : {}, st = Object.assign({ hide: [] }, a.st), sk = list[i].sk; st.hide = st.hide.indexOf(sk) >= 0 ? st.hide.filter((x) => x !== sk) : st.hide.concat(sk); a.st = st; d.lvArr = a; });
      this.redraw(g ? 'guide' : 'st'); this.render(k, what); return;
    }
    if (what === 'name') this.rename(k, list[i], g);
  },
  rename(k, it, g) {
    const b = X8.body('arrangeLive'), li = b && [...$$('.arr-item', b)].find((x) => x.dataset.k === k); if (!li) return;
    const box = $('.arr-t', li);
    box.innerHTML = `<form class="arr-rn"><input class="inp" maxlength="40" aria-label="Row name" placeholder="${esc(it.t)}" value="${esc(it.name || '')}"><button class="btn btn-prime btn-sm" type="submit" data-nav>Save</button></form>`;
    const f = $('form', box), inp = $('input', box);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = inp.value.trim().slice(0, 40), keep = v && v !== it.t;
      if (g) this.save((d) => { d.gNames = (Array.isArray(d.gNames) ? d.gNames : []).filter((x) => !Array.isArray(x) || x[0] !== it.gk); if (keep) d.gNames.push([it.gk, v]); });
      else this.save((d) => { const a = d.lvArr && typeof d.lvArr === 'object' ? d.lvArr : {}, st = Object.assign({}, a.st), n = Object.assign({}, st.names); if (keep) n[it.sk] = v; else delete n[it.sk]; st.names = n; a.st = st; d.lvArr = a; });
      this.redraw(g ? 'guide' : 'st'); this.render(k, 'name');
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.render(k, 'name'); } });
    if (IS_TV) { if (typeof TvType !== 'undefined') TvType.guard(inp); Nav.focus(inp, true); } else { inp.focus(); inp.select(); }
  },
  /* the page behind the panel shows the change at once */
  redraw(what) {
    if (S.view !== 'tv') return;
    try {
      if ((!what || what === 'top') && window.MKLiveHub) MKLiveHub.show();
      if ((!what || what === 'guide') && String(S.tvFilter || '').indexOf('iptv:') === 0) Channels.renderGuide();
      if ((!what || what === 'st') && window.MkStreamers && MkStreamers.Tab.act && $('#stRows')) MkStreamers.Tab.draw();
    } catch (e) { /* the page redraws on the next visit */ }
  },
  init() {
    if (this.off() || typeof Channels === 'undefined' || typeof X8 === 'undefined') return;
    if (typeof COMMANDS !== 'undefined') COMMANDS.push({ label: 'Arrange Live TV (move, hide, rename groups and rows)', icon: 'layout-list', run: () => { if (typeof go === 'function' && S.view !== 'tv') go('tv'); this.open(); } });
  },
};
window.LiveArrange = LiveArrange;
LiveArrange.init();

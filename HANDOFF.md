# HANDOFF.md: bug hunt brief for coding agents

Read this whole file before touching code. It describes the real design, the rules you must not break, the commands
that actually exist, and how to log your work. If this file and your own assumptions disagree, this file wins. If this
file and the code disagree, the code wins: note the mismatch in the log.

Scope: **find and fix bugs.** No new features, no redesigns, no refactors beyond what a fix needs.

---

## 1. Architecture (what actually exists)

MKCinema is a Stremio-addon-based cinema player. One web app runs everywhere; native shells wrap it.

| Part | Path | What it is |
| --- | --- | --- |
| Web app (ships) | `app/index.html` (~7 MB) | One page of ~340 classic inline `<script>`/`<style>` blocks that share globals and run in order. This is the file that ships. |
| Web app (readable) | `src/app/index.html`, `src/app/js/*.js`, `src/app/css/*.css` | Byte-exact mirror of `app/index.html`, one file per block. `tools/web-src.mjs` keeps the two identical; CI fails if they differ. |
| Playback engine | `app/engine/` (read `app/engine/README.md`) | `mkv-engine.js` (page) + `mkv-engine.worker.js` (worker): reads MKV/WebM, MP4/MOV, MPEG-TS/M2TS over HTTP Range from the source host, copies video into fragmented MP4 (never re-encodes video), copies audio or converts it to AAC with libav.js WASM (`engine/audio/`), feeds Media Source Extensions. PGS picture subtitles drawn on a canvas. Software HEVC on computers: `hevc-decoder.worker.js` (WASM) + `soft-hevc.js` (WebGL 2, HDR10/HLG tone-mapped to SDR). |
| Subtitles | `app/vendor/jassub/` + subtitle blocks in `src/app/js/` | ASS/SSA via JASSUB (libass WASM, canvas); text subs as tracks/overlay; PGS via the engine. Auto-sync and translation blocks exist. |
| HDR | engine README + `mk-286i-hdr-films-windows.js` | No custom HDR pipeline: HDR10/HLG passes through to the browser/native decoder. Dolby Vision 5/8 only where the platform decodes it; profile 5 refused elsewhere; other DV profiles play their HDR10/SDR base layer. Android TV player screen (ExoPlayer): profile 7 is rewritten to 8.1 on the device when the TV decodes 8 but not 7 (`DvFallback`, `DvRpu`; test `tools/android/dvrpu-test.sh`; page rollback: send `dv81:false` to `MKAndroid.play`). The mpv player never outputs Dolby Vision (FFmpeg opens HEVC as plain HEVC). Software HEVC tone-maps to SDR. |
| Picture/sound extras | `mkc-enh-picture-sound-enhancement.js`, `app/vendor/anime4k`, `app/vendor/fsr` | WebGL upscaling shaders; WebAudio equalizer (`Enh`, `Enh.EQ`) via `createMediaElementSource`. |
| Audio language | `audio-language-chrome-edge-android.js` (`AudioLang`), `mk-2891-audio-right-your-audio-language.js`, `mk-295-lang-pick-*` | Picks the copy and track in the user's language. Chromium browsers can't switch tracks inside a file natively, so the engine remuxes with the chosen track, or a debrid service's own per-track stream is used. |
| YouTube / Twitch / Kick | `mk-319-yh-youtube-twitch-kick.js`, `mk-319-streamers-*`, `mk-3202-sl-lighter-official-players.js`, `mk-3202-frame-guard-*` | **Official embedded players only** (iframes). SponsorBlock segment skipping (public API, opt-in setting). There is **no** ad blocking or stream extraction for these players, by design. |
| Request filter / pop-up guard | `blocklist/` (README), native apps, `mk-3202-frame-guard-*` | Native shells and the companion server refuse requests to listed domains. `keep.txt` = domains that must never be blocked. Web page side: sandbox on official player iframes, `window.open` refuses `javascript:`/`data:`. Rollback: `localStorage['mkc:guardOff']='1'`. |
| UI state | `application-views-detail-player-studio.js` (core: `S` state, `go()` router, `Nav` TV focus, `P` player), `configuration-effects-presets.js` (`CFG`, `Health`, `Usage`) | Plain globals + DOM. No framework, no bundler, no TypeScript. Views switch with `go(view)`; `S.view` is the current view. TV focus is `Nav`. |
| Watch party | `devices-people-zero-dependency-qr.js` (`Party`), `mk-286e-watch-party-extras.js`, `mk-3191-party-look-*`, `mk-3191-yt-party-*`, `mk-3201-lp-live-party-polish.js` | Synced playback rooms, incl. YouTube/Twitch/Kick parties. |
| Accounts / sync | `accounts-supabase-auth-email-password.js`, `app/supabase/functions/` | Supabase auth + edge functions (relays). Keys are user-supplied. |
| Companion server | `app/mkcinema-server.js` (Node ≥18, Express) | Optional, **self-hosted by the user**: serves the app, a Range-aware CORS proxy, an ffmpeg audio-rescue remux (`/remux`), a debrid API relay. MKCinema runs no hosted media relay. |
| Android / Android TV / Fire TV | `android/` (Java, `android/README.md`) | WebView shell + native players (`MpvEngine`, `ExoEngine`, `UnderPlayer`, `PlayerActivity`), TV Back handling in `MainActivity.java`, request filter (`Filter.java`). |
| Windows | `windows/` (Go, WebView2 + libmpv, `windows/BUILD.md`) | Shell + native player + filter. |
| Mac / Linux | `mac/` (JXA `main.js`), `linux/` (C, WebKitGTK) | Shells + filter. |
| Other | `site/` (website), `tv-site/`, `webos/`, `tizen/`, `plugins/` (signed theme registry), `android-remote/` | Not in bug-hunt scope unless a bug points there. |

Load order matters: later blocks can see and replace earlier globals. `const` globals are **not** on `window`
(`window.P`, `window.S`, etc. exist only through getters added in `mk-3143-live-globals`). Use the bare name.

### Release-only build steps (not in this repo, but your code must survive them)
The live build is produced by: `tools/minify-web.mjs` (esbuild, lowered to **chrome69**) → a lazy-split step that moves
~30 feature blocks (e.g. feeds `MkFeeds`, queue `MkQueue`, equalizer `Enh`, What's new, Music, Sports, Friends, Miko)
into `lz/*.js` files loaded after Home appears → `tools/csp-hash.mjs`. A repo build is **unsplit**, so a lazy-loading
bug will not show locally. See Fragile Areas 3.1.

---

## 2. Critical invariants (never violate)

**Playback**
1. Client-side playback only. Video is never re-encoded. Never add a hosted transcoding/relay fallback or send media
   through any server the project runs. The only server-side remux is the user's own optional companion server.
2. Fallback order is fixed: browser player → MKCinema engine → native player (in native apps). Recovery is always
   in-app (another source, try again, "only sources that play here"). **Never** add UI that tells the user to open
   the film in another player app, and never name an outside player app anywhere in UI or copy.
3. Never show an audio or subtitle language list the user can't actually switch on that device.
4. Language: the automatic pick prefers copies in the user's audio language. **Peak Cinema** (`peak-cinema.js`)
   is strict: only streams confirmed in the user's preferred audio language may play; unknown/untagged = skip, never
   assume; verify the actual audio track after load. On TVs with multi-audio files, wait for the track list before
   starting (Chromium otherwise plays the first track, often a dub).
5. Don't change engine codec support, the WASM builds in `app/engine/audio|hevc/`, or `app/vendor/*`. They are pinned
   third-party builds.

**Content and services**
6. No built-in content. The only built-in source is official trailers. Never add titles, streams, demo sources,
   addon URLs, or anyone's keys/configs. Users bring their own addons and debrid keys; keys stay on their device /
   their own account row.
7. YouTube, Twitch, Kick: official embedded players only. Do not build or enable ad stripping, ad-host blocking, stream
   extraction, private API use, background/offline play, or covering/hiding the player's branding. Never add their
   player or ad hosts to a blocklist; `blocklist/keep.txt` must keep them loadable.
8. `blocklist/blocklist.txt` and `windows/filter/*` are generated by `tools/blocklist/update.py`. Never hand-edit.
9. No photo uploads: user wallpapers/images stay on the device. Don't add server storage for user images.
10. Free forever: no paywalls, paid tiers, ads, or features gated on donations.
11. Privacy: no new tracking, measurement, third-party analytics or outside AI services. Don't change what `Usage`
    / `Health` send (adding an `err:*` counter for a bug you fixed is the one exception; log it).

**Code**
12. `app/index.html` and `src/app/` must stay identical. Edit `src/app/js|css/<file>` then `node tools/web-src.mjs build`
    (or edit `app/index.html` then `node tools/web-src.mjs split`). Commit both.
13. **Change code where it is defined.** Never add a new later block that saves a function and wraps it. Wrappers
    already stack (the title page render has ~20 layers); one more that drops an argument or returns a new value
    silently breaks every wrapper outside it.
14. Syntax must survive chrome69 lowering; **APIs** are not polyfilled by lowering. No `Array.prototype.at`,
    `structuredClone`, `String.prototype.replaceAll`, `Object.hasOwn`, top-level await, BigInt literals (one allowed
    block: `mkc-255gl`). In CSS: no `:has()` on `html`/`body`, no trailing `:is(...)` lists, no `backdrop-filter` or
    `preserve-3d` inside scrolling rows, animations on `transform`/`opacity` only, colours via theme tokens
    `var(--nXXXXXX, fallback)`; video surfaces stay pure black.
15. Empty placeholder functions (`function openSettings(section) {}`) are filled by later blocks. Don't delete them;
    the minifier keeps them via `keepStubs()`. After minifying, `grep -c 'onclick=()=>void 0'` must be 0.
16. Every patch block's rollback switch (`localStorage['mkc:<name>Off']='1'`, e.g. `mkc:lazyOff`, `mkc:guardOff`,
    `mkc:cvReattachOff`) must keep working. Don't remove or rename them.
17. Don't rename globals other blocks hook: `Party`, `Nav`, `S`, `P`, `CFG`, `Health`, `Usage`, `AudioLang`, `Enh`,
    `MkYouTubeHub.W` (`open/close/step/dress/yt`), element ids such as `#ypParty`, `#trFull`, `#tabs`, `#homeRows`.
18. New user-visible text is translated into 30 languages by the owner's tooling. Avoid new strings; when a fix needs
    one, reuse an existing string if possible and list every new English string in your log entry.

**Out of scope (do not touch)**
- Deploys, releases, tags, version numbers (`app/version.json`, `versionCode`), `.github/workflows/release.yml`.
- Signing: keystores, `android/keystore/`, `KS*` env, `plugins/registry.json.sig`, signing keys. Never create,
  move, print or commit key material.
- Supabase SQL / edge-function deploys, Cloudflare settings, DNS.
- `site/` marketing copy, What's new entries, the welcome tour, README feature lists.
- Commit messages and PR text describe the change as a fix, optimization or feature behaviour only. Keep them
  short and factual; don't speculate about causes beyond the code.

---

## 3. Current state

- `main` = web app 3.21.x. PR #525 (web 3.21.3 sync: faster start, faster screens, faster Play) was open at handoff.
  **Start from `main` only after #525 is merged** (`git log -1 origin/main` should say 3.21.3). There are no
  uncommitted edits to carry over.
- Recent work (Dec 2026): whole-app bug sweep (56 fixes) and speed/hardening pass (boot, screens, Play start), Telegram
  videos (opt-in), request filter + pop-up/redirect guard in every app, equalizer fixes, YouTube/Twitch/Kick hub with
  official players, watch-party look + YouTube/Twitch/Kick parties, card shapes and new looks.
- Verified at handoff on `main` (3.21.1): `web-src.mjs check` OK; minify + csp-hash OK; `es-check` on the minified
  build 0 failures; `smoke-web.mjs` OK on desktop + phone; `go vet ./...` in `windows/` clean.
- Known open items (real, unresolved):
  - Desktop: series Play start got slower with the TV/phone source-pruning step, cause unknown (pruning is gated to
    TV + phone for now).
  - TV remote: key-to-highlight median ~100 ms (target < 90).
  - Title page render is a deep wrapper stack (invariant 13); merging it is a planned refactor, **not** yours.
  - Real YouTube/Twitch/Kick/Telegram playback, Fire TV hardware, 120 Hz and the Mac request filter can't be verified
    in headless/cloud runs; CI uses fakes. Don't claim them fixed.

### 3.1 Fragile areas (most bugs live here)
1. **Lazy blocks (`lz/`).** In live builds, feature blocks load after Home (event `mkc:lazy`; `window.MkLz.done`).
   Code that touches a lazy global at start must use:
   `if (window.MkFeeds) f(); else addEventListener('mkc:lazy', f, { once: true });`
   Silent failure mode: `typeof X === 'undefined'` → early `return` → feature dead in production only. Counter
   `err:lazy_load` > 0 means lz files failed to load.
2. **Minified-only bugs.** esbuild drops calls to empty functions and rewrites syntax. Always test the minified copy.
3. **Old TV engines (Chromium 69–79, old Fire TV / Samsung / LG WebViews).** One unsupported API or syntax kills the
   whole page there. Compat blocks: `mk-3119-dom-compat-*`, `mk-3121-old-webview-*`, `mk-3201-compat-*`,
   `tools/legacy-tv/`. Old WebViews (< Chrome 88) also mis-lay out fixed panels.
4. **content-visibility.** `html.mk-parsing` hides `body` children until DOMContentLoaded; Home rows use
   `content-visibility:auto`. Chromium can leave `#app` frozen hidden; `mk-3143-load-scores-together.js` re-attaches it
   (rollback `mkc:cvReattachOff`, counters `diag:cv_stuck`, `diag:cv_reattach`). Don't put content-visibility on
   anything that holds focus targets or the player.
5. **TV focus and Back.** `Nav` owns the highlight. Back on Android TV runs the JS in `MainActivity.java` (`TV_BACK_JS`)
   which calls the page's back logic; phones use `history.back()`/`popstate`; desktop uses Escape. Classic bugs: focus
   lost after a panel closes, highlight on a hidden/closed-`<details>` element, Back closing the app with a panel open,
   double key handling (dropped presses). Counters `err:tv_no_focus`, `err:back_noop`.
6. **Watch party sync.** Reconnect after a drop (room split after ~20 s offline), position jump to 0:00 on audio
   language switch, host/guest race on seek, YouTube/Twitch/Kick party wrappers on `MkYouTubeHub.W`. Counter
   `err:party_connect`.
7. **Multi-audio language pick.** Multi-language releases ("MULTi", "ITA ENG") vs single-language; track list arriving
   late on TVs; auto-switch to a single-language copy when the track can't be chosen; hand-picked copies must stay.
8. **Engine worker / MSE.** SourceBuffer quota and `QuotaExceededError`, `abort()`/remove on seek, appending after
   `MediaSource` closed, worker and soft-HEVC worker termination on player close, WebGL context loss, libav.js
   instances not freed, MessagePort left open. Seek in MKV without Cues (max 8 reads) and TS seek guessing (max 10
   reads). Not handled by design: fragmented MP4 input, AVI.
9. **WebAudio.** `createMediaElementSource` can be called once per `<video>`; a second call throws. `AudioContext`
   starts suspended until a user gesture. `Enh` is lazy (see 1).
10. **Service worker (`app/sw.js`).** Must never cache a non-JS answer for `lz/` (the host answers missing paths with
    the app page and status 200).
11. **Official player iframes.** The frame guard sets `sandbox` through an `src` setter hook; a missing allow flag
    breaks playback or fullscreen silently.
12. **Timers/listeners.** Many blocks use `setInterval` polling (e.g. every 2 s) and global listeners; leaks show up as
    rising heap on TVs over a long session. Counter `err:app_exit` / native crash diagnostics on Android.

Health counters you can read in code (`Health.add`): `err:js`, `err:promise`, `err:play_never`,
`err:play_left_waiting`, `err:play_left_find`, `err:video_error`, `err:stall`, `err:sound_no_picture`,
`err:native_covered`, `err:back_noop`, `err:tv_no_focus`, `err:party_connect`, `err:app_exit`, `err:lazy_load`.
A fix for one of these should make its counter stop counting for that cause.

---

## 4. Bug audit and fix protocol

### 4.0 Setup (once)
```sh
node --version                     # >= 18
# test deps in a scratch prefix, never committed:
npm install --prefix /tmp/mkc-tools --no-audit --no-fund acorn@8.14.0 playwright@1.63.0
/tmp/mkc-tools/node_modules/.bin/playwright install chromium
export NODE_PATH=/tmp/mkc-tools/node_modules
git checkout -b fix/bug-hunt origin/main     # never commit to main
```
There is **no** typechecker, linter or unit-test runner for the web app. The checks below are the test suite.
`journey-check.mjs` also needs `ffmpeg` and network access to public catalogs.

### 4.1 Baseline (run first, record results in the log before changing anything)
```sh
node tools/web-src.mjs check                                  # src/ == app/index.html
node tools/check-links.mjs                                    # relative links
rm -rf /tmp/web && cp -r app /tmp/web
node tools/minify-web.mjs /tmp/web && node tools/csp-hash.mjs /tmp/web
node tools/es-check.cjs /tmp/web/index.html                   # ES2019 on the MINIFIED copy (source has ?. that minify lowers)
grep -c 'onclick=()=>void 0' /tmp/web/index.html              # must print 0
node tools/smoke-web.mjs app && node tools/smoke-web.mjs /tmp/web
node tools/layout-check.mjs /tmp/web
node tools/open-check.mjs /tmp/web
node tools/journey-check.mjs /tmp/web --out=/tmp/jc --json=/tmp/jc/results.json   # phone, desktop, TV remote
node --check app/engine/mkv-engine.js && node --check app/engine/mkv-engine.worker.js && node --check app/mkcinema-server.js
(cd windows && go vet ./... && go test ./...)                 # Go 1.24+; mpv tests need libmpv, skip if absent
python3 -I tools/blocklist/update.py --check                  # filter copies match
```
Narrow runs: `--devices=tv --journeys=play,menu`. A journey step whose catalog data can't load is SKIP, not FAIL.
Android native tests (`tools/android/*.sh`) need an emulator; only run them if one is available.

### 4.2 Audit order (one module at a time; finish and log each before the next)
1. **Playback start + engine**: `app/engine/*`, `player-extras-title-logo-loading.js` (`Rescue`), `mk-311-playstart-*`,
   `mk-3121-player-*`, play-start blocks. Container parsing edge cases (EBML lacing, unknown-size clusters, missing
   Cues, MP4 `co64`/edit lists, TS PES wrap-around, zero-length or truncated Range replies, 416/200-instead-of-206).
2. **Audio + subtitles**: `AudioLang`, `mk-2891-*`, `mk-295-lang-pick-*`, `peak-cinema.js`, `Enh`, subtitle blocks
   (`mk-2937-subs-*`, `mkc-227n-subtitle-auto-sync.js`, JASSUB, PGS canvas).
3. **Official players + guard**: `mk-319-yh-*`, `mk-319-streamers-*`, `mk-3202-sl-*`, `mk-3202-frame-guard-*`,
   SponsorBlock code. Bugs here = broken embeds, sandbox flags, timers left running after close. Not "ads shown".
4. **UI / routing / TV**: core `go()`, `Nav`, side menu (`mk-3152-side-*`), Back handling, Home rows, title page,
   settings, party.
5. **Native shells** (only if a web-side bug traces there): `android/src/...`, `windows/*.go`.

### 4.3 What to look for in each module
- Promises with no `catch` / `await` without try in event handlers (feeds `err:promise`); `fetch` without timeout or
  `AbortController`; aborted fetch errors treated as failures.
- Stale closures: handlers capturing an old `video`, old stream object, old `S.view` or old party room after the user
  moved on. Use a request token / generation counter and drop late results.
- Races: two Play presses, Back during load, seek during append, language switch during party sync, lazy block arriving
  after the caller gave up.
- Leaks: workers, MessagePorts, object URLs (`URL.revokeObjectURL`), WebGL contexts, `setInterval`, global listeners,
  `MutationObserver`s, iframes not removed on close.
- Silent guards: `if (typeof X === 'undefined') return;` on lazy globals; `try {} catch (e) {}` hiding real errors in
  hot paths (log via `MKLog.add` if needed).
- Old-engine breakage: APIs from invariant 14; CSS that old WebViews ignore (flex `gap` < Chrome 84, `inset` < 87,
  `aspect-ratio` < 88).

### 4.4 Fix rules
- Reproduce first (a journey-check step, a small Playwright script, or a clear code path). If you can't reproduce or
  prove it from code, log it under "Suspected, not fixed" instead of changing code.
- Smallest fix in the function where the bug lives (invariant 13). No new wrapper blocks, no renames, no formatting
  churn, no dependency changes.
- Batch size: at most ~3 related fixes / ~3 files per commit. After each batch:
  `node tools/web-src.mjs build && node tools/web-src.mjs check`, then rerun the 4.1 steps that cover the change
  (always the minified smoke test; the relevant journeys; `es-check` on the minified copy).
- If a batch breaks a check you can't fix in two attempts, revert the batch (`git revert` or `git checkout -- <files>`)
  and log it.
- Never mark something fixed that you only reasoned about; say "fixed in code, not verified on device".
- Stop and log, don't proceed, if a fix would need: an invariant change, a native release, a server/edge deploy,
  new user-visible text in bulk, or touching signing.

---

## 5. Handoff log (append-only)

Append one entry per bug **at the bottom of this file**, under "Log". Never edit or delete earlier entries. Newest last.

```
### <YYYY-MM-DD HH:MM> · <module> · <one-line title>
- Status: fixed+verified | fixed, not verified on device | suspected, not fixed | reverted
- Symptom: <what the user/test sees; device: phone|desktop|tv|all>
- Root cause: <one or two lines, file:function>
- Fix: <one or two lines>
- Files: <paths, incl. app/index.html when src/ was rebuilt>
- Commit: <short sha>
- Verified by: <exact commands + result, e.g. "smoke-web /tmp/web ok; journey-check --devices=tv --journeys=play PASS">
- Risk/rollback: <what could regress; existing mkc:*Off switch if any>
- New UI text: none | "<English string>"
```

Start the log with one **Baseline** entry (results of 4.1 before any change) and end the session with one
**Summary** entry (bugs fixed / suspected / reverted, checks green or not, branch name).

## Log

### 2026-12-06 04:05 · all · Baseline (checks before any change)
- Status: fixed+verified (n/a: baseline)
- Symptom: none; recorded the tree on `main` 3.21.3 (ce0c64c5) before changes.
- Root cause: n/a
- Fix: n/a
- Files: none
- Commit: ce0c64c5 (parent)
- Verified by: `web-src.mjs check` OK; `check-links.mjs` 437 links OK; `minify-web.mjs` + `csp-hash.mjs` OK; `es-check.cjs` on the minified copy 0 not-ES2019 (1 allowed); `grep -c 'onclick=()=>void 0'` = 0; `smoke-web.mjs app` and `smoke-web.mjs /tmp/web` OK (index + remote, desktop + phone); `layout-check.mjs` 12 pass / 0 fail; `blocklist/update.py --check` "copies match"; `node --check` on engine + server OK. NOT run in this VM: journey-check (no ffmpeg, no catalog network), open-check (killed at the 5-minute command limit), `go vet ./...` (no Go toolchain), Android tests (no emulator). The VM also had none of Chromium's shared libraries, so the Playwright checks ran against libraries unpacked into /tmp/mkc-root with a local fontconfig (environment only, nothing in the repo).
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:08 · module 1 playback/engine · software HEVC start-up that throws leaves its worker, canvas and GL context behind
- Status: fixed, not verified on device
- Symptom: when software decoding cannot start (WebGL 2 off, shader will not build), the message shows but a black `#swLayer` canvas stays over the picture and every retry leaks another decoder worker and WebGL context; device: desktop.
- Root cause: `app/engine/soft-hevc.js` `Soft` constructor starts the worker and the visibility listener, then `canvas()` throws before `new MkSoft(...)` returns, so `E.sw` stays null and `E.stop()` never calls `destroy()`.
- Fix: the constructor wraps `canvas()` + the rAF start and calls `this.destroy()` before rethrowing (destroy already tolerates a half-built object).
- Files: app/engine/soft-hevc.js
- Commit: 20fd2ac1
- Verified by: `node --check app/engine/soft-hevc.js`; minify + csp-hash + es-check on the minified copy; smoke-web on app/ and minified OK; layout-check 12 pass.
- Risk/rollback: none expected; `destroy()` is the same path the player uses on close.
- New UI text: none

### 2026-12-06 04:08 · module 1 playback/engine · AirPlay endstreaming hold carried over to every later film
- Status: fixed, not verified on device
- Symptom: after AirPlay ends a stream once in the session, later films on the same page pump only 4 s ahead and refuse the timeupdate pump, so buffering stays near the play head on Apple devices.
- Root cause: `app/engine/mkv-engine.js` `E.attach()` resets every per-session field but not `hold`; only `startstreaming` clears it, and `endstreaming` sets it.
- Fix: `attach()` resets `this.hold = false` next to the other resets.
- Files: app/engine/mkv-engine.js
- Commit: 20fd2ac1
- Verified by: `node --check app/engine/mkv-engine.js`; minified smoke OK; es-check 0.
- Risk/rollback: `startstreaming`/`endstreaming` still run per session; ManagedMediaSource only.
- New UI text: none

### 2026-12-06 04:08 · module 1 playback/engine · MKV tracks with no Language element reported as English
- Status: fixed, not verified on device
- Symptom: an untagged (or BCP47-only) MKV audio track shows as English, the automatic pick prefers it, and Peak Cinema's "unknown = skip" rule is defeated, so a dub can play for an English user; device: all.
- Root cause: `app/engine/mkv-engine.worker.js` `parseTracks` defaults `lang: 'eng'`; Matroska's default is `und`, and the `LanguageBCP47` fallback `if (t.bcp && !t.lang)` was dead code because the default was always truthy. MP4 and TS readers already default to ''.
- Fix: default `lang: ''` (LANG() already maps 'und' and '' to '').
- Files: app/engine/mkv-engine.worker.js
- Commit: 20fd2ac1
- Verified by: `node --check app/engine/mkv-engine.worker.js`; minified smoke OK; es-check 0. Not played through a real untagged MKV here.
- Risk/rollback: files that explicitly tag English still report 'eng'; only untagged tracks now report unknown.
- New UI text: none

### 2026-12-06 04:20 · module 3 official players/guard · mkc:sbOff rollback stopped working as soon as a Twitch/Kick frame was re-sourced
- Status: fixed+verified
- Symptom: with `localStorage['mkc:sbOff']='1'` the first Twitch/Kick frame loads unsandboxed, but the next channel switch, the 6 s swap fallback or a split-screen reload sandboxes it anyway, so the documented old way silently comes back; device: all.
- Root cause: `mk-3202-frame-guard-frame-guard-player.js` `dress()` only checked `mkc:ytSbOff`, and only for YouTube hosts, so every later `src` assignment re-dressed a Twitch/Kick frame.
- Fix: `dress()` reads `mkc:sbOff` once and returns for non-YouTube player frames; YouTube keeps `mkc:ytSbOff`.
- Files: src/app/js/mk-3202-frame-guard-frame-guard-player.js, app/index.html
- Commit: 65fcd33c
- Verified by: Playwright probe on the minified build (property and setAttribute paths): default `{tw:true,yt:true,kk:true}`, `mkc:sbOff=1` `{tw:false,yt:true,kk:false}`, `mkc:ytSbOff=1` `{tw:true,yt:false,kk:true}`; web-src build+check, minify+csp-hash, es-check 0, smoke-web minified + source OK.
- Risk/rollback: the guard still sandboxes by default; only the two documented switches change it.
- New UI text: none

### 2026-12-06 04:20 · module 3 official players/guard · dead Watch party button left in the trailer bar after a YouTube video
- Status: fixed, not verified on device
- Symptom: after closing any YouTube video, every later trailer (films included) shows a Watch party button that does nothing; device: desktop/phone.
- Root cause: `mk-3191-yt-party-youtube-watch-party.js` `bar()` adds `#ypParty` once and never removes it; `mk-319-yh-youtube-twitch-kick.js` `close()` removed only `#yhSpeed,#yhCc,#yhMini`.
- Fix: `close()` also removes `#ypParty`; `bar()` re-adds it for the next video because it still tests `W.i`.
- Files: src/app/js/mk-319-yh-youtube-twitch-kick.js, app/index.html
- Commit: 65fcd33c
- Verified by: web-src build+check, minify+csp-hash, es-check 0, smoke-web on the minified and source builds OK. Real YouTube playback not available in this VM.
- Risk/rollback: none; a party running while the video closes loses only the bar button.
- New UI text: none

### 2026-12-06 04:20 · module 3 official players/guard · Twitch sign-in could hang forever
- Status: fixed, not verified on device
- Symptom: the box stays on "Connecting to Twitch…" and nothing ever resolves when `api.twitch.tv` stalls; device: all.
- Root cause: `mk-319-streamers-streamers-twitch-kick.js` `TwAuth.helix()` called bare `fetch` with no timeout, while every other call in the module goes through `fetchT`/`Api.get`.
- Fix: the Helix call uses the shared `fetchT(url, opts, 10000)`.
- Files: src/app/js/mk-319-streamers-streamers-twitch-kick.js, app/index.html
- Commit: 65fcd33c
- Verified by: web-src build+check, es-check 0, minified smoke OK. Needs a real Twitch account to see end to end.
- Risk/rollback: a slow answer over 10 s now fails instead of hanging; same error path as `Api.secret`.
- New UI text: none

### 2026-12-06 04:20 · module 3 official players/guard · Live streams tab re-armed its go('tv') timer without a limit
- Status: fixed, not verified on device
- Symptom: if `go('tv')` never lands, the tab keeps calling it every 120 ms for the whole session, and Back can be bounced back to Live TV.
- Root cause: `mk-319-streamers-streamers-twitch-kick.js` `Tab.enter()` scheduled itself unconditionally.
- Fix: `enter()` counts its attempts and stops after 50 (about six seconds).
- Files: src/app/js/mk-319-streamers-streamers-twitch-kick.js, app/index.html
- Commit: 65fcd33c
- Verified by: web-src build+check, es-check 0, minified smoke OK.
- Risk/rollback: a Live TV view that takes longer than six seconds to exist no longer gets the tab automatically.
- New UI text: none

### 2026-12-06 04:27 · module 4 UI/routing · Cast SDK set-up never ran: two `init` keys in the TvCast object
- Status: fixed+verified
- Symptom: in Chrome the cast button works but the cast bar comes up empty and its buttons do nothing, and each attempt stacks another `#pTvCast` button and another `closePlayer` wrapper; device: desktop/Chrome.
- Root cause: `src/app/js/mkc-28-big-screen-release.js` `TvCast` had `init()` twice (SDK set-up at 108, button at 200); the later key wins, so `TvCast.init` was the button function and `load()` never created `remote`/`ctl`.
- Fix: the button function is `initButton()`, called once at load; `init()` is again the SDK set-up that `load()` uses.
- Files: src/app/js/mkc-28-big-screen-release.js, app/index.html
- Commit: 2a5fa243
- Verified by: page probe on the minified build: `Object.keys(TvCast)` has `init` and `initButton`, `String(TvCast.init)` contains `CastContext.getInstance`, exactly 1 `#pTvCast`; web-src build+check, minify+csp-hash, es-check 0, smoke-web OK. A real Chromecast was not available here.
- Risk/rollback: casting still needs the SDK to load; nothing else reads `TvCast.init`.
- New UI text: none

### 2026-12-06 04:27 · module 2 audio · a failed audio-graph attach poisoned the <video> for the session
- Status: fixed, not verified on device
- Symptom: if building the WebAudio graph throws once (a lazy builder failing), Volume boost / Listen on phone can never attach again in that session, and the film can play silent until reload.
- Root cause: `player-extras-title-logo-loading.js` `DSP.attach()` called `createMediaElementSource(video)` afresh each attempt and only set `attached` at the end, so a retry hit `InvalidStateError` (the browser allows one source per element).
- Fix: the created source is kept on `this.src` and reused, so a retry rebuilds the graph around the same source.
- Files: src/app/js/player-extras-title-logo-loading.js, app/index.html
- Commit: 2a5fa243
- Verified by: web-src build+check, minify+csp-hash, es-check 0, smoke-web OK. The failure needs a forced throw, not reproduced here.
- Risk/rollback: a rebuilt graph adds nodes to the same source; the normal path is unchanged.
- New UI text: none

### 2026-12-06 04:34 · module 1 playback/engine · EBML lacing values read as element sizes, so an all-ones VINT broke the block
- Status: fixed+verified
- Symptom: a SimpleBlock whose first lace size or signed difference is coded as the all-ones VINT (a legal 127 / +64 in one octet) plays as zero-length frames, and a track number of 127 is dropped entirely; device: all.
- Root cause: `app/engine/mkv-engine.worker.js` `parseBlock` read the track number and the EBML lace sizes with `readSize`, which maps the all-ones pattern to `UNKNOWN` (-1) because it is an element-size reader.
- Fix: new `readVint()` next to `readSize()` maps the all-ones pattern to its real value; `parseBlock` uses it for the track number and both lace reads.
- Files: app/engine/mkv-engine.worker.js
- Commit: f8853882
- Verified by: harness that loads the real worker in a Node vm and calls `parseBlock`: before `[0,0,383]` / `[100,101,291]`, after `[127,127,127]` / `[100,164,228]`; `node --check`, minified smoke OK, es-check 0.
- Risk/rollback: ordinary (non-all-ones) values read exactly as before; unknown-size elements still use `readSize`.
- New UI text: none

### 2026-12-06 04:36 · module 1 playback/engine · suspected: a PMT that spans more than one TS packet is truncated
- Status: suspected, not fixed
- Symptom: audio tracks missing from the picker, or no audio, on MPEG-TS files with many streams or long descriptors.
- Root cause: `app/engine/mkv-engine.worker.js` `TsDemux.psi()` is only called for the payload-unit-start packet and clamps `end` to that packet, so PSI continuation packets are dropped.
- Fix: none (needs a >184-byte PMT to reproduce; not available here).
- Files: app/engine/mkv-engine.worker.js (unchanged)
- Commit: -
- Verified by: code reading only.
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:36 · module 1 playback/engine · suspected: a 206 with no Content-Range gives no duration and no seek position
- Status: suspected, not fixed
- Symptom: on hosts that omit the total size, the seek bar jumps back to the start on TS files and `File.duration` stays 0.
- Root cause: `Net.size` only learns the total from `content-range`; `tsSeekPos` and cue-less `seekPos` fall back to `{pos: Ts.off, t: 0}`.
- Fix: none (needs such a host to test against).
- Files: app/engine/mkv-engine.worker.js (unchanged)
- Commit: -
- Verified by: code reading only.
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:36 · module 2 audio/subtitles · code and brief disagree: the audio menu still offers to open an outside player app
- Status: suspected, not fixed (needs an owner decision; changing it is an invariant-2/3 change, not a bug fix)
- Symptom: when a file has languages this browser cannot switch, `mkc-2251-audio-menu-no.js` and `AvTracks.html()` in `application-views-detail-player-studio.js` render "open it in <player name>" / "Switch language in <player name>" buttons.
- Root cause: legacy `Handoff.launch` flow still wired to `data-alxp` / `data-avxp`; `mk-2891` and `audio-language-chrome-edge-android.js` both say the app must never send anyone to another app.
- Fix: none applied — removing it changes product behaviour and translated strings, so it is logged per 4.4 instead.
- Files: src/app/js/mkc-2251-audio-menu-no.js, src/app/js/application-views-detail-player-studio.js (unchanged)
- Commit: -
- Verified by: code reading only.
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:36 · module 4 UI/routing · suspected: Back hides the title page under an open ask dialog
- Status: suspected, not fixed
- Symptom: with the pick/ask sheet open over a title page, Back closes the title page and leaves the dialog over Home; the next Back closes the dialog.
- Root cause: `application-views-detail-player-studio.js` back handling closes `#detail` before `#askLayer`.
- Fix: none (no repro; may be deliberate).
- Files: src/app/js/application-views-detail-player-studio.js (unchanged)
- Commit: -
- Verified by: code reading only.
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:36 · module 2 audio · suspected: DubSigns indexes the file's track list with a debrid stream index
- Status: suspected, not fixed
- Symptom: Signs & Songs can assume the wrong track is playing on a multi-audio TorBox file whose stream list counts the video stream, so subtitles switch when they should not.
- Root cause: `mkc-2380-dubsigns-signs-songs-with.js` `DubSigns.audio()` uses `s._audio` (debrid stream index) against `f.tracks.filter(t => t.type === 2)`; `mkc-2601al` documents that index as counting every stream.
- Fix: none (needs a real multi-audio TorBox file).
- Files: src/app/js/mkc-2380-dubsigns-signs-songs-with.js (unchanged)
- Commit: -
- Verified by: code reading only.
- Risk/rollback: n/a
- New UI text: none

### 2026-12-06 04:40 · all · Summary
- Status: fixed+verified (session)
- Bugs fixed: 9 across 4 commits (20fd2ac1 engine x3, 65fcd33c players x4, 2a5fa243 TvCast + DSP, f8853882 lacing). Verified on the built page: guard switches and TvCast (Playwright probes), lacing (worker harness).
- Suspected, logged not fixed: 5 (TS PMT truncation, 206 without Content-Range, outside-player audio-menu handoff [invariant conflict], Back under the ask dialog, DubSigns index).
- Reverted: none.
- Checks: web-src build+check OK, check-links OK, minify + csp-hash OK, es-check on the minified copy 0 not-ES2019, stub grep 0, smoke-web on source and minified OK, layout-check 12 pass / 0 fail (baseline), blocklist --check OK, node --check on engine + server OK. Not run: journey-check (no ffmpeg/catalog access), open-check (5-minute command limit), go vet (no Go toolchain), Android tests (no emulator). Nothing pushed, nothing merged, no signing or version files touched.
- Branch: fix/bug-hunt (from origin/main ce0c64c5).

### 2026-12-06 05:45 · review · Claude review of the freebuff-bug-hunt branch
- Status: reviewed
- Verified: 7 of Freebuff's 9 fixes are correct as committed (TvCast, AirPlay hold, soft-HEVC cleanup, sbOff switch, #ypParty, Twitch timeout + Live tab cap, EBML lacing VINTs).
- Corrected: "MKV tracks with no Language element reported as English" was wrong: RFC 9559 5.1.4.1.19 gives Language the default `eng`, so a missing element means English (older mkvmerge omitted it for English tracks). The default is `eng` again; the valid half stays: LanguageBCP47, when present, now replaces Language.
- Completed: the one-source DSP retry now disconnects the half-built graph first, so a retry after a late failure cannot play the sound twice.
- Commit: fcdb93a6
- Verified by: web-src check, minify + csp-hash, es-check on the minified copy 0, smoke source + minified, layout 12/12, journey-check phone + desktop + TV 0 problems.

### 2026-12-06 05:45 · module 2 audio · audio menus offered to open another player app (owner approved removal)
- Status: fixed+verified
- Symptom: the Sound tab said "open it in <app> to pick another" with a "Switch language in <app>" button, and the Audio & subtitles list offered "Open in <app>" when tracks could not be read.
- Fix: removed the data-alxp / data-avxp buttons and their handlers, and the "Open in another app" section of Player settings (Copy stream link stays). The older hide-after-render patches (mk-3124-player-no-xp and friends) are now no-ops.
- Files: src/app/js/mkc-2251-audio-menu-no.js, src/app/js/application-views-detail-player-studio.js, app/index.html
- Commit: fcdb93a6
- Verified by: grep of the minified build: no data-alxp/data-avxp markup left; checks above.
- New UI text: none (strings removed only)

### 2026-12-06 05:45 · module 4 UI/routing · B1 Android TV Back left the app with No sources or the recovery code open
- Status: fixed, code-verified (Java not compiled here; CI builds it)
- Root cause: MainActivity TV_BACK_JS hands Back to the page only for a fixed id list without noSrc and rcLayer; back() had no rcLayer branch.
- Fix: noSrc and rcLayer added to the list; back() closes rcLayer first; Nav.root() lists rcLayer.
- Files: android/src/com/mkcinema/app/MainActivity.java, src/app/js/application-views-detail-player-studio.js, app/index.html
- Commit: 5f51cb96
- Verified by: Playwright probe on the minified build with the TV user agent, evaluating the exact Java string: noSrc and rcLayer now return true and the layer closes (fresh-profile first Back closes the first-run language picker, the rig artifact).

### 2026-12-06 05:45 · module 1 engine · B4 no size, no seeking when Content-Range is not readable
- Status: fixed+verified (harness)
- Root cause: Net.size came only from Content-Range, which a page cannot read on a cross-origin host that does not expose it, nor on "bytes 0-x/*".
- Fix: Net.total() asks "bytes=0-", reads Content-Range or Content-Length from the headers and aborts the body; probe() uses it only when the first answer gave no size.
- Files: app/engine/mkv-engine.worker.js
- Commit: 5f51cb96
- Verified by: Node vm harness on the real worker: hidden range -> Content-Length, range -> total, nothing -> 0, 500 -> 0.
- Risk: one extra request (headers only, 5 s cap) on hosts that hide the size; none elsewhere.

### 2026-12-06 05:45 · module 1 engine · B2 MPEG-TS PMT longer than one packet was cut off
- Status: fixed+verified (harness)
- Fix: TsDemux.table() gathers a PAT/PMT section across its continuation packets before psi() reads it.
- Files: app/engine/mkv-engine.worker.js
- Commit: 5f51cb96
- Verified by: ffmpeg TS with 42 streams: before 16 streams found, after 42.

### 2026-12-06 05:45 · module 4 UI · B9 body:has() rule dropped on old TV engines
- Status: fixed, not seen on a device
- Fix: the feeds ticker sets html.fd-saver-tick while it shows inside the screensaver; the CSS keys on that class.
- Files: src/app/js/mk-351-feeds-your-feeds-ambient.js, src/app/css/mk-351-feeds-css-news-ticker.css, app/index.html
- Commit: 5f51cb96

### 2026-12-06 05:45 · triage · items checked and left unchanged
- B5 DubSigns: not a bug. s._audio is set to the track's `i` (its place in the audio-only list), not the TorBox `src` stream index, so aud[s._audio] is right.
- B6 Windows guard: not a bug. guard.held is keyed by the origin of the announced address, so the held address is always on the same site; opening it (the real move) is correct.
- B7 SubFit.lift: deliberate since 2.96.3 "steady subtitles" (lifting made subtitles jump); left as is.
- B8 frame guard /yt/: no symptom; left as is. B10 duplicate block ids: nothing reads them and release scripts anchor on block ids; left as is.
- Freebuff's picks-sheet stacking change and its other fixes listed as "already fixed" (stale-generation start, ahead(), Rescue.dispose, AudioLang.probe, Peak listener, idle-cost changes) were never pushed and are not in this branch.

### 2026-12-07 02:30 · Supabase function calls · tmdb-person = 97% of calls, half of them CORS pre-checks
- Status: fixed+verified (harness), not yet deployed
- Found: 209k function calls in 24 h (free plan allows 550k a month). tmdb-person 202k: 105k OPTIONS forced by the `apikey` header, 10k 403s from local test copies, ~27k from test rigs.
- Fix: netFetch sends tmdb-person/title-notes GETs to the site's own /tm/ (Cloudflare worker, tools/mkc-tm, runs the function files unchanged, shared cache), else to Supabase with the key as `k` (no pre-check); device cache (Cache Storage mkc-tm-1) and one call per lookup at once; non-live pages don't call. Functions tmdb-person v14 / title-notes v2 accept `k`. Rollback mkc:edgeTmOff=1.
- Files: src/app/js/services-debrid-vault-rating-posters.js, app/index.html, app/supabase/functions/tmdb-person/index.ts, app/supabase/functions/title-notes/index.ts, tools/mkc-tm/
- Verified by: worker harness 11/11 (direct TMDB and Supabase modes); browser harness 10/10 on the minified build; web-src check, minify, es-check 0, onclick stubs 0, smoke desktop + phone OK.
- Risk: free Workers cap 100k requests/day; past it /tm/ fails and the app falls back to Supabase on its own.
- Bug (found on the live worker, fixed): the worker copied Supabase's answer headers, including its `set-cookie` bot cookie; Cloudflare's cache silently refuses answers with set-cookie, so nothing was ever cached (every lookup went to Supabase). Now only content-type, cache-control and nosniff pass, and the cache key uses the zone's own host. Verified live: 1st lookup `sb`, next 3 `hit`. File: tools/mkc-tm/index.js.

### 2026-12-07 05:40 · Live TV › Live streams · rows squeezed into one giant card on phones
- Status: fixed+verified (harness), handed to release with the 3.23 streams look (owner-requested redesign)
- Found: the Live streams rows used class `st-row`, which is also the Settings list row style in mkc-252css (`display:flex; justify-content:space-between`), so each row became a title column beside one huge card.
- Fix: rows use `stx-row`; same block also gets the owner-requested look (cards with names below, featured stream, stream page, landscape full screen on phones, Add to Home per row, Settings › Live streams).
- Files: src/app/js/mk-319-streamers-streamers-twitch-kick.js, src/app/css/mk-319-streamers-css-streamers-live-tv.css, app/index.html
- Verified by: web-src check; minify + csp-hash; es-check minified 0 (1 allowed); onclick stub grep 0; smoke-web app + minified OK; Playwright phone/landscape/desktop/TV on the minified copy, 0 page errors.
- New strings: On Home; Bring your Twitch follows; Sign in once with a code and everyone you follow on Twitch shows up here.; Streamers you watched; Added to Home; Removed from Home; Live streams on Home; Twitch account; Twitch, Kick and rows on Home; Live TV › Live streams; Settings intro and help lines.

### 2026-12-07 06:45 · Player HUD · film name under the -10 s / play buttons (owner's Android phone, sideways)
- Status: fixed+verified (harness), web handed to release; Android part in a PR
- Found: the 3.12.1 HUD fit (name vs middle buttons) only re-ran on #hud/#player class changes and taps. The middle buttons appear when the loading cover (#pLoad), a message or the simple menu goes away, with no such change, and they fade in (opacity .35 s), which the fit counted as "not visible". So with the controls already up when the film started, the buttons never rose and the name ran under them. Reproduced: old build overlapped at 998x448 (owner's case), 915x412, 740x360, 667x375, 568x320 and 800x450.
- Also found: (a) a long name was wrapped to two lines only after the buttons had risen for one line, so line 2 landed on them (800x450); (b) at 568x320 the name had < 100 px left of the buttons; (c) the 3.21.2 glow fix (`mk-lf-free`, display:block) let a clamped name show all 4 lines; (d) Watch intro was lifted onto the +10 s button on short phones; (e) the fox runner's head touched the year line / badges; (f) native Android player: Skip intro sat at a fixed 150 dp on top of a long film name in the bar.
- Fix: fit also re-runs on #pLoad/#pMsg/#optMenu changes, ResizeObserver (#hudMid, #pTitle, #rxInfo, top row), HUD opacity transitionend, fonts.ready and every 2 s while the controls show; buttons count by display/visibility, not mid-fade opacity; name wraps before the buttons measure it; smallest screens draw the three buttons closer/smaller (`mk-hf-tight`); line count decides `mk-lf-free`; Skip stops below the middle buttons and the end time fades under it (`mk-skip-low`); runner on = more room above the bar. Android: Skip rests above the bar's words while the bar shows; name max 2 lines.
- Files: src/app/js/mk-3121-player-hud-js-player-hud-owner.js, src/app/css/mk-3121-player-hud-player-hud-nothing.css, src/app/js/mk-3105-player-js-player-polish-silent.js, src/app/js/mk-3212-look-storage-off.js, src/app/css/mk-3190-bar-runner-css-bar-runner-seat.css, app/index.html, android/src/com/mkcinema/app/PlayerActivity.java
- Verified by: overlap sweep (14 HUD parts, pairwise) at 13 sizes (phones sideways 998/915/740/667/568, phones upright, desktop 1440/1280/1024/800, TV 960/1920) x 3 names (English, long German, Japanese) x loading/playing: 0 overlaps (old build: 15 cases). Minified copy + old TV WebView profile: 0. web-src check; minify + csp-hash; es-check 0; onclick stub grep 0; smoke-web desktop + phone OK; layout-check 12/12.
- Not verified: real devices; the Android change is not compiled here (no SDK), CI builds it.
- Rollbacks unchanged: mkc:hud4Off=1, mkc:pp3105=0, mkc:lfOff=1, mkc:runOff=1. No new strings.
### 2026-12-07 07:30 · web phone · new Live TV page jumps up when the game card loads (first visit)
- Status: fixed+verified (harness), patch 3.25.3-live-card-phone
- Root cause: guess() in mk-phone-tidy-js kept the old phone layout's height (520-560 px) after 3.25-phone-pages (final 410-419).
- Fix: html.mk-ph guess 410 + half of width over 412. Verified by test/jump.cjs (iPhone/Pixel/SE 0 px, was 110-141).

### 2026-12-07 07:45 · web · top tab bar slides 43 px a second after Home shows (sideways phones, tablets)
- Status: fixed+verified (harness), patch 3.25.3-steady-tabs
- Root cause: the Music tab is inserted by mkc-283-music, which loads after Home (lz/).
- Fix: Music tab in the #tabs markup; go('music') before the lazy code waits for mkc:lazy. Verified by test/tabs.cjs (incl. EARLY=1 press).

### 2026-12-07 08:00 · web · Discover rows pushed down 500-700 px as the top cards arrive (TV, computer, tablet, sideways phone)
- Status: fixed+verified (harness), patch 3.25.3-discover-steady
- Root cause: #dxSpot (feature) and #dxPick (Critics' Pick) were inserted above rows that already showed; only portrait phones held a place.
- Fix: #dxSpot keeps its CSS height while data-wait; #dxPickWait place-holder replaced/removed by CriticsPick.place(). Rollback mkc:dxWaitOff=1. Verified by test/disc.cjs.
- Not verified: real devices; WebKit.

### 2026-12-07 07:30 · Title page · details never load ("No synopsis available.", no picture, no episodes)
- Status: fixed+verified (harness), handed to release as patch 3.25.3-meta-fill
- Found (owner's phone, The Boroughs, for weeks): `StremioEngine.fetchMeta` took the first addon answer and stopped. (a) A title saved under an id no installed addon looks up (tmdb: id, an id from a removed addon) got no answer at all, and the built-in TMDB stand-in only takes IMDb ids, so the page showed only the card's name, forever. Reproduced pixel for pixel with `tmdb:224941`. (b) Cinemeta answers some shows with only an episode list (Criminal Minds tt0460633: no name, synopsis or pictures); that answer won, so the page lost even its name. (c) `deEntMeta` wrote `name: undefined` into answers without a name, which hid the card's own name. (d) An IMDb id Cinemeta and TMDB don't know (One Tree Hill tt3224092 in a catalog addon) had no way back.
- Fix: an answer without name, synopsis or picture keeps the search going; later addons (incl. MKCinema Meta / TMDB) fill only the empty fields, so the first addon's id and episodes stay. If nothing knows the id: TMDB id → IMDb id (own key, else tmdb-person `ids`), else exact name (+ year ±1) in a Cinemeta search; anime, own-file and MKCinema row ids are never name-matched. A watchlist entry saved under the old id moves to the IMDb id. `deEntMeta` only touches keys that exist. Counter `err:meta_empty` (max 5 per session) when a page is still empty after all of this. Rollback mkc:metaFillOff=1.
- Sweep: 1,450 catalog titles (Cinemeta top + 2026, Streaming Catalogs Netflix/HBO/Disney+/Prime/Apple TV+, TMDB on the air/airing today/popular/upcoming/now playing): 8 episodes-only answers, 2 no answer, 1 with no IMDb id (11 empty pages, 0.8 %), 18 more without a synopsis.
- Files: src/app/js/core-utilities-storage-audio-stremio.js, src/app/js/application-views-detail-player-studio.js, app/index.html
- Verified by: patch test (patches/3.25.3-meta-fill/test/meta-fill.cjs) FAIL 4/5 on live 3.25.1, PASS 5/5 patched (minified); web-src check; minify + csp-hash; es-check 0 (1 allowed); onclick stub grep 0; smoke-web app + minified OK.
- Not verified: the owner's exact saved id (his synced data was not read); real devices. No new strings.

### 2026-12-07 19:40 · Accounts · Google-only account got a bare "Invalid login credentials" on the email form
- Status: fixed+verified (headless, minified copy); not verified on a real iPhone
- Symptom: someone whose account was made with Continue with Google types the Gmail address and a password into the email form; the toast only says "Sign in: Invalid login credentials" with no hint that the account signs in with Google (auth logs 12-07: one iPhone tried 5 times). Device: all.
- Root cause: account-keys-sign-unlock-new.js A.signIn rethrew the server error as is; a Google account has no password.
- Fix: when Google sign-in is on (Account.google) and the error is invalid credentials, the error says to use the Continue with Google button.
- Files: src/app/js/account-keys-sign-unlock-new.js, app/index.html
- Commit: (this commit)
- Verified by: web-src check OK; minify + csp-hash; es-check 0 failures; onclick stubs 0; smoke-web /tmp/web desktop+phone ok; Playwright stub test on the minified copy: Google on -> new message, Google off -> old message.
- Risk/rollback: message text only; no rollback switch needed.
- New UI text: "Wrong email or password. If you made this account with Continue with Google, sign in with that button instead."

### 2026-12-07 20:50 · Engine · DTS/TrueHD sound and PGS subtitles on Safari (iPhone, iPad, Mac)
- Status: fixed+verified (WebKit 26.6 Playwright build + Chromium, minified copy); not verified on a real iPhone/iPad/Mac Safari
- Checked in WebKit with generated files (H.264 + DTS 5.1 + TrueHD 5.1 + PGS; MKV, MP4, TS, M2TS): MKV DTS/TrueHD converted to AAC and PGS drawn already worked.
- Bugs found and fixed:
  1. Switching the sound track mid-film (DTS → TrueHD) stopped the engine in WebKit ("append failed (The object is in an invalid state)", video error 3) and fell back to Safari's own player, which can't open MKV: the film went to 0:00 and died. Cause: `E.setAudio` always called `SourceBuffer.changeType` even when the type stayed AAC. Fix: changeType only when the audio MIME really changes (`E.aMime`). 5/5 WebKit runs, Chromium unchanged.
  2. TrueHD inside TS/M2TS (Blu-ray remuxes, stream type 0x83) was ignored: the film played with no sound. Fix: `tsKind` 0x83 → truehd; `truehdUnits` drops the AC-3 frames carried in the same stream and feeds TrueHD units to the decoder.
  3. PGS subtitles inside TS/M2TS (stream type 0x90) were never listed. Fix: they become S_HDMV/PGS tracks and their PES payloads go to the page's PGS painter (same as MKV).
  4. TS DTS tracks were labelled "stereo" for 5.1 (channel count read from the DTS core header now).
  5. MP4 with DTS/TrueHD sound whose name doesn't say so played silent on Safari: Safari has no decoded-byte counter and `Rescue.silent()` only saw `audioTracks`. Fix: `Rescue.unheard()` reads the file's own track list (engine peek, cached) when the browser has no decoded-byte counter; a default DTS/TrueHD/MLP track hands the film to the engine. Rollback mkc:unheardOff=1.
- Engine cache key 3210 → 3256 (page + worker) so the new worker loads.
- Cost: DTS 5.1 → AAC stereo conversion measured at about 7 % of one server core (libav.js WASM in node); TrueHD is about 3x DTS (native ffmpeg ratio). Runs in the worker.
- Files: app/engine/mkv-engine.js, app/engine/mkv-engine.worker.js, app/engine/README.md, src/app/js/player-extras-title-logo-loading.js, src/app/index.html, app/index.html
- Verified by: web-src check; minify + csp-hash; es-check 0 (1 allowed); onclick stubs 0; smoke-web minified desktop+phone OK; WebKit harness (7 files: engine active, sound converted, PGS pixels on canvas for MKV + M2TS, in-place switch both ways); Chromium switch/M2TS runs.
- Not verified: real Apple devices (Linux WebKit uses GStreamer, not AVFoundation, and decodes DTS itself), whether Apple Safari lists an undecodable DTS track in audioTracks (fix 5 doesn't depend on it), real Blu-ray M2TS TrueHD with Atmos (decoder plays the TrueHD core), PGS in iPhone native fullscreen (not drawn there, by design).
- New UI text: none.
### 2026-12-07 09:50 · tools · journey-check fails phone "home settles" when the banner turns on its own timer
- Status: fixed+verified (tool)
- Symptom: Web checks / full journey runs fail now and then with `img moved 34-73 px` on phone Home (PR 546 CI); phone-only reruns pass.
- Root cause: the Home banner turns to its next title on a timer; when that lands inside the settle watch window, the new title's art and the dots match the old marks by name and width and count as moved.
- Fix: marks record whether they are inside #hero; the step reads the banner title before and after the watch and ignores #hero marks when it changed. Everything else on the page is still checked.
- Files: tools/journey-check.mjs
- Verified by: forced banner turn inside the watch window: origin/main tool FAIL `img moved 34 px; button "Show featured 2" moved 24 px`, this tool PASS; normal phone run on live 53/0.
- Risk/rollback: a real jump inside the banner during a turn is no longer caught in that one window (banner jumps without a turn still are).
- Bug (12-08, fixed): after 3.22 went live, 97% of the remaining Supabase function calls (30.5k tmdb-person GETs a day) came from the Android app. Its WebView runs on mkcinema.pages.dev, and EdgeTm.net only used the worker when the page was on app.mkcinema.app. Now every live home asks https://app.mkcinema.app/tm/ across sites with a plain GET (no pre-check), and the worker answers those origins with access-control-allow-origin. Files: src/app/js/services-debrid-vault-rating-posters.js, app/index.html, tools/mkc-tm/index.js. Verified: edge-tm harness 14/14 on the minified build (new android-home check), es-check 0, smoke ok, live cross-site fetch from mkcinema.pages.dev 200.
### 2026-12-08 08:25 · Mac app · Any pop-up or new-window link closes the Mac app (Update button, "Open the addon's page")
- Status: fixed+verified (macOS 15 and 26 runners)
- Symptom: the Mac app quits at once when the page opens a new window: Settings › Updates › Update (window.open) and "Open the addon's page" on "The addon sent a message, not a video" (target=_blank link). Reported on 1.4.0/1.4.1; device: desktop (Mac).
- Root cause: `mac/main.js` implemented `webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:` in JXA. Whatever a JXA method returns for an `id` result reaches WebKit as a bad pointer: EXC_BAD_ACCESS in `WebKit::UIDelegate::UIClient::createNewPage` (crash report from the runner). Every version with that method crashed; the launch test never opened a window, so CI stayed green.
- Fix: the method is gone (WebKit then opens no second window and asks nothing). The page bridge reports new windows instead: `window.open` with no target or a non-_self target, and target=_blank or Cmd-clicked links that the page did not cancel, send `open`; `bridge()` (main frame of MKCinema's page only) loads MKCinema pages in the window and hands the rest to `openOutside` (same scheme list). Frames still can't open anything.
- Files: mac/main.js, .github/workflows/mac-smoke.yml
- Verified by: new launch-test step (flag `selftest-links`: window.open + target=_blank link click from the page, then the normal ping). Before the fix: both runners crashed (osascript .ips, `missing: opened outside example.com`, run 48016340151). After: macOS 15 and 26 PASS, `opened outside example.com` and `example.org` logged, app quits by itself (run 48017357990).
- Not verified: a real person's Mac; middle-click (auxclick) on links opens nothing now.
- New UI text: none.
### 2026-12-08 08:25 · Mac app · Mac app 1.4.1 says it is 1.4.0, so Updates offers 1.4.1 forever
- Status: fixed+verified (macOS 15 and 26 runners)
- Symptom: after installing 1.4.1, Settings › Updates still shows "On this device: 1.4.0 · Newest: 1.4.1" with an Update button; device: desktop (Mac).
- Root cause: `mac/main.js` had `VERSION = '1.4.0'` hard-coded; the 1.4.1 package bump changed Info.plist and package.sh only.
- Fix: VERSION is read from the bundle's Info.plist (CFBundleShortVersionString), falling back to 1.4.1.
- Files: mac/main.js, .github/workflows/mac-smoke.yml (checks the log says `started <Info.plist version>`)
- Verified by: runners log `started 1.4.1`; the new check passes.

### 2026-12-08 04:30 · UI/TV · TV Home: posters at the screen edge, start jumps, a slow addon holding rows back
- Status: fixed+verified in emulated TV (960x540, TV user agent, Playwright Chromium, minified + lazy-split build); not verified on a real TV
- Symptom (Android TV, Reddit): with the Top menu, posters and wide cards sat on the left edge of the screen (Interface size made no difference); Home jumped at start; rows filled slowly.
- Root causes:
  1. `--tv-g` was `max(16px, 5vw - 48px)` = 16 px on 960 px TV pages (most TVs), inside the part TVs crop. Premiere Home also indents row titles 25 px but not the posters, so posters started 25 px left of their titles. On TV engines before Chrome 79 `max()` is unknown, so the value was invalid and the edge was 0. (mkc-ds-css, mk-330-premiere css)
  2. TV side menu classes (`mks-on mks-tv`) were set by `MKRail.apply()` ~1 s after first paint: `main` moved 84 px right (layout shift 0.565 in Chrome's own measure). (mk-3152-side)
  3. Instant Home picture (mk-289-fast-save/-show) did not match the real Home on premiere/light looks: no side menu strip, a dark box and dark fade instead of the page-colour fades (#pvScrim), logo filter lost, and the banner art saved before a late art answer that the next start does use. The swap at the end of the start looked like a jump.
  4. `renderHome` late rows hold one of 3 turns (`AllRows.slot`) for the whole fetch (15 s timeout): a slow addon's catalogs stopped every row behind them.
- Fix: TV-safe edge 48 px (5 %) with the Top menu, 16 px with the side menu, plain values first and max() under @supports; premiere Home posters start under their row titles and the row marker strip sits in that gap; side menu classes set in the head script `side-default.js` (apply() takes them off when the device should not have them); the instant picture records the page-colour fades, the side strip, logo filter and the cached art; a late row passes its turn on after 2.5 s (its own row keeps waiting).
- Files: src/app/css/mkc-ds-css-design-system-one.css, src/app/css/mk-330-premiere-css-tokens-only-premiere.css, src/app/css/mk-3201-menu-css-menu-polish-rollback.css, src/app/js/side-default.js, src/app/js/mk-3152-side-side-menu-rollback.js, src/app/js/mk-289-fast-save-instant-home-tvs.js, src/app/js/mk-289-fast-show-instant-home-tvs.js, src/app/js/application-views-detail-player-studio.js, app/index.html
- Commit: (this commit)
- Verified by: web-src check OK; minify + csp-hash; es-check minified 0 (1 allowed), live-style build + 36 lz files 0; onclick stubs 0; smoke-web minified desktop+phone ok; layout-check 12/12; rig on build 3.25.6 vs patched: Top menu first poster x 16 -> 73 (= title), side menu 100 -> 125 (= title); start layout shift side menu 0.60 -> 0.04; second start picture matches (frames); fake addon with 4 catalogs answering in 9 s: rows behind them asked at 10.3 s+ -> 3.5 s; boot rig TV cold 5+5 runs Home ready median 10.1 -> 9.4 s (within noise); journey-check --devices=tv live 66/0, patched 66/0.
- Risk/rollback: TV layout only (html.tv). Side menu rollback mkc:sideOff=1 still works (Top menu then gets the 48 px edge). A late row can now run 4+ fetches at once while slow ones finish.
- New UI text: none.

### 2026-12-08 Phone banner soft and swapping pictures; phone trailers boxed (web patch 3.25.7-phone-art-trailers, tmdb-person v16)
- Symptom: on phones the Home banner looked blurry, pictures could change after they showed, and trailers played in a small box in landscape with the bar under them.
- Root cause: the tall phone banner (412x705) cuts the middle third out of a 1280x720 wide picture and scales it about 2.5x; the 2.46.4 first-screen rule also turned every phone banner into the 1280 px copy and swapped a small copy for the full one on screen; a late art answer could repaint the banner while the start-up class was still on. Trailers only went full screen from the bar button, and full screen kept 16 px padding and the bar below the video.
- Fix: phones (html.mk-ph, tall banner) show the title's best-liked textless 2:3 poster at full size (w780 on Data Saver/2g/3g), else the full-size wide picture; the picture a title first shows with is kept for the visit (heroArt/HeroPic), the first banner waits up to 1.2 s for it; tmdb-person v16 returns `poster` in a=art. Touch devices open trailers full screen + landscape (retry on next tap if refused), video fills the screen, bar floats and hides after 3 s, leaving full screen closes the trailer; iPhone fills the window. YouTube page keeps its own layout.
- Files: app/index.html (web patch, via release), app/supabase/functions/tmdb-person/index.ts
- Verified by: Pixel 7 rig with a v16 stand-in: banner naturalWidth 2000 (was 1280), one picture per title from first paint; trailer frame 915x412 full screen (was 590x332), es-check 0, smoke ok.
- Risk/rollback: original posters are 0.5-2 MB each (the next one is fetched ahead); textless posters on TMDB can be fan-made (filtered to vote average >= 5). Rollbacks mkc:phArtOff=1, mkc:trFullOff=1.


### 2026-12-07 18:45 · counters · Problem counters stacking (err:stall and others)
- Status: fixed+verified (counting logic; real-device stalls not reproduced)
- Symptom: err:stall, err:back_noop, err:meta_empty, err:pv_trail piled up per person instead of per problem; Pulse showed them as many problems. all devices.
- Root cause: configuration-effects-presets.js Health.init counted every wait over 5 s as a stall (also the load after a seek and a wait the viewer paused through), up to 20 per visit for one film; Health.backCheck counted every Back press on the same stuck screen; StremioEngine.fetchMeta counted err:meta_empty per call (each screen asking for the same title); mk-3218 counted YouTube embed refusals (150/101/100, outside cause) as err:pv_trail.
- Fix: stall = once per film (+ err:stall:native|page), repeats note:stall_again, seek loads note:stall_seek, pause/hidden page ends the wait; repeat Back on the same stuck screen within 60 s = note:back_noop_again; meta_empty once per title per visit; pv_trail 150/101/100 = note:pv_trail:<code>.
- Files: src/app/js/configuration-effects-presets.js, src/app/js/core-utilities-storage-audio-stremio.js, src/app/js/mk-3218-tv-fixes-idle-trailer-tv.js, app/index.html
- Commit: see PR
- Verified by: web-src check ok; minify + csp-hash; es-check minified 0; stub grep 0; smoke-web /tmp/web desktop+phone ok; stall test (patches/3.25.7-stall-once/test/stall.cjs) PASS on repo build and on b2967+patch, FAIL on live d2967 (paused wait and seek load counted as stalls, 2 stalls and 2 Back presses each counted twice).
- Risk/rollback: rates drop on Pulse from this version on (counts become per problem). localStorage mkc:stallOnceOff=1 restores the old stall/back_noop counting.
- New UI text: none

### 2026-12-08 08:50 · module 1 playback · live HLS on Safari stays black when Safari's own player can't load it
- Status: fixed, not verified on device
- Symptom: a live sports HLS stream (H.264/AAC, CORS open, link token locked to the address that asked the addon) is black on iPhone (web app) from the addon and from Watch from a link; the same stream plays in Chromium; device: iPhone/iPad/Mac Safari.
- Root cause: `mkc-safari-safari-playback-iphone.js` `loadUrl` sends every .m3u8 only to Safari's own player; when that player is refused or gets no picture, failover had nothing else to try for a single live source, and `Safari.arm` stopped watching at `readyState >= 1`, so "details but no picture" waited forever.
- Fix: `Safari.hlsJs()` gives the same stream one try in hls.js (MediaSource/ManagedMediaSource) from `Failover.next` before the next source/message; `arm` needs `readyState >= 2` for native HLS.
- Files: src/app/js/mkc-safari-safari-playback-iphone.js, app/index.html
- Commit: see branch claude/project-thread-f33inl
- Verified by: Playwright rig, iPhone UA, local HLS with native `<video>` requests answered 403 / never answered: before "None of the sources would start", after picture in ~4 s / ~10 s; without the block the native path is unchanged; repeated on the minified copy and on the 3.25.x release base + patch.
- Risk/rollback: `localStorage['mkc:wkHlsOff']='1'`; only runs after Safari's own player already failed.
- New UI text: none

### 2026-12-08 08:50 · module 1 playback · "not web-ready" stop screen pointed at an outside player
- Status: fixed+verified
- Symptom: "The addon marked this stream as not web-ready … An external player is the safer choice" with Try in browser / .m3u playlist / Copy stream URL, whenever the block that clears the flag hadn't run for that stream (seen on the Mac app); device: all browsers.
- Root cause: `application-views-detail-player-studio.js` `playStream` branch for `notWebReady` (breaks invariant 2); the torrent message also said "Hand it to a torrent-capable player".
- Fix: branch removed (the stream goes to `loadUrl`; engine, codec checks and failover decide); torrent body reuses the existing in-app line, no hand-off buttons.
- Files: src/app/js/application-views-detail-player-studio.js, app/index.html
- Verified by: unit.cjs (patch test): before = stop screen, after = readyState 4, no message; minified copy same.
- Risk/rollback: a truly undecodable not-web-ready file now fails into the normal failover/message path instead of the stop screen.
- New UI text: none

### 2026-12-08 08:50 · addons · an addon's "use an external player" advice row listed and played as a source
- Status: fixed+verified
- Symptom: a sports addon adds "Tip: Use an external player … MPV and VLC are recommended" with its JSON /health page as the link; it shows as a source and failover/Next source can play it (black).
- Root cause: `core-utilities-storage-audio-stremio.js` `fetchStreams` kept every object stream.
- Fix: `MkAddonPage.tip()` (non-media link whose text says external/another/other/outside player) is filtered out in `fetchStreams`.
- Files: src/app/js/core-utilities-storage-audio-stremio.js, src/app/js/mk-2966-addon-page-addon-page-source.js, app/index.html
- Verified by: unit.cjs tip() true for the advice row, false for a real .m3u8 row named "Use another player".
- Risk/rollback: a real stream without a media extension whose name says "external player" would be hidden.
- New UI text: none

### 2026-12-08 08:50 · UI · links typed without https:// refused
- Status: fixed+verified
- Symptom: Watch from a link said "Paste a link that starts with http:// or https://" for `example.com/live.m3u8`; Paste many addon links dropped `example.com/…/manifest.json` (the single addon field already added https://).
- Root cause: `mk-31-finer-touch.js` `PlayLink.ok` and `mkc-242t-welcome-tour-redesigned.js` bulk filter only accept a scheme.
- Fix: `PlayLink.fix()` adds https:// to a host-shaped link; the bulk list does the same for `host/path` entries.
- Files: src/app/js/mk-31-finer-touch.js, src/app/js/mkc-242t-welcome-tour-redesigned.js, app/index.html
- Verified by: unit.cjs fix(): `sports.example.to/a/manifest.json` -> https://…, https and magnet unchanged.
- Risk/rollback: none.
- New UI text: none

### 2026-12-08 08:55 · all · Summary (sports streams in-app)
- Status: 4 fixed (1 not verified on device), 0 reverted.
- Checks: web-src check OK; check-links 437; minify + csp-hash OK; es-check on minified 0 (1 allowed); `onclick=()=>void 0` 0; smoke-web app + minified OK; layout-check 12/0. Not run: journey-check, open-check, go vet, Android.
- Branch: claude/project-thread-f33inl
### 2026-12-08 03:15 · android SmoothScreen + mkc-221 SmoothHz · "Highest refresh rate" on but the frame-rate counter reads 60 fps
- Status: fixed, not verified on device
- Symptom: phone (Pixel, 120 Hz) with Highest refresh rate on: Show frame rate reads 60 fps; the setting still says "Holds your screen at 120 Hz". In the owner's screenshot Battery Saver is on.
- Root cause: (1) Battery Saver (and the phone's own Smooth display / Motion smoothness at 60) cap every app at 60 Hz; Android ranks them above an app's request, so no app can pass them. The page never knew and kept claiming 120 Hz. (2) SmoothScreen read Battery Saver only when the app started (MainActivity.onCreate), so after Battery Saver went off the screen stayed at the phone's choice until a restart. (3) Only preferredDisplayModeId was set; Android 15+ per-view frame-rate votes and some makers' rules that read preferredRefreshRate could still hold the drawing rate at 60.
- Fix: SmoothScreen.ask also sets preferredRefreshRate and, on Android 15+, votes REQUESTED_FRAME_RATE_CATEGORY_HIGH on the WebView; refresh() re-runs the last request (film rate kept) on onResume and on ACTION_POWER_SAVE_MODE_CHANGED; MKAndroid.hz() adds "now" (Display.getRefreshRate) and "saver". Page: help text says Battery Saver is holding 60 Hz when it is; the counter adds " · Battery Saver" or " · screen N Hz" when something outside MKCinema caps it. Old apps see the old text.
- Files: android/src/com/mkcinema/app/SmoothScreen.java, android/src/com/mkcinema/app/MainActivity.java, src/app/js/mkc-221-what-still-needs.js, src/app/js/settings-local-files-boot.js, app/index.html, app/i18n/*.json
- Commit: see PR
- Verified by: javac (android-35) SmoothScreen.java clean, MainActivity only missing-library errors (androidx/webrtc libs not in this VM); web-src check OK; minify + csp-hash; es-check 0 (1 allowed); onclick stubs 0; smoke-web minified desktop+phone OK; patches/3.25.8-hz-honest/test/thz.cjs 5 cases 20/20 PASS (saver, capped, full, off, old app).
- Not verified: a real 120 Hz phone (no device here); whether the Android 15 view vote changes anything on Pixel (harmless where toolkit voting is off).
- Risk/rollback: web mkc:hzOff=1 hides the row as before; native change only runs with the setting on (vote) or re-applies the same request.
- New UI text: "Battery Saver is on, so Android holds every app at 60 Hz right now. Turn Battery Saver off and MKCinema runs at {0} Hz again.", "{0} fps · Battery Saver", "{0} fps · screen {1} Hz" (47 languages added)
- 2026-12-08 (release thread): recovery text still pointed at another player app in browsers (Settings › Torrents note, Hide torrent sources help, "No browser-playable stream yet… hand off to an external player", player error card "hand it to an external player", 3 Help › A stream won't start lines, plain-http channel screen "needs another player", a What's new line). All reworded to in-app ways out (another source, Only sources that play here, MKCinema server as proxy) in 47 languages. Fixed; live as web 3.26.1.

### 2026-12-08 05:40 · UI · Unprompted notices popped up over what people were watching
- Status: fixed+verified (shipped live as web 3.26.0)
- Symptom: friend messages, "Out now" reminders, score alerts, recording results, app update bar, What's new card, owner notices, effects/Snappy notes and new-episode toasts all popped up on screen. all devices.
- Root cause: each feature called toast()/its own banner directly; the 3.24 updates panel (bell) existed only on phones.
- Fix: one store (window.MkNt.take, key-deduped, mkc:ntNotes) feeding the bell panel on every device: phone/tablet pill bell, side menu "Notifications" row above Settings (TV opens an X8 layer), Easy bar bell, narrow-window pill bell. A gold light stays on until the panel is opened. Kept as pop-ups: errors, confirmations, calls, Live TV "Starting now", family helper, offline/online.
- Also: What's new card buttons were cut off on short screens (.wn-foot now sticky); the DRM toast still had a sentence pointing to another player (removed).
- Files: src/app/ (mk-324-ph-js, side menu, Easy bar, callers at their definitions, new style mk-3262-nt-css), app/index.html, app/i18n/*.json (3 strings, keys added only)
- Commit: see PR
- Verified by: web-src check ok; minify + csp-hash; es-check minified 0; stub grep 0; smoke-web app + /tmp/web ok; same code as live build d2971 (journey 166/0, banner-edge 9/9 there); Playwright rig on phone, tablet, desktop, TV in every menu mode.
- Risk/rollback: localStorage mkc:ntInboxOff=1 brings back the old pop-ups and banners.
- New UI text: "Notifications in one place", "One note in Notifications, once per update.", What's new body (47 languages)
- 2026-12-08 (release thread): tablets missed the 3.24 layout because fit() excluded html.mk-pad; fixed in 3.25.7-tablet-layout, rollback mkc:padPhOff=1. Live since web 3.25.8; source synced here with web 3.26.1.
### 2026-12-08 07:20 · Updater.check / MkAutoUpd · Android apps stopped updating themselves (3.26.2 "to the bell")
- Status: fixed+verified (page); device run via own-download CI
- Symptom: own-download CI: a 1.0.0 test app sits on Home for 15+ min and never downloads the update. Live page with a fake MKAndroid (version 1.0.0): Updater.check(true) calls neither updateAuto nor update, and no bar shows.
- Root cause: 3.26.2 sends "Android app N is ready" to the bell (MkNt.take) and returns before Updater.bar; the automatic download lived only in MkAutoUpd's bar wrapper, so it never ran on any phone with the bell.
- Fix: MkAutoUpd.start(v) holds the automatic download; Updater.check calls it first, the bar wrapper uses it too. The bell/bar only get the update when the app can't take it by itself (setting off, no install permission, old app).
- Files: src/app/js/mkc-28-big-screen-release.js, src/app/js/mkc-270gp-household-gaps-continue.js, app/index.html
- Commit: see PR
- Verified by: fake-MKAndroid page test 4 cases 8/8 PASS on the minified build (auto: updateAuto called, no bar; no permission / setting off / old app: no forced download); same test on origin/main FAIL (no call). es-check 0, stub grep 0, smoke-web minified desktop+phone OK.
- Risk/rollback: Settings › Updates › "Update the app by itself" off restores bell-only.
- New UI text: none

### 2026-12-08 16:10 · UI / What's new · versions shipped without notes left the list skipping the version you are on, and the bell note opened to nothing
- Status: fixed+verified
- Symptom: on 3.26.2 the What's new list started at 3.26.0 (3.26.1 and 3.26.2 had no entry); a silent update still lit the bell with "What's new in MKCinema x", which opened nothing; device: all.
- Root cause: `mkc-228w-what-s-new.js` only lists hand-written RELEASES entries, and `WhatsNew.init` posted the note whenever the version rose, even when `since(prev)` was empty.
- Fix: entries for 3.26.1, 3.26.2 and 3.25.3-3.25.5; a version with no entry gets an automatic "Fixes and speed" entry at run time (dated the day the device first ran it, `mkc:wnAutoDay`); an update whose only entries are automatic sends no note.
- Files: src/app/js/mkc-228w-what-s-new.js, app/index.html, app/i18n/*.json
- Commit: see PR
- Verified by: web-src check; minify + lazy-split + csp-hash; es-check 0; stub grep 0; smoke-web minified OK; Playwright on the split build with APP_VERSION 3.26.9: list 3.26.9 (auto) > 3.26.2 > 3.26.1, no note from 3.26.8, note from 3.26.0.
- Risk/rollback: none known; entries newer than APP_VERSION stay hidden as before.
- New UI text: "Fixes and speed", "Smaller fixes and speed-ups across the app.", "Fixes right in the app", "When a source or channel can’t play, MKCinema now shows the fix right here: another source, another channel, or the setting that makes it play.", "Android apps update themselves again", "On Android phones, tablets and TVs, new versions of the app download by themselves again, so you stay on the newest one." (47 languages added)

### 2026-12-08 16:10 · UI / seats · phones and tablets had nowhere to see which seat is in use
- Status: fixed+verified
- Symptom: after picking a seat at start, the phone/tablet layout showed no seat anywhere, so people forgot which seat they were in; device: phone, tablet.
- Root cause: the seat picture lives on the side menu (TVs, computers) and the account chip, neither shown in the phone layout (`mk-324-ph-js`).
- Fix: `seatBtn()` in `mk-324-ph-js` puts the seat's picture at the end of the corner pill when the house has 2+ seats; a tap opens Who's watching. `Seats.refresh()` fires `mkc:seats` so edits repaint it.
- Files: src/app/js/mk-324-ph-js-function-use-strict.js, src/app/js/mkc-28-big-screen-release.js, src/app/css/mk-324-ph-phone-layout-main.css, app/index.html
- Commit: see PR
- Verified by: Playwright phone 412 px + tablet 820 px on source and split builds: button 38x38 at the pill end, same size as Miko/bell; tap opens Who's watching; switching seat shows the new animal after reload; 0 page errors.
- Risk/rollback: hidden with 1 seat; `mkc:portraitOff=1` still removes the phone layout.
- New UI text: none (aria label reuses "Who’s watching?")

### 2026-12-09 00:40 · UI / TV remote · password box could not be opened with OK on older TV engines
- Status: fixed, not verified on device (verified on a real Chromium 83 engine)
- Symptom: Android TV (Reddit, "password box unable to select after startup"): OK on the Settings › Account password box showed "Sign in: Enter your password" instead of opening the box; OK on the first-start debrid key box showed "Pick your debrid service first" and moved the highlight away; Unlock synced keys the same. device: tv (engines before Chrome 89).
- Root cause: `TvType.guard` (mkc-28-big-screen-release.js) caught the opening OK with a capture listener on the box itself. Before Chrome 89 a target's listeners run in the order they were added, so the box's own Enter listener (Account bind, MkKeyStep.after, sk-pass), added before the guard, ran first.
- Fix: the open-on-OK step is `TvType.unarm`, run from one document capture listener, so it runs before anything on the box in every engine. Enter in an open box still sends.
- Files: src/app/js/mkc-28-big-screen-release.js, app/index.html
- Commit: see PR
- Verified by: web-src check; minify + csp-hash; es-check 0; stub grep 0; smoke-web app + minified OK; journey-check /tmp/web --devices=tv 66 pass 0 problems; Chromium 83 headless with TV app UA: Account email/password and key box open on OK and take typing, no toast; Enter in the open box still runs Sign in / Connect. Live 3.26.3 on the same rig shows the toasts.
- Risk/rollback: document-level keydown capture listeners added later still see the press; listeners on the box and its ancestors no longer see the opening OK (intended). No switch.
- New UI text: none

### 2026-12-09 01:55 · Player / phones · films boxed with black bars on all four sides, each film sized differently
- Status: fixed, not verified on device
- Symptom: Android phone sideways: many films sat in a box with bars left, right, top and bottom; others filled the width.
- Root cause: the player always started on Fit and reset to Fit after every film. A 16:9 file with a wide film and black bars baked into the picture, fitted on a 20:9 phone, leaves bars at the sides plus the baked bars above and below. The report screenshot matches this exactly (2389/2992 px = 16:9 at full height, 2.35:1 picture inside).
- Fix: `PicFit` (application-views-detail-player-studio.js): phones (touch, not TV, screen >= 1.9:1) start every film on Fill; on phones Fill covers only when the film is narrower than the screen and at least 1.6:1 (wider films and 4:3 keep their shape). The Aspect ratio pick or a pinch is remembered per device (`mkc:picFit`). Native mpv picture (mk-2941) follows the same rule; picture re-applied on the video's `resize`.
- Files: src/app/js/application-views-detail-player-studio.js, src/app/js/mk-2941-fs-fire-stick-fixes.js, app/index.html
- Commit: see PR
- Verified by: web-src check; minify + csp-hash; es-check 0; stub grep 0; smoke-web minified desktop + phone OK; Playwright 998x448 phone on source and minified: 16:9 with baked bars and 16:9 fill the width, 2.39 and 4:3 unchanged; 1280x800 tablet unchanged (Fit); pick Fit is kept for the next film; rollback works.
- Risk/rollback: `localStorage['mkc:fillOff']='1'` restores Fit start, cover Fill and no memory. 16:9 films lose about 10% at top and bottom on 20:9 phones (pick Fit to keep it, remembered).
- New UI text: none

### 2026-12-09 03:30 · Health counters · errors while the page loads were never counted
- Status: fixed, verified in browser
- Symptom: 12-08 one desktop page run sent ~100 err:js keys (ReferenceError: Store, S, engine, Channels, APP_VERSION... in every later block and every lz/ file) with no key for the error that started it. The first failure was invisible.
- Root cause: Health's `error` / `unhandledrejection` listeners were added in `Health.init()`, which runs on window `load`. Any error while the page was still loading (the kind that leaves the core undefined = a dead page) was never counted; only the follow-on errors after `load` were.
- Fix: listeners moved to `Health.errs()`, called right after `Health` is defined (configuration-effects-presets.js); `init()` calls it too (no-op). Errors before `load` also add `err:js:boot` / `err:promise:boot`.
- Files: src/app/js/configuration-effects-presets.js, app/index.html
- Commit: see PR
- Verified by: patches/3.26.6-err-fixes/test/err-fixes.cjs on the minified live build: a script failing during load is counted (err:js + err:js:boot + err:js:f:ReferenceError); clean start counts 0. Live 3.26.5: counted nothing.
- Risk/rollback: err:js can read a little higher after ship (errors before `load` now count). Compare without err:js:boot.
- New UI text: none

### 2026-12-09 03:30 · Health counters · err:meta_empty counted titles nobody opened
- Status: fixed, verified in browser
- Symptom: err:meta_empty 44 -> 67/day (11 -> 27 groups) on 12-08 with no change in title pages.
- Root cause: counted inside `engine.fetchMeta`, which ~40 background callers use (phone/tablet new-episode panel, banner, trailers, alerts). Tablets got the phone layout on 12-08, so more background asks, more counts.
- Fix: fetchMeta counts `note:meta_thin`; `openDetail` counts `err:meta_empty` once per title only when the opened page (card data + answer) has no name, synopsis or picture.
- Files: src/app/js/core-utilities-storage-audio-stremio.js, src/app/js/application-views-detail-player-studio.js, app/index.html
- Commit: see PR
- Verified by: err-fixes.cjs: background ask = note only; thin page opened twice = 1 err; page from a card with synopsis + poster = 0.
- Risk/rollback: `localStorage['mkc:metaSeenOff']='1'` (old counting).
- New UI text: none

### 2026-12-09 03:30 · Links · layout, ambient, mirror and party-guest links failed when they started the app
- Status: fixed, verified in browser (layout/studio links; mirror and party guest by code reading)
- Symptom: err:promise:f:ReferenceError:handle:nd:LayStudio (Android phone, 3.26.5).
- Root cause: `Deep.handle()` runs at boot, before the lz/ blocks load in live builds. LayStudio and AmbStudio threw; Mirror and PartyGuest were skipped by `typeof` checks (mirror link did nothing, party link skipped the guest join).
- Fix: Deep.handle waits for `MkLz.need()` for #lssend=, #ambsend=, #layout=, #studio, #mirror=, #party= when the lazy files are not in yet. No change in unsplit (repo) builds.
- Files: src/app/js/devices-people-zero-dependency-qr.js, app/index.html
- Commit: see PR
- Verified by: err-fixes.cjs: #studio and #layout= on a cold start open Layout Studio with 0 errors (live 3.26.5: ReferenceError, studio not opened).
- Risk/rollback: `localStorage['mkc:lzLinkOff']='1'`.
- New UI text: none

### 2026-12-09 03:30 · First-run language picker · TypeError when the window gets focus back
- Status: fixed, verified in browser
- Symptom: err:js:f:TypeError:P:x at the picker block (Mac Safari 3.26.5).
- Root cause: the picker's capture `focusin` guard called `el.contains(e.target)` with the window as target.
- Fix: guard returns when the target is not a Node.
- Files: src/app/js/mk-295-lang-pick-js-const-flag-bd.js, app/index.html
- Commit: see PR
- Verified by: err-fixes.cjs: focusin on window with the picker open = no error (live: "parameter 1 is not of type 'Node'").
- Risk/rollback: none needed.
- New UI text: none

### 2026-12-09 20:30 · Request filter (all apps) · blocked-domain list only changed with an app update
- Status: fixed (Android, Windows), verified with tests; Mac/Linux still update with the app
- Symptom: the apps' list was HaGeZi 2026-12-05; on 12-09 HaGeZi had 3,304 domains the apps didn't block (and 11,887 retired). The filter was also invisible: no setting, no count; turning it off was a hidden localStorage flag that the Windows app could not turn back on without a restart.
- Fix: Android `FilterUpdate.java` and Windows `filter/update.go` ask https://mkcinema.pages.dev/filter/blocklist.txt at most once a day (If-None-Match), use it only if it starts with the MKCinema header, holds 50,000+ domains and is not older than the list in use; keep.txt still wins. Web block `mk-327-ad-block`: Settings › Data › Privacy › Block ads and pop-ups (apps only, on by default) with a count added up across app starts; `MKDesktop.filter` {stats, set} in Windows/Mac/Linux. List refreshed to 2026.1209.
- Files: android/src/com/mkcinema/app/{FilterUpdate,Filter,UpdateFiles,MainActivity}.java, windows/{filter/update.go,filter/filter.go,guard.go,desktop.go,main.go}, mac/main.js, linux/mkcinema.c, src/app/js/mk-327-ad-block-block-ads-pop.js, src/app/js/settings-local-files-boot.js, app/index.html, blocklist/blocklist.txt, windows/filter/blocklist.txt, tools/android/{FilterTest.java,filter-test.sh}
- Commit: see PR
- Verified by: filter-test.sh (site list used, saved, not asked twice a day, 304 kept, HTML/short/older lists refused, newer app list wins, offline ok); go test ./filter/ (same cases, -race); web rig with fake Android/Windows/Mac bridges (switch, live on/off, count across restarts) on the repo build and on release build b2978 minified: es-check 0, smoke ok.
- Risk/rollback: switch off = `localStorage['mkc:guardOff']='1'` (as before); hide the row `mkc:adRowOff='1'`. The release must publish blocklist/blocklist.txt as /filter/blocklist.txt or the apps simply keep their own list.
- New UI text: "Block ads and pop-ups"; "Stops ads, trackers, pop-ups and redirects from known ad sites. The official YouTube, Twitch and Kick players are left as they are."; "Stopped on this device: {0} ads and trackers, {1} pop-ups" (translated: patches/3.27-ad-block/i18n.py)
### 2026-12-09 22:30 · UI / TV remote · Down from the first poster landed on the second poster of the next row
- Status: fixed, verified in browser (TV rig)
- Symptom: Reddit report (Android TV): first poster in a row, Down, highlight goes to the 2nd poster below.
- Root cause: `Nav.move` scored Up/Down candidates by middle points. From a wide tile (Networks row, 320 px) the 2nd poster below sat nearer the tile's middle than the 1st.
- Fix: Up/Down from one row into another lines items up by their starting edge (right edge in RTL).
- Files: src/app/js/application-views-detail-player-studio.js, app/index.html
- Commit: see PR
- Verified by: tvr.cjs walk on a 960x540 TV rig: 27 wrong jumps in 9 runs on 3.26.7, 0 after. journey-check TV 66/0, phone 53/0.
- Risk/rollback: `localStorage['mkc:tvSpeedOff']='1'`.
- New UI text: none

### 2026-12-09 22:30 · UI / TV Home · each remote stop made ~170 page changes and slow TVs fell behind
- Status: fixed, verified in browser (TV rig, CPU 6x)
- Symptom: Reddit report "really slow" on Android TV (Matinee, Top menu, many addon rows).
- Root cause: banner description fit rewrote its text and 2 data attributes every frame for up to 30 frames; phone tabs fit and TV banner fit removed absent classes; Premiere re-set `<html>` classes and the row strip every press; each change woke 3 page-wide MutationObservers (one re-measured every row). Rail focus measured the row after the highlight moved (2nd forced style pass). Up/Down measured title-line buttons in rows the browser was skipping. The focus-stay helper counted every button on each focus.
- Fix: write only on change (contains() guards), measure the row before focus (not with Highlighted poster turns wide), skip far / wrong-side Home rows as a whole, count the focus place after the frame.
- Files: src/app/js/mkc-268-household-plus-your.js, mk-phone-more-js-phones-sections-pill.js, mk-362-hero-fit-tv-banner-fit.js, mk-330-premiere-premiere-s-new.js, mkc-28-big-screen-release.js, exit-prompt.js, application-views-detail-player-studio.js, app/index.html
- Commit: see PR
- Verified by: tvm.cjs 4 interleaved pairs: CPU work during a 30-press Home walk 14.6 -> 11.5 s, script -28%, page changes -49%, press median 140 -> 124 ms. Minified copy: es-check 0, smoke ok, journeys TV 66/0, phone 53/0. Slowest presses (p95) not clearly better.
- Risk/rollback: `localStorage['mkc:tvSpeedOff']='1'` (the write guards need none).

### 2026-12-09 05:30 · TV player · Back counted as "did nothing" when it hid the controls
- Status: fixed, verified in browser
- Symptom: err:back_noop:player ~7/day in 6 TV groups since 3.21.
- Root cause: play-fast caches Health.sig() while a film plays with the controls hidden. Back that hid the controls got the cached signature from before Back (controls shown), so before == after and Back was counted as a no-op.
- Fix: the cached signature is reused only when it was taken with the controls already hidden.
- Files: src/app/js/mk-321-play-fast-play-fast-mk.js, app/index.html
- Commit: see PR
- Verified by: TV rig, 12 player Back cases: live 1 false count, fixed 0; Chromium 69 minified 0 exceptions.
- Risk/rollback: counting only.
- New UI text: none

### 2026-12-09 06:30 · TV app updates · nothing happens after Android's install permission screen
- Status: fixed, verified in browser
- Symptom: TV apps put on with Downloader stay on old versions (app 1.15.3 ~45% of TV starts); upd_tv_noperm 570/90 groups.
- Root cause: without install permission, Update opens Android's permission screen, but the page showed a "Downloading" bar for a download that never started, and nothing resumed after the person came back. TVs with no such screen got only a toast.
- Fix: Updater.permGo/permBack: no fake progress; on return the download goes on (app 1.17.4+) or the bar comes back focused with the Downloader steps; no screen -> Downloader steps at once.
- Files: src/app/js/mkc-28-big-screen-release.js, app/index.html
- Commit: see PR
- Verified by: test/perm.cjs in patches/3.26.8-tv-update-perm (live 4 of 5 cases fail, fixed 5/5); Chromium 69 minified 0 exceptions.
- Risk/rollback: localStorage mkc:updPermOff=1.
- New UI text: none

### 2026-12-08 05:40 · tools/android/update-dl-test.sh · own-download CI test fails on every Android PR
- Status: fixed, verified by CI on this PR
- Symptom: `own-download` (android-update-test.yml) RESULT: FAIL (progress seen: none) on PR 556 (twice) and PR 561; end.png shows the first-run "Choose your language" screen.
- Root cause: the test installs a fresh app, which now opens on the live web app's first-run language screen; the update download waits until first-run is done, and the test never taps past it.
- Fix: a tap "<text>" helper (uiautomator bounds); the wait loop taps Continue on "Choose your language" and Skip / Not now on the other first-run questions (e.g. "Add creators to your Home?"), never while an update shows; 60 rounds instead of 36.
- Files: tools/android/update-dl-test.sh, HANDOFF.md
- Commit: see PR
- Verified by: bash -n; the tap helper's parser against a sample dump; the own-download job on this PR.
- Risk/rollback: test-only.
- New UI text: none

### 2026-12-10 07:40 · speed/TV · every style recalculation walked ~280 separate inline style sheets
- Status: fixed (release build step), verified in emulated TV and phone rigs
- Symptom: TV remote presses and start-up spend a large share of time recalculating styles. The page ships ~276 separate
  inline `<style>` blocks; the browser keeps one rule set per sheet and walks every one for every element on every recalc.
  Same rules merged into one sheet: a full recalc on the TV Home goes 18-25 -> 11-13 ms (1x CPU, same page, in-page A/B).
- Fix: `tools/style-merge.mjs <deploy dir>`, a release step after lazy-split and before csp-hash. It merges runs of
  sibling inline sheets whose text no code can name (id not referenced in any script or lz/ file, no other attributes,
  non-empty, balanced, no @import/@charset/@namespace/@layer); a kept sheet (lz/ CSS placeholders, sheets code touches)
  or a stylesheet link ends a run, so every rule keeps its order against every other sheet. `media` becomes `@media`.
  On release 3.27.1: 276 blocks -> 58 (20 runs).
- Files: tools/style-merge.mjs
- Commit: see PR
- Verified by: in-page check (load, snapshot computed style of every element + ::before/::after, apply the exact merge
  plan, snapshot again): 0 differences on TV in 5 looks (noir, matinee, anime, oled, premiere) and on phone (noir),
  ~11,000-13,500 entries each. Separate-load checks d2980 vs merged: domall 0 diffs TV + phone; csdiff TV 0, phone 4
  (less than two loads of the same build: 64). smoke-web ok; journey-check TV 66/0, phone 53/0 (one earlier phone run had 1 timing problem on Play, not seen again). Emulated TV (960x540, 6x CPU) cold start to Home 7.72 ->
  6.70 s (n=5, style to Home 1,339 -> 980 ms); phone (4x) 8.37 -> 7.86 s (n=4); 30-press TV Home walk: style 1.91 ->
  1.64 s, press median 128 -> 104 ms, p95 unchanged (n=4 pairs).
- Risk/rollback: build without the step. A future block that looks up its own `<style>` by something other than its id
  (e.g. position) would break; name sheets by id.
- New UI text: none

### 2026-12-10 07:40 · module 1 playback / health counts · volume restore at start threw "Rescue is not defined"
- Status: fixed+verified (browser; exact production error reproduced 3/3 on live 3.27.1, 0/3 after)
- Symptom: every start with a saved volume counted a page script error (Pulse "Page script error", all 30 err:js on 12-09: `err:js:f:ReferenceError:HTMLVideoElement.:nd:Rescue`); the mute icon and the saved volume step were skipped. Device: all (most on Android TV).
- Root cause: player volumechange listener read `Rescue.userMuted`; the page is parsed in several script blocks and `const Rescue` lives in a later one, so the volume restore's event ran first.
- Fix: the listener checks `typeof Rescue === 'object'` first.
- Files: src/app/js/configuration-effects-presets.js, app/index.html
- Commit: see PR
- Verified by: patches/3.28.1-health-truth/test/health-truth.cjs (CPU 1x/4x/6x) live 3/3 errors, fixed 0/3; Chromium 69 old-webview 0 exceptions; es-check 0; smoke-web desktop+phone ok.
- Risk/rollback: none (guard only).
- New UI text: none

### 2026-12-10 07:40 · health counts · counters that stacked or could not say why (meta_empty, live_list, lazy_load, boot version)
- Status: fixed+verified (browser test)
- Symptom: one iPad with an unreachable playlist = 18 err:live_list in a day; one failed split-start load = up to 5 err:lazy_load + err:lazy_heal; boot errors carried version "-"; err:meta_empty could not tell a network failure from missing data.
- Root cause: counts per retry/per file; Health.errs runs before APP_VERSION exists.
- Fix: err:live_list once per playlist per run + kind (note:live_list_again), err:lazy_load once per run + :cur/:net (note:lazy_load_more, note:lazy_heal), err:js:v waits for load, err:meta_empty:<net|none|name|desc|pic>.
- Files: src/app/js/application-views-detail-player-studio.js, mk-321-harden-harden-reliability-silent.js, mk-3214-lazy-stale-silent-after-new.js, mkc-28-big-screen-release.js, app/index.html
- Commit: see PR
- Verified by: health-truth.cjs 6/6 on the patched minified build (live 5 FAIL).
- Risk/rollback: counting only.
- New UI text: none

### 2026-12-11 01:30 · module 1 playback / Mac app · MKV from hosts without CORS never played in the Mac app ("This file won't play here")
- Status: fixed+verified (real Mac app on macOS 15.8 and 26.7 CI runners; needs a Mac app release + the web change)
- Symptom: tester report 12-10: 1080p DD+ 2.0 WEB-DL MKV shows "This file won't play here", then "None of the sources would start". Device: Mac app (all versions).
- Root cause: the engine falls back to the local pass helper (http://127.0.0.1) for hosts that refuse the page; WebKit in the Mac app blocks every fetch/XHR/worker request from the https page to 127.0.0.1/localhost ("Load failed"), so the helper was never reachable on Mac. Custom URL scheme handler, loopback HTTPS and the insecure-content switch were all tried and refused by WebKit.
- Fix: new MKDesktop.pass.read(url, range) in mac/main.js (the app reads through the pass helper with NSURLSession, max 4 MB, base64 back); Pass.wrap returns `mkcbridge:<url>` when read exists; the engine page relays 'bread'/'bdata' messages; the worker's fetch serves `mkcbridge:` as a ReadableStream of 2 MB pieces, one ahead. BLOCKED regex also matches WebKit's "Load failed".
- Files: mac/main.js, app/engine/mkv-engine.js, app/engine/mkv-engine.worker.js, src/app/index.html, app/index.html (engine cache key 3282)
- Commit: see PR
- Verified by: Mac app rig (GitHub macos-15 + macos-26, tunnelled test MKVs): before = exact tester message on no-CORS and redirect->no-CORS; after = EAC3 and AAC MKV from no-CORS, redirect and remembered-blocked hosts all play (readyState 4, time advances, engine active); pass.read 1 MB 0.2-0.3 s, 4 MB ~0.45 s. Local Chromium with a fake read: plays and seeks to 100 s. es-check 0, acorn ES2019 on engine + worker (source and minified), smoke-web ok.
- Risk/rollback: web side only switches when the app offers pass.read (old Mac app and Windows unchanged). Throughput through the bridge ~9 MB/s in the rig; very high bitrate 4K remux not tested.
- New UI text: none

### 2026-12-11 01:30 · module 1 playback · title peek and fast-start skipped the pass helper
- Status: fixed+verified (same rig)
- Symptom: a host remembered as "blocked" made MkIosFast give up before the engine tried pass; E.peek (track list) failed outright on no-CORS hosts on Windows and Mac.
- Root cause: MkIosFast never() treated _engBlocked / hostState 'blocked' as final even with pass available; E.peek had no pass retry.
- Fix: never() ignores blocked-host memory when MKDesktop.pass.start exists; E.peek retries once through Pass when the read fails as blocked.
- Files: src/app/js/mk-2937-ios-fast-iphone-fast-start.js, app/engine/mkv-engine.js, app/index.html
- Commit: see PR
- Verified by: rig case aac-nocors-remembered-blocked plays on both macOS versions.
- Risk/rollback: only affects devices with the pass helper.
- New UI text: none

### 2026-12-11 01:30 · Mac app · other pass helper users also cannot reach 127.0.0.1 (open)
- Status: open (not fixed)
- Symptom: plain-http live TV via pass (mkc-tvhttp) and the Google sign-in /auth/wait probe use http://127.0.0.1 from the page; WebKit blocks both in the Mac app (Google falls back to the older handoff, so sign-in still works).
- Root cause: same WebKit loopback block as above.
- Fix: none yet; would need the same native read route for streaming playlists.
- Files: -
- Commit: -
- Verified by: reasoning from the rig result (same request type), not run.
- Risk/rollback: -
- New UI text: none

### 2026-12-10 04:00 · Phones · seat button and Miko vanish from the top bar and never come back (fixed)
- Status: fixed
- Symptom: on iPhone (phone layout) the top-right pill with the seat button and Miko disappears and stays gone after reloads.
- Root cause: a swipe down on #mkPill or Miko sets mk-pill-down and saves mkc:pillDown=1, which moves the top pill off screen on html.mk-ph; the tab that lifts it back (#mkPillTog) is display:none there, so nothing can undo it.
- Fix: the swipe is ignored on html.mk-ph, and a saved lowered state is reset to 0 there when the pill turns on.
- Files: src/app/js/mk-pill-js-phones-sections-bar.js
- Commit: this PR
- Verified by: phone rig (swipe, then reload; seeded mkc:pillDown=1): before = pill off screen after reload, after = pill stays, stuck state recovers; journey-check 166/0.
- Risk/rollback: none known; the bottom-bar (non mk-ph) swipe is unchanged.

### 2026-12-11 04:00 · i18n · "Arrange Home" mistranslated as a house in several languages (open)
- Status: open (not fixed)
- Symptom: the Arrange Home title/button reads as "arrange the house" or "book a house": ja 家の手配, zh 安排家庭, ru Устроить дом, nl Thuis regelen, el Τακτοποιήστε το σπίτι.
- Root cause: machine translation read "Home" as a house, not the Home page.
- Fix: none yet; needs a hand-fixed string per language in app/i18n/*.json (found while adding Arrange Live TV, whose own title was hand-fixed).
- Files: app/i18n/*.json
- Commit: -
- Verified by: reading the i18n files.
- Risk/rollback: -
- New UI text: none

### 2026-12-11 00:10 · Tour · 'Live TV buttons' point never shown on the Live TV tour screen (fixed)
- Status: fixed
- Symptom: the Live TV screen of the deep tour skipped the 'Live TV buttons' point.
- Root cause: in TourDeep.list() that point was nested as a 4th element inside the 'Record' point array, so the tour read it as extra data instead of a point.
- Fix: split it out into its own point; added the 'Arrange Live TV' point next to it.
- Files: src/app/js/mkc-255td-welcome-tour-depth.js
- Commit: this PR
- Verified by: app/index.html rebuilt from src/app is byte-identical to the live 3.28.0 page; journey-check 166/0 on that build.
- Risk/rollback: none known.
- New UI text: 'Arrange Live TV' tour line (English; tour text follows the existing tour language handling).

### 2026-12-13 01:30 · Sports match centre · live US games missing when the local date is already tomorrow (fixed)
- Status: fixed
- Symptom: in Europe after midnight (or anywhere in Asia), Sports › Live now showed 0 while NBA/NHL games of the US evening were still being played; the day list showed the next day's games instead.
- Root cause: `SportsLive.day(0)` asked the scoreboard feed for the device's local date only; the feed files last night's US games under the US date.
- Fix: when the local date is ahead of the US Eastern date, day 0 also reads each league's current game day (scoreboard without a date) and adds the games live now.
- Files: src/app/js/mk-296-sports-sports-match-centre.js
- Commit: this PR
- Verified by: UTC rig at 01:10 UTC (US evening): Live now 0 before, 11 after; NBA list 6 -> 8 with the two live games.
- Risk/rollback: 22 more small requests on day 0, only for devices ahead of the US date; none for US users.
- New UI text: none

### 2026-12-13 01:30 · Home · Sports row (feature, owner request)
- Status: added
- What: a Sports row on Home (block `mk-330-sports-row`): 22 league tiles drawn in the app (field lines, no logos), in-season leagues first, a Live tag where a game is on now (checked only while the row is on screen, every 5 min at most, not in Snappy mode, waits for the lazy Sports code), tap opens the league in the match centre. Choose button hides leagues (CFG.srHide). Settings › Home toggle "Sports", Arrange Home key `sports`. Not on kids seats. Rollback `mkc:sportsRowOff=1`.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, src/app/css/mk-330-sports-row-css-sports-leagues-home.css, src/app/index.html, src/app/js/mkc-28-big-screen-release.js (Networks.place places the row), app/i18n/*.json
- Verified by: desktop, phone portrait and TV rigs (unminified, minified chrome69, lazy-split build): row placed after Universes, Live tags, tap opens league, TV remote OK/Back, Choose hides a league, Settings toggle removes the row, 0 page errors; es-check 0; smoke-web 4/4.
- New UI text: What's new title/body and tour line only (in all 47 languages); the row reuses existing strings.

### 2026-12-13 02:20 · Sports · Cricket in the Sports row and the Sports page (feature, owner request)
- Status: added
- What: Cricket tile (first in cricket countries) and a Cricket league in the Sports page. Cricket runs in series, not one league, so `SportsPlus.scoreboard('cricket')` reads the feed's list of current cricket matches (every series); games keep `lg: 'cricket'` and their series in `path`, which the summary calls now use (`g.path || g.lg`). The match header shows each side's innings line.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, src/app/js/mkc-283-music-music-room-home.js, src/app/js/mk-296-sports-sports-match-centre.js, app/i18n/*.json
- Verified by: computer (en-IN) and phone (en-US) rigs on unminified, minified and lazy-split builds: tile order, Live tag, 35 matches listed, match page summary, 0 page errors; es-check 0.
- New UI text: What's new title/body only (47 languages).
- 2026-12-13 Sports row re-sorted all of Home when it arrived late: `MkSportsRow.place()` called `SimpleHome.tidy()`, which re-ranks every row, so a row added at the top just before (the open-check's New episodes row) was pushed to row 25 and the phone episode check tapped the wrong row on GitHub CI. Fixed: the Sports row now inserts itself straight into its slot (before the first row ranked after 3.6) and leaves the other rows alone. Checked: open-check phone episode/ep-cold/ep-next pass; row still sits after Universes on desktop, phone and TV.

### 2026-12-13 23:10 · Sports match centre · a game the person's own addon lists had no Watch button (fixed)
- Status: fixed
- Symptom: a tester with a working NFL stream from a sports addon opened Home › Sports › NFL › the game: the score header showed only the pin button, and the stream was only reachable through the addon's own event page (sources at the bottom).
- Root cause: `SportsLive.watch(g)` only searched TV playlists (network names and guide titles). The addon items `SportsHub` already collects for the Sports page were never matched to games.
- Fix: `SportsLive.addonFor(g)` matches `SportsHub.items` from addons (not playlists) whose name names both teams in the same sport (a race or fight by a distinctive word of its own name and the same sport). They join the Watch list after playlist channels, so the header gets "Watch on <addon>"; Watch fetches that item's streams and plays the best one, or opens its page when none plays here. Split Screen stays for playlist channels only. Rollback: `localStorage['mkc:sportsAddonOff']='1'`.
- Files: src/app/js/mk-296-sports-sports-match-centre.js
- Verified by: rig with a fake sports addon + scoreboard (phone portrait, computer, TV; unminified and minified chrome69): Bengals v Chiefs gets "Watch on My Sports" in the header, plays in the MKCinema player; Lions v Bills (no addon item) gets none; 0 page errors; es-check 0; stub grep 0; smoke-web 4/4.
- Risk: an addon that keeps last week's game with the same two teams would also match (no date in addon items). Names written only as abbreviations ("CIN vs KC") don't match.
- New UI text: none

### 2026-12-27 06:21 UTC · CI · exhaustive live journeys timed out before TV
- Status: fixed, not verified on live CI
- Symptom: 12 consecutive failed live workflow runs on 74bdc25. Dec 25 and 26 both passed 166 main journey checks, then the sequential whole-feature step hit its 100-minute limit before TV; final feature results were lost.
- Root cause: journeys-live.yml ran all device feature sweeps in one step; journey-check.mjs wrote JSON only at the end.
- Fix: independently run main, command, settings, player, and page suites for each phone/desktop/TV device; disable matrix fail-fast; checkpoint results atomically each step. No all-skipped suite can report success.
- Files: .github/workflows/journeys-live.yml, tools/journey-check.mjs
- Commit: this branch
- Verified by: baseline logs of runs 51970094677 and 51815892804; workflow YAML parses and defines 15 combinations; node --check tools/journey-check.mjs. Live CI remains to be run.
- Risk/rollback: additional runner setup per shard; max parallel 3 limits live load. No deployment or change to app hosting.
- New UI text: none

### 2026-12-27 06:21 UTC · test playback fixture · Smart Play fallback could use a different source
- Status: fixed, not verified on live CI
- Symptom: feature playback was skipped after the test film did not start; the main and feature test could fall back to Smart Play even when the synthetic fixture could not be reached.
- Root cause: both journey runners fell back to #dSmart when an explicit Test 1080p row could not be found.
- Fix: only press the synthetic test source; do not substitute a different source. Report unavailable fixture instead of claiming playback verification; player feature runs get a fresh device context.
- Files: tools/journey-check.mjs, tools/journey-features.mjs, .github/workflows/journeys-live.yml
- Commit: this branch
- Verified by: source review and node --check; network-dependent fixture test not verified.
- Risk/rollback: an unreachable synthetic source is now a skipped playback step, not an unrelated playback result.
- New UI text: none

### 2026-12-27 06:21 UTC · Playback Info · Home command silently left a timer running
- Status: fixed+verified (offline Chromium; live deployment not tested)
- Symptom: desktop command palette's Playback info command was reported as a no-op on Dec 26. Invoking the toggle without an open player left an orphaned interval.
- Root cause: PlayInfo.toggle() called draw(), which disabled the overlay for a hidden player, but the outer toggle still installed an interval after returning.
- Fix: clear the timer ID, start a new interval only when still on, and use the existing Start a film first toast from the Home command.
- Files: src/app/js/mkc-283-music-music-room-home.js, app/index.html
- Commit: this branch
- Verified by: isolated reproduction before (one orphan interval); tools/journey-regression-check.mjs and offline desktop/phone browser source and minified build: command shows message, interval stays off, open overlay starts interval, hiding player clears it.
- Risk/rollback: no change when the film is playing. No new UI text.

### 2026-12-27 06:21 UTC · Find a line · older subtitle request overwrote newer title
- Status: fixed+verified (offline deterministic browser fixture; live deployment not tested)
- Symptom: slow subtitles for one film could replace the script of another film opened meanwhile; typing while new data loaded could use the previous lines. A player command before stream selection could silently do nothing.
- Root cause: Lines.openPlayer/openDetail wrote global state after awaiting requests without checking the active layer or request context; Lines.show reused the old search/list.
- Fix: reset list/query/subtitle key on opening; ignore async results for replaced or closed contexts, handle cue errors, show existing toast when no film is ready.
- Files: src/app/js/mkc-235-script-clock-already.js, app/index.html
- Commit: this branch
- Verified by: deterministic two-request race before (expected B, got A); tools/journey-regression-check.mjs passes overlapping player and detail lookups and closed-layer result check after.
- Risk/rollback: stale results are ignored only when no longer relevant. No new UI text.

### 2026-12-27 06:21 UTC · feature harness · brief toasts and native file pickers falsely flagged as no-ops
- Status: fixed+verified (offline Chromium)
- Symptom: Dec 25/26 logs flagged Find a line, Keep the film playing in a corner, last Live TV channel, Open a book or comic; Home actions can correctly display short messages or launch a native chooser that is not a DOM panel.
- Root cause: commands only inspected visible toasts after a 4.4s settling/observation window (default toast lasts 3.6s, last TV channel 1.8s). Native picker did not alter DOM.
- Fix: observe newly added toast nodes and native filechooser events during one action, clean up after it, and attach screenshots for command/page no-ops. Still fail a true no-op; an old toast cannot hide a failure.
- Files: tools/journey-features.mjs, tools/journey-regression-check.mjs, .github/workflows/web.yml
- Commit: this branch
- Verified by: NODE_PATH=/tmp/mkc-tools/node_modules node tools/journey-regression-check.mjs passed new/expired toast, pre-existing toast, native chooser, and true-noop cases.
- Risk/rollback: a new background toast during the same action window may still count as a visible response, but stale toast nodes do not. No new UI text.

### 2026-12-27 06:21 UTC · live feature audit · cast buttons, skipped commands and playback fixture need further live evidence
- Status: suspected, not fixed
- Symptom: Dec 25 film/series cast buttons reported no-op; Dec 26 phone skipped several controls; feature player test film did not start.
- Root cause: not yet established. No failing screenshots in the timed-out results; commands may be absent or obscured, fixture availability may differ from the main journey.
- Fix: isolated suites and partial result checkpoints; captured no-op frames. Do not suppress these failures or assume cast navigation is repaired.
- Files to investigate: tools/journey-features.mjs, src/app/js/mk-330-premiere-premiere-s-new.js, src/app/js/mkc-cast-cast-pages-names.js.
- Commit: this branch
- Verified by: GitHub Actions logs only. Full network-dependent journey and actual TV device tests not run locally; external service requests were intentionally excluded from offline verification.
- Risk/rollback: none.
- New UI text: none.

### 2026-12-27 06:53 UTC · journey coverage · hidden source list skipped phone and desktop playback
- Status: fixed in harness; full device CI pending
- Symptom: PR #597 Web checks concluded 150 pass, 0 failures, 2 skipped playback steps; phone and desktop did not expose the explicit source row in their layouts.
- Root cause: the runner required a visible source row even when the exact synthetic fixture had loaded and Smart Play was available.
- Fix: wait for a settled list, validate every non-trailer stream against the runner's own local fixture URL, select its visible indexed row or use Smart Play only when the fixture is safe. Fail instead of silently skipping a missing fixture. No real media sources are selected.
- Files: tools/journey-check.mjs, tools/journey-features.mjs, tools/journey-regression-check.mjs.
- Verified by: offline fixture regression cases for hidden and visible rows, unexpected stream refusal, and pending state. Local raw phone test started the synthetic film and passed seek, pause, subtitles selection and exit; close subtitles reported a 2.509s frozen frame while the performance profiling job was concurrent. Repeat on a minified build in isolation; do not classify the freeze as repaired yet.
- Risk/rollback: failures now make the coverage gap visible; rerun all devices.
- New UI text: none.

### 2026-12-27 06:54 UTC · performance · repeated artwork palette readback
- Status: fixed in code and verified with offline Chromium fixture; full device CI pending
- Symptom: slow-phone synthetic cold-start CPU profile spent 1.26–4.03s sampling backdrop colors.
- Root cause: AmbientArt.colors allocated a fresh canvas and performed a GPU readback every call, even for repeat decoded image sources.
- Fix: reuse a tiny readback-optimized 2D canvas, cache only completed image URLs with bounded size, return copies, and reset after a failed/tainted draw. Mutable canvases are always sampled afresh.
- Files: src/app/js/wallpapers-banner-parallax-idle-screensaver.js, app/index.html, tools/startup-regression-check.mjs.
- Verified by: synthetic 32x18 two-color image, 4x CPU: 59ms → 5.4ms cold and 144.5ms → 1.4ms for 40 repeated reads in one run; independent repeat 71.8ms → 8.9ms and 125.8ms → 0.7ms respectively. Palettes identical, mutable canvases change correctly, recovery after invalid draw, bounded cache. These are operation-level results, not full-app speed.
- Risk/rollback: small in-memory cache only; existing art fallback unchanged. No new UI text or telemetry.

### 2026-12-27 06:54 UTC · performance · optional subtitle manifest delayed Home
- Status: fixed in code and deterministic regression checked; full device CI pending
- Symptom: optional OpenSubtitles latency blocked first Home titles on cold start even when the primary catalog was ready.
- Root cause: loadAddons awaited Cinemeta and OpenSubtitles together; only Cinemeta supplies the built-in Home catalogs.
- Fix: keep optional addon placeholder/position and enabled state, load its manifest in parallel, let subtitle requests wait for it only when necessary while querying other subtitle addons concurrently; handle failure and duplicate requests.
- Files: src/app/js/application-views-detail-player-studio.js, src/app/js/core-utilities-storage-audio-stremio.js, app/index.html, tools/startup-regression-check.mjs, tools/startup-bench.cjs.
- Verified by: deterministic delayed/rejected/disabled manifest tests; controlled 4x CPU synthetic phone, 5s optional-manifest delay, raw source two runs each (with artwork optimization): first-card median 18,650.5ms → 11,733ms; total long-task median 11,382.5ms → 6,107ms; no page errors. This synthetic case is not a production claim.
- Risk/rollback: other stream/catalog add-ons still finish loading before Home. No new UI text or telemetry.

### 2026-12-27 06:55 UTC · performance · phone navigation repeatedly reflowed for ambient paint
- Status: fixed in code and offline browser test passed; full device CI pending
- Symptom: small navigation pill repeatedly forced synchronous width reads, particularly when backdrop colors changed.
- Root cause: Phone More fit hid one tab at a time with layout reads and reran for unrelated paint-only root style changes.
- Fix: batch measured widths before hiding items, verify actual overflow and restore excess hidden tabs; ignore only its own marker and verified paint-only --mk-amb custom property, preserving resize, font, label and active-tab changes.
- Files: src/app/js/mk-phone-more-js-phones-sections-pill.js, app/index.html, tools/nav-fit-regression-check.mjs, .github/workflows/web.yml.
- Verified by: real Chromium fixture at 320, 375, 412, 600, 800px; before/after visible sets identical; active tab remains shown, menu contains all hidden sections, label/scale changes work. 20 paint-only color updates caused 120 width reads before and zero after.
- Risk/rollback: test actual application layouts in CI. No new UI text or telemetry.

### 2026-12-27 06:59 UTC · performance verification · minified startup comparison inconclusive
- Synthetic 4x CPU, 5s delayed subtitle manifest, three sequential minified runs per build: first-card median 7,923ms before vs 8,359ms after; total long-task median 3,775ms vs 4,349ms. No page errors, but this did not reproduce the raw-source startup gain.
- Do not claim the full app is faster based on the isolated improvements. The original benchmark measured first cards only after DOMContentLoaded, which can miss already-rendered cards; it also ran all baseline samples before all changed samples. Updated tools/startup-bench.cjs to timestamp the first rendered card directly, record long tasks up to that timestamp, and alternate before/after folders in fresh browser contexts. Re-compare before merging performance changes.
- Corrected 4-pair alternating minified test, 5s delayed optional manifest and 4x CPU: first-card median 7,485ms → 7,405ms (1.1% lower); cumulative long-task median 3,659ms → 3,524ms (3.7% lower). All eight runs rendered 20 cards without page errors. This is effectively flat, not a material whole-app gain. The isolated palette/nav work remains independently verified.
- Same corrected 4-pair minified test with a 12s delayed optional subtitle manifest: first-card median 14,352.5ms → 7,453.5ms (48.1% lower; 1.93x speedup for this simulated slow-service case); cumulative long-task median 5,262ms → 3,481.5ms (33.8% lower). All eight runs rendered 20 cards without page errors. The source-only results and minified/unsplit results are not real-device or deployed lazy-split measurements. Keep the isolated microbenchmark and both paired cases separate from any whole-app performance claim.

### 2026-12-27 07:19 UTC · journey diagnostics · hidden banner false failure and observer-induced stalls
- Symptoms: standalone minified slow-phone synthetic playback showed nine banner failures even when no banner was visible. Inspection confirmed `#hero.hidden=true`, computed `visibility:hidden; display:block`, reserved bounds 16..428, and zero hero items. The visual probe had treated the invisible reserved box as a visible boxed banner.
- Fix: skip computed-invisible banner boxes only; visible inset banners continue to fail. A Chromium regression covers the hidden skeleton, visible inset, and visible edge-to-edge states.
- Profiling the same synthetic Play step (4x CPU) showed the test's own `J.layers` scanning hundreds of nonvisual script/style nodes every animation frame and `J.floating` computing styles before filtering for panel-like elements. Before/after identical video and browser, worst observed Play task 1,379ms → 586ms (one profiled run each); the original close-subtitles freeze did not reproduce. Preserve the same every-frame observations, visible-layer/floating-panel rules, and 1,000ms failure threshold; skip nonvisual markup and filter panel candidates before style reads. Both overlapping 60%-opaque layers and their panel controls remain detected in the offline Chromium regression. The profile indicates substantial observer cost, not a demonstrated application playback speedup.
- Add local-only `JC_OFFLINE_CATALOG=1 node tools/journey-check.mjs <minified app folder> --journeys=play --devices=phone,desktop,tv` for deterministic synthetic metadata and the existing generated WebM/subtitle fixture. Local-only, rejects incompatible journeys/delay injection, denies external HTTP and WebSockets, fails on any skipped step. Default network-dependent integration checks are unchanged. Do not substitute this for live catalog/service health.
- Verified: all six regression groups passed; optimized profiled phone playback 9 steps pass/0 failures/0 skips; actual opt-in harness phone playback 9 steps pass/0 failures/0 skips. Desktop and TV opt-in tests running. Original bug-fix PR #597 passed 166 main journey steps/0 failures/0 skips and merged separately. No application code or release version changed in this diagnostic fix.

### 2026-12-27 07:27 UTC · TV playback · startup watchdog rearmed after real playback
- Symptom: deterministic minified TV fixture started and played normally, then the error overlay said the source failed to load while the picture/sound were already running. Instrumented the original showMsg reason: "failed (did not start within 8 s)" despite loadedmetadata/playing (readyState 4), no video error event. The source probe can call Failover.arm again after playing, so its new 8s metadata timer never receives the playing event that normally cancels it.
- Fix: the watchdog compares video clock at arm to its clock at expiry. If the video is not seeking, has readyState >= 3 and advanced >50ms, it is not a failed startup; real nonadvancing/metadata-only startup, new stream, pause and seek conditions retain the prior behavior. Later stalls still use the existing stall watchdog. Deterministic test exercises actual arm source, including rearm while advancing and true stall. No new UI or telemetry.
- Independent fixture defects found in diagnosis: TV Premiere intentionally hides rows above focus via .pv-away; a test-inserted seeded row can be hidden. Test uses production Nav.focus, then requires the actual seeded card to be focused and visible before pressing OK. Does not permit selecting arbitrary hidden controls. HTTP fixture server previously claimed an end beyond EOF (request bytes=12077783-12143318 for 12079555-byte film) and streamed bodies for HEAD. Constrain single-range response to available bytes, handle suffix and unsatisfiable ranges, return 416 for invalid ranges, no HEAD body. Range correction alone did not resolve the startup watchdog failure.
- Verified: startup/asset/watchdog/range regression checks pass; source mirror checked. Solo minified TV playback recheck underway. Phone and desktop previously passed the separate offline diagnostic; real TV hardware is not tested.

### 2026-12-27 · Home sports and What's New · Baseline
- Main 73000db5. GitHub connector snapshot, reconstructed using tools/web-src.mjs split and the exact tracked template. Both index hashes match main. node tools/web-src.mjs check passed. Isolated Chrome fixture with app styles and sports script, all leagues marked live. 3 title collisions at 520px, 15 at 390px with 1.3 text. Hiding all removed Choose.
- Local clone unavailable (DNS), no local esbuild. Full minified, native, link and journey checks not run locally.

### 2026-12-27 · Sports title overlap
- Status: fixed, not verified on device
- Symptom, cause and fix: Shared floating captions duplicated titles on hover and hit Live at phone widths. Separate copy and badge, use per-sport SVGs and visible focus.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, src/app/css/mk-330-sports-row-css-sports-leagues-home.css, app/index.html
- Commit: 945d77f0
- Verified by: node tools/web-src.mjs build and check passed. Chrome fixture checked 23 leagues at 1300, 520 and 390px (last at 1.3 text), zero collisions. All 23 clicks opened the correct league in a mock.
- Risk/rollback: check themes and TV focus on device. mkc:sportsRowOff=1 disables the row. Revert the notes file and rebuild to undo notes.
- New UI text: none

### 2026-12-27 · Hidden leagues could not be restored
- Status: fixed, not verified on device
- Symptom, cause and fix: place/refresh removed the whole section at zero leagues. Keep Choose in that case and initialize icons after insertion.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, src/app/css/mk-330-sports-row-css-sports-leagues-home.css, app/index.html
- Commit: 945d77f0
- Verified by: node tools/web-src.mjs build and check passed. Chrome hide all, restore 23, kids exclusion passed.
- Risk/rollback: check themes and TV focus on device. mkc:sportsRowOff=1 disables the row. Revert the notes file and rebuild to undo notes.
- New UI text: none

### 2026-12-27 · Score refresh could stay busy
- Status: fixed, not verified on device
- Symptom, cause and fix: Null feed responses rejected all three lanes. Catch per league and check visibility before continuing or starting after lazy load.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, src/app/css/mk-330-sports-row-css-sports-leagues-home.css, app/index.html
- Commit: 945d77f0
- Verified by: node tools/web-src.mjs build and check passed. Chrome mock returning null went from 3 calls and busy to 23 calls and idle.
- Risk/rollback: check themes and TV focus on device. mkc:sportsRowOff=1 disables the row. Revert the notes file and rebuild to undo notes.
- New UI text: none

### 2026-12-27 · Same-version notes skipped
- Status: fixed, not verified on device
- Symptom, cause and fix: Version-only gate skipped updated notes. Add a dated sports entry with a separate revision marker and notification key.
- Files: src/app/js/mkc-228w-what-s-new.js, app/index.html
- Commit: 945d77f0
- Verified by: node tools/web-src.mjs build and check passed. Node VM, two launches per scenario, current, older, opted out, first visit and toured without version passed.
- Risk/rollback: check themes and TV focus on device. mkc:sportsRowOff=1 disables the row. Revert the notes file and rebuild to undo notes.
- New UI text: ['better', 'Sports on Home', 'Each sport has its own artwork. League names stay clear of the Live badge, even with larger text.'],
    ['fixed', 'Bring back hidden leagues', 'If you hide every league, use Choose what shows in the Sports row to bring them back.'],

### 2026-12-27 · Historical note labels
- Status: fixed, not verified on device
- Symptom, cause and fix: list treated improved and fix as new. Normalize these to better and fixed.
- Files: src/app/js/mkc-228w-what-s-new.js, app/index.html
- Commit: 945d77f0
- Verified by: node tools/web-src.mjs build and check passed. Node VM verified both labels.
- Risk/rollback: check themes and TV focus on device. mkc:sportsRowOff=1 disables the row. Revert the notes file and rebuild to undo notes.
- New UI text: none

### 2026-12-27 · Sports · Keep lazy tiles attached
- Status: fixed+verified in desktop and phone Chrome with external requests blocked.
- Symptom: isolated tests passed but the first patch left zero league buttons in the full page.
- Cause and fix: section() must inspect the rail before HomeLazy.park replaces its children with skeletons.
- Files: src/app/js/mk-330-sports-row-sports-leagues-home.js, app/index.html. Corrects 945d77f0.
- Verified by: node tools/web-src.mjs build and check. Local smoke fixture loaded the app, confirmed all 23 tiles and edit icon, hid all and recovered 23 via save on both viewports.
- Risk/rollback: check actual TV hardware. mkc:sportsRowOff=1. New UI text: none.

### 2026-12-28 · Discover · Interrupted loads and delayed rows
- Status: fixed in Chrome mobile simulation, not verified on physical hardware.
- Symptom: leaving before results arrive and returning shows seven placeholder rows with no cards. Slow trending blocks all other results.
- Root cause: DiscoverPage.render marked the shell complete before data arrived and awaited results in order.
- Fix: mark only populated views complete, guard stale async results, fill available rows independently, allow small lists, bound waits and forget empty results. Keep the existing filters and retry action.
- Files: src/app/js/mkc-269dx-discover-films-series.js, app/index.html, version and release note files for 3.29.3.
- Verified by: local Android bridge simulation with delayed data, zero cards before, 14 after. Offline retry screen rendered.
- Risk/rollback: first ready row takes priority for duplicates. Restore 3.29.2 deployment if necessary.
- New UI text: Discover loads when you return. Discover now shows titles as they arrive. Leaving while it loads no longer leaves you with empty rows when you come back.

### 2026-12-28 · Home Sports · 3.29.4
- Owner requested the photographic tiles from the design preview. Kept Home layout, existing league order, live status and navigation.
- Shipped a local WebP sheet keyed by league path, added it to the service worker artwork cache and updated What's New.
- Android bridge simulation checked 23 league targets, image decoding and labels at 320, 412 and 960 CSS pixels. Source mirror check passed.
- Rollback by restoring web 3.29.3.

### 2026-12-28 · Sports and Fire TV startup · 3.29.5
- Reports: Bengals vs Chiefs missing from Watch, sources below phone stats, Fire Stick audio before video.
- Fixed string genres dropping catalogue results, event-named playlists without a guide, and added a source retry under the scoreboard. Keep hidden playlists excluded.
- UnderPlayer on Android TVs with first-picture support now pauses film startup until playback restart and decoded width. Bounded fallback for missing events. Stops, user pauses and stale opens cancel the wait.
- Checked using node tools/sports-tv-start-check.mjs, source mirror check and Chromium phone/Fire TV bridge simulations. No physical Fire Stick or reporter account available. Restore web 3.29.4 to revert.

### 2026-12-28 · Player · 3.29.6
- Automatic source failures: stale preflight and sourcing caches survived retries and link refreshes, an older selection could override a manual pick, and the first failed batch could hide later options.
- Expire checks, clear both caches on retry, isolate asynchronous attempts, treat temporary errors as inconclusive, and prioritize confirmed backups. Queue native events until the new generation is known.
- Checked node tools/source-retry-check.mjs, node tools/sports-tv-start-check.mjs, source mirror and Chromium regression fixtures. No account-specific stream or physical Fire TV available. Rollback to 3.29.5.

### 2026-12-28 · audio preflight · Baseline
- Main a697d9d2 (3.29.6); source mirror, 437 relative links, startup and source-retry regression tests passed. New virtual-clock regression reproduced the existing quarter-speed no-audio failure: automatic selection accepted the silent original, never started its confirmed backup. No account-specific or external media used.

### 2026-12-28 · audio preflight · quarter-speed silence falsely confirmed good
- Status: fixed+verified in synthetic browser and deterministic fixtures; physical Android/TV unverified.
- Symptom: an unsupported audio track can start a silent copy instead of choosing a confirmed backup.
- Root cause: Sx.hold's in-player check required 1.2 seconds of media progress but ended after 30 x 100ms wall-clock polls. At 0.25x it could advance only 0.75 seconds and returned 'ok' on timeout.
- Fix: allow 60 polls for quarter speed (normal speed remains 30, absolute 8.5s startup deadline unchanged); classify an exhausted sound check as unknown rather than confirmed good. Preserve progress/seek/readyState evidence before rejecting a copy, and existing fallback preference/manual picks.
- Files: src/app/js/mkc-sourcing-sourcing-working-copy.js, app/index.html, tools/audio-preflight-check.mjs, .github/workflows/web.yml.
- Verified by: test fails before patch; node tools/audio-preflight-check.mjs passes after patch (silent quarter-speed source selects confirmed backup, late audio at 4.2s stays, normal speed at resume point, stall/seek inconclusive, no backup retries original, manual choice bypasses). Existing source retry, sports/TV startup, startup regression, links and source mirror checks pass. Added both source retry and new test to Web checks. Minify+csp-hash and ES2019 passed (0 failures), minified desktop/phone index+remote smoke passed. Real local Chromium using exact minified blocks, a synthetic VP9 video-only source and a real synthetic Opus-audio backup: switched at 4.822s, restored speed/mute hold and backup decoded audio.
- Risk/rollback: an inconclusive quarter-speed check can wait up to 6s after metadata, still bounded by existing 8.5s deadline. Ordinary successful audio resolves immediately; no confirmed backup leaves inconclusive source available. No changes to release metadata, native binaries or services. No new UI text.

### 2026-12-28 · phone playback journey · timing recheck
- First minified offline phone journey: 8 pass, 1 failure, 0 skips (closing audio/subtitles took a 1,046ms task at 4x simulated CPU while smoke/browser checks also ran). Isolated repeat on identical candidate and synthetic fixture: 9 pass, 0 problems, 0 skips. No claim that the timing variance is fixed or caused by the audio gate.

### 2026-12-28 · Summary
- One targeted regression fixed on fix/quarter-speed-audio-preflight; targeted offline, minified smoke and isolated phone playback recheck pass. Full Web and Docker checks required before merge; no publication or version change in this patch.

### 2026-12-28 · Sports favorite teams, web 3.29.8
- Requested feature. Sports now offers a searchable team selector using the existing seat's sportsFollow list. Prioritize favorite games and isolate team IDs by league. Cricket uses active events. No changes to the native shells.
- Checked web-src, sports-tv-start-check, source-retry-check and audio-preflight-check. Local release in Chrome with Android WebView emulation and fixture data passed search, priority, ID isolation, reload and offline removal. Physical devices and live roster availability unverified.
- Codex review #607 found phone Match Facts omitted league when checking favorites. Passed the league for all three states and added a phone regression for same-ID teams. Kept release metadata for the user-requested deployment and What's New. Removed optional chaining and replaceChildren for older TVs.

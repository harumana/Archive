# NIJI ARCHIVE

A single-page PWA that turns a VTuber channel subscription list into a broadcast
calendar, watch log, setlist browser, and expense tracker. Data is collected by a
GitHub Actions pipeline every 10 minutes and served as static JSON alongside the
app bundle.

Live: `https://niji-arc-2629.pages.dev/?preset=jjoo`

## Stack

| Layer | Choice |
| --- | --- |
| App | Vanilla ES modules, no framework, no runtime dependencies |
| Build | esbuild → minified IIFE bundle + single stylesheet |
| Hosting | Cloudflare Pages (static, built from `src/` on every push) |
| Data | GitHub Actions + Python RSS/Holodex collectors committing to `data/` |
| Storage | `localStorage` for flags and records, IndexedDB for photos, Google Drive for backup |
| Offline | Service worker (`src/sw.js`): network-first shell, `no-store` data |

## Architecture

```
src/
├── main.js                 entry point — imports the boot module and starts the app
├── sw.js                   service worker source (cache name injected at build)
├── core/                   framework-agnostic building blocks
│   ├── constants.js        channel catalogs, presets, labels, storage keys
│   ├── icons.js            inline SVG icon strings
│   ├── store.js            `S` — the single mutable application state
│   ├── bus.js              render/tab/zoom/refresh events (keeps layers one-way)
│   ├── dom.js              cached DOM handles for the static shell
│   ├── floating.js         small-popover placement: flip + shift inside the viewport (8px padding)
│   ├── roll-number.js      rolling number transition for ledger totals (reduced-motion aware)
│   ├── roll-digits.js      odometer-style digit rolling for short count labels (no dependency, reduced-motion aware)
│   ├── ui.js               loading bar, toast
│   ├── presets.js          `?preset=jjoo` / `?preset=ogu` scope rules
│   ├── ledger-core.js      pure ledger math (unit tested in Node)
│   └── utils/              format, color, text (kana/search normalisation)
├── services/               data access and side effects
│   ├── api.js              catalog + guest documents
│   ├── channels.js         custom channels, overrides, scope loading
│   ├── custom-videos.js    manually added videos
│   ├── live-cache.js       live/upcoming cache per channel
│   ├── liver-dict.js       official names, colours, units (268 members)
│   ├── drive.js            OAuth session + archive-backup.json upload/merge
│   ├── photos.js           IndexedDB photo store + image downscaling
│   ├── backup.js           backup payload + delete tombstones
│   ├── library.js          item repository and per-item user flags
│   ├── summaries.js        episode summaries
│   ├── channel-model.js    unit membership, aliases, collab resolution
│   ├── tags.js             keyword/series auto tags, user tags
│   ├── search.js           synonym expansion and matching
│   ├── setlists.js         shared setlist mirror + user segments
│   ├── youtube.js          IFrame player bootstrap
│   ├── clips.js / x-post.js saved links and X metadata
│   ├── playlists.js        보관함 재생목록(기본 2개 + 내 목록) 과 항목 멤버십
│   └── ledger-store.js     expense persistence and merge
├── features/               one module per screen or sheet
│   ├── calendar.js  live.js  series.js  setlist.js  list.js  detail.js
│   ├── player.js    scrap.js inbox.js   ledger.js  ledger-entry.js
│   ├── channels.js  filters.js forms.js  summary.js settings.js  sheet.js
│   ├── layout.js    share.js
├── app/
│   ├── boot.js             restore state, resolve preset, Drive gate, SW registration
│   ├── events.js           tabs, gestures, global bindings
│   └── render.js           render coordinator
└── styles/                 cascade-ordered partials (`main.css` imports in order)
```

### Data flow

1. `app/boot.js` reads the preset and restores channels, favourites, and cached items.
2. `services/api.js` fetches `data/channels.json` plus the per-channel files and
   registers items into `services/library.js`.
3. `app/render.js` repaints the active screen; feature modules render their own subtree.
4. User changes write to `localStorage`/IndexedDB and schedule a Drive sync
   (`services/drive.js`) that merges remote and local state.

State that more than one module writes lives on the shared store `S`
(`src/core/store.js`); everything else stays module-private.

### Layering

Dependencies point one way:

```
app  →  features  →  services  →  core
```

- `core/` knows nothing above it (constants, state, DOM handles, pure utilities, the event bus).
- `services/` may import `core/` only: data access, storage, sync.
- `features/` may import `services/` and `core/`: one module per screen or sheet.
- `app/` may import anything: boot, global events, render coordination.

A screen that changes state never calls the renderer directly. It raises an
intent on `core/bus.js` (`requestRender()`, `requestTab()`, `requestZoom()`,
`requestRefresh()`, `requestLedgerRender()`) and `app/render.js` or
`app/events.js` decides what to repaint. `npm run check:layers` (part of
`npm run lint`) fails the build if an upward import creeps in.

## Commands

```bash
npm install
npm run dev      # rebuild on change + serve dist/ on http://127.0.0.1:5173
npm run build    # minified dist/ for static hosting
npm run preview  # serve the built dist/ as-is
npm run lint     # eslint (no-undef catches broken module wiring)
npm test         # ledger core unit tests (node --test style assertions)
```

`dist/` is generated and git-ignored; only `src/` is source of truth.

## Deployment

Cloudflare Pages project `niji-arc-2629`, connected to this repository:

- Build command: `npm run build`
- Build output directory: `dist`
- Production branch: `main`

Any push to `main` (including the data pipeline's commits) triggers a build, so
new `data/` is published within a few minutes. The service worker cache name is
derived from `package.json` version — bump the version when shipping app changes.

### 공용 예정 일정 수정·삭제 (`/api/schedules`)

`isSchedule` 상세 시트의 `수정`·`삭제` 버튼은 같은 주소의 Pages Function
`functions/api/schedules.js` 로 `POST` 한다. 함수는 `Origin`(배포 주소·로컬 개발만)과
스키마를 검사하고 `data/schedules.json` 에서 `id` 확인 뒤 `.github/workflows/schedule-edit.yml`
을 `workflow_dispatch` 로 깨운다. 실제 커밋은 그 워크플로 실행의 `GITHUB_TOKEN`(contents: write)이
`scripts/apply_schedule_edit.py` 로 적용한다(충돌 시 최신 파일에 다시 적용·재시도).

- Pages 프로젝트 환경변수(Secret): `GITHUB_TOKEN` — `harumana/Archive` 대상 Fine-grained PAT,
  `Actions: Read and write` + `Metadata: Read-only` (금고 `GITHUB_ARCHIVE_CRON_TOKEN`).
- 실수로 지운 일정은 GitHub 커밋 히스토리에서 되살릴 수 있다.

## Data pipeline

`.github/workflows/sync-archive.yml` runs every 10 minutes:

```
sync_subs_channels.py → fetch_rss.py → fetch_holodex.py → fetch_setlists.py → commit data/ → push
```

GitHub's own scheduler is unreliable at this cadence (about half of the 10-minute
slots were dropped), so an external timer (cron-job.org job `NIJI Archive Sync`)
dispatches the workflow every 10 minutes and the workflow itself carries no
`schedule`. Each run bills about one Actions minute, which keeps the private
repository inside the 2,000-minute monthly allowance. `.github/workflows/update-rss.yml`
is manual-only, kept for an RSS + Holodex refresh without the full sync; both
workflows share the `archive-data` concurrency group so they never push at once.

The pipeline only writes under `data/`, so the app bundle is not rebuilt
unnecessarily — Cloudflare still redeploys because the commit touches the
repository.

### Collector guard

Every `data/channels/*.json` write goes through `scripts/collector_guard.py`
(`save_guarded`). It checks two things before overwriting:

- **schema** — `items` is a list and every item has a non-empty `id`, `title`, `date` (`YYYY-MM-DD`);
- **sudden drop** — a file that held 5+ items cannot fall to 0 or lose more than 50%.

A blocked file is left untouched and the run carries a `::warning::` annotation
plus a step-summary line; the other channels still update. `build_data.py --force`
(or `allow_shrink=True`) is the deliberate way past it for a full rebuild.
`npm test` runs `scripts/test_collector_guard.py`.

## Security notes

- `index.html` carries a `Content-Security-Policy` meta tag. Inline scripts and
  inline event handlers are not allowed — images use `data-imgerr="hide|retry"`
  and one capture-phase listener (`src/core/img-error.js`) instead. A new external
  API or host has to be added to `connect-src` there.
- Every URL that reaches `href`/`src` or `window.open` goes through
  `src/core/utils/url.js` (`safeUrl` / `safeImgUrl`): only `http:`, `https:`,
  `/…`, `./…`, `#…` (plus `data:image/…` and `blob:` for images) survive.

## Presets

The default URL is an empty shell; a preset or a Drive backup decides what loads.

- `?preset=jjoo` — the owner's 19 channels (8 personal + 11 units)
- `?preset=ogu` — the co-owner's 10-channel scope, no default channels outside it

## Documentation

- [`docs/features.md`](docs/features.md) — feature-by-feature notes and version history (Korean)

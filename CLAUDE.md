# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Fork context

This is a personal fork of `FreeTubeApp/FreeTube` (wired up as the `upstream` remote). The primary motivation for the fork is to **enhance the subscriptions feature so that historical video data is preserved** (rather than overwritten on each refresh), persisted in a durable store, and made searchable / viewable offline. See "Subscriptions data flow" below for the exact place where current behavior discards prior data.

Upstream prohibits AI-written PRs (see `CONTRIBUTING.md`). Any work in this fork should be assumed to live in the fork — do not propose pushing fork-specific features back upstream without an explicit ask.

## Package manager

Use **pnpm**, not npm or yarn. The repo enforces this via `pnpm-lock.yaml` and `pnpm-workspace.yaml`. CI runs `pnpm install --frozen-lockfile` (`pnpm run ci`).

## Common commands

```bash
pnpm run dev          # Electron dev runner (main + renderer + preload via _scripts/dev-runner.js)
pnpm run dev:web      # Same dev runner, but builds the web target instead of Electron
pnpm run debug        # dev runner with --remote-debug

pnpm run pack         # Webpack: main + renderer + preload + botGuardScript (production mode)
pnpm run pack:web     # Webpack: web target only
pnpm run build        # pack + electron-builder release
pnpm run build:arm64  # arm64 release
pnpm run clean        # remove build artifacts (node _scripts/clean.mjs)

pnpm run lint         # eslint + stylelint (no fix)
pnpm run lint-fix     # eslint --fix + stylelint --fix
pnpm run lint-all     # lint + lint-json
pnpm run lint-style   # stylelint only
pnpm run lint-yml     # eslint over .yml/.yaml

pnpm run checkforbadtemplates   # find missing/orphaned i18n templates
pnpm run get-instances          # refresh static/invidious-instances.json
pnpm run get-regions            # refresh region list
```

There is **no test suite** (no `test` script, no jest/vitest/mocha dependencies). "Tests" in this project mean manual verification — when adding behavior, exercise both the Local API and the Invidious API paths, as CONTRIBUTING.md requires.

Pre-commit (via `lefthook.yml`) runs `eslint` on staged `.js`/`.vue` and `stylelint` on staged `.css`/`.scss`. Don't bypass it.

CI (`.github/workflows/linter.yml`) runs Node 24 + pnpm 10, then `pnpm run ci && pnpm run lint && pnpm run pack && pnpm run pack:web`. If `pack:web` breaks in your branch, it's almost always because you've used an Electron-only API in renderer code without gating on `process.env.IS_ELECTRON`.

## Architecture

### Build targets and env flags

Webpack produces four bundles (configs in `_scripts/`):

| Target            | Output             | Defines                                                                       |
|-------------------|--------------------|-------------------------------------------------------------------------------|
| `main`            | Electron main      | `IS_ELECTRON_MAIN=true`                                                       |
| `renderer`        | Electron renderer  | `IS_ELECTRON=true`, `IS_ELECTRON_MAIN=false`, `SUPPORTS_LOCAL_API=true`       |
| `preload`         | Preload bridge     | (no defines of note)                                                          |
| `web`             | Browser deploy     | `IS_ELECTRON=false`, `IS_ELECTRON_MAIN=false`, `SUPPORTS_LOCAL_API=false`     |

Renderer code that should differ between Electron and web must branch on these flags — webpack `DefinePlugin` inlines them, so `if (process.env.IS_ELECTRON)` becomes dead-code-eliminated in the web build. The `SUPPORTS_LOCAL_API` flag specifically gates the `youtubei.js`-based scraper (the "Local" backend); the web build can only use the Invidious backend.

### Datastore layer (NeDB, not SQLite)

Persistence uses **`@seald-io/nedb`** — a MongoDB-flavored embedded JSON store. Six datastores are declared in `src/datastores/index.js`: `settings`, `profiles`, `playlists`, `history`, `searchHistory`, `subscriptionCache`. On Electron, files live at `app.getPath('userData')/<name>.db`. On web, NeDB runs in-browser with autoload.

The renderer never touches NeDB directly. Three layers of indirection:

1. **Renderer-side handler** — `src/datastores/handlers/electron.js` (or `web.js` for the web build). Webpack rewrites the alias `DB_HANDLERS_ELECTRON_RENDERER_OR_WEB` to whichever file is right for the target. These call `window.ftElectron.dbXxx(action, data)`.
2. **Preload bridge** — `src/preload/interface.js` exposes `window.ftElectron` and forwards each `dbXxx(action, data)` to `ipcRenderer.invoke(IpcChannels.DB_XXX, {action, data})`.
3. **Main-process handler** — `src/main/index.js` registers `ipcMain.handle(IpcChannels.DB_XXX, ...)` (search for `DB_SUBSCRIPTION_CACHE` to see the pattern) which dispatches on `DBActions.*` and calls the real NeDB-backed methods in `src/datastores/handlers/base.js`. After mutations, main broadcasts `SYNC_XXX` events to all other renderer windows so they update their Vuex state.

When you add a new datastore method, you must touch **five** files: `constants.js` (action enum), `base.js` (NeDB implementation), `electron.js` and `web.js` (renderer-side handler), `preload/interface.js` if it's a new datastore, and `main/index.js` (IPC handler + sync broadcast). For an entirely new datastore, also wire it through `datastores/handlers/index.js` and the `loadDatastores`/`compactAllDatastores` lists in `base.js`.

### Vuex modules

`src/renderer/store/modules/` mirrors most datastores: `subscription-cache.js`, `playlists.js`, `history.js`, `profiles.js`, `settings.js`, `search-history.js`, plus `invidious.js`, `utils.js`, `player.js`. Actions wrap the renderer-side DB handler; mutations update in-memory state. Cross-window sync handlers (`handleSyncSubscriptionCache` etc., wired in `App.vue`) apply incoming events from main into the Vuex state.

### YouTube backends

Two backends with independent fallback paths:

- **Local** — `src/renderer/helpers/api/local.js` (using `youtubei.js`). Only available when `SUPPORTS_LOCAL_API` is true. Some endpoints additionally require a `poToken` generated in the main process (`src/main/poTokenGenerator.js`, `src/botGuardScript.js`).
- **Invidious** — `src/renderer/helpers/api/invidious.js`. Uses public Invidious instances.
- **RSS** — both backends have RSS fallbacks (cheaper, used automatically when subscription count ≥ 125 to dodge rate limits).

User preference (`backendPreference`) plus `backendFallback` setting controls which is tried first; most fetchers have a `failedAttempts` switch-cascade that falls through Local→LocalRSS→Invidious→InvidiousRSS (or the reverse).

### Subscriptions data flow (and the bug worth knowing about)

1. `Subscriptions.vue` view selects a tab; each tab is a separate component (`SubscriptionsVideos.vue`, `SubscriptionsShorts.vue`, `SubscriptionsLive.vue`, `SubscriptionsPosts.vue`) sharing the `SubscriptionsTabUi` presentational component.
2. On mount, the tab tries cache first via the `subscription-cache` Vuex module's `getVideoCache` getter, which is populated by `grabAllSubscriptions` (called from `App.vue` on startup, loading all rows from the `subscription-cache` NeDB).
3. On refresh (manual or auto-on-window-open), the tab calls `loadVideosForSubscriptionsFromRemote`, which fans out per-channel fetches across the active profile's subscription list and dispatches `updateSubscriptionVideosCacheByChannel` for each channel.
4. That action calls `DBSubscriptionCacheHandlers.updateVideosByChannelId(channelId, videos, timestamp)`, which in the main process does:
   ```js
   db.subscriptionCache.updateAsync(
     { _id: channelId },
     { $set: { videos: entries, videosTimestamp: timestamp } },  // <-- replaces, does not merge
     { upsert: true }
   )
   ```

That `$set` is the **data-loss point**: each refresh replaces the per-channel `videos` array wholesale with whatever the source returned (typically the most recent ~15 from RSS). The Vuex mutations (`updateVideoCacheByChannel` etc.) do the same in-memory. The fork's goal is to keep history instead of discarding it, make it searchable, and serve it offline.

### Directory map (only the non-obvious bits)

- `src/main/index.js` — single 78KB file holding all main-process logic including every IPC handler. New IPC channels are added to `src/constants.js` first.
- `src/preload/interface.js` — every renderer↔main API is listed here as a method on the default-exported object. Adding new IPC requires a new method here.
- `src/renderer/views/` — top-level routed pages. `src/renderer/components/` — everything else.
- `src/renderer/helpers/utils.js` — large grab-bag (~32KB) of cross-cutting utilities. Check here before writing new helpers.
- `static/` — bundled assets and i18n locales. Locale files are processed at build time via `_scripts/ProcessLocalesPlugin.js`; new strings go in the English file under `static/locales/`.
- `_icons/` — app icons, not source. `_scripts/` — build tooling, never imported at runtime.

## Conventions worth honoring

- **Composition API + `<script setup>`** is the current pattern for new Vue components (see `Subscriptions.vue`). Older components still use the Options API; don't bulk-convert.
- Vuex actions log errors with `console.error` and swallow them — don't add throw-on-error behavior to existing actions without checking callers.
- IPC handler names live in `src/constants.js` (`IpcChannels`, `DBActions`, `SyncEvents`). Add to the enum first, then wire up.
- The lint config is strict about i18n: every user-facing string needs to flow through `useI18n`/`$t`, and `pnpm run checkforbadtemplates` will catch orphans/missing entries.

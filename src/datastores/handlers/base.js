import * as db from '../index'

// `fs` is only available in the Electron main process. Gating the require with
// `process.env.IS_ELECTRON_MAIN` lets webpack's DefinePlugin dead-code-eliminate it
// from the renderer and web bundles (which re-export from this file via web.js).
let _statSync = null
if (process.env.IS_ELECTRON_MAIN) {
  _statSync = require('fs').statSync
}

class Settings {
  static async find() {
    const currentLocale = await db.settings.findOneAsync({ _id: 'currentLocale' })

    // In FreeTube 0.21.3 and earlier the locales 'en-GB', 'es-AR' and 'nb-NO' had underscores instead of a hyphens
    // This is a one time migration for users that are using one of those locales
    if (currentLocale?.value.includes('_')) {
      await this.upsert('currentLocale', currentLocale.value.replace('_', '-'))
    }

    // In FreeTube 0.22.0 and earlier the external player arguments were displayed in a text box,
    // with the user manually entering `;` to separate the different arguments.
    // This is a one time migration that converts the old string to a JSON array
    const externalPlayerCustomArgs = await db.settings.findOneAsync({ _id: 'externalPlayerCustomArgs' })

    if (externalPlayerCustomArgs && !externalPlayerCustomArgs.value.startsWith('[')) {
      let newValue = '[]'

      if (externalPlayerCustomArgs.value.length > 0) {
        newValue = JSON.stringify(externalPlayerCustomArgs.value.split(';'))
      }

      await this.upsert('externalPlayerCustomArgs', newValue)
    }

    // In FreeTube 0.23.0, the "Enable Theatre Mode by Default" setting was incoporated as an option
    // of the "Default Viewing Mode" setting. This is a one time migration to preserve users'
    // Theater Mode preference through this change.
    const defaultTheatreMode = await db.settings.findOneAsync({ _id: 'defaultTheatreMode' })

    if (defaultTheatreMode) {
      if (defaultTheatreMode.value) {
        await this.upsert('defaultViewingMode', 'theatre')
      }

      await db.settings.removeAsync({ _id: 'defaultTheatreMode' })
    }

    const saveWatchedProgress = await db.settings.findOneAsync({ _id: 'saveWatchedProgress' })
    const watchedProgressSavingMode = await db.settings.findOneAsync({ _id: 'watchedProgressSavingMode' })
    if (saveWatchedProgress && !watchedProgressSavingMode) {
      if (!saveWatchedProgress.value) {
        await this.upsert('watchedProgressSavingMode', 'never')
      }

      await db.settings.removeAsync({ _id: 'saveWatchedProgress' })
    }

    return db.settings.findAsync({ _id: { $ne: 'bounds' } })
  }

  static upsert(_id, value) {
    return db.settings.updateAsync({ _id }, { _id, value }, { upsert: true })
  }

  // ******************** //
  // Unique Electron main process handlers
  static _findAppReadyRelatedSettings() {
    return db.settings.findAsync({
      _id: {
        $in: [
          'disableSmoothScrolling',
          'useProxy',
          'proxyProtocol',
          'proxyHostname',
          'proxyPort',
          'backendFallback',
          'backendPreference',
          'hideToTrayOnMinimize'
        ]
      }
    })
  }

  static _findOne(_id) {
    return db.settings.findOneAsync({ _id })
  }

  static _findSidenavSettings() {
    return {
      hideTrendingVideos: db.settings.findOneAsync({ _id: 'hideTrendingVideos' }),
      hidePopularVideos: db.settings.findOneAsync({ _id: 'hidePopularVideos' }),
      hidePlaylists: db.settings.findOneAsync({ _id: 'hidePlaylists' }),
    }
  }

  static _updateBounds(value) {
    return db.settings.updateAsync({ _id: 'bounds' }, { _id: 'bounds', value }, { upsert: true })
  }
  // ******************** //
}

class History {
  static find() {
    return db.history.findAsync({}).sort({ timeWatched: -1 })
  }

  static upsert(record) {
    return db.history.updateAsync({ videoId: record.videoId }, record, { upsert: true })
  }

  static async overwrite(records) {
    await db.history.removeAsync({}, { multi: true })

    await db.history.insertAsync(records)
  }

  static updateWatchProgress(videoId, watchProgress) {
    return db.history.updateAsync({ videoId }, { $set: { watchProgress } }, { upsert: true })
  }

  static updateLastViewedPlaylist(videoId, lastViewedPlaylistId, lastViewedPlaylistType, lastViewedPlaylistItemId) {
    return db.history.updateAsync({ videoId }, { $set: { lastViewedPlaylistId, lastViewedPlaylistType, lastViewedPlaylistItemId } }, { upsert: true })
  }

  static delete(videoId) {
    return db.history.removeAsync({ videoId })
  }

  static deleteAll() {
    return db.history.removeAsync({}, { multi: true })
  }
}

class Profiles {
  static create(profile) {
    return db.profiles.insertAsync(profile)
  }

  static find() {
    return db.profiles.findAsync({})
  }

  static upsert(profile) {
    return db.profiles.updateAsync({ _id: profile._id }, profile, { upsert: true })
  }

  static addChannelToProfiles(channel, profileIds) {
    if (profileIds.length === 1) {
      return db.profiles.updateAsync(
        { _id: profileIds[0] },
        { $push: { subscriptions: channel } }
      )
    } else {
      return db.profiles.updateAsync(
        { _id: { $in: profileIds } },
        { $push: { subscriptions: channel } },
        { multi: true }
      )
    }
  }

  static removeChannelFromProfiles(channelId, profileIds) {
    if (profileIds.length === 1) {
      return db.profiles.updateAsync(
        { _id: profileIds[0] },
        { $pull: { subscriptions: { id: channelId } } }
      )
    } else {
      return db.profiles.updateAsync(
        { _id: { $in: profileIds } },
        { $pull: { subscriptions: { id: channelId } } },
        { multi: true }
      )
    }
  }

  static delete(id) {
    return db.profiles.removeAsync({ _id: id })
  }
}

class Playlists {
  static create(playlists) {
    return db.playlists.insertAsync(playlists)
  }

  static find() {
    return db.playlists.findAsync({})
  }

  static upsert(playlist) {
    return db.playlists.updateAsync({ _id: playlist._id }, { $set: playlist }, { upsert: true })
  }

  static upsertVideoByPlaylistId(_id, lastUpdatedAt, videoData) {
    return db.playlists.updateAsync(
      { _id },
      {
        $push: { videos: videoData },
        $set: { lastUpdatedAt }
      },
      { upsert: true }
    )
  }

  static upsertVideosByPlaylistId(_id, lastUpdatedAt, videos) {
    return db.playlists.updateAsync(
      { _id },
      {
        $push: { videos: { $each: videos } },
        $set: { lastUpdatedAt }
      },
      { upsert: true }
    )
  }

  static delete(_id) {
    return db.playlists.removeAsync({ _id, protected: { $ne: true } })
  }

  static deleteVideoIdByPlaylistId(_id, lastUpdatedAt, videoId, playlistItemId) {
    if (playlistItemId != null) {
      return db.playlists.updateAsync(
        { _id },
        {
          $pull: { videos: { playlistItemId } },
          $set: { lastUpdatedAt }
        },
        { upsert: true }
      )
    } else if (videoId != null) {
      return db.playlists.updateAsync(
        { _id },
        {
          $pull: { videos: { videoId } },
          $set: { lastUpdatedAt }
        },
        { upsert: true }
      )
    } else {
      throw new Error(`Both videoId & playlistItemId are absent, _id: ${_id}`)
    }
  }

  static deleteVideoIdsByPlaylistId(_id, lastUpdatedAt, playlistItemIds) {
    return db.playlists.updateAsync(
      { _id },
      {
        $pull: { videos: { playlistItemId: { $in: playlistItemIds } } },
        $set: { lastUpdatedAt }
      },
      { upsert: true }
    )
  }

  static deleteAllVideosByPlaylistId(_id) {
    return db.playlists.updateAsync(
      { _id },
      { $set: { videos: [] } },
      { upsert: true }
    )
  }

  static deleteMultiple(ids) {
    return db.playlists.removeAsync({ _id: { $in: ids }, protected: { $ne: true } })
  }

  static deleteAll() {
    return db.playlists.removeAsync({}, { multi: true })
  }
}

class SearchHistory {
  static find() {
    return db.searchHistory.findAsync({}).sort({ lastUpdatedAt: -1 })
  }

  static upsert(searchHistoryEntry) {
    return db.searchHistory.updateAsync({ _id: searchHistoryEntry._id }, searchHistoryEntry, { upsert: true })
  }

  static async overwrite(records) {
    await db.searchHistory.removeAsync({}, { multi: true })

    await db.searchHistory.insertAsync(records)
  }

  static delete(_id) {
    return db.searchHistory.removeAsync({ _id: _id })
  }

  static deleteAll() {
    return db.searchHistory.removeAsync({}, { multi: true })
  }
}

const DEFAULT_RETENTION_MODE = 'age'
const DEFAULT_RETENTION_AGE_DAYS = 90
const DEFAULT_RETENTION_COUNT_PER_CHANNEL = 500

async function _loadRetentionConfig() {
  const [mode, ageDays, countPerChannel] = await Promise.all([
    db.settings.findOneAsync({ _id: 'subscriptionRetentionMode' }),
    db.settings.findOneAsync({ _id: 'subscriptionRetentionAgeDays' }),
    db.settings.findOneAsync({ _id: 'subscriptionRetentionCountPerChannel' })
  ])

  return {
    mode: mode?.value ?? DEFAULT_RETENTION_MODE,
    ageDays: ageDays?.value ?? DEFAULT_RETENTION_AGE_DAYS,
    countPerChannel: countPerChannel?.value ?? DEFAULT_RETENTION_COUNT_PER_CHANNEL
  }
}

/**
 * Merge `incoming` entries into `existing`, deduplicated by `idKey` (incoming wins on conflict
 * so updated metadata such as viewCount is preserved). Then applies the active retention prune
 * (age or count). The size mode is handled separately by `pruneBySize` after a refresh batch.
 *
 * @param {any[]} existing
 * @param {any[]} incoming
 * @param {string} idKey videoId for videos/shorts/lives, postId for community posts
 * @param {string} timestampKey `published` for videos/shorts/lives, `publishedTime` for posts
 * @param {{ mode: string, ageDays: number, countPerChannel: number }} retentionConfig
 * @returns {any[]} merged + pruned, sorted newest first by the timestamp field when present
 */
function _mergeAndPrune(existing, incoming, idKey, timestampKey, retentionConfig) {
  const existingArr = Array.isArray(existing) ? existing : []
  const incomingArr = Array.isArray(incoming) ? incoming : []

  // Incoming wins on dedup (newer metadata e.g. viewCount, title edits)
  const merged = new Map()
  for (const entry of existingArr) {
    const id = entry?.[idKey]
    if (id != null) merged.set(id, entry)
  }
  for (const entry of incomingArr) {
    const id = entry?.[idKey]
    if (id != null) merged.set(id, entry)
  }

  let result = Array.from(merged.values())

  // Entries without a timestamp sink to the bottom (count-mode evicts them first, age-mode keeps them).
  result.sort((a, b) => (b?.[timestampKey] ?? 0) - (a?.[timestampKey] ?? 0))

  if (retentionConfig.mode === 'age') {
    const cutoff = Date.now() - retentionConfig.ageDays * 86_400_000
    result = result.filter(entry => entry?.[timestampKey] == null || entry[timestampKey] >= cutoff)
  } else if (retentionConfig.mode === 'count') {
    if (result.length > retentionConfig.countPerChannel) {
      result = result.slice(0, retentionConfig.countPerChannel)
    }
  }
  // 'size' mode is a no-op here — handled by pruneBySize after refresh completes.

  return result
}

class SubscriptionCache {
  static find() {
    return db.subscriptionCache.findAsync({})
  }

  static async _mergeField(channelId, field, timestampField, incoming, timestamp, idKey, entryTimestampKey) {
    const retentionConfig = await _loadRetentionConfig()
    const existingDoc = await db.subscriptionCache.findOneAsync({ _id: channelId })
    const merged = _mergeAndPrune(existingDoc?.[field], incoming, idKey, entryTimestampKey, retentionConfig)

    await db.subscriptionCache.updateAsync(
      { _id: channelId },
      { $set: { [field]: merged, [timestampField]: timestamp } },
      { upsert: true }
    )

    return merged
  }

  static updateVideosByChannelId(channelId, entries, timestamp) {
    return SubscriptionCache._mergeField(channelId, 'videos', 'videosTimestamp', entries, timestamp, 'videoId', 'published')
  }

  static updateLiveStreamsByChannelId(channelId, entries, timestamp) {
    return SubscriptionCache._mergeField(channelId, 'liveStreams', 'liveStreamsTimestamp', entries, timestamp, 'videoId', 'published')
  }

  static updateShortsByChannelId(channelId, entries, timestamp) {
    return SubscriptionCache._mergeField(channelId, 'shorts', 'shortsTimestamp', entries, timestamp, 'videoId', 'published')
  }

  static async updateShortsWithChannelPageShortsByChannelId(channelId, entries) {
    const doc = await db.subscriptionCache.findOneAsync({ _id: channelId }, { shorts: 1 })

    if (!Array.isArray(doc?.shorts)) {
      return
    }

    let hasUpdates = false

    doc.shorts.forEach(cachedVideo => {
      const channelVideo = entries.find(short => cachedVideo.videoId === short.videoId)
      if (!channelVideo) { return }

      hasUpdates = true

      // authorId probably never changes, so we don't need to update that
      cachedVideo.title = channelVideo.title
      cachedVideo.author = channelVideo.author

      // as the channel shorts page only has compact view counts for numbers above 1000 e.g. 12k
      // and the RSS feeds include an exact value, we only want to overwrite it when the number is larger than the cached value
      // 12345 vs 12000 => 12345
      // 12345 vs 15000 => 15000
      if (channelVideo.viewCount > cachedVideo.viewCount) {
        cachedVideo.viewCount = channelVideo.viewCount
      }
    })

    if (hasUpdates) {
      await db.subscriptionCache.updateAsync(
        { _id: channelId },
        { $set: { shorts: doc.shorts } }
      )
    }
  }

  static updateCommunityPostsByChannelId(channelId, entries, timestamp) {
    return SubscriptionCache._mergeField(channelId, 'communityPosts', 'communityPostsTimestamp', entries, timestamp, 'postId', 'publishedTime')
  }

  /**
   * Globally evict the oldest cached subscription entries (across all channels and all kinds
   * — videos, shorts, liveStreams, communityPosts) until the on-disk size of
   * subscription-cache.db is projected to fit within `maxBytes`. Called once after a refresh
   * batch completes, never per-channel-merge. Runs `compactDatafileAsync` after deleting.
   *
   * @param {number} maxBytes
   * @returns {Promise<{ pruned: number, beforeBytes: number, afterBytes: number }>}
   */
  static async pruneBySize(maxBytes) {
    if (!_statSync) {
      // Web build (and the Electron renderer, though it shouldn't reach here) — no fs.
      return { pruned: 0, beforeBytes: 0, afterBytes: 0 }
    }
    const dbFilePath = db.subscriptionCache.filename
    if (!dbFilePath) {
      return { pruned: 0, beforeBytes: 0, afterBytes: 0 }
    }

    const statBefore = _statSync(dbFilePath, { throwIfNoEntry: false })
    const beforeBytes = statBefore?.size ?? 0

    if (beforeBytes <= maxBytes) {
      return { pruned: 0, beforeBytes, afterBytes: beforeBytes }
    }

    const rows = await db.subscriptionCache.findAsync({})

    // Flatten all entries with their location so we can rebuild rows after deletion.
    /** @type {{ channelId: string, kind: 'videos'|'shorts'|'liveStreams'|'communityPosts', idKey: string, tsKey: string, id: string, ts: number }[]} */
    const flat = []
    for (const row of rows) {
      const channelId = row._id
      const collect = (kind, idKey, tsKey) => {
        const arr = row[kind]
        if (!Array.isArray(arr)) return
        for (const entry of arr) {
          const id = entry?.[idKey]
          if (id == null) continue
          flat.push({ channelId, kind, idKey, tsKey, id, ts: entry?.[tsKey] ?? 0 })
        }
      }
      collect('videos', 'videoId', 'published')
      collect('shorts', 'videoId', 'published')
      collect('liveStreams', 'videoId', 'published')
      collect('communityPosts', 'postId', 'publishedTime')
    }

    if (flat.length === 0) {
      return { pruned: 0, beforeBytes, afterBytes: beforeBytes }
    }

    // Oldest first
    flat.sort((a, b) => a.ts - b.ts)

    const perRecordBytes = beforeBytes / flat.length
    const overBy = beforeBytes - maxBytes
    // 1.25x safety factor accounts for NeDB append-only log overhead before compaction.
    const targetDeletions = Math.min(flat.length, Math.ceil((overBy / perRecordBytes) * 1.25))

    /** @type {Map<string, Set<string>>} */
    const deletions = new Map() // `${channelId}|${kind}` -> Set<id>
    for (let i = 0; i < targetDeletions; i++) {
      const { channelId, kind, id } = flat[i]
      const key = `${channelId}|${kind}`
      let set = deletions.get(key)
      if (!set) {
        set = new Set()
        deletions.set(key, set)
      }
      set.add(id)
    }

    for (const row of rows) {
      const channelId = row._id
      const patch = {}
      let touched = false
      const applyDelete = (kind, idKey) => {
        const set = deletions.get(`${channelId}|${kind}`)
        if (!set || !Array.isArray(row[kind])) return
        const filtered = row[kind].filter(entry => !set.has(entry?.[idKey]))
        if (filtered.length !== row[kind].length) {
          patch[kind] = filtered
          touched = true
        }
      }
      applyDelete('videos', 'videoId')
      applyDelete('shorts', 'videoId')
      applyDelete('liveStreams', 'videoId')
      applyDelete('communityPosts', 'postId')
      if (touched) {
        await db.subscriptionCache.updateAsync({ _id: channelId }, { $set: patch })
      }
    }

    await db.subscriptionCache.compactDatafileAsync()

    const statAfter = _statSync(dbFilePath, { throwIfNoEntry: false })
    return {
      pruned: targetDeletions,
      beforeBytes,
      afterBytes: statAfter?.size ?? beforeBytes
    }
  }

  static deleteMultipleChannels(channelIds) {
    return db.subscriptionCache.removeAsync({ _id: { $in: channelIds } }, { multi: true })
  }

  static deleteAll() {
    return db.subscriptionCache.removeAsync({}, { multi: true })
  }
}

function loadDatastores() {
  return Promise.allSettled([
    db.settings.loadDatabaseAsync(),
    db.history.loadDatabaseAsync(),
    db.profiles.loadDatabaseAsync(),
    db.playlists.loadDatabaseAsync(),
    db.searchHistory.loadDatabaseAsync(),
    db.subscriptionCache.loadDatabaseAsync(),
  ])
}

function compactAllDatastores() {
  return Promise.allSettled([
    db.settings.compactDatafileAsync(),
    db.history.compactDatafileAsync(),
    db.profiles.compactDatafileAsync(),
    db.playlists.compactDatafileAsync(),
    db.searchHistory.compactDatafileAsync(),
    db.subscriptionCache.compactDatafileAsync(),
  ])
}

export {
  Settings as settings,
  History as history,
  Profiles as profiles,
  Playlists as playlists,
  SearchHistory as searchHistory,
  SubscriptionCache as subscriptionCache,

  loadDatastores,
  compactAllDatastores,
}

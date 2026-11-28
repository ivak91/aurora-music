import { extractPlainLyricsFromLrc, normalizeSearchText, parseLrc, validateSyncedLyrics } from '../utils/format';

const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

const CACHE_PREFIX = 'aurora_cache_v1_';
const HOME_FRESH_MS = 25 * 60 * 1000;          // 25 min fresh without hitting Render
const HOME_STALE_MS = 24 * 60 * 60 * 1000;     // 24h stale fallback if Render is sleeping
const ARTISTS_FRESH_MS = 60 * 60 * 1000;       // 60 min fresh
const ARTISTS_STALE_MS = 48 * 60 * 60 * 1000;  // 48h stale fallback
const DETAIL_FRESH_MS = 30 * 60 * 1000;        // 30 min fresh
const DETAIL_STALE_MS = 24 * 60 * 60 * 1000;   // 24h stale fallback
const SESSION_CACHE_MS = 10 * 60 * 1000;       // 10 min in-memory cache for search/suggestions
const LYRICS_CACHE_MS = 60 * 60 * 1000;        // 60 min in-memory cache for lyrics
const MAX_DETAIL_ENTRIES = 18;

class MusicProvider {
  constructor() {
    const saved = (localStorage.getItem('aurora_api_base') || '').trim();
    const validSaved = /^https?:\/\//i.test(saved) ? saved.replace(/\/+$/, '') : '';
    this.apiBase = validSaved || DEFAULT_API_BASE.replace(/\/+$/, '');
    this.region = localStorage.getItem('aurora_region') || 'VN';
    this.backendOnline = false;
    this.audiusHost = null;

    // Deduplicate concurrent identical requests & keep fast session caches in RAM
    this.pendingRequests = new Map();
    this.memCache = new Map();
  }

  setApiBase(url) {
    const clean = (url || DEFAULT_API_BASE).replace(/\/+$/, '');
    if (clean !== this.apiBase) {
      this.apiBase = clean;
      localStorage.setItem('aurora_api_base', clean);
      this.clearClientCache();
    } else {
      localStorage.setItem('aurora_api_base', clean);
    }
  }

  setRegion(region) {
    this.region = region || 'VN';
    localStorage.setItem('aurora_region', this.region);
  }

  // =========================================================================
  // Persistent localStorage Cache Engine (Quota-safe & Stale-While-Revalidate)
  // =========================================================================
  readStorage(key, freshMs, staleMs) {
    try {
      const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || !('data' in parsed)) return null;
      const age = Date.now() - parsed.ts;
      if (age > staleMs) {
        localStorage.removeItem(`${CACHE_PREFIX}${key}`);
        return null;
      }
      return {
        data: parsed.data,
        ts: parsed.ts,
        isFresh: age <= freshMs,
        ageMs: age,
      };
    } catch {
      return null;
    }
  }

  pruneOldDetailCaches(keepCount = MAX_DETAIL_ENTRIES) {
    try {
      const detailEntries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(`${CACHE_PREFIX}detail_`)) {
          try {
            const parsed = JSON.parse(localStorage.getItem(k) || '{}');
            detailEntries.push({ key: k, ts: parsed.ts || 0 });
          } catch {
            detailEntries.push({ key: k, ts: 0 });
          }
        }
      }
      if (detailEntries.length > keepCount) {
        detailEntries.sort((a, b) => a.ts - b.ts);
        const removeCount = detailEntries.length - keepCount;
        for (let i = 0; i < removeCount; i++) {
          localStorage.removeItem(detailEntries[i].key);
        }
      }
    } catch {}
  }

  writeStorage(key, data) {
    const fullKey = `${CACHE_PREFIX}${key}`;
    const payload = JSON.stringify({ ts: Date.now(), data });
    try {
      if (key.startsWith('detail_')) {
        this.pruneOldDetailCaches(MAX_DETAIL_ENTRIES - 1);
      }
      localStorage.setItem(fullKey, payload);
    } catch {
      // Handle QuotaExceededError cleanly by evicting cached detail entries first
      try {
        this.pruneOldDetailCaches(4);
        localStorage.setItem(fullKey, payload);
      } catch {
        // If still full, skip storing without breaking playback
      }
    }
  }

  readMem(key, ttlMs) {
    const entry = this.memCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > ttlMs) {
      this.memCache.delete(key);
      return null;
    }
    return entry.data;
  }

  writeMem(key, data, maxEntries = 80) {
    if (this.memCache.size >= maxEntries) {
      const firstKey = this.memCache.keys().next().value;
      if (firstKey) this.memCache.delete(firstKey);
    }
    this.memCache.set(key, { ts: Date.now(), data });
  }

  dedupeFetch(key, fetcher) {
    if (this.pendingRequests.has(key)) {
      return this.pendingRequests.get(key);
    }
    const promise = Promise.resolve()
      .then(fetcher)
      .finally(() => {
        this.pendingRequests.delete(key);
      });
    this.pendingRequests.set(key, promise);
    return promise;
  }

  clearClientCache() {
    this.memCache.clear();
    try {
      const toDelete = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) toDelete.push(k);
      }
      toDelete.forEach((k) => localStorage.removeItem(k));
    } catch {}
  }

  getCacheStats() {
    let entries = 0;
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) {
          entries += 1;
          const v = localStorage.getItem(k) || '';
          bytes += (k.length + v.length) * 2;
        }
      }
    } catch {}
    return {
      entries,
      kb: Math.round(bytes / 1024),
    };
  }

  // =========================================================================
  // Network Helpers
  // =========================================================================
  async fetchWithTimeout(url, timeoutMs = 4500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async wakeUpBackend() {
    const now = Date.now();
    if (this._lastWakePing && now - this._lastWakePing < 8 * 60 * 1000) return;
    this._lastWakePing = now;
    try {
      const res = await this.fetchWithTimeout(`${this.apiBase}/api/health`, 6000);
      if (res.ok) this.backendOnline = true;
    } catch {}
  }

  async checkBackend() {
    try {
      const res = await this.fetchWithTimeout(`${this.apiBase}/api/health`, 5000);
      if (res.ok) {
        this.backendOnline = true;
        return await res.json();
      }
    } catch {
      this.backendOnline = false;
    }
    return null;
  }

  async getAudiusHost() {
    if (this.audiusHost) return this.audiusHost;
    try {
      const res = await this.fetchWithTimeout('https://api.audius.co', 4000);
      const json = await res.json();
      if (json?.data?.length) {
        this.audiusHost = json.data[0];
        return this.audiusHost;
      }
    } catch {}
    return 'https://discoveryprovider.audius.co';
  }

  mapAudiusTrack(host, t) {
    return {
      id: `audius_${t.id}`,
      videoId: null,
      streamUrl: `${host}/v1/tracks/${t.id}/stream?app_name=AuroraMusic`,
      title: t.title,
      artist: t.user?.name || 'Unknown Artist',
      artistId: t.user?.id ? `audius_artist_${t.user.id}` : null,
      durationSeconds: t.duration || 0,
      thumbnail:
        t.artwork?.['1000x1000'] ||
        t.artwork?.['480x480'] ||
        t.artwork?.['150x150'] ||
        '',
      source: 'audius',
    };
  }

  async fetchJson(path, timeoutMs = 9500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.apiBase}${path}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`API ${res.status}`);
      this.backendOnline = true;
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // =========================================================================
  // Home Discovery (Instant localStorage SWR + Render Cold-Start Shield)
  // =========================================================================
  getCachedHome() {
    const key = `home_${this.region}`;
    return this.readStorage(key, HOME_FRESH_MS, HOME_STALE_MS);
  }

  async getHome({ forceRefresh = false } = {}) {
    const cacheKey = `home_${this.region}`;
    const cached = this.readStorage(cacheKey, HOME_FRESH_MS, HOME_STALE_MS);

    if (!forceRefresh && cached?.isFresh && cached.data?.mode === 'ytmusic') {
      return { ...cached.data, fromCache: true, cachedAt: cached.ts };
    }

    return this.dedupeFetch(`req_${cacheKey}_${forceRefresh ? '1' : '0'}`, async () => {
      const [homeRes, vnRes] = await Promise.allSettled([
        this.fetchJson(`/api/home?country=${encodeURIComponent(this.region)}`),
        this.fetchJson('/api/vietnam/discovery'),
      ]);

      if (homeRes.status === 'fulfilled' || vnRes.status === 'fulfilled') {
        const payload = {
          mode: 'ytmusic',
          home: homeRes.status === 'fulfilled'
            ? homeRes.value
            : cached?.data?.home || { trending: [], popularArtists: [], sections: [] },
          vietnam: vnRes.status === 'fulfilled' ? vnRes.value : cached?.data?.vietnam || null,
        };
        this.writeStorage(cacheKey, payload);
        return { ...payload, fromCache: false, cachedAt: Date.now() };
      }

      // If Render is temporarily sleeping/unreachable, prefer showing cached YouTube Music data!
      if (cached?.data?.mode === 'ytmusic') {
        return { ...cached.data, fromCache: true, staleFallback: true, cachedAt: cached.ts };
      }

      this.backendOnline = false;
      const host = await this.getAudiusHost();
      try {
        const res = await fetch(`${host}/v1/tracks/trending?app_name=AuroraMusic&limit=16`);
        const json = await res.json();
        const tracks = (json?.data || []).map((t) => this.mapAudiusTrack(host, t));
        return {
          mode: 'fallback',
          home: { trending: tracks, popularArtists: [], sections: [] },
          vietnam: null,
          fromCache: false,
        };
      } catch {
        return { mode: 'offline', home: { trending: [], popularArtists: [], sections: [] }, vietnam: null };
      }
    });
  }

  // =========================================================================
  // Global Artists Explore (Instant Tab Switching via localStorage)
  // =========================================================================
  getCachedArtistsExplore(category = 'all') {
    return this.readStorage(`artists_${category}`, ARTISTS_FRESH_MS, ARTISTS_STALE_MS);
  }

  async getArtistsExplore(category = 'all', { forceRefresh = false } = {}) {
    const cacheKey = `artists_${category}`;
    const cached = this.readStorage(cacheKey, ARTISTS_FRESH_MS, ARTISTS_STALE_MS);

    if (!forceRefresh && cached?.isFresh && cached.data?.artists?.length) {
      return { ...cached.data, fromCache: true, cachedAt: cached.ts };
    }

    return this.dedupeFetch(`req_${cacheKey}_${forceRefresh ? '1' : '0'}`, async () => {
      try {
        const fresh = await this.fetchJson(`/api/artists/explore?category=${encodeURIComponent(category)}`);
        if (fresh?.artists?.length) {
          this.writeStorage(cacheKey, fresh);
        }
        return { ...fresh, fromCache: false, cachedAt: Date.now() };
      } catch {
        // Keep stale cached artists if Render is waking up
        if (cached?.data?.artists?.length) {
          return { ...cached.data, fromCache: true, staleFallback: true, cachedAt: cached.ts };
        }

        // Audius fallback only when there is no cache at all
        const host = await this.getAudiusHost();
        try {
          const res = await fetch(`${host}/v1/tracks/trending?app_name=AuroraMusic&limit=30`);
          const json = await res.json();
          const seen = new Set();
          const artists = [];
          for (const t of json?.data || []) {
            const u = t.user;
            if (!u?.id || seen.has(u.id)) continue;
            seen.add(u.id);
            artists.push({
              id: `audius_artist_${u.id}`,
              name: u.name || u.handle || 'Artist',
              subscribers: `${(u.follower_count || 0).toLocaleString()} followers`,
              category: 'Audius Global',
              thumbnail:
                u.profile_picture?.['1000x1000'] ||
                u.profile_picture?.['480x480'] ||
                u.profile_picture?.['150x150'] ||
                t.artwork?.['1000x1000'] ||
                t.artwork?.['480x480'] ||
                '',
              type: 'artist',
            });
          }
          return { category, label: 'Nghệ sĩ Quốc tế (Dự phòng)', artists: artists.slice(0, 16) };
        } catch {
          return { category, label: 'Nghệ sĩ', artists: [] };
        }
      }
    });
  }

  // =========================================================================
  // Search & Suggestions (Session RAM Cache to reduce Render load)
  // =========================================================================
  async search(query, filter = 'songs') {
    const cleanQ = query?.trim();
    if (!cleanQ) return [];
    const memKey = `search:${filter}:${cleanQ.toLowerCase()}`;
    const hit = this.readMem(memKey, SESSION_CACHE_MS);
    if (hit) return hit;

    return this.dedupeFetch(memKey, async () => {
      try {
        const data = await this.fetchJson(
          `/api/search?q=${encodeURIComponent(cleanQ)}&filter=${encodeURIComponent(filter)}&limit=20`
        );
        const items = data.items || [];
        if (items.length) this.writeMem(memKey, items);
        return items;
      } catch {
        this.backendOnline = false;
        const host = await this.getAudiusHost();
        if (filter === 'artists') {
          const res = await fetch(
            `${host}/v1/users/search?query=${encodeURIComponent(cleanQ)}&app_name=AuroraMusic&limit=16`
          );
          const json = await res.json();
          return (json?.data || []).map((u) => ({
            id: `audius_artist_${u.id}`,
            name: u.name || u.handle || 'Artist',
            subscribers: `${(u.follower_count || 0).toLocaleString()} followers`,
            thumbnail:
              u.profile_picture?.['1000x1000'] ||
              u.profile_picture?.['480x480'] ||
              u.profile_picture?.['150x150'] ||
              '',
            type: 'artist',
          }));
        }
        const res = await fetch(
          `${host}/v1/tracks/search?query=${encodeURIComponent(cleanQ)}&app_name=AuroraMusic&limit=20`
        );
        const json = await res.json();
        return (json?.data || []).map((t) => this.mapAudiusTrack(host, t));
      }
    });
  }

  async findArtistByName(name) {
    if (!name?.trim()) return null;
    const primary = name.split(/,|&|\bft\.?\b|\bfeat\.?\b/i)[0].trim();
    if (!primary) return null;
    const list = await this.search(primary, 'artists');
    return list?.[0] || null;
  }

  async getSuggestions(query) {
    const cleanQ = query?.trim();
    if (!cleanQ) return [];
    const memKey = `sugg:${cleanQ.toLowerCase()}`;
    const hit = this.readMem(memKey, SESSION_CACHE_MS);
    if (hit) return hit;
    try {
      const data = await this.fetchJson(`/api/suggestions?q=${encodeURIComponent(cleanQ)}`, 4000);
      const suggestions = data.suggestions || [];
      this.writeMem(memKey, suggestions);
      return suggestions;
    } catch {
      return [];
    }
  }

  async getTrackByVideoId(videoId) {
    if (!videoId) return null;
    try {
      return await this.fetchJson(`/api/track/${encodeURIComponent(videoId)}`, 10000);
    } catch {
      // Fallback: minimal playable object so shared ?v= links still play even if backend is waking
      return {
        id: videoId,
        videoId,
        title: 'Bài hát được chia sẻ',
        artist: 'YouTube Music',
        durationSeconds: 0,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        source: 'youtube',
      };
    }
  }

  async getUpNext(videoId) {
    if (!videoId) return [];
    const memKey = `upnext:${videoId}`;
    const hit = this.readMem(memKey, SESSION_CACHE_MS);
    if (hit) return hit;
    try {
      const data = await this.fetchJson(`/api/watch/${encodeURIComponent(videoId)}`);
      const tracks = data.tracks || [];
      if (tracks.length) this.writeMem(memKey, tracks);
      return tracks;
    } catch {
      return [];
    }
  }

  // =========================================================================
  // Artist / Album / Playlist Detail Caching
  // =========================================================================
  getCachedDetail(type, id) {
    if (!type || !id) return null;
    return this.readStorage(`detail_${type}_${id}`, DETAIL_FRESH_MS, DETAIL_STALE_MS);
  }

  async getDetailWithCache(type, id, fetcher) {
    const cacheKey = `detail_${type}_${id}`;
    const cached = this.readStorage(cacheKey, DETAIL_FRESH_MS, DETAIL_STALE_MS);
    if (cached?.isFresh && cached.data) {
      return cached.data;
    }
    return this.dedupeFetch(`req_${cacheKey}`, async () => {
      try {
        const fresh = await fetcher();
        if (fresh) this.writeStorage(cacheKey, fresh);
        return fresh;
      } catch (err) {
        if (cached?.data) return cached.data;
        throw err;
      }
    });
  }

  async getArtist(id) {
    if (String(id).startsWith('audius_artist_')) {
      const uid = String(id).replace('audius_artist_', '');
      const host = await this.getAudiusHost();
      const [uRes, tRes] = await Promise.all([
        fetch(`${host}/v1/users/${uid}?app_name=AuroraMusic`),
        fetch(`${host}/v1/users/${uid}/tracks?app_name=AuroraMusic&limit=25`),
      ]);
      const uJson = await uRes.json();
      const tJson = await tRes.json();
      const u = uJson?.data || {};
      const songs = (tJson?.data || []).map((t) => this.mapAudiusTrack(host, t));
      return {
        id,
        name: u.name || u.handle || 'Artist',
        description: u.bio || '',
        subscribers: `${(u.follower_count || 0).toLocaleString()} followers`,
        thumbnail:
          u.profile_picture?.['1000x1000'] ||
          u.profile_picture?.['480x480'] ||
          songs[0]?.thumbnail ||
          '',
        songs,
        albums: [],
        singles: [],
        relatedArtists: [],
      };
    }
    return this.getDetailWithCache('artist', id, () =>
      this.fetchJson(`/api/artist/${encodeURIComponent(id)}`)
    );
  }

  async getAlbum(id) {
    return this.getDetailWithCache('album', id, () =>
      this.fetchJson(`/api/album/${encodeURIComponent(id)}`)
    );
  }

  async getPlaylist(id) {
    return this.getDetailWithCache('playlist', id, () =>
      this.fetchJson(`/api/playlist/${encodeURIComponent(id)}`)
    );
  }

  // =========================================================================
  // Smart Lyrics with RAM Session Cache
  // =========================================================================
  cleanLyricsQuery(rawTitle, rawArtist) {
    const cleanArtist = (rawArtist || '')
      .replace(/\s*(?:-\s*topic|official|vevo|music|channel)$/i, '')
      .split(/\s*(?:,|&|\bx\b|feat\.?|ft\.?|\/|\|)\s*/i)[0]
      .trim();

    let cleanTitle = (rawTitle || '')
      .replace(/[(\[{][^)\]}]*(official|mv|m\/v|video|audio|lyric|lyrics|visualizer|prod\.|feat\.?|ft\.?|remix|live|speed\s*up|sped\s*up|slowed|tik\s*tok|vinahouse|nightcore|acoustic|cover|ver\.?|version)[^)\]}]*[)\]}]/gi, '')
      .replace(/\s*(?:\||\/\/|•|–|—)\s*.*$/i, '')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '')
      .trim();

    // Strip leading or trailing artist name separated by " - " (e.g. "Hngle - Không Buông" or "Không Buông - Hngle")
    if (cleanArtist && /\s[-–—]\s/.test(cleanTitle)) {
      const parts = cleanTitle.split(/\s[-–—]\s/).map((p) => p.trim()).filter(Boolean);
      const normArtist = normalizeSearchText(cleanArtist);
      if (parts.length >= 2 && normArtist) {
        const nonArtistParts = parts.filter((part) => {
          const np = normalizeSearchText(part);
          return !(np === normArtist || np.includes(normArtist) || normArtist.includes(np));
        });
        if (nonArtistParts.length > 0) {
          cleanTitle = nonArtistParts[0];
        }
      }
    }

    cleanTitle = cleanTitle
      .replace(/\s*-\s*(official.*|mv.*|lyric.*|audio.*|remix.*)$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    return { cleanTitle: cleanTitle || rawTitle || '', cleanArtist };
  }

  detectTempoVariant(rawTitle = '') {
    const t = String(rawTitle || '').toLowerCase();
    if (/\b(slowed|slow\s*down|reverb\s*slow|chopped|screwed)\b/i.test(t)) return 'slowed';
    if (/\b(speed\s*up|sped\s*up|nightcore|fast\s*ver)\b/i.test(t)) return 'speedup';
    return 'normal';
  }

  isVariantMismatchTitle(candidateText = '', tempoVariant = 'normal') {
    const lower = String(candidateText || '').toLowerCase();
    if (tempoVariant === 'normal') {
      return /\b(speed\s*up|sped\s*up|nightcore|slowed|tik\s*tok|vinahouse|remix|karaoke|instrumental|8d\s*audio)\b/i.test(lower);
    }
    return false;
  }

  computeTokenOverlap(a, b) {
    const ta = normalizeSearchText(a).split(' ').filter(Boolean);
    const tb = normalizeSearchText(b).split(' ').filter(Boolean);
    if (!ta.length || !tb.length) return 0;
    const setB = new Set(tb);
    let hit = 0;
    for (const w of ta) {
      if (setB.has(w)) hit += 1;
    }
    return hit / Math.max(ta.length, tb.length);
  }

  rankLrcCandidates(list, cleanTitle, cleanArtist, targetDuration = 0, tempoVariant = 'normal') {
    if (!Array.isArray(list) || !list.length) return { syncedList: [], bestPlain: null };
    const normTitle = normalizeSearchText(cleanTitle);
    const normArtist = normalizeSearchText(cleanArtist);

    const syncedScored = [];
    let bestPlain = null;
    let bestPlainScore = -Infinity;

    for (const item of list) {
      if (!item || item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) continue;

      const rawTrackName = item.trackName || item.name || '';
      const rawArtistName = item.artistName || '';
      const tName = normalizeSearchText(rawTrackName);
      const aName = normalizeSearchText(rawArtistName);

      const titleOverlap = this.computeTokenOverlap(cleanTitle, rawTrackName);
      const titleExact = Boolean(normTitle && tName && normTitle === tName);
      const titleContained = Boolean(
        normTitle && tName && normTitle.length >= 4 && (tName.includes(normTitle) || normTitle.includes(tName))
      );
      if (!titleExact && !titleContained && titleOverlap < 0.5) {
        continue;
      }

      if (this.isVariantMismatchTitle(`${rawTrackName} ${item.albumName || ''}`, tempoVariant)) {
        continue;
      }

      let baseScore = 0;
      if (titleExact) baseScore += 320;
      else if (titleContained) baseScore += 190;
      else baseScore += Math.round(titleOverlap * 200);

      if (normArtist && aName) {
        if (aName === normArtist) baseScore += 240;
        else if (aName.includes(normArtist) || normArtist.includes(aName)) baseScore += 150;
        else if (this.computeTokenOverlap(cleanArtist, rawArtistName) >= 0.4) baseScore += 80;
        else baseScore -= 110;
      }

      const itemDur = Number(item.duration) || 0;
      let durationScore = 0;
      if (targetDuration > 15 && itemDur > 15) {
        if (tempoVariant === 'normal') {
          const diff = Math.abs(itemDur - targetDuration);
          if (diff <= 1.5) durationScore = 700;
          else if (diff <= 3.5) durationScore = 480;
          else if (diff <= 6) durationScore = 260;
          else if (diff <= 8) durationScore = 100;
          else durationScore = -diff * 45;
        } else {
          const ratio = itemDur / targetDuration;
          const validSlowed = tempoVariant === 'slowed' && ratio >= 0.68 && ratio <= 0.96;
          const validSpeedup = tempoVariant === 'speedup' && ratio >= 1.04 && ratio <= 1.42;
          durationScore = validSlowed || validSpeedup ? 360 : -Math.abs(itemDur - targetDuration) * 14;
        }
      }

      const totalScore = baseScore + durationScore;

      if (item.syncedLyrics) {
        const parsed = parseLrc(item.syncedLyrics);
        const check = validateSyncedLyrics(parsed, {
          trackDuration: targetDuration,
          lrcDuration: itemDur,
          tempoVariant,
        });
        if (check.valid && totalScore >= 120) {
          syncedScored.push({
            score: totalScore,
            syncedLyrics: item.syncedLyrics,
            plainLyrics: item.plainLyrics || extractPlainLyricsFromLrc(item.syncedLyrics),
            lrcDuration: itemDur || null,
            label: itemDur ? `${Math.floor(itemDur / 60)}:${String(Math.round(itemDur % 60)).padStart(2, '0')}` : '',
            source: 'LRCLIB',
          });
        }
      }

      const plainText = item.plainLyrics || extractPlainLyricsFromLrc(item.syncedLyrics);
      if (plainText && baseScore > bestPlainScore) {
        bestPlainScore = baseScore;
        bestPlain = {
          plainLyrics: plainText,
          lrcDuration: itemDur || null,
          source: 'LRCLIB',
        };
      }
    }

    // Sort by best score & deduplicate near-identical LRC entries
    syncedScored.sort((a, b) => b.score - a.score);
    const uniqueSynced = [];
    const seenSig = new Set();
    for (const c of syncedScored) {
      const sig = `${Math.round((c.lrcDuration || 0) / 2)}:${c.syncedLyrics.slice(0, 80)}`;
      if (!seenSig.has(sig)) {
        seenSig.add(sig);
        uniqueSynced.push(c);
      }
      if (uniqueSynced.length >= 4) break;
    }

    return {
      syncedList: uniqueSynced,
      bestPlain: bestPlainScore >= 120 ? bestPlain : null,
    };
  }

  async getLyrics(track, actualDuration = 0) {
    if (!track) return { found: false };
    const targetDur = Math.round(Number(actualDuration) || Number(track.durationSeconds) || 0);
    const durBucket = targetDur > 0 ? Math.round(targetDur / 4) * 4 : 0;
    const memKey = `lyrics_v4:${track.id || track.videoId || track.title}:${durBucket}`;
    const hit = this.readMem(memKey, LYRICS_CACHE_MS);
    if (hit) return hit;

    return this.dedupeFetch(memKey, async () => {
      const { cleanTitle, cleanArtist } = this.cleanLyricsQuery(track.title, track.artist);
      const tempoVariant = this.detectTempoVariant(track.title);

      // Run exact /api/get and all /api/search variations IN PARALLEL (3x faster, never hangs)
      const tasks = [];
      if (cleanTitle && cleanArtist && targetDur > 15 && tempoVariant === 'normal') {
        const exactParams = new URLSearchParams({
          track_name: cleanTitle,
          artist_name: cleanArtist,
          duration: String(targetDur),
        });
        tasks.push(
          this.fetchWithTimeout(`https://lrclib.net/api/get?${exactParams.toString()}`, 4500)
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => (data ? [data] : []))
            .catch(() => [])
        );
      }

      const queries = [];
      if (cleanTitle && cleanArtist) queries.push(`${cleanTitle} ${cleanArtist}`);
      if (cleanTitle) queries.push(cleanTitle);

      for (const q of queries) {
        if (!q.trim()) continue;
        tasks.push(
          this.fetchWithTimeout(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, 4500)
            .then((r) => (r.ok ? r.json() : []))
            .then((list) => (Array.isArray(list) ? list : []))
            .catch(() => [])
        );
      }

      const settled = await Promise.allSettled(tasks);
      const collected = [];
      const seenIds = new Set();
      for (const res of settled) {
        if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
        for (const item of res.value) {
          if (!item) continue;
          const idKey = item.id ?? `${item.trackName}|${item.artistName}|${item.duration}`;
          if (!seenIds.has(idKey)) {
            seenIds.add(idKey);
            collected.push(item);
          }
        }
      }

      const { syncedList, bestPlain } = this.rankLrcCandidates(
        collected,
        cleanTitle,
        cleanArtist,
        targetDur,
        tempoVariant
      );

      if (syncedList.length > 0) {
        const primary = syncedList[0];
        const found = {
          found: true,
          syncedLyrics: primary.syncedLyrics,
          plainLyrics: primary.plainLyrics,
          lrcDuration: primary.lrcDuration,
          candidates: syncedList,
          tempoVariant,
          source: primary.source,
        };
        this.writeMem(memKey, found);
        return found;
      }

      // Fallback: Backend /api/lyrics (fast 5.5s timeout, strictly validated)
      try {
        const params = new URLSearchParams({
          title: cleanTitle || track.title || '',
          artist: cleanArtist || track.artist || '',
        });
        if (track.videoId) params.set('video_id', track.videoId);
        if (targetDur > 0) params.set('duration', String(targetDur));
        const backendResult = await this.fetchJson(`/api/lyrics?${params.toString()}`, 5500);
        if (backendResult?.found) {
          let synced = backendResult.syncedLyrics || null;
          let plain = backendResult.plainLyrics || null;
          let syncDisabledReason = null;

          if (synced) {
            const parsed = parseLrc(synced);
            const check = validateSyncedLyrics(parsed, {
              trackDuration: targetDur,
              lrcDuration: Number(backendResult.duration || backendResult.lrcDuration || 0),
              tempoVariant,
            });
            if (!check.valid) {
              plain = plain || extractPlainLyricsFromLrc(synced);
              synced = null;
              syncDisabledReason = check.reason;
            }
          }

          if (synced || plain) {
            const found = {
              found: true,
              syncedLyrics: synced,
              plainLyrics: plain,
              lrcDuration: Number(backendResult.duration || backendResult.lrcDuration || 0) || null,
              candidates: synced
                ? [{ syncedLyrics: synced, plainLyrics: plain, lrcDuration: Number(backendResult.duration || 0) || null, source: backendResult.source || 'Aurora' }]
                : [],
              tempoVariant,
              syncDisabledReason,
              source: backendResult.source || 'Aurora',
            };
            this.writeMem(memKey, found);
            return found;
          }
        }
      } catch {}

      // Clean static lyrics fallback
      if (bestPlain?.plainLyrics) {
        const found = {
          found: true,
          syncedLyrics: null,
          plainLyrics: bestPlain.plainLyrics,
          lrcDuration: bestPlain.lrcDuration,
          candidates: [],
          tempoVariant,
          syncDisabledReason: 'duration_mismatch',
          source: 'LRCLIB',
        };
        this.writeMem(memKey, found);
        return found;
      }

      return { found: false };
    });
  }
}

export const musicProvider = new MusicProvider();

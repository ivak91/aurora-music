import { extractPlainLyricsFromLrc, normalizeSearchText, parseLrc, validateSyncedLyrics } from '../utils/format';

const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

const CACHE_PREFIX = 'aurora_cache_v4_';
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
    if (this.backendOnline && this._lastWakePing && now - this._lastWakePing < 8 * 60 * 1000) return;
    if (this._wakePromise) return this._wakePromise;
    this._wakePromise = (async () => {
      try {
        const res = await this.fetchWithTimeout(`${this.apiBase}/api/health`, 35000);
        if (res.ok) {
          this.backendOnline = true;
          this._lastWakePing = Date.now();
        }
      } catch {
        this.backendOnline = false;
      } finally {
        this._wakePromise = null;
      }
    })();
    return this._wakePromise;
  }

  async checkBackend() {
    try {
      const res = await this.fetchWithTimeout(`${this.apiBase}/api/health`, 25000);
      if (res.ok) {
        this.backendOnline = true;
        this._lastWakePing = Date.now();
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

  async fetchJson(path, timeoutMs = 22000, { retries = 1 } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(`${this.apiBase}${path}`, { signal: controller.signal });
        if (!res.ok) {
          const err = new Error(`API ${res.status}`);
          err.status = res.status;
          throw err;
        }
        this.backendOnline = true;
        this._lastWakePing = Date.now();
        return await res.json();
      } catch (err) {
        lastErr = err;
        const status = err?.status || 0;
        const retryable =
          err?.name === 'AbortError' ||
          status === 0 ||
          status === 502 ||
          status === 503 ||
          status === 504;
        if (!retryable || attempt >= retries) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 1200));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('Backend request failed');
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
        const prevHome = cached?.data?.home || { trending: [], popularArtists: [], sections: [] };
        const prevVn = cached?.data?.vietnam || null;
        const nextHome = homeRes.status === 'fulfilled' && homeRes.value ? homeRes.value : prevHome;
        const rawVn = vnRes.status === 'fulfilled' && vnRes.value ? vnRes.value : null;
        const mergedVn = rawVn
          ? {
              ...(prevVn || {}),
              ...rawVn,
              trendingVietnam: rawVn.trendingVietnam?.length ? rawVn.trendingVietnam : prevVn?.trendingVietnam || [],
              remixAndDj: rawVn.remixAndDj?.length ? rawVn.remixAndDj : prevVn?.remixAndDj || [],
              vietnameseMusic: rawVn.vietnameseMusic?.length ? rawVn.vietnameseMusic : prevVn?.vietnameseMusic || [],
              vietnameseArtists: rawVn.vietnameseArtists?.length ? rawVn.vietnameseArtists : prevVn?.vietnameseArtists || [],
              newAlbums: rawVn.newAlbums?.length ? rawVn.newAlbums : prevVn?.newAlbums || [],
              vietnamesePlaylists: rawVn.vietnamesePlaylists?.length ? rawVn.vietnamesePlaylists : prevVn?.vietnamesePlaylists || [],
            }
          : prevVn;
        const payload = {
          mode: 'ytmusic',
          home: {
            ...prevHome,
            ...nextHome,
            trending: nextHome.trending?.length ? nextHome.trending : prevHome.trending || [],
          },
          vietnam: mergedVn,
        };
        const hasRichContent = Boolean(
          payload.home?.trending?.length ||
          payload.vietnam?.trendingVietnam?.length ||
          payload.vietnam?.vietnameseMusic?.length ||
          payload.vietnam?.remixAndDj?.length
        );
        if (hasRichContent) {
          this.writeStorage(cacheKey, payload);
        }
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
              subscribers: '',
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
            subscribers: '',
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
    if (!list?.length) return null;
    const target = normalizeSearchText(primary);
    const exact = list.find((a) => normalizeSearchText(a.name || a.title || '') === target);
    if (exact) return exact;
    const contained = list.find((a) => {
      const n = normalizeSearchText(a.name || a.title || '');
      return n && target && (n.includes(target) || target.includes(n));
    });
    return contained || list[0];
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

  async getArtist(id, meta = null) {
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
        subscribers: '',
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
    return this.getDetailWithCache('artist', id, async () => {
      try {
        const res = await this.fetchJson(`/api/artist/${encodeURIComponent(id)}`, 25000, { retries: 1 });
        if (res && (res.songs?.length || res.tracks?.length || res.albums?.length || res.name)) {
          return res;
        }
        throw new Error('Empty artist payload');
      } catch (err) {
        const fallbackName = (meta?.name || meta?.title || '').trim();
        if (fallbackName) {
          try {
            const songs = await this.search(fallbackName, 'songs');
            if (songs?.length) {
              return {
                id,
                name: fallbackName,
                description: 'Danh sách bài hát nổi bật (tải tự động qua tìm kiếm)',
                subscribers: '',
                thumbnail: meta?.thumbnail || songs[0]?.thumbnail || '',
                songs,
                albums: [],
                singles: [],
                relatedArtists: [],
              };
            }
          } catch {}
        }
        throw err;
      }
    });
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

  /**
   * SponsorBlock API (Miễn phí, CORS *, tốc độ ~80ms):
   * Tự phát hiện đoạn phim mở đầu (intro) & kết thúc không có nhạc của MV YouTube (category: music_offtopic)
   * để tự động canh lời chuẩn mà không bị chạy trước khi vào nhạc.
   */
  async getSponsorBlockMusicSegments(videoId, totalDuration = 0) {
    if (!videoId) return { introEndSec: 0, outroStartSec: 0, outroTrimSec: 0, hasSegments: false };
    const memKey = `sb_music:${videoId}`;
    const hit = this.readMem(memKey, LYRICS_CACHE_MS);
    if (hit) return hit;

    return this.dedupeFetch(memKey, async () => {
      const empty = { introEndSec: 0, outroStartSec: 0, outroTrimSec: 0, hasSegments: false };
      try {
        const categories = encodeURIComponent(JSON.stringify(['music_offtopic', 'intro', 'outro']));
        const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`;
        const res = await this.fetchWithTimeout(url, 2800);
        if (!res.ok) {
          this.writeMem(memKey, empty, 120);
          return empty;
        }
        const segments = await res.json();
        if (!Array.isArray(segments) || !segments.length) {
          this.writeMem(memKey, empty, 120);
          return empty;
        }

        // Prioritize music_offtopic, then intro/outro
        let introEndSec = 0;
        let outroStartSec = 0;
        let outroTrimSec = 0;
        const dur = Number(totalDuration) || Number(segments[0]?.videoDuration) || 0;

        for (const seg of segments) {
          if (!Array.isArray(seg?.segment) || seg.segment.length < 2) continue;
          const start = Number(seg.segment[0]) || 0;
          const end = Number(seg.segment[1]) || 0;
          const len = end - start;
          if (len < 3) continue;

          // Opening non-music MV intro segment (starts near 0:00 and ends before middle of video)
          if (start <= 5 && end >= 5 && (!dur || end < dur * 0.55)) {
            if (end > introEndSec) introEndSec = end;
          }

          // Closing non-music MV outro segment
          if (dur > 30 && end >= dur - 6 && start > dur * 0.45) {
            if (!outroStartSec || start < outroStartSec) {
              outroStartSec = start;
              outroTrimSec = Math.max(0, dur - start);
            }
          }
        }

        const result = {
          introEndSec: Math.round(introEndSec * 10) / 10,
          outroStartSec: Math.round(outroStartSec * 10) / 10,
          outroTrimSec: Math.round(outroTrimSec * 10) / 10,
          hasSegments: introEndSec > 0 || outroTrimSec > 0,
        };
        this.writeMem(memKey, result, 120);
        return result;
      } catch {
        this.writeMem(memKey, empty, 120);
        return empty;
      }
    });
  }

  /**
   * SimpMusic Lyrics API: Tra cứu lời đồng bộ gắn trực tiếp theo YouTube videoId
   * (khớp chính xác cả đoạn mở đầu MV của đúng video đang phát).
   */
  async getSimpMusicVideoLyrics(videoId) {
    if (!videoId) return null;
    const memKey = `simpmusic_lrc:${videoId}`;
    const hit = this.readMem(memKey, LYRICS_CACHE_MS);
    if (hit !== null) return hit || null;

    return this.dedupeFetch(memKey, async () => {
      try {
        const res = await this.fetchWithTimeout(
          `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(videoId)}`,
          3200
        );
        if (!res.ok) {
          this.writeMem(memKey, false, 120);
          return null;
        }
        const json = await res.json();
        const items = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json)
          ? json
          : json?.data && typeof json.data === 'object'
          ? [json.data]
          : json && typeof json === 'object'
          ? [json]
          : [];

        // Pick highest-voted entry with syncedLyrics
        const sorted = items
          .filter((it) => it && (it.syncedLyrics || it.richSyncLyrics || it.plainLyrics))
          .sort((a, b) => (Number(b.vote || b.votes || 0) - Number(a.vote || a.votes || 0)));

        const best = sorted.find((it) => it.syncedLyrics) || sorted[0];
        if (!best) {
          this.writeMem(memKey, false, 120);
          return null;
        }

        const synced = typeof best.syncedLyrics === 'string' && best.syncedLyrics.trim() ? best.syncedLyrics : null;
        const plain =
          (typeof best.plainLyrics === 'string' && best.plainLyrics.trim() ? best.plainLyrics : null) ||
          (synced ? extractPlainLyricsFromLrc(synced) : null);

        if (!synced && !plain) {
          this.writeMem(memKey, false, 120);
          return null;
        }

        const out = {
          syncedLyrics: synced,
          plainLyrics: plain,
          lrcDuration: Number(best.duration || best.durationSeconds || 0) || null,
          videoLocked: true,
          source: 'SimpMusic (Video-ID)',
        };
        this.writeMem(memKey, out, 120);
        return out;
      } catch {
        this.writeMem(memKey, false, 120);
        return null;
      }
    });
  }

  rankLrcCandidates(
    list,
    cleanTitle,
    cleanArtist,
    targetDuration = 0,
    tempoVariant = 'normal',
    { introShiftSec = 0, outroTrimSec = 0 } = {}
  ) {
    if (!Array.isArray(list) || !list.length) {
      return { syncedList: [], bestRawSynced: null, bestPlain: null };
    }
    const normTitle = normalizeSearchText(cleanTitle);
    const normArtist = normalizeSearchText(cleanArtist);
    const effectiveMusicDur =
      targetDuration > 20 && introShiftSec + outroTrimSec > 0
        ? Math.max(20, targetDuration - introShiftSec - outroTrimSec)
        : targetDuration;

    const syncedScored = [];
    let bestRawSynced = null;
    let bestRawSyncedScore = -Infinity;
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
      if (effectiveMusicDur > 15 && itemDur > 15) {
        if (tempoVariant === 'normal') {
          const diff = Math.abs(itemDur - effectiveMusicDur);
          if (diff <= 1.5) durationScore = 700;
          else if (diff <= 3.5) durationScore = 480;
          else if (diff <= 6) durationScore = 260;
          else if (diff <= 8) durationScore = 100;
          else durationScore = -diff * 45;
        } else {
          const ratio = itemDur / effectiveMusicDur;
          const validSlowed = tempoVariant === 'slowed' && ratio >= 0.68 && ratio <= 0.96;
          const validSpeedup = tempoVariant === 'speedup' && ratio >= 1.04 && ratio <= 1.42;
          durationScore = validSlowed || validSpeedup ? 360 : -Math.abs(itemDur - effectiveMusicDur) * 14;
        }
      }

      const totalScore = baseScore + durationScore;

      if (item.syncedLyrics) {
        const parsed = parseLrc(item.syncedLyrics);
        const check = validateSyncedLyrics(parsed, {
          trackDuration: targetDuration,
          lrcDuration: itemDur,
          tempoVariant,
          introShiftSec,
          outroTrimSec,
        });
        if (check.valid && totalScore >= 120) {
          syncedScored.push({
            score: totalScore,
            syncedLyrics: item.syncedLyrics,
            plainLyrics: item.plainLyrics || extractPlainLyricsFromLrc(item.syncedLyrics),
            lrcDuration: itemDur || null,
            introShiftSec,
            outroTrimSec,
            videoLocked: false,
            source: introShiftSec > 0 ? 'LRCLIB + SponsorBlock' : 'LRCLIB',
          });
        } else if (parsed.length >= 4 && baseScore > bestRawSyncedScore) {
          // Keep best studio synced LRC even when MV has an unmapped cinematic intro -> enables 1-Tap Anchor
          const paceCheck = validateSyncedLyrics(parsed, { trackDuration: 0, lrcDuration: 0 });
          if (paceCheck.valid) {
            bestRawSyncedScore = baseScore;
            bestRawSynced = {
              syncedLyrics: item.syncedLyrics,
              plainLyrics: item.plainLyrics || extractPlainLyricsFromLrc(item.syncedLyrics),
              lrcDuration: itemDur || null,
              source: 'LRCLIB',
            };
          }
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
      bestRawSynced: bestRawSyncedScore >= 160 ? bestRawSynced : null,
      bestPlain: bestPlainScore >= 120 ? bestPlain : null,
    };
  }

  async getLyrics(track, actualDuration = 0) {
    if (!track) return { found: false };
    const targetDur = Math.round(Number(actualDuration) || Number(track.durationSeconds) || 0);
    const durBucket = targetDur > 0 ? Math.round(targetDur / 4) * 4 : 0;
    const memKey = `lyrics_v5:${track.id || track.videoId || track.title}:${durBucket}`;
    const hit = this.readMem(memKey, LYRICS_CACHE_MS);
    if (hit) return hit;

    return this.dedupeFetch(memKey, async () => {
      const { cleanTitle, cleanArtist } = this.cleanLyricsQuery(track.title, track.artist);
      const tempoVariant = this.detectTempoVariant(track.title);

      // Step 1: Fire SimpMusic Video-ID + SponsorBlock Intro Detector + LRCLIB Search ALL IN PARALLEL!
      const simpPromise = track.videoId
        ? this.getSimpMusicVideoLyrics(track.videoId)
        : Promise.resolve(null);
      const sbPromise = track.videoId
        ? this.getSponsorBlockMusicSegments(track.videoId, targetDur)
        : Promise.resolve({ introEndSec: 0, outroStartSec: 0, outroTrimSec: 0, hasSegments: false });

      const queries = [];
      if (cleanTitle && cleanArtist) queries.push(`${cleanTitle} ${cleanArtist}`);
      if (cleanTitle) queries.push(cleanTitle);

      const lrcSearchPromises = queries.map((q) =>
        this.fetchWithTimeout(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, 4200)
          .then((r) => (r.ok ? r.json() : []))
          .then((list) => (Array.isArray(list) ? list : []))
          .catch(() => [])
      );

      const [simpRes, sbSegs, ...lrcLists] = await Promise.all([
        simpPromise,
        sbPromise,
        ...lrcSearchPromises,
      ]);

      const introShiftSec = sbSegs?.introEndSec || 0;
      const outroTrimSec = sbSegs?.outroTrimSec || 0;
      const effectiveMusicDur =
        targetDur > 20 && introShiftSec + outroTrimSec > 0
          ? Math.max(20, Math.round(targetDur - introShiftSec - outroTrimSec))
          : targetDur;

      // Also check LRCLIB exact /api/get using the TRUE music duration (after subtracting MV intro!)
      const collected = [];
      const seenIds = new Set();
      const pushLrc = (item) => {
        if (!item) return;
        const idKey = item.id ?? `${item.trackName}|${item.artistName}|${item.duration}`;
        if (!seenIds.has(idKey)) {
          seenIds.add(idKey);
          collected.push(item);
        }
      };
      for (const list of lrcLists) {
        for (const item of list) pushLrc(item);
      }

      // Priority 1: SimpMusic Video-ID Synced Lyrics (100% locked to this exact YouTube upload!)
      if (simpRes?.syncedLyrics) {
        const simpParsed = parseLrc(simpRes.syncedLyrics);
        const simpCheck = validateSyncedLyrics(simpParsed, {
          trackDuration: targetDur,
          lrcDuration: simpRes.lrcDuration || targetDur,
          tempoVariant,
          videoLocked: true,
        });
        if (simpCheck.valid) {
          const { syncedList: altList } = this.rankLrcCandidates(
            collected,
            cleanTitle,
            cleanArtist,
            targetDur,
            tempoVariant,
            { introShiftSec, outroTrimSec }
          );
          const primaryCandidate = {
            syncedLyrics: simpRes.syncedLyrics,
            plainLyrics: simpRes.plainLyrics,
            lrcDuration: simpRes.lrcDuration || targetDur,
            introShiftSec: 0,
            outroTrimSec: 0,
            videoLocked: true,
            source: simpRes.source,
          };
          const found = {
            found: true,
            syncedLyrics: primaryCandidate.syncedLyrics,
            plainLyrics: primaryCandidate.plainLyrics,
            lrcDuration: primaryCandidate.lrcDuration,
            introShiftSec: 0,
            mvIntroSkipSec: introShiftSec,
            videoLocked: true,
            candidates: [primaryCandidate, ...altList].slice(0, 4),
            tempoVariant,
            source: primaryCandidate.source,
          };
          this.writeMem(memKey, found);
          return found;
        }
      }

      // Optional fast exact /api/get lookup if search didn't already include an exact-duration match
      if (cleanTitle && cleanArtist && effectiveMusicDur > 15 && tempoVariant === 'normal') {
        const hasClose = collected.some(
          (it) => it?.syncedLyrics && Math.abs((Number(it.duration) || 0) - effectiveMusicDur) <= 2
        );
        if (!hasClose) {
          try {
            const exactParams = new URLSearchParams({
              track_name: cleanTitle,
              artist_name: cleanArtist,
              duration: String(effectiveMusicDur),
            });
            const res = await this.fetchWithTimeout(
              `https://lrclib.net/api/get?${exactParams.toString()}`,
              3000
            );
            if (res.ok) {
              const exact = await res.json();
              if (exact) pushLrc(exact);
            }
          } catch {}
        }
      }

      // Priority 2: LRCLIB + SponsorBlock Intro-Anchored Synced Lyrics
      const { syncedList, bestRawSynced, bestPlain } = this.rankLrcCandidates(
        collected,
        cleanTitle,
        cleanArtist,
        targetDur,
        tempoVariant,
        { introShiftSec, outroTrimSec }
      );

      if (syncedList.length > 0) {
        const primary = syncedList[0];
        const found = {
          found: true,
          syncedLyrics: primary.syncedLyrics,
          plainLyrics: primary.plainLyrics,
          lrcDuration: primary.lrcDuration,
          introShiftSec: primary.introShiftSec || 0,
          mvIntroSkipSec: introShiftSec,
          videoLocked: false,
          candidates: syncedList,
          tempoVariant,
          source: primary.source,
        };
        this.writeMem(memKey, found);
        return found;
      }

      // Priority 3: Backend /api/lyrics fallback (strictly validated)
      try {
        const params = new URLSearchParams({
          title: cleanTitle || track.title || '',
          artist: cleanArtist || track.artist || '',
        });
        if (track.videoId) params.set('video_id', track.videoId);
        if (effectiveMusicDur > 0) params.set('duration', String(effectiveMusicDur));
        const backendResult = await this.fetchJson(`/api/lyrics?${params.toString()}`, 5000);
        if (backendResult?.found) {
          let synced = backendResult.syncedLyrics || null;
          let plain = backendResult.plainLyrics || null;
          let syncDisabledReason = null;
          let rawSyncedFallback = null;

          if (synced) {
            const parsed = parseLrc(synced);
            const check = validateSyncedLyrics(parsed, {
              trackDuration: targetDur,
              lrcDuration: Number(backendResult.duration || backendResult.lrcDuration || 0),
              tempoVariant,
              introShiftSec,
              outroTrimSec,
            });
            if (!check.valid) {
              rawSyncedFallback = synced;
              plain = plain || extractPlainLyricsFromLrc(synced);
              synced = null;
              syncDisabledReason = check.reason;
            }
          }

          if (synced || plain) {
            const found = {
              found: true,
              syncedLyrics: synced,
              rawSyncedLyrics: rawSyncedFallback || bestRawSynced?.syncedLyrics || null,
              plainLyrics: plain,
              lrcDuration: Number(backendResult.duration || backendResult.lrcDuration || 0) || null,
              introShiftSec: synced ? introShiftSec : 0,
              mvIntroSkipSec: introShiftSec,
              videoLocked: false,
              candidates: synced
                ? [{
                    syncedLyrics: synced,
                    plainLyrics: plain,
                    lrcDuration: Number(backendResult.duration || 0) || null,
                    introShiftSec,
                    source: backendResult.source || 'Aurora',
                  }]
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

      // Priority 4: Unmapped MV intro (e.g. 5:07 MV vs 3:16 Studio LRC without SponsorBlock yet)
      // Return clean static lyrics + keep rawSyncedLyrics ready for 1-Tap Live Anchor (never scrolls blindly!)
      if (bestRawSynced || bestPlain || simpRes?.plainLyrics) {
        const found = {
          found: true,
          syncedLyrics: null,
          rawSyncedLyrics: bestRawSynced?.syncedLyrics || null,
          plainLyrics: bestRawSynced?.plainLyrics || bestPlain?.plainLyrics || simpRes?.plainLyrics,
          lrcDuration: bestRawSynced?.lrcDuration || bestPlain?.lrcDuration || null,
          introShiftSec: 0,
          mvIntroSkipSec: introShiftSec,
          videoLocked: false,
          candidates: bestRawSynced ? [bestRawSynced] : [],
          tempoVariant,
          syncDisabledReason: 'mv_intro_mismatch',
          source: bestRawSynced?.source || bestPlain?.source || simpRes?.source || 'LRCLIB',
        };
        this.writeMem(memKey, found);
        return found;
      }

      return { found: false };
    });
  }
}

export const musicProvider = new MusicProvider();

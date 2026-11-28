const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

class MusicProvider {
  constructor() {
    const saved = (localStorage.getItem('aurora_api_base') || '').trim();
    const validSaved = /^https?:\/\//i.test(saved) ? saved.replace(/\/+$/, '') : '';
    this.apiBase = validSaved || DEFAULT_API_BASE.replace(/\/+$/, '');
    this.region = localStorage.getItem('aurora_region') || 'VN';
    this.backendOnline = false;
    this.audiusHost = null;
  }

  setApiBase(url) {
    const clean = (url || DEFAULT_API_BASE).replace(/\/+$/, '');
    this.apiBase = clean;
    localStorage.setItem('aurora_api_base', clean);
  }

  setRegion(region) {
    this.region = region || 'VN';
    localStorage.setItem('aurora_region', this.region);
  }

  async checkBackend() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${this.apiBase}/api/health`, { signal: controller.signal });
      clearTimeout(timer);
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
      const res = await fetch('https://api.audius.co');
      const json = await res.json();
      if (json?.data?.length) {
        this.audiusHost = json.data[0];
        return this.audiusHost;
      }
    } catch {}
    return 'https://discoveryprovider.audius.co';
  }

  async fetchJson(path) {
    const res = await fetch(`${this.apiBase}${path}`);
    if (!res.ok) throw new Error(`API ${res.status}`);
    this.backendOnline = true;
    return res.json();
  }

  async getHome() {
    const [homeRes, vnRes] = await Promise.allSettled([
      this.fetchJson(`/api/home?country=${encodeURIComponent(this.region)}`),
      this.fetchJson('/api/vietnam/discovery'),
    ]);

    if (homeRes.status === 'fulfilled' || vnRes.status === 'fulfilled') {
      return {
        mode: 'ytmusic',
        home: homeRes.status === 'fulfilled' ? homeRes.value : { trending: [], popularArtists: [], sections: [] },
        vietnam: vnRes.status === 'fulfilled' ? vnRes.value : null,
      };
    }

    this.backendOnline = false;
    // Fallback to Audius Open API so UI still plays full-length tracks if backend is offline
    const host = await this.getAudiusHost();
    try {
      const res = await fetch(`${host}/v1/tracks/trending?app_name=AuroraMusic&limit=16`);
      const json = await res.json();
      const tracks = (json?.data || []).map((t) => ({
        id: `audius_${t.id}`,
        videoId: null,
        streamUrl: `${host}/v1/tracks/${t.id}/stream?app_name=AuroraMusic`,
        title: t.title,
        artist: t.user?.name || 'Unknown Artist',
        durationSeconds: t.duration || 0,
        thumbnail: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
        source: 'audius',
      }));
      return {
        mode: 'fallback',
        home: { trending: tracks, popularArtists: [], sections: [] },
        vietnam: null,
      };
    } catch {
      return { mode: 'offline', home: { trending: [], popularArtists: [], sections: [] }, vietnam: null };
    }
  }

  async search(query, filter = 'songs') {
    if (!query?.trim()) return [];
    try {
      const data = await this.fetchJson(
        `/api/search?q=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}&limit=20`
      );
      return data.items || [];
    } catch {
      this.backendOnline = false;
      const host = await this.getAudiusHost();
      const res = await fetch(
        `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=AuroraMusic&limit=20`
      );
      const json = await res.json();
      return (json?.data || []).map((t) => ({
        id: `audius_${t.id}`,
        videoId: null,
        streamUrl: `${host}/v1/tracks/${t.id}/stream?app_name=AuroraMusic`,
        title: t.title,
        artist: t.user?.name || 'Unknown Artist',
        durationSeconds: t.duration || 0,
        thumbnail: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
        source: 'audius',
      }));
    }
  }

  async getSuggestions(query) {
    if (!query?.trim()) return [];
    try {
      const data = await this.fetchJson(`/api/suggestions?q=${encodeURIComponent(query)}`);
      return data.suggestions || [];
    } catch {
      return [];
    }
  }

  async getUpNext(videoId) {
    if (!videoId) return [];
    try {
      const data = await this.fetchJson(`/api/watch/${encodeURIComponent(videoId)}`);
      return data.tracks || [];
    } catch {
      return [];
    }
  }

  async getArtist(id) {
    return this.fetchJson(`/api/artist/${encodeURIComponent(id)}`);
  }

  async getAlbum(id) {
    return this.fetchJson(`/api/album/${encodeURIComponent(id)}`);
  }

  async getPlaylist(id) {
    return this.fetchJson(`/api/playlist/${encodeURIComponent(id)}`);
  }

  cleanLyricsQuery(rawTitle, rawArtist) {
    const cleanTitle = (rawTitle || '')
      .replace(/[(\[{][^)\]}]*(official|mv|m\/v|video|audio|lyric|lyrics|visualizer|prod\.|feat\.|ft\.|remix|live|speed\s*up|slowed|tik\s*tok|vinahouse)[^)\]}]*[)\]}]/gi, '')
      .replace(/\s*(?:\||\/\/|•|–|—|-)\s*(official.*|mv.*|lyric.*|audio.*|remix.*)$/i, '')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanArtist = (rawArtist || '')
      .replace(/\s*(?:-\s*topic|official|vevo|music)$/i, '')
      .split(/\s*(?:,|&|\bx\b|feat\.?|ft\.?|\/)\s*/i)[0]
      .trim();
    return { cleanTitle: cleanTitle || rawTitle || '', cleanArtist };
  }

  async getLyrics(track) {
    if (!track) return { found: false };
    try {
      const params = new URLSearchParams({
        title: track.title || '',
        artist: track.artist || '',
      });
      if (track.videoId) params.set('video_id', track.videoId);
      if (track.durationSeconds) params.set('duration', String(track.durationSeconds));
      const backendResult = await this.fetchJson(`/api/lyrics?${params.toString()}`);
      if (backendResult?.found) return backendResult;
    } catch {
      // Fall through to direct LRCLIB fallback below
    }

    // Direct LRCLIB fallback with cleaned title/artist
    try {
      const { cleanTitle, cleanArtist } = this.cleanLyricsQuery(track.title, track.artist);
      const queries = cleanArtist ? [`${cleanTitle} ${cleanArtist}`, cleanTitle] : [cleanTitle];
      for (const q of queries) {
        if (!q.trim()) continue;
        const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) continue;
        const list = await res.json();
        if (list?.length) {
          const best = list.find((m) => m.syncedLyrics) || list.find((m) => m.plainLyrics);
          if (best) {
            return {
              found: true,
              syncedLyrics: best.syncedLyrics || null,
              plainLyrics: best.plainLyrics || null,
              source: 'LRCLIB',
            };
          }
        }
      }
    } catch {}
    return { found: false };
  }
}

export const musicProvider = new MusicProvider();

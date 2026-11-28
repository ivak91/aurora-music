import { create } from 'zustand';
import { dbService } from '../services/db';

export const useLibraryStore = create((set, get) => ({
  favorites: [],
  playlists: [],
  history: [],
  followedArtists: [],
  savedAlbums: [],
  searchHistory: [],
  loaded: false,

  hydrate: async () => {
    try {
      const [favorites, playlists, history, followedArtists, savedAlbums, searchHistory] =
        await Promise.all([
          dbService.getAll('favorites'),
          dbService.getAll('playlists'),
          dbService.getAll('history'),
          dbService.getAll('followedArtists'),
          dbService.getAll('savedAlbums'),
          dbService.getAll('searchHistory'),
        ]);
      set({
        favorites: favorites.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)),
        playlists: playlists.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
        history: history.sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0)),
        followedArtists,
        savedAlbums,
        searchHistory: searchHistory.sort((a, b) => (b.searchedAt || 0) - (a.searchedAt || 0)),
        loaded: true,
      });
    } catch {
      set({ loaded: true });
    }
  },

  toggleFavorite: async (track) => {
    if (!track?.id) return;
    const exists = get().favorites.some((f) => f.id === track.id);
    if (exists) {
      await dbService.delete('favorites', track.id);
      set({ favorites: get().favorites.filter((f) => f.id !== track.id) });
    } else {
      const item = { ...track, addedAt: Date.now() };
      await dbService.put('favorites', item);
      set({ favorites: [item, ...get().favorites] });
    }
  },

  isFavorite: (trackId) => get().favorites.some((f) => f.id === trackId),

  recordHistory: async (track) => {
    if (!track?.id) return;
    const item = { ...track, playedAt: Date.now() };
    await dbService.put('history', item);
    const updated = [item, ...get().history.filter((h) => h.id !== track.id)].slice(0, 60);
    set({ history: updated });
  },

  addSearchHistory: async (query) => {
    const clean = query.trim();
    if (!clean) return;
    const item = { id: clean.toLowerCase(), query: clean, searchedAt: Date.now() };
    await dbService.put('searchHistory', item);
    const updated = [item, ...get().searchHistory.filter((s) => s.id !== item.id)].slice(0, 15);
    set({ searchHistory: updated });
  },

  removeSearchHistory: async (id) => {
    await dbService.delete('searchHistory', id);
    set({ searchHistory: get().searchHistory.filter((s) => s.id !== id) });
  },

  savePlaylist: async (playlist) => {
    const item = {
      id: playlist.id || `pl_${Date.now()}`,
      title: playlist.title || 'Playlist mới',
      description: playlist.description || '',
      cover: playlist.cover || '',
      gradient: playlist.gradient || 'from-violet-600 to-blue-600',
      tracks: playlist.tracks || [],
      updatedAt: Date.now(),
    };
    await dbService.put('playlists', item);
    const existing = get().playlists.filter((p) => p.id !== item.id);
    set({ playlists: [item, ...existing] });
    return item;
  },

  deletePlaylist: async (id) => {
    await dbService.delete('playlists', id);
    set({ playlists: get().playlists.filter((p) => p.id !== id) });
  },

  addTrackToPlaylist: async (playlistId, track) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl || !track?.id) return;
    if (pl.tracks.some((t) => t.id === track.id)) return;
    await get().savePlaylist({ ...pl, tracks: [...pl.tracks, track] });
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    await get().savePlaylist({ ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) });
  },

  moveTrackInPlaylist: async (playlistId, index, direction) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const target = index + direction;
    if (target < 0 || target >= pl.tracks.length) return;
    const next = [...pl.tracks];
    [next[index], next[target]] = [next[target], next[index]];
    await get().savePlaylist({ ...pl, tracks: next });
  },

  toggleFollowArtist: async (artist) => {
    if (!artist?.id) return;
    const exists = get().followedArtists.some((a) => a.id === artist.id);
    if (exists) {
      await dbService.delete('followedArtists', artist.id);
      set({ followedArtists: get().followedArtists.filter((a) => a.id !== artist.id) });
    } else {
      await dbService.put('followedArtists', artist);
      set({ followedArtists: [artist, ...get().followedArtists] });
    }
  },

  toggleSaveAlbum: async (album) => {
    if (!album?.id) return;
    const exists = get().savedAlbums.some((a) => a.id === album.id);
    if (exists) {
      await dbService.delete('savedAlbums', album.id);
      set({ savedAlbums: get().savedAlbums.filter((a) => a.id !== album.id) });
    } else {
      await dbService.put('savedAlbums', album);
      set({ savedAlbums: [album, ...get().savedAlbums] });
    }
  },

  clearAllData: async () => {
    await Promise.all([
      dbService.clear('favorites'),
      dbService.clear('playlists'),
      dbService.clear('history'),
      dbService.clear('followedArtists'),
      dbService.clear('savedAlbums'),
      dbService.clear('searchHistory'),
    ]);
    set({
      favorites: [],
      playlists: [],
      history: [],
      followedArtists: [],
      savedAlbums: [],
      searchHistory: [],
    });
  },
}));

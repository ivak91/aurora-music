import { create } from 'zustand';
import { dbService } from '../services/db';
import { showToast } from './useToastStore';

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
      showToast('Đã bỏ khỏi Yêu thích');
    } else {
      const item = { ...track, addedAt: Date.now() };
      await dbService.put('favorites', item);
      set({ favorites: [item, ...get().favorites] });
      showToast('Đã thêm vào Yêu thích', 'success');
    }
  },

  isFavorite: (trackId) => get().favorites.some((f) => f.id === trackId),

  recordHistory: async (track) => {
    if (!track?.id) return;
    const item = { ...track, playedAt: Date.now() };
    try {
      await dbService.put('history', item);
    } catch {}
    const updated = [item, ...get().history.filter((h) => h.id !== track.id)].slice(0, 60);
    set({ history: updated });
  },

  addSearchHistory: async (query) => {
    const clean = query.trim();
    if (!clean) return;
    const item = { id: clean.toLowerCase(), query: clean, searchedAt: Date.now() };
    try {
      await dbService.put('searchHistory', item);
    } catch {}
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

  renamePlaylist: async (id, newTitle) => {
    const clean = (newTitle || '').trim();
    if (!clean) return;
    const pl = get().playlists.find((p) => p.id === id);
    if (!pl) return;
    await get().savePlaylist({ ...pl, title: clean });
    showToast(`Đã đổi tên thành "${clean}"`, 'success');
  },

  deletePlaylist: async (id) => {
    await dbService.delete('playlists', id);
    set({ playlists: get().playlists.filter((p) => p.id !== id) });
    showToast('Đã xóa Playlist');
  },

  addTrackToPlaylist: async (playlistId, track) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl || !track?.id) return;
    if (pl.tracks.some((t) => t.id === track.id)) {
      showToast(`Bài hát đã có trong "${pl.title}"`);
      return;
    }
    await get().savePlaylist({ ...pl, tracks: [...pl.tracks, track] });
    showToast(`Đã thêm vào "${pl.title}"`, 'success');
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
      showToast(`Đã bỏ theo dõi ${artist.name || 'nghệ sĩ'}`);
    } else {
      await dbService.put('followedArtists', artist);
      set({ followedArtists: [artist, ...get().followedArtists] });
      showToast(`Đang theo dõi ${artist.name || 'nghệ sĩ'}`, 'success');
    }
  },

  toggleSaveAlbum: async (album) => {
    if (!album?.id) return;
    const exists = get().savedAlbums.some((a) => a.id === album.id);
    if (exists) {
      await dbService.delete('savedAlbums', album.id);
      set({ savedAlbums: get().savedAlbums.filter((a) => a.id !== album.id) });
      showToast('Đã bỏ lưu Album');
    } else {
      await dbService.put('savedAlbums', album);
      set({ savedAlbums: [album, ...get().savedAlbums] });
      showToast('Đã lưu Album vào Thư viện', 'success');
    }
  },

  exportBackup: () => {
    const { favorites, playlists, history, followedArtists, savedAlbums } = get();
    return {
      app: 'Aurora Music',
      version: '4.3.0',
      exportedAt: new Date().toISOString(),
      favorites,
      playlists,
      history,
      followedArtists,
      savedAlbums,
    };
  },

  importBackup: async (backup) => {
    if (!backup || typeof backup !== 'object') {
      throw new Error('File sao lưu không hợp lệ.');
    }
    const stores = [
      ['favorites', Array.isArray(backup.favorites) ? backup.favorites : []],
      ['playlists', Array.isArray(backup.playlists) ? backup.playlists : []],
      ['history', Array.isArray(backup.history) ? backup.history : []],
      ['followedArtists', Array.isArray(backup.followedArtists) ? backup.followedArtists : []],
      ['savedAlbums', Array.isArray(backup.savedAlbums) ? backup.savedAlbums : []],
    ];

    let importedCount = 0;
    for (const [storeName, items] of stores) {
      for (const item of items) {
        if (item && item.id) {
          await dbService.put(storeName, item);
          importedCount += 1;
        }
      }
    }
    await get().hydrate();
    showToast(`Đã khôi phục ${importedCount} mục vào Thư viện`, 'success');
    return importedCount;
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
    showToast('Đã xóa toàn bộ dữ liệu thư viện cục bộ');
  },
}));

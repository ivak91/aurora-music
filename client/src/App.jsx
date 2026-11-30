import React, { useEffect, useState } from 'react';
import { Home, Search, Users, Library, Settings, Leaf } from 'lucide-react';
import AuroraLogo from './components/AuroraLogo';
import SleepTimerModal from './components/SleepTimerModal';
import { useLibraryStore } from './stores/useLibraryStore';
import { usePlayerStore } from './stores/usePlayerStore';
import { musicProvider } from './providers/musicProvider';
import { getHighResThumbnail } from './utils/format';
import PlayerEngine from './components/PlayerEngine';
import MiniPlayer from './components/MiniPlayer';
import FullScreenPlayer from './components/FullScreenPlayer';
import AfkMinimalPlayer from './components/AfkMinimalPlayer';
import PlaylistModal from './components/PlaylistModal';
import ToastHost from './components/ToastHost';
import ErrorBoundary from './components/ErrorBoundary';
import { useProgressStore } from './stores/useProgressStore';
import HomePage from './pages/HomePage';
import SearchPage from './pages/SearchPage';
import ArtistsPage from './pages/ArtistsPage';
import LibraryPage from './pages/LibraryPage';
import DetailView from './pages/DetailView';
import SettingsPage from './pages/SettingsPage';

const NAV_ITEMS = [
  { id: 'home', label: 'Trang chủ', icon: Home },
  { id: 'artists', label: 'Nghệ sĩ', icon: Users },
  { id: 'search', label: 'Tìm kiếm', icon: Search },
  { id: 'library', label: 'Thư viện', icon: Library },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [detail, setDetail] = useState(null);
  const [playlistModal, setPlaylistModal] = useState({ open: false, track: null });
  const [perfMode, setPerfMode] = useState(
    () => localStorage.getItem('aurora_perf_mode') || 'balanced'
  );
  const hydrate = useLibraryStore((s) => s.hydrate);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const afkMode = usePlayerStore((s) => s.afkMode);
  const setAfkMode = usePlayerStore((s) => s.setAfkMode);
  const toggleAfkMode = usePlayerStore((s) => s.toggleAfkMode);
  const setFullScreen = usePlayerStore((s) => s.setFullScreen);

  useEffect(() => {
    hydrate();
    // Đánh thức Backend Render Free nhẹ nhàng ở nền để khi bấm Làm mới không bị treo chờ khởi động lạnh
    musicProvider.wakeUpBackend();
    const wakeTimer = setInterval(() => {
      if (!document.hidden) musicProvider.wakeUpBackend();
    }, 9 * 60 * 1000);
    return () => clearInterval(wakeTimer);
  }, [hydrate]);

  // Tự động gắn logo Option 07 lên tab trình duyệt (thay biểu tượng quả địa cầu mặc định)
  useEffect(() => {
    const upsertLink = (rel, href, type) => {
      let el = document.querySelector(`link[rel="${rel}"]`);
      if (!el) {
        el = document.createElement('link');
        el.rel = rel;
        document.head.appendChild(el);
      }
      if (type) el.type = type;
      el.href = href;
    };
    upsertLink('icon', '/favicon-64.png?v=5', 'image/png');
    upsertLink('shortcut icon', '/favicon.ico?v=5', 'image/x-icon');
    upsertLink('apple-touch-icon', '/favicon-192.png?v=5');
  }, []);

  // Apply GPU performance mode immediately to <html data-perf="...">
  useEffect(() => {
    document.documentElement.dataset.perf = perfMode;
  }, [perfMode]);

  useEffect(() => {
    const onPerfChange = (e) => {
      const next = e.detail || localStorage.getItem('aurora_perf_mode') || 'balanced';
      setPerfMode(next);
    };
    window.addEventListener('aurora-perf-change', onPerfChange);
    return () => window.removeEventListener('aurora-perf-change', onPerfChange);
  }, []);

  // Handle shared track links: https://.../?v=VIDEO_ID
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedVid = params.get('v');
    if (sharedVid && /^[a-zA-Z0-9_-]{11}$/.test(sharedVid)) {
      musicProvider.getTrackByVideoId(sharedVid).then((track) => {
        if (track) {
          usePlayerStore.getState().playTrack(track, [track], true);
          window.history.replaceState({}, '', window.location.pathname);
        }
      });
    }
  }, []);

  // Desktop Keyboard Shortcuts (Space, Arrows, M, L, F, Alt + M)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        toggleAfkMode();
        return;
      }
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      const store = usePlayerStore.getState();
      if (!store.currentTrack) return;

      if (e.code === 'Space') {
        e.preventDefault();
        store.togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        store.seekTo((useProgressStore.getState().currentTime || 0) + 5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        store.seekTo((useProgressStore.getState().currentTime || 0) - 5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        store.setVolume((store.volume || 0) + 5);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        store.setVolume((store.volume || 0) - 5);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        store.toggleMute();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        if (!store.afkMode) store.setFullScreen(true, 'lyrics');
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (!store.afkMode) store.setFullScreen(!store.isFullScreen, 'cover');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleAfkMode]);

  // Connect Electron Windows System Tray & Global Media Keys
  useEffect(() => {
    if (!window.auroraDesktop?.onMediaCommand) return;
    return window.auroraDesktop.onMediaCommand((cmd) => {
      const store = usePlayerStore.getState();
      if (cmd === 'play-pause') store.togglePlay();
      if (cmd === 'next') store.nextTrack(false);
      if (cmd === 'prev') store.prevTrack();
    });
  }, []);

  const openDetail = (type, id, meta) => setDetail({ type, id, meta });
  const switchTab = (tab) => {
    setDetail(null);
    setActiveTab(tab);
  };

  // Allow clicking artist name from FullScreenPlayer to jump straight to that artist's profile
  const openArtistFromTrack = async (track) => {
    if (!track) return;
    setFullScreen(false);
    if (track.artistId) {
      openDetail('artist', track.artistId, { name: track.artist, thumbnail: track.thumbnail });
      return;
    }
    if (track.artist) {
      const found = await musicProvider.findArtistByName(track.artist);
      if (found?.id) {
        openDetail('artist', found.id, found);
        return;
      }
    }
    switchTab('artists');
  };

  const ambientThumb =
    perfMode !== 'smooth' && perfMode !== 'lite'
      ? getHighResThumbnail(currentTrack?.thumbnail, currentTrack?.videoId)
      : '';

  return (
    <ErrorBoundary>
      {/* Audio Engine stays mounted forever so switching AFK Mode NEVER interrupts music */}
      <PlayerEngine />
      <ToastHost />
      <SleepTimerModal />

      {afkMode ? (
        <AfkMinimalPlayer />
      ) : (
        <div className="min-h-[100dvh] aurora-canvas text-[#F4F5F8] flex selection:bg-violet-500/30 selection:text-white">
          {/* Lightweight ambient backdrop (heavy animated orbs only run in Ultra mode) */}
          <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
            {perfMode === 'ultra' && (
              <>
                <div className="aurora-orb absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full bg-violet-700/12 blur-[120px]" />
                <div
                  className="aurora-orb absolute top-1/3 -right-32 w-[380px] h-[380px] rounded-full bg-blue-600/10 blur-[120px]"
                  style={{ animationDelay: '-6s' }}
                />
              </>
            )}
            {ambientThumb && (
              <div
                className="absolute inset-0 opacity-[0.075] blur-[34px] saturate-[1.35] scale-105 transform-gpu transition-opacity duration-500"
                style={{
                  backgroundImage: `url(${ambientThumb})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  contain: 'strict',
                }}
              />
            )}
          </div>

          {/* Desktop Floating Liquid Glass Sidebar */}
          <aside className="hidden lg:flex flex-col w-60 fixed top-3 bottom-3 left-3 rounded-3xl liquid-bar p-4 z-30">
            <div className="px-2 pt-3 pb-5 flex justify-center border-b border-white/[0.06] mb-3">
              <AuroraLogo centered />
            </div>

            <nav className="space-y-1.5 flex-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = !detail && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => switchTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-all duration-200 ${
                      active
                        ? 'liquid-pill-active'
                        : 'text-[#969AB0] hover:text-white hover:bg-white/[0.05] border border-transparent'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] ${active ? 'text-[#C4B5FD]' : ''}`} />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* 1-Click AFK Minimal Mode Launcher */}
            <div className="pt-3 pb-3">
              <button
                onClick={() => setAfkMode(true)}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-2xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-400/25 text-emerald-300 text-xs font-semibold transition-colors"
                title="Thu gọn toàn bộ web về màn hình đen siêu nhẹ chỉ nghe nhạc (Alt + M)"
              >
                <Leaf className="w-4 h-4" />
                <span>Chế độ Treo máy</span>
              </button>
            </div>

            <div className="pt-3 border-t border-white/[0.06] px-2">
              <div className="text-[11px] text-[#6E7285] flex items-center justify-between">
                <span>Aurora v4.11.8</span>
                <span className="inline-flex items-center gap-1.5 text-emerald-400/90">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  24/7
                </span>
              </div>
            </div>
          </aside>

          {/* Main Content */}
          <main className="relative z-10 flex-1 lg:pl-[268px] pb-40 lg:pb-32 px-3 sm:px-8 pt-3 sm:pt-6 safe-top max-w-7xl mx-auto w-full">
            {/* Minimalist Mobile Brand Bar (iOS & Android) */}
            <div className="lg:hidden grid grid-cols-[1fr_auto_1fr] items-center pb-3 mb-2">
              <div />
              <AuroraLogo centered compact />
              <div className="flex justify-end">
                <button
                  onClick={() => setAfkMode(true)}
                  className="w-9 h-9 rounded-full bg-emerald-500/12 border border-emerald-400/25 text-emerald-300 inline-flex items-center justify-center active:scale-95 transition-transform"
                  title="Chế độ Treo máy"
                  aria-label="Chế độ Treo máy"
                >
                  <Leaf className="w-4 h-4" />
                </button>
              </div>
            </div>
            {detail ? (
              <DetailView
                detail={detail}
                onBack={() => setDetail(null)}
                onOpenDetail={openDetail}
                onAddToPlaylist={(track) => setPlaylistModal({ open: true, track })}
              />
            ) : activeTab === 'home' ? (
              <HomePage
                onOpenDetail={openDetail}
                onAddToPlaylist={(track) => setPlaylistModal({ open: true, track })}
              />
            ) : activeTab === 'artists' ? (
              <ArtistsPage onOpenDetail={openDetail} />
            ) : activeTab === 'search' ? (
              <SearchPage
                onOpenDetail={openDetail}
                onAddToPlaylist={(track) => setPlaylistModal({ open: true, track })}
              />
            ) : activeTab === 'library' ? (
              <LibraryPage
                onOpenDetail={openDetail}
                onCreatePlaylist={() => setPlaylistModal({ open: true, track: null })}
                onAddToPlaylist={(track) => setPlaylistModal({ open: true, track })}
              />
            ) : (
              <SettingsPage />
            )}
          </main>

          {/* Minimalist Native-Style Mobile Bottom Bar (iOS & Android) */}
          <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#090A12]/92 backdrop-blur-md border-t border-white/[0.08] safe-bottom">
            <div className="h-[56px] flex items-center justify-around px-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = !detail && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => switchTab(item.id)}
                    className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
                      active ? 'text-[#C4B5FD]' : 'text-[#7E8296] active:text-white'
                    }`}
                  >
                    <Icon className={`w-[19px] h-[19px] ${active ? 'stroke-[2.4]' : ''}`} />
                    <span className="text-[10px] font-medium leading-none">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <MiniPlayer />
          <FullScreenPlayer onOpenArtist={openArtistFromTrack} />

          {playlistModal.open && (
            <PlaylistModal
              trackToAdd={playlistModal.track}
              onClose={() => setPlaylistModal({ open: false, track: null })}
            />
          )}
        </div>
      )}
    </ErrorBoundary>
  );
}

import React, { useEffect, useState } from 'react';
import { Home, Search, Library, Settings, Disc3 } from 'lucide-react';
import { useLibraryStore } from './stores/useLibraryStore';
import { usePlayerStore } from './stores/usePlayerStore';
import PlayerEngine from './components/PlayerEngine';
import MiniPlayer from './components/MiniPlayer';
import FullScreenPlayer from './components/FullScreenPlayer';
import PlaylistModal from './components/PlaylistModal';
import HomePage from './pages/HomePage';
import SearchPage from './pages/SearchPage';
import LibraryPage from './pages/LibraryPage';
import DetailView from './pages/DetailView';
import SettingsPage from './pages/SettingsPage';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [detail, setDetail] = useState(null);
  const [playlistModal, setPlaylistModal] = useState({ open: false, track: null });
  const hydrate = useLibraryStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Connect Electron Windows System Tray & Global Media Keys
  useEffect(() => {
    if (!window.auroraDesktop?.onMediaCommand) return;
    return window.auroraDesktop.onMediaCommand((cmd) => {
      const store = usePlayerStore.getState();
      if (cmd === 'play-pause') store.togglePlay();
      if (cmd === 'next') store.nextTrack();
      if (cmd === 'prev') store.prevTrack();
    });
  }, []);

  const openDetail = (type, id, meta) => setDetail({ type, id, meta });
  const switchTab = (tab) => {
    setDetail(null);
    setActiveTab(tab);
  };

  return (
    <div className="min-h-screen aurora-gradient text-white flex">
      <PlayerEngine />

      {/* Desktop Sidebar — Liquid Glass */}
      <aside className="hidden lg:flex flex-col w-60 fixed inset-y-0 left-0 z-30 glass-panel-heavy rounded-r-2xl">
        <div className="p-5">
          <div className="flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-xl btn-glow flex items-center justify-center">
              <Disc3 className="w-5 h-5 text-white" />
            </div>
            <span className="font-extrabold text-lg tracking-tight">Aurora Music</span>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = !detail && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => switchTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                    active
                      ? 'bg-[#A78BFA]/20 text-[#A78BFA] shadow-[0_0_16px_rgba(167,139,250,0.15)]'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 lg:pl-60 pb-40 lg:pb-28 px-4 sm:px-8 pt-6 max-w-7xl mx-auto w-full">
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

      {/* Mobile Bottom Navigation — Liquid Glass */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 h-16 z-40 glass-panel-heavy flex items-center justify-around px-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = !detail && activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center gap-1 px-3 py-1 transition-colors ${
                active ? 'text-[#A78BFA]' : 'text-[#A1A1AA]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <MiniPlayer />
      <FullScreenPlayer />

      {playlistModal.open && (
        <PlaylistModal
          trackToAdd={playlistModal.track}
          onClose={() => setPlaylistModal({ open: false, track: null })}
        />
      )}
    </div>
  );
}

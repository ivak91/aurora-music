import React, { useState } from 'react';
import { X, Plus } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';

const GRADIENTS = [
  'from-violet-600 to-blue-600',
  'from-fuchsia-600 to-purple-600',
  'from-cyan-500 to-blue-700',
  'from-emerald-500 to-teal-700',
  'from-rose-500 to-orange-600',
];

export default function PlaylistModal({ trackToAdd, onClose }) {
  const playlists = useLibraryStore((s) => s.playlists);
  const savePlaylist = useLibraryStore((s) => s.savePlaylist);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);

  const [title, setTitle] = useState('');
  const [gradient, setGradient] = useState(GRADIENTS[0]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const created = await savePlaylist({
      title: title.trim(),
      gradient,
      tracks: trackToAdd ? [trackToAdd] : [],
    });
    setTitle('');
    if (created && onClose) onClose();
  };

  return (
    <div className="fixed inset-0 h-[100dvh] z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
      <div className="w-full max-w-md rounded-3xl liquid-bar p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">
            {trackToAdd ? 'Thêm vào Playlist' : 'Tạo Playlist mới'}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.08]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {trackToAdd && playlists.length > 0 && (
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                onClick={async () => {
                  await addTrackToPlaylist(pl.id, trackToAdd);
                  onClose();
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl liquid-glass hover:border-violet-400/35 text-left transition-all"
              >
                <span className="font-medium text-sm text-white truncate">{pl.title}</span>
                <span className="text-xs text-[#8E93A8]">{pl.tracks.length} bài</span>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="space-y-3.5 pt-3 border-t border-white/[0.08]">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tên playlist mới..."
            className="w-full px-4 py-2.5 rounded-2xl liquid-input text-sm"
          />
          <div className="flex items-center gap-2.5">
            {GRADIENTS.map((g) => (
              <button
                type="button"
                key={g}
                onClick={() => setGradient(g)}
                className={`w-7 h-7 rounded-full bg-gradient-to-br ${g} transition-transform ${
                  gradient === g ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-2xl liquid-btn-primary font-semibold text-sm flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {trackToAdd ? 'Tạo & Thêm bài hát' : 'Tạo Playlist'}
          </button>
        </form>
      </div>
    </div>
  );
}

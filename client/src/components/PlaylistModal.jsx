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
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl glass-panel-heavy p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">
            {trackToAdd ? 'Thêm vào Playlist' : 'Tạo Playlist mới'}
          </h3>
          <button onClick={onClose} className="p-1 text-[#A1A1AA] hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {trackToAdd && playlists.length > 0 && (
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                onClick={async () => {
                  await addTrackToPlaylist(pl.id, trackToAdd);
                  onClose();
                }}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-left transition-colors"
              >
                <span className="font-medium text-sm truncate">{pl.title}</span>
                <span className="text-xs text-[#A1A1AA]">{pl.tracks.length} bài</span>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="space-y-3 pt-2 border-t border-white/10">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tên playlist mới..."
            className="w-full px-3.5 py-2.5 rounded-xl glass-input text-sm"
          />
          <div className="flex items-center gap-2">
            {GRADIENTS.map((g) => (
              <button
                type="button"
                key={g}
                onClick={() => setGradient(g)}
                className={`w-7 h-7 rounded-full bg-gradient-to-br ${g} transition-all ${
                  gradient === g ? 'ring-2 ring-white scale-110' : 'hover:scale-105'
                }`}
              />
            ))}
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl btn-glow text-white font-semibold text-sm flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {trackToAdd ? 'Tạo & Thêm bài hát' : 'Tạo Playlist'}
          </button>
        </form>
      </div>
    </div>
  );
}

import { Check, Music2, Plus, X } from 'lucide-react';
import React, { useState } from 'react';
import { Playlist, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, track: Track) => void;
  onCreatePlaylist: (name: string, description: string, initialTrack?: Track) => void;
}

export function PlaylistModal({
  track,
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onCreatePlaylist,
}: PlaylistModalProps) {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [showCreate, setShowCreate] = useState(playlists.length === 0);

  if (!track) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, newDesc.trim(), track);
    setNewName('');
    setNewDesc('');
    setShowCreate(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
    >
      <div
        className="w-full sm:max-w-md glass-surface-strong rounded-t-[32px] sm:rounded-[30px] p-6 shadow-2xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-white/20 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="playlist-modal-title" className="text-lg font-bold text-white">
              Add to Playlist
            </h2>
            <p className="text-xs text-white/60 truncate max-w-[260px] mt-0.5">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white/80 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2 overflow-y-auto pr-1 flex-1">
          {playlists.map((pl) => {
            const exists = pl.tracks.some((t) => t.id === track.id);
            const cover = pl.coverImage || pl.tracks[0]?.thumbnail;
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => onToggleTrackInPlaylist(pl.id, track)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-2xl transition-colors text-left ${
                  exists
                    ? 'bg-white/[0.14] border border-[#ff2a9d]/45'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07]'
                }`}
              >
                <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0">
                  {cover ? (
                    <ArtworkImage src={cover} alt={pl.name} className="w-full h-full" iconSize={18} />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#ff2a9d]/30 to-[#2ecbff]/30 flex items-center justify-center">
                      <Music2 size={18} className="text-white/80" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                  <p className="text-xs text-white/55 tabular-nums">
                    {pl.tracks.length} {pl.tracks.length === 1 ? 'Song' : 'Songs'}
                  </p>
                </div>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    exists ? 'bg-pulse-gradient text-white' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {exists ? <Check size={16} /> : <Plus size={16} />}
                </div>
              </button>
            );
          })}
        </div>

        <div className="pt-4 mt-4 border-t border-white/10">
          {!showCreate ? (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="w-full h-12 rounded-full bg-pulse-gradient text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-pulse-glow active:scale-[0.99] transition-transform"
            >
              <Plus size={18} />
              New Playlist
            </button>
          ) : (
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Playlist name (e.g. Late Night Drive)"
                maxLength={50}
                autoFocus
                className="w-full h-11 px-4 rounded-2xl bg-white/[0.08] border border-white/15 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#2ecbff]"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Short description (optional)"
                maxLength={90}
                className="w-full h-11 px-4 rounded-2xl bg-white/[0.08] border border-white/15 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#2ecbff]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="flex-1 h-11 rounded-full glass-button text-sm font-medium text-white/80 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="flex-1 h-11 rounded-full bg-pulse-gradient text-white text-sm font-semibold disabled:opacity-45 shadow-pulse-glow"
                >
                  Create &amp; Add
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

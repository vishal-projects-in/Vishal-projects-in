import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  FolderArchive,
  HardDrive,
  ImagePlus,
  Loader2,
  Music2,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_PUBLIC_DEPLOY_URL,
  downloadAndroidProjectZip,
  fetchApkBuildStatus,
  generateAndDownloadAndroidApk,
} from '../lib/androidApkExport';
import { exportAppBackupJson } from '../lib/libraryStorage';
import {
  exportOfflineTrackToDevice,
  formatBytes,
  getOfflineStorageStats,
  OfflineStorageStats,
} from '../lib/offlineDb';
import { AudioQuality, OfflineTrackMeta, Playlist, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface LibraryViewProps {
  profileName: string;
  onUpdateProfileName: (name: string) => void;
  playlists: Playlist[];
  selectedPlaylistId: string | null;
  onSelectPlaylist: (id: string | null) => void;
  onCreatePlaylist: (name: string, description: string) => void;
  onDeletePlaylist: (id: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  offlineTracks: OfflineTrackMeta[];
  deletedOfflineTracks?: OfflineTrackMeta[];
  offlineMode: boolean;
  isOnline?: boolean;
  onToggleOfflineMode: () => void;
  audioQuality: AudioQuality;
  onChangeQuality: (q: AudioQuality) => void;
  onOpenStudioSettings: () => void;
  onDeleteOfflineTrack: (trackId: string) => void;
  onRestoreOfflineTrack?: (trackId: string) => void;
  onPermanentlyDeleteOfflineTrack?: (trackId: string) => void;
  onUpdateLocalTrackCover?: (trackId: string, file: File) => void;
  onImportLocalFiles: (files: FileList) => void;
  onAddDirectAudioUrl?: (url: string, title?: string) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  downloadingIds: Set<string>;
  onPlayTrack: (track: Track, list: Track[], contextLabel?: string) => void;
  onToggleLike: (track: Track) => void;
  onDownloadOffline: (track: Track) => void;
  onOpenPlaylistModal: (track: Track) => void;
  onOpenSpotifySync?: () => void;
  initialSection?: 'playlists' | 'offline' | 'settings';
}

export function LibraryView({
  profileName,
  onUpdateProfileName,
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onRemoveTrackFromPlaylist,
  offlineTracks,
  deletedOfflineTracks = [],
  offlineMode,
  isOnline = true,
  onToggleOfflineMode,
  audioQuality,
  onChangeQuality,
  onOpenStudioSettings,
  onDeleteOfflineTrack,
  onRestoreOfflineTrack,
  onPermanentlyDeleteOfflineTrack,
  onUpdateLocalTrackCover,
  onImportLocalFiles,
  onAddDirectAudioUrl,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  downloadingIds,
  onPlayTrack,
  onToggleLike,
  onDownloadOffline,
  onOpenPlaylistModal,
  onOpenSpotifySync,
  initialSection,
}: LibraryViewProps) {
  const [section, setSection] = useState<'playlists' | 'offline' | 'settings'>(
    initialSection || 'playlists'
  );
  const [creating, setCreating] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [editingProfile, setEditingProfile] = useState(profileName);
  const [profileSaved, setProfileSaved] = useState(false);
  const [storageStats, setStorageStats] = useState<OfflineStorageStats | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    track: Track;
    mode: 'soft' | 'permanent';
  } | null>(null);
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState<Playlist | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [coverTargetTrackId, setCoverTargetTrackId] = useState<string | null>(null);
  const [addingDirectUrl, setAddingDirectUrl] = useState(false);
  const [directUrlInput, setDirectUrlInput] = useState('');
  const [directTitleInput, setDirectTitleInput] = useState('');
  const [apkBuilding, setApkBuilding] = useState(false);
  const [apkReadyOnServer, setApkReadyOnServer] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (section !== 'settings') return;
    void fetchApkBuildStatus().then((st) => {
      if (st?.apkReady) setApkReadyOnServer(true);
    });
  }, [section]);

  const handleLibraryDownloadApk = async () => {
    setApkBuilding(true);
    setExportNote('Packaging Android APK...');
    const targetUrl =
      typeof window !== 'undefined' &&
      window.location.origin.startsWith('https://') &&
      !window.location.origin.includes('ais-dev-')
        ? window.location.origin
        : DEFAULT_PUBLIC_DEPLOY_URL;
    const res = await generateAndDownloadAndroidApk(targetUrl);
    setApkBuilding(false);
    if (res.ok) {
      setApkReadyOnServer(true);
      setExportNote(`Downloaded ${res.filename} (${(res.sizeBytes / (1024 * 1024)).toFixed(2)} MB)!`);
    } else {
      setExportNote(res.message);
    }
  };

  const handleLibraryExportJson = () => {
    const json = exportAppBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vishal-wave-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportNote('Library backup exported (.json).');
  };

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (section !== 'offline') return;
    let active = true;
    void getOfflineStorageStats().then((stats) => {
      if (active) setStorageStats(stats);
    });
    return () => {
      active = false;
    };
  }, [section, offlineTracks.length, deletedOfflineTracks.length]);

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;
  const totalOfflineBytes = offlineTracks.reduce((acc, item) => acc + item.sizeBytes, 0);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    onCreatePlaylist(nameInput.trim(), descInput.trim());
    setNameInput('');
    setDescInput('');
    setCreating(false);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfileName(editingProfile);
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 1800);
  };

  if (selectedPlaylist) {
    const cover = selectedPlaylist.coverImage || selectedPlaylist.tracks[0]?.thumbnail;
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onSelectPlaylist(null)}
          className="inline-flex items-center gap-2 text-sm text-white/75 hover:text-white transition-colors"
        >
          <ArrowLeft size={16} />
          Back to Library
        </button>

        <div className="glass-surface rounded-[28px] p-5 sm:p-6 flex flex-col sm:flex-row items-center sm:items-end gap-5">
          <div className="w-36 h-36 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/15 shadow-xl">
            <ArtworkImage src={cover} alt={selectedPlaylist.name} className="w-full h-full" iconSize={36} />
          </div>
          <div className="flex-1 min-w-0 text-center sm:text-left">
            <p className="text-xs text-white/55">Playlist</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 truncate">
              {selectedPlaylist.name}
            </h2>
            {selectedPlaylist.description && (
              <p className="text-sm text-white/65 mt-1.5">{selectedPlaylist.description}</p>
            )}
            <p className="text-xs text-white/50 mt-2 tabular-nums">
              {selectedPlaylist.tracks.length} {selectedPlaylist.tracks.length === 1 ? 'Song' : 'Songs'}
            </p>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mt-4">
              <button
                type="button"
                disabled={selectedPlaylist.tracks.length === 0}
                onClick={() =>
                  onPlayTrack(selectedPlaylist.tracks[0], selectedPlaylist.tracks, selectedPlaylist.name)
                }
                className="h-11 px-6 rounded-full bg-pulse-gradient text-white text-sm font-semibold inline-flex items-center gap-2 shadow-pulse-glow disabled:opacity-40 active:scale-95 transition-transform"
              >
                <Play size={16} className="fill-white" />
                Play All
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeletePlaylist(selectedPlaylist)}
                className="h-11 px-4 rounded-full glass-button text-xs font-medium text-white/75 hover:text-[#ff6b7a] inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 size={15} />
                Delete Playlist
              </button>
            </div>
          </div>
        </div>

        {confirmDeletePlaylist && (
          <div className="glass-surface-strong rounded-2xl p-4 border border-rose-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-white/90">
              Delete playlist <strong className="text-white">&ldquo;{confirmDeletePlaylist.name}&rdquo;</strong>? Your local audio files will not be deleted.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDeletePlaylist(null)}
                className="h-9 px-3.5 rounded-full glass-button text-xs text-white/80"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePlaylist(confirmDeletePlaylist.id);
                  setConfirmDeletePlaylist(null);
                  onSelectPlaylist(null);
                }}
                className="h-9 px-4 rounded-full bg-rose-500 text-white text-xs font-semibold hover:bg-rose-400"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        )}

        {selectedPlaylist.tracks.length === 0 ? (
          <div className="glass-surface rounded-[26px] p-10 text-center">
            <Music2 size={32} className="mx-auto text-white/40 mb-3" />
            <p className="text-base font-semibold text-white">This playlist is empty</p>
            <p className="text-sm text-white/60 mt-1">
              Tap the add-to-playlist icon on any song from Home, Search, or Local Vault to build this mix.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {selectedPlaylist.tracks.map((track, idx) => (
              <TrackRow
                key={`${selectedPlaylist.id}_${track.id}_${idx}`}
                track={track}
                isCurrent={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.has(track.id)}
                isOfflineSaved={offlineIds.has(track.id)}
                isDownloading={downloadingIds.has(track.id)}
                onPlay={() => onPlayTrack(track, selectedPlaylist.tracks, selectedPlaylist.name)}
                onToggleLike={() => onToggleLike(track)}
                onDownloadOffline={() => onDownloadOffline(track)}
                onAddToPlaylist={() => onOpenPlaylistModal(track)}
                extraAction={
                  <button
                    type="button"
                    onClick={() => onRemoveTrackFromPlaylist(selectedPlaylist.id, track.id)}
                    title="Remove from playlist"
                    aria-label={`Remove ${track.title} from ${selectedPlaylist.name}`}
                    className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-white/50 hover:text-[#ff6b7a] hover:bg-white/10 transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                }
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'playlists' as const, label: `Playlists (${playlists.length})` },
            { id: 'offline' as const, label: `Local Vault (${offlineTracks.length})` },
            { id: 'settings' as const, label: 'Profile, Export & APK' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`h-10 px-4 rounded-full text-sm font-medium whitespace-nowrap shrink-0 transition-all ${
                section === tab.id
                  ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                  : 'glass-button text-white/75 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {section === 'playlists' && (
          <div className="flex items-center gap-2">
            {onOpenSpotifySync && (
              <button
                type="button"
                onClick={onOpenSpotifySync}
                className={`h-10 px-4 rounded-full text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  isOnline
                    ? 'bg-[#1DB954] text-black hover:brightness-110'
                    : 'glass-button text-white/60'
                }`}
                title={isOnline ? 'Sync Spotify Playlists' : 'Spotify Sync requires internet'}
              >
                <Music2 size={15} />
                {isOnline ? 'Spotify Sync' : 'Spotify (Offline)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="h-10 px-4 rounded-full glass-button text-sm font-medium text-white hover:bg-white/15 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              New Playlist
            </button>
          </div>
        )}
      </div>

      {section === 'playlists' && (
        <div className="space-y-4">
          {creating && (
            <form onSubmit={handleCreateSubmit} className="glass-surface rounded-[26px] p-5 space-y-3">
              <h3 className="text-base font-semibold text-white">Create New Playlist</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Playlist title (e.g. Kannada Rain Drive)"
                  maxLength={50}
                  autoFocus
                  className="h-11 px-4 rounded-2xl bg-white/[0.07] border border-white/12 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-white/45"
                />
                <input
                  type="text"
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder="Description (optional)"
                  maxLength={90}
                  className="h-11 px-4 rounded-2xl bg-white/[0.07] border border-white/12 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-white/45"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="h-10 px-4 rounded-full glass-button text-xs font-medium text-white/80"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!nameInput.trim()}
                  className="h-10 px-5 rounded-full bg-pulse-gradient text-xs font-semibold text-white disabled:opacity-45 shadow-pulse-glow"
                >
                  Create Playlist
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {playlists.map((pl) => {
              const cover = pl.coverImage || pl.tracks[0]?.thumbnail;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onSelectPlaylist(pl.id)}
                  className="group glass-surface hover:bg-white/[0.10] rounded-[26px] p-4 flex items-center gap-4 text-left transition-all"
                >
                  <div className="w-16 h-16 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/12">
                    <ArtworkImage src={cover} alt={pl.name} className="w-full h-full" iconSize={24} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-base font-semibold text-white truncate">{pl.name}</p>
                    <p className="text-xs text-white/60 truncate mt-0.5">
                      {pl.description || 'Custom playlist'}
                    </p>
                    <p className="text-xs text-white/45 mt-1.5 tabular-nums">
                      {pl.tracks.length} {pl.tracks.length === 1 ? 'Song' : 'Songs'}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-full bg-white/[0.08] group-hover:bg-pulse-gradient flex items-center justify-center text-white transition-all shrink-0">
                    <Play size={16} className="fill-white ml-0.5" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {section === 'offline' && (
        <div className="space-y-5">
          <div className="glass-surface rounded-[28px] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-semibold">
                  <HardDrive size={18} style={{ color: 'var(--vw-tertiary)' }} />
                  <span>Offline Local Audio Vault</span>
                </div>
                <p className="text-xs text-white/65 tabular-nums">
                  {offlineTracks.length} {offlineTracks.length === 1 ? 'local track' : 'local tracks'} stored on device · {formatBytes(totalOfflineBytes)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onToggleOfflineMode}
                  className={`h-10 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-all ${
                    offlineMode
                      ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                      : 'glass-button text-white/80 hover:text-white'
                  }`}
                >
                  {offlineMode ? <WifiOff size={15} /> : <Wifi size={15} />}
                  {offlineMode ? 'Offline Mode On' : 'Offline Mode Off'}
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onImportLocalFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const img = e.target.files?.[0];
                    if (img && coverTargetTrackId && onUpdateLocalTrackCover) {
                      onUpdateLocalTrackCover(coverTargetTrackId, img);
                    }
                    setCoverTargetTrackId(null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white shadow-pulse-glow hover:brightness-110 inline-flex items-center gap-2"
                >
                  <Upload size={15} />
                  Import Local Audio
                </button>
                {onAddDirectAudioUrl && (
                  <button
                    type="button"
                    onClick={() => setAddingDirectUrl((v) => !v)}
                    className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white/85 hover:text-white inline-flex items-center gap-2"
                  >
                    <Plus size={15} />
                    Direct Audio URL
                  </button>
                )}
              </div>
            </div>

            {addingDirectUrl && onAddDirectAudioUrl && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleanUrl = directUrlInput.trim();
                  if (!/^https?:\/\//i.test(cleanUrl)) return;
                  onAddDirectAudioUrl(cleanUrl, directTitleInput.trim() || undefined);
                  setDirectUrlInput('');
                  setDirectTitleInput('');
                  setAddingDirectUrl(false);
                }}
                className="rounded-2xl bg-white/[0.05] border border-white/12 p-3.5 space-y-2.5"
              >
                <p className="text-xs font-semibold text-white">
                  Stream &amp; Download Direct Audio URL (MP3 / M4A / WAV with CORS)
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="url"
                    required
                    value={directUrlInput}
                    onChange={(e) => setDirectUrlInput(e.target.value)}
                    placeholder="https://example.com/audio.mp3"
                    className="h-10 px-3.5 rounded-xl bg-white/[0.07] border border-white/12 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/45"
                  />
                  <input
                    type="text"
                    value={directTitleInput}
                    onChange={(e) => setDirectTitleInput(e.target.value)}
                    placeholder="Track title (optional)"
                    maxLength={80}
                    className="h-10 px-3.5 rounded-xl bg-white/[0.07] border border-white/12 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/45"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingDirectUrl(false)}
                    className="h-9 px-3.5 rounded-full glass-button text-xs text-white/75"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white shadow-pulse-glow"
                  >
                    Load &amp; Play URL
                  </button>
                </div>
              </form>
            )}

            {/* Persistent storage & quota indicator */}
            {storageStats && (
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-white/75">
                    <ShieldCheck size={13} className={storageStats.isPersisted ? 'text-emerald-400' : 'text-white/50'} />
                    {storageStats.isPersisted
                      ? 'Persistent device storage active'
                      : 'Standard browser storage (import files to request persistence)'}
                  </span>
                  {storageStats.quotaBytes > 0 && (
                    <span className="text-white/60 tabular-nums">
                      {formatBytes(storageStats.usageBytes)} / {formatBytes(storageStats.quotaBytes)}
                    </span>
                  )}
                </div>
                {storageStats.quotaBytes > 0 && (
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        storageStats.lowStorageWarning ? 'bg-amber-400' : 'bg-pulse-gradient'
                      }`}
                      style={{ width: `${Math.max(2, storageStats.percentUsed)}%` }}
                    />
                  </div>
                )}
                {storageStats.lowStorageWarning && (
                  <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle size={12} />
                    Device storage is nearly full. Remove unused files before importing large audio tracks.
                  </p>
                )}
              </div>
            )}

            <p className="text-[11px] text-white/55 leading-relaxed">
              Import your own MP3, M4A, AAC, WAV, FLAC, or OGG files to play completely offline with embedded artwork, metadata, and 8D/Dolby/EQ DSP. Online YouTube streams always require an internet connection.
            </p>
          </div>

          {/* Explicit Delete Confirmation Dialog (Never deletes local music without confirmation) */}
          {confirmDelete && (
            <div className="glass-surface-strong rounded-[24px] p-4 border border-rose-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-white">
                  {confirmDelete.mode === 'permanent'
                    ? `Permanently delete "${confirmDelete.track.title}"?`
                    : `Remove "${confirmDelete.track.title}" from Local Vault?`}
                </p>
                <p className="text-xs text-white/65">
                  {confirmDelete.mode === 'permanent'
                    ? 'This permanently erases the stored audio file from Vishal Wave and cannot be undone.'
                    : 'The track will be moved to Recently Removed so you can restore it anytime.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="h-9 px-3.5 rounded-full glass-button text-xs font-medium text-white/85"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDelete.mode === 'permanent' && onPermanentlyDeleteOfflineTrack) {
                      onPermanentlyDeleteOfflineTrack(confirmDelete.track.id);
                    } else {
                      onDeleteOfflineTrack(confirmDelete.track.id);
                    }
                    setConfirmDelete(null);
                  }}
                  className="h-9 px-4 rounded-full bg-rose-500 text-white text-xs font-semibold hover:bg-rose-400"
                >
                  {confirmDelete.mode === 'permanent' ? 'Delete Forever' : 'Move to Removed'}
                </button>
              </div>
            </div>
          )}

          {offlineTracks.length === 0 ? (
            <div className="glass-surface rounded-[26px] p-10 text-center space-y-3">
              <WifiOff size={30} className="mx-auto text-white/40" />
              <p className="text-base font-semibold text-white">No local offline tracks yet</p>
              <p className="text-sm text-white/60 max-w-md mx-auto">
                Tap <strong>Import Local Audio</strong> to add your own MP3, M4A, FLAC, WAV, or OGG songs for 100% offline playback on Android without internet.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {offlineTracks.map((meta) => (
                <TrackRow
                  key={meta.track.id}
                  track={meta.track}
                  isCurrent={currentTrack?.id === meta.track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.has(meta.track.id)}
                  isOfflineSaved={true}
                  isDownloading={false}
                  onPlay={() =>
                    onPlayTrack(
                      meta.track,
                      offlineTracks.map((m) => m.track),
                      'Local Audio Vault'
                    )
                  }
                  onToggleLike={() => onToggleLike(meta.track)}
                  onDownloadOffline={() => onDownloadOffline(meta.track)}
                  onAddToPlaylist={() => onOpenPlaylistModal(meta.track)}
                  extraAction={
                    <div className="flex items-center gap-0.5">
                      {onUpdateLocalTrackCover && (
                        <button
                          type="button"
                          onClick={() => {
                            setCoverTargetTrackId(meta.track.id);
                            coverInputRef.current?.click();
                          }}
                          title="Set custom cover artwork"
                          aria-label={`Set cover artwork for ${meta.track.title}`}
                          className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-white/60 hover:text-fuchsia-300 hover:bg-white/10 transition-colors"
                        >
                          <ImagePlus size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void exportOfflineTrackToDevice(meta.track.id)}
                        title="Export local audio copy"
                        aria-label={`Export ${meta.track.title} to device storage`}
                        className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-white/65 hover:text-cyan-300 hover:bg-white/10 transition-colors"
                      >
                        <Download size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ track: meta.track, mode: 'soft' })}
                        title="Remove from Local Vault"
                        aria-label={`Remove ${meta.track.title} from offline storage`}
                        className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-white/55 hover:text-[#ff6b7a] hover:bg-white/10 transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  }
                />
              ))}
            </div>
          )}

          {/* Recently Removed — Restore Panel */}
          {deletedOfflineTracks.length > 0 && (
            <div className="glass-surface rounded-[24px] p-4 space-y-3">
              <button
                type="button"
                onClick={() => setShowTrash((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-white/80 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <RotateCcw size={14} className="text-cyan-300" />
                  Recently Removed ({deletedOfflineTracks.length}) — Restore Local Tracks
                </span>
                <span className="text-white/50">{showTrash ? 'Hide' : 'Show'}</span>
              </button>

              {showTrash && (
                <div className="space-y-2 pt-1">
                  {deletedOfflineTracks.map((meta) => (
                    <div
                      key={`del_${meta.track.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-2.5 border border-white/10"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{meta.track.title}</p>
                        <p className="text-[11px] text-white/55 truncate">
                          {meta.track.artist} · {formatBytes(meta.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onRestoreOfflineTrack && (
                          <button
                            type="button"
                            onClick={() => onRestoreOfflineTrack(meta.track.id)}
                            className="h-8 px-3 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-cyan-500/30"
                          >
                            <RotateCcw size={12} />
                            Restore
                          </button>
                        )}
                        {onPermanentlyDeleteOfflineTrack && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete({ track: meta.track, mode: 'permanent' })}
                            className="h-8 px-2.5 rounded-full bg-rose-500/15 text-rose-200 border border-rose-400/30 text-[11px] font-semibold hover:bg-rose-500/25"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {section === 'settings' && (
        <div className="grid sm:grid-cols-2 gap-4">
          <form onSubmit={handleSaveProfile} className="glass-surface rounded-[26px] p-5 space-y-4">
            <div className="flex items-center gap-2 text-white font-semibold">
              <User size={18} style={{ color: 'var(--vw-primary)' }} />
              <span>Vishal Wave Profile</span>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs text-white/60">Display Name</span>
              <input
                type="text"
                value={editingProfile}
                onChange={(e) => setEditingProfile(e.target.value)}
                maxLength={32}
                className="w-full h-11 px-4 rounded-2xl bg-white/[0.07] border border-white/12 text-sm text-white focus:outline-none focus:border-white/45"
              />
            </label>
            <button
              type="submit"
              className="h-10 px-5 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-pulse-glow"
            >
              {profileSaved ? <Check size={15} /> : null}
              {profileSaved ? 'Saved' : 'Update Greeting'}
            </button>
          </form>

          <div className="glass-surface rounded-[26px] p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-white">Studio Audio &amp; Visual Look</h3>
              <p className="text-xs text-white/60 mt-0.5">
                Configure 8D, Dolby Atmos, Bass Boost, Crossfade, Liquid Glass &amp; Neon Sync.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['standard', 'high', 'original'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onChangeQuality(q)}
                  className={`p-2.5 rounded-2xl text-center border text-xs font-semibold transition-all ${
                    audioQuality === q
                      ? 'bg-white/[0.16] border-white/45 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/70 hover:bg-white/[0.08]'
                  }`}
                >
                  {q === 'standard' ? 'Standard' : q === 'high' ? 'High' : 'Original'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenStudioSettings}
              className="w-full h-11 rounded-full bg-pulse-gradient text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-pulse-glow"
            >
              <Sliders size={15} />
              Open Full Studio Settings
            </button>
          </div>

          <div className="glass-surface rounded-[26px] p-5 space-y-3 sm:col-span-2">
            <div>
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Smartphone size={17} style={{ color: 'var(--vw-tertiary)' }} />
                <span>Export Library Backup &amp; Android APK</span>
              </h3>
              <p className="text-xs text-white/60 mt-0.5">
                Download your installable Android APK (when publicly shared), export the full Android Studio APK project (.zip), or save a JSON backup.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleLibraryDownloadApk}
                disabled={apkBuilding}
                className="h-10 px-4 rounded-full bg-pulse-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-pulse-glow whitespace-nowrap disabled:opacity-60"
              >
                {apkBuilding ? <Loader2 size={14} className="animate-spin" /> : <Smartphone size={14} />}
                {apkBuilding
                  ? 'Building APK...'
                  : apkReadyOnServer
                    ? 'Download Android APK (.apk)'
                    : 'Build & Download APK (.apk)'}
              </button>
              <button
                type="button"
                onClick={downloadAndroidProjectZip}
                className="h-10 px-4 rounded-full glass-button text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FolderArchive size={14} />
                Export Android APK Project (.zip)
              </button>
              <button
                type="button"
                onClick={handleLibraryExportJson}
                className="h-10 px-4 rounded-full glass-button text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download size={14} />
                Export Backup (.json)
              </button>
            </div>
            {exportNote && <p className="text-xs text-amber-200 leading-relaxed">{exportNote}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

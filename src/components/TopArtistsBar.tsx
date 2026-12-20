import {
  CheckCircle2,
  Disc3,
  Download,
  Feather,
  ListPlus,
  Loader2,
  Mic2,
  Music,
  Play,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { dedupeTrackList } from '../hooks/useMusicEngine';
import { fetchJsonWithTimeout, getFriendlyNetworkError } from '../lib/network';
import { DOWNLOAD_DISABLED_TOOLTIP, isTrackDownloadable, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

export type ArtistRole = 'singer' | 'musician' | 'lyricist';
export type ArtistLanguageKey =
  | 'all'
  | 'sandalwood'
  | 'bollywood'
  | 'tollywood'
  | 'kollywood'
  | 'punjabi'
  | 'english';

export interface TopArtistProfile {
  id: string;
  name: string;
  role: ArtistRole;
  roleLabel: string;
  language: Exclude<ArtistLanguageKey, 'all'>;
  languageLabel: string;
  initials: string;
  gradient: string;
}

export const TOP_ARTISTS_CATALOG: TopArtistProfile[] = [
  // Sandalwood (Kannada)
  {
    id: 'arjun-janya',
    name: 'Arjun Janya',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'AJ',
    gradient: 'from-amber-400 via-orange-500 to-rose-500',
  },
  {
    id: 'vijay-prakash',
    name: 'Vijay Prakash',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'VP',
    gradient: 'from-fuchsia-500 via-pink-500 to-rose-500',
  },
  {
    id: 'sanjith-hegde',
    name: 'Sanjith Hegde',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'SH',
    gradient: 'from-cyan-400 via-sky-500 to-indigo-500',
  },
  {
    id: 'charan-raj',
    name: 'Charan Raj',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'CR',
    gradient: 'from-emerald-400 via-teal-500 to-cyan-500',
  },
  {
    id: 'jayanth-kaikini',
    name: 'Jayanth Kaikini',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'JK',
    gradient: 'from-violet-400 via-purple-500 to-fuchsia-500',
  },
  {
    id: 'v-nagendra-prasad',
    name: 'V. Nagendra Prasad',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'NP',
    gradient: 'from-rose-400 via-pink-500 to-amber-400',
  },
  {
    id: 'raghu-dixit',
    name: 'Raghu Dixit',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'sandalwood',
    languageLabel: 'Kannada',
    initials: 'RD',
    gradient: 'from-orange-400 via-red-500 to-pink-500',
  },

  // Bollywood (Hindi)
  {
    id: 'arijit-singh',
    name: 'Arijit Singh',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'AS',
    gradient: 'from-indigo-400 via-purple-500 to-pink-500',
  },
  {
    id: 'shreya-ghoshal',
    name: 'Shreya Ghoshal',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'SG',
    gradient: 'from-pink-400 via-rose-500 to-amber-400',
  },
  {
    id: 'sonu-nigam',
    name: 'Sonu Nigam',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'SN',
    gradient: 'from-sky-400 via-blue-500 to-violet-500',
  },
  {
    id: 'ar-rahman',
    name: 'A. R. Rahman',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'AR',
    gradient: 'from-emerald-400 via-cyan-500 to-blue-600',
  },
  {
    id: 'pritam',
    name: 'Pritam',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'PR',
    gradient: 'from-amber-400 via-fuchsia-500 to-purple-600',
  },
  {
    id: 'irshad-kamil',
    name: 'Irshad Kamil',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'IK',
    gradient: 'from-teal-400 via-emerald-500 to-sky-500',
  },
  {
    id: 'amitabh-bhattacharya',
    name: 'Amitabh Bhattacharya',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'bollywood',
    languageLabel: 'Hindi',
    initials: 'AB',
    gradient: 'from-purple-400 via-indigo-500 to-cyan-500',
  },

  // Tollywood (Telugu)
  {
    id: 'sid-sriram',
    name: 'Sid Sriram',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'tollywood',
    languageLabel: 'Telugu',
    initials: 'SS',
    gradient: 'from-cyan-400 via-blue-500 to-purple-500',
  },
  {
    id: 'devi-sri-prasad',
    name: 'Devi Sri Prasad',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'tollywood',
    languageLabel: 'Telugu',
    initials: 'DSP',
    gradient: 'from-yellow-400 via-orange-500 to-red-500',
  },
  {
    id: 'thaman-s',
    name: 'Thaman S',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'tollywood',
    languageLabel: 'Telugu',
    initials: 'TS',
    gradient: 'from-rose-500 via-fuchsia-500 to-indigo-500',
  },
  {
    id: 'ananth-sriram',
    name: 'Ananth Sriram',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'tollywood',
    languageLabel: 'Telugu',
    initials: 'AS',
    gradient: 'from-lime-400 via-emerald-500 to-teal-500',
  },

  // Kollywood (Tamil)
  {
    id: 'anirudh-ravichander',
    name: 'Anirudh Ravichander',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'kollywood',
    languageLabel: 'Tamil',
    initials: 'AN',
    gradient: 'from-fuchsia-500 via-purple-600 to-cyan-400',
  },
  {
    id: 'yuvan-shankar-raja',
    name: 'Yuvan Shankar Raja',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'kollywood',
    languageLabel: 'Tamil',
    initials: 'U1',
    gradient: 'from-indigo-500 via-sky-500 to-emerald-400',
  },
  {
    id: 'chinmayi-sripada',
    name: 'Chinmayi Sripada',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'kollywood',
    languageLabel: 'Tamil',
    initials: 'CS',
    gradient: 'from-pink-500 via-rose-400 to-orange-400',
  },
  {
    id: 'vairamuthu',
    name: 'Vairamuthu',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'kollywood',
    languageLabel: 'Tamil',
    initials: 'VM',
    gradient: 'from-amber-400 via-yellow-500 to-emerald-500',
  },

  // Punjabi
  {
    id: 'diljit-dosanjh',
    name: 'Diljit Dosanjh',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'punjabi',
    languageLabel: 'Punjabi',
    initials: 'DD',
    gradient: 'from-orange-400 via-amber-500 to-rose-500',
  },
  {
    id: 'karan-aujla',
    name: 'Karan Aujla',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'punjabi',
    languageLabel: 'Punjabi',
    initials: 'KA',
    gradient: 'from-violet-500 via-fuchsia-500 to-rose-500',
  },
  {
    id: 'b-praak',
    name: 'B Praak',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'punjabi',
    languageLabel: 'Punjabi',
    initials: 'BP',
    gradient: 'from-sky-400 via-indigo-500 to-purple-500',
  },
  {
    id: 'jaani',
    name: 'Jaani',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'punjabi',
    languageLabel: 'Punjabi',
    initials: 'JN',
    gradient: 'from-rose-400 via-pink-500 to-purple-500',
  },

  // English / Global
  {
    id: 'the-weeknd',
    name: 'The Weeknd',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'english',
    languageLabel: 'English',
    initials: 'XO',
    gradient: 'from-red-500 via-rose-600 to-purple-600',
  },
  {
    id: 'ed-sheeran',
    name: 'Ed Sheeran',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'english',
    languageLabel: 'English',
    initials: 'ES',
    gradient: 'from-emerald-400 via-cyan-500 to-indigo-500',
  },
  {
    id: 'billie-eilish',
    name: 'Billie Eilish',
    role: 'singer',
    roleLabel: 'Singer',
    language: 'english',
    languageLabel: 'English',
    initials: 'BE',
    gradient: 'from-lime-400 via-emerald-500 to-cyan-500',
  },
  {
    id: 'hans-zimmer',
    name: 'Hans Zimmer',
    role: 'musician',
    roleLabel: 'Musician',
    language: 'english',
    languageLabel: 'English',
    initials: 'HZ',
    gradient: 'from-amber-400 via-orange-500 to-slate-600',
  },
  {
    id: 'taylor-swift',
    name: 'Taylor Swift',
    role: 'lyricist',
    roleLabel: 'Lyricist',
    language: 'english',
    languageLabel: 'English',
    initials: 'TS',
    gradient: 'from-pink-400 via-purple-400 to-sky-400',
  },
];

const LANGUAGE_FILTERS: Array<{ key: ArtistLanguageKey; label: string }> = [
  { key: 'all', label: 'All Languages' },
  { key: 'sandalwood', label: 'Sandalwood' },
  { key: 'bollywood', label: 'Bollywood' },
  { key: 'tollywood', label: 'Tollywood' },
  { key: 'kollywood', label: 'Kollywood' },
  { key: 'punjabi', label: 'Punjabi' },
  { key: 'english', label: 'English' },
];

const ROLE_FILTERS: Array<{ key: 'all' | ArtistRole; label: string }> = [
  { key: 'all', label: 'All Creators' },
  { key: 'singer', label: 'Singers' },
  { key: 'musician', label: 'Musicians' },
  { key: 'lyricist', label: 'Lyricists' },
];

interface TopArtistsBarProps {
  selectedArtist: TopArtistProfile | null;
  onSelectArtist: (artist: TopArtistProfile | null) => void;
  onPlayTrack: (track: Track, list: Track[], label?: string) => void;
  onAddTrackToQueue: (track: Track) => void;
  onDownloadOffline: (track: Track) => void;
  offlineIds: Set<string>;
}

function RoleIcon({ role }: { role: ArtistRole }) {
  if (role === 'musician') return <Disc3 size={10} />;
  if (role === 'lyricist') return <Feather size={10} />;
  return <Mic2 size={10} />;
}

const ARTIST_PHOTOS_CACHE_KEY = 'vishalwave_artist_photos_v2';

function loadCachedArtistPhotos(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ARTIST_PHOTOS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { ts?: number; photos?: Record<string, string> };
    if (parsed?.photos && typeof parsed.ts === 'number' && Date.now() - parsed.ts < 7 * 24 * 60 * 60 * 1000) {
      return parsed.photos;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

export function TopArtistsBar({
  selectedArtist,
  onSelectArtist,
  onPlayTrack,
  onAddTrackToQueue,
  onDownloadOffline,
  offlineIds,
}: TopArtistsBarProps) {
  const [langFilter, setLangFilter] = useState<ArtistLanguageKey>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | ArtistRole>('all');
  const [artistPhotos, setArtistPhotos] = useState<Record<string, string>>(() =>
    loadCachedArtistPhotos()
  );
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(() => new Set());
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch real singer, musician & lyricist profile portraits once and cache locally
  useEffect(() => {
    const missingNames = TOP_ARTISTS_CATALOG.map((a) => a.name).filter((n) => !artistPhotos[n]);
    if (missingNames.length === 0) return;

    let cancelled = false;
    fetchJsonWithTimeout<{ photos?: Record<string, string> }>(
      `/api/music/artist-photos?names=${encodeURIComponent(missingNames.join('||'))}`,
      {},
      9000
    )
      .then((data) => {
        if (cancelled || !data?.photos) return;
        setArtistPhotos((prev) => {
          const merged = { ...prev, ...data.photos };
          try {
            localStorage.setItem(
              ARTIST_PHOTOS_CACHE_KEY,
              JSON.stringify({ ts: Date.now(), photos: merged })
            );
          } catch {
            // Ignore quota errors
          }
          return merged;
        });
      })
      .catch(() => {
        // Keep monogram fallback when offline
      });

    return () => {
      cancelled = true;
    };
    // Run once on mount to fill any uncached artist portraits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleArtists = useMemo(() => {
    return TOP_ARTISTS_CATALOG.filter((a) => {
      if (langFilter !== 'all' && a.language !== langFilter) return false;
      if (roleFilter !== 'all' && a.role !== roleFilter) return false;
      return true;
    });
  }, [langFilter, roleFilter]);

  useEffect(() => {
    if (!selectedArtist) {
      setTracks([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      name: selectedArtist.name,
      role: selectedArtist.role,
      language: selectedArtist.language,
    });

    fetchJsonWithTimeout<{ tracks?: Track[]; error?: string }>(
      `/api/music/artist-tracks?${params.toString()}`,
      {},
      10_000
    )
      .then((data) => {
        if (!cancelled) {
          setTracks(dedupeTrackList(data.tracks || []));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getFriendlyNetworkError(err, 'Unable to fetch songs right now.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedArtist]);

  return (
    <section className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-white/60">
            Singers · Musicians · Lyricists
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Music size={18} style={{ color: 'var(--vw-primary)' }} />
            Top Artists — All Languages
          </h2>
        </div>

        {/* Role filter pills */}
        <div className="flex flex-wrap gap-1.5">
          {ROLE_FILTERS.map((rf) => (
            <button
              key={rf.key}
              type="button"
              onClick={() => setRoleFilter(rf.key)}
              className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-colors ${
                roleFilter === rf.key
                  ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                  : 'glass-button text-white/75 hover:text-white'
              }`}
            >
              {rf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Language filter chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {LANGUAGE_FILTERS.map((lf) => (
          <button
            key={lf.key}
            type="button"
            onClick={() => setLangFilter(lf.key)}
            className={`h-7 px-3 rounded-full text-[11px] font-medium shrink-0 transition-colors ${
              langFilter === lf.key
                ? 'bg-white/25 text-white border border-white/40'
                : 'bg-white/[0.06] text-white/65 hover:text-white border border-white/10'
            }`}
          >
            {lf.label}
          </button>
        ))}
      </div>

      {/* Horizontal Circular Artist Bar */}
      <div className="flex items-start gap-3.5 overflow-x-auto pb-2 pt-1 no-scrollbar">
        {visibleArtists.map((artist) => {
          const active = selectedArtist?.id === artist.id;
          const photoUrl = artistPhotos[artist.name];
          const showPhoto = Boolean(photoUrl && !failedPhotos.has(artist.id));
          return (
            <button
              key={artist.id}
              type="button"
              onClick={() => onSelectArtist(active ? null : artist)}
              className="group flex flex-col items-center gap-1.5 shrink-0 w-[84px] text-center focus:outline-none"
            >
              <div
                className={`relative w-[70px] h-[70px] rounded-full p-[2.5px] bg-gradient-to-tr ${artist.gradient} transition-transform duration-200 group-hover:scale-105 ${
                  active ? 'scale-105 ring-2 ring-white shadow-pulse-glow' : ''
                }`}
              >
                <div className="w-full h-full rounded-full bg-[#121024] flex flex-col items-center justify-center relative overflow-hidden">
                  {showPhoto ? (
                    <img
                      src={photoUrl}
                      alt={artist.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedPhotos((prev) => {
                          const next = new Set(prev);
                          next.add(artist.id);
                          return next;
                        })
                      }
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <>
                      <div
                        className={`absolute inset-0 bg-gradient-to-br ${artist.gradient} opacity-35`}
                      />
                      <span className="relative text-base font-black tracking-tight text-white">
                        {artist.initials}
                      </span>
                    </>
                  )}
                </div>
                <span
                  title={artist.roleLabel}
                  className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0e0c1d] border border-white/25 flex items-center justify-center text-white"
                >
                  <RoleIcon role={artist.role} />
                </span>
              </div>

              <span
                className={`text-[11px] font-semibold leading-tight line-clamp-2 w-full ${
                  active ? 'text-white' : 'text-white/85 group-hover:text-white'
                }`}
              >
                {artist.name}
              </span>
              <span className="text-[9px] text-white/55 leading-none">
                {artist.roleLabel} · {artist.languageLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Artist Top Songs Drawer */}
      {selectedArtist && (
        <div className="glass-surface rounded-2xl p-4 space-y-3 border border-white/20">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-12 h-12 rounded-full bg-gradient-to-tr ${selectedArtist.gradient} p-[2px] shrink-0`}
              >
                <div className="w-full h-full rounded-full bg-[#121024] flex items-center justify-center text-sm font-black text-white overflow-hidden">
                  {artistPhotos[selectedArtist.name] && !failedPhotos.has(selectedArtist.id) ? (
                    <img
                      src={artistPhotos[selectedArtist.name]}
                      alt={selectedArtist.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    selectedArtist.initials
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{selectedArtist.name}</p>
                <p className="text-[11px] text-white/65 truncate">
                  Top {selectedArtist.languageLabel} {selectedArtist.roleLabel} Hits
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {tracks.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onPlayTrack(
                      tracks[0],
                      tracks,
                      `${selectedArtist.name} · ${selectedArtist.roleLabel}`
                    )
                  }
                  className="h-8 px-3.5 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-pulse-glow"
                >
                  <Play size={12} className="fill-white" />
                  Play All
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectArtist(null)}
                aria-label="Close artist songs"
                className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white/80 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {error && <p className="text-xs text-amber-200">{error}</p>}

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/75">
              <Loader2 size={16} className="animate-spin" />
              <span>Loading top songs for {selectedArtist.name}...</span>
            </div>
          ) : tracks.length > 0 ? (
            <div className="grid sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
              {tracks.map((track) => {
                const saved = offlineIds.has(track.id);
                return (
                  <div
                    key={`artist_${selectedArtist.id}_${track.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.06] border border-white/12 p-2 hover:bg-white/[0.11] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onPlayTrack(
                          track,
                          tracks,
                          `${selectedArtist.name} · ${selectedArtist.roleLabel}`
                        )
                      }
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0">
                        <ArtworkImage
                          src={track.thumbnail}
                          alt={track.title}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                        <p className="text-[10px] text-white/60 truncate">{track.artist}</p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrack(
                            track,
                            tracks,
                            `${selectedArtist.name} · ${selectedArtist.roleLabel}`
                          )
                        }
                        aria-label={`Play ${track.title}`}
                        className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                      >
                        <Play size={12} className="fill-white ml-0.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddTrackToQueue(track)}
                        aria-label={`Add ${track.title} to queue`}
                        className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                      >
                        <ListPlus size={13} />
                      </button>
                      {(() => {
                        const canDownload = isTrackDownloadable(track);
                        const tip = !canDownload
                          ? DOWNLOAD_DISABLED_TOOLTIP
                          : saved
                            ? 'Download / Render offline EQ'
                            : `Download ${track.title}`;
                        return (
                          <button
                            type="button"
                            onClick={() => canDownload && onDownloadOffline(track)}
                            disabled={!canDownload}
                            title={tip}
                            aria-label={tip}
                            className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            {saved && canDownload ? (
                              <CheckCircle2 size={13} className="text-emerald-300" />
                            ) : (
                              <Download size={13} />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-white/60 py-3 text-center">
              No songs found right now for {selectedArtist.name}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

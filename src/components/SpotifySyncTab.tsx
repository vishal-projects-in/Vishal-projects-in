import {
  CheckCircle2,
  ExternalLink,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  LogIn,
  LogOut,
  Music2,
  Play,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isEmbeddedMobileWebView, openExternalInSystemBrowser } from '../lib/medianBridge';
import { fetchJsonWithTimeout, getFriendlyNetworkError } from '../lib/network';
import { Playlist, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface SpotifyProfile {
  id: string;
  displayName: string;
  email?: string;
  image?: string;
  product?: string;
}

interface SpotifyStatusResponse {
  configured: boolean;
  connected: boolean;
  profile: SpotifyProfile | null;
  callbackUrl: string;
}

interface SpotifySyncTabProps {
  onImportSyncedLibrary: (payload: { likedTracks: Track[]; playlists: Playlist[] }) => void;
  onPlayTrack: (track: Track, list: Track[], label?: string) => void;
  onDownloadOffline?: (track: Track) => Promise<void> | void;
  offlineIds?: Set<string>;
  isOnline?: boolean;
}

export function SpotifySyncTab({
  onImportSyncedLibrary,
  onPlayTrack,
  isOnline = true,
}: SpotifySyncTabProps) {
  const [status, setStatus] = useState<SpotifyStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [syncedLiked, setSyncedLiked] = useState<Track[]>([]);
  const [syncedPlaylists, setSyncedPlaylists] = useState<Playlist[]>([]);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Public Spotify link importer (works immediately without OAuth credentials too!)
  const [spotifyLink, setSpotifyLink] = useState('');
  const [importingLink, setImportingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const inEmbeddedWebView = isEmbeddedMobileWebView();
  const isInsideIframe = (() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!isOnline) {
      setLoadingStatus(false);
      return null;
    }
    try {
      const data = await fetchJsonWithTimeout<SpotifyStatusResponse>(
        '/api/auth/spotify/status',
        { credentials: 'include' },
        7000
      );
      setStatus(data);
      return data;
    } catch {
      // Offline or transient status error
    } finally {
      setLoadingStatus(false);
    }
    return null;
  }, [isOnline]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleSyncAccount = useCallback(async () => {
    if (!isOnline) {
      setAuthError('Spotify sync requires an active internet connection.');
      return;
    }
    setSyncing(true);
    setAuthError(null);
    setSyncMessage(null);
    try {
      const data = await fetchJsonWithTimeout<{
        likedTracks?: Track[];
        playlists?: Playlist[];
        error?: string;
      }>('/api/spotify/sync', { credentials: 'include' }, 35_000);
      const liked = data.likedTracks || [];
      const pls = data.playlists || [];
      setSyncedLiked(liked);
      setSyncedPlaylists(pls);
      onImportSyncedLibrary({ likedTracks: liked, playlists: pls });
      setSyncMessage(
        `Synced ${liked.length} Liked Songs and ${pls.length} Playlists into Vishal Wave!`
      );
    } catch (err) {
      setAuthError(getFriendlyNetworkError(err, 'Spotify sync failed. Please sign in again and retry.'));
    } finally {
      setSyncing(false);
    }
  }, [isOnline, onImportSyncedLibrary]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Strict exact same-origin check per OAuth security guidelines
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(null);
        void refreshStatus().then((st) => {
          if (st?.connected) void handleSyncAccount();
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'Spotify sign-in was cancelled or failed.'
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [handleSyncAccount, refreshStatus, stopPolling]);

  const handleConnectSpotify = async () => {
    if (!isOnline) {
      setAuthError('Connect to the internet to sign in with Spotify.');
      return;
    }
    setAuthError(null);
    setConnecting(true);
    try {
      const data = await fetchJsonWithTimeout<{ url?: string; error?: string }>(
        '/api/auth/spotify/url',
        { credentials: 'include' },
        8000
      );
      if (!data.url) {
        setConnecting(false);
        setAuthError(data.error || 'Spotify OAuth is not configured yet.');
        return;
      }

      // When running inside a top-level Median.co WebView or when popup is blocked outside an iframe,
      // fall back cleanly to same-window redirect (callback returns to /?spotify_sync=1 and auto-syncs!)
      if (inEmbeddedWebView && !isInsideIframe) {
        setConnecting(false);
        const openedExternal = openExternalInSystemBrowser(data.url);
        if (openedExternal) {
          setSyncMessage(
            'Opened Spotify Login in Chrome so Google Sign-In works cleanly. After signing in, return here and tap Sync!'
          );
          return;
        }
        window.location.href = data.url;
        return;
      }

      // Open Spotify's authorization URL directly from user click gesture
      const popup = window.open(data.url, 'spotify_oauth_popup', 'width=560,height=720');
      if (!popup) {
        if (!isInsideIframe) {
          window.location.href = data.url;
          return;
        }
        setConnecting(false);
        setAuthError(
          'Popups are blocked in this browser/WebView. Open Vishal Wave in Chrome to sign in with Spotify (Google blocks login inside embedded WebViews), or use Instant Spotify Import below.'
        );
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        const st = await refreshStatus();
        if (st?.connected) {
          void handleSyncAccount();
        } else {
          setAuthError('Spotify sign-in window closed before completing authentication.');
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setAuthError(getFriendlyNetworkError(err, 'Could not start Spotify sign-in.'));
    }
  };

  const handleOpenSpotifyInBrowser = async () => {
    setAuthError(null);
    try {
      const data = await fetchJsonWithTimeout<{ url?: string; error?: string }>(
        '/api/auth/spotify/url',
        { credentials: 'include' },
        8000
      );
      if (!data.url) {
        setAuthError(data.error || 'Spotify OAuth credentials are not configured yet.');
        return;
      }
      if (!openExternalInSystemBrowser(data.url)) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setAuthError(getFriendlyNetworkError(err, 'Could not launch external browser login.'));
    }
  };

  const handleDisconnectSpotify = async () => {
    try {
      await fetchJsonWithTimeout('/api/auth/spotify/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Clear client state even if offline
    } finally {
      setSyncedLiked([]);
      setSyncedPlaylists([]);
      setSyncMessage(null);
      await refreshStatus();
    }
  };

  const handleImportPublicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setLinkError('Importing a Spotify link requires an active internet connection.');
      return;
    }
    const url = spotifyLink.trim();
    if (!url) return;
    setImportingLink(true);
    setLinkError(null);
    setSyncMessage(null);

    try {
      const data = await fetchJsonWithTimeout<{
        kind?: 'playlist' | 'album' | 'track';
        name?: string;
        coverImage?: string;
        tracks?: Track[];
        error?: string;
      }>(
        '/api/spotify/import-url',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        },
        20_000
      );
      if (!data.tracks || data.tracks.length === 0) {
        throw new Error(data.error || 'Could not import songs from that Spotify link.');
      }

      const importedTracks = data.tracks;
      const newPlaylist: Playlist = {
        id: `sp_link_${Date.now()}`,
        name: data.name || 'Spotify Import',
        description: 'Imported from Spotify link',
        coverImage: data.coverImage || importedTracks[0]?.thumbnail,
        tracks: importedTracks,
        createdAt: Date.now(),
      };

      setSyncedLiked((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        return [...importedTracks.filter((t) => !seen.has(t.id)), ...prev];
      });
      setSyncedPlaylists((prev) => [newPlaylist, ...prev]);

      onImportSyncedLibrary({
        likedTracks: data.kind === 'track' ? importedTracks : [],
        playlists: data.kind === 'track' ? [] : [newPlaylist],
      });

      setSpotifyLink('');
      setSyncMessage(
        data.kind === 'track'
          ? `Imported "${importedTracks[0].title}" into Liked Songs!`
          : `Imported "${newPlaylist.name}" (${importedTracks.length} songs) into your Playlists!`
      );
    } catch (err) {
      setLinkError(getFriendlyNetworkError(err, 'Unable to import Spotify link.'));
    } finally {
      setImportingLink(false);
    }
  };

  const allSyncedTracks = [
    ...syncedLiked,
    ...syncedPlaylists.flatMap((pl) => pl.tracks),
  ].filter((t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx);

  return (
    <div className="space-y-5">
      {!isOnline && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-100">
          <WifiOff size={15} className="shrink-0 text-amber-300" />
          <span>
            Spotify login and playlist sync require an internet connection. Previously synced playlists remain viewable in your Library.
          </span>
        </div>
      )}

      {/* SPOTIFY ACCOUNT OAUTH LOGIN & SYNC */}
      <div className="glass-surface rounded-2xl p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#1DB954] flex items-center justify-center shadow-lg shadow-[#1DB954]/30 shrink-0">
              <Music2 size={21} className="text-black" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Spotify Account Sync</h3>
              <p className="text-[11px] text-white/65">
                Sign in with Spotify to sync your Liked Music &amp; Playlists into Vishal Wave (streams online via YouTube).
              </p>
            </div>
          </div>

          {status?.connected && (
            <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-[#1DB954]/20 text-[#6ee7b7] border border-[#1DB954]/40 shrink-0">
              Connected
            </span>
          )}
        </div>

        {loadingStatus ? (
          <div className="py-4 flex items-center gap-2 text-xs text-white/70">
            <Loader2 size={15} className="animate-spin" />
            <span>Checking Spotify connection...</span>
          </div>
        ) : status?.connected ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-white/[0.06] border border-white/15 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {status.profile?.image ? (
                  <img
                    src={status.profile.image}
                    alt={status.profile.displayName}
                    className="w-10 h-10 rounded-full object-cover ring-2 ring-[#1DB954]"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#1DB954]/25 flex items-center justify-center text-sm font-bold text-white">
                    {(status.profile?.displayName || 'S')[0].toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {status.profile?.displayName || 'Spotify Listener'}
                  </p>
                  <p className="text-[11px] text-white/60 truncate">
                    {status.profile?.email || 'Spotify account connected'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDisconnectSpotify}
                className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white/85 hover:text-rose-200 inline-flex items-center gap-1.5 shrink-0"
              >
                <LogOut size={12} />
                Logout
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSyncAccount()}
                disabled={syncing || !isOnline}
                className="h-10 px-4 rounded-full bg-[#1DB954] text-black text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 transition-all disabled:opacity-50"
              >
                {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {syncing ? 'Syncing Liked & Playlists...' : 'Sync Liked Songs & Playlists'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleConnectSpotify}
                disabled={connecting || !isOnline}
                className="flex-1 h-11 rounded-full bg-[#1DB954] text-black text-sm font-bold inline-flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50"
              >
                {connecting ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
                {connecting ? 'Waiting for Spotify Login...' : 'Login with Spotify'}
              </button>

              {status?.configured && inEmbeddedWebView && (
                <button
                  type="button"
                  onClick={() => void handleOpenSpotifyInBrowser()}
                  disabled={!isOnline}
                  className="h-11 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <ExternalLink size={14} />
                  Open in Chrome
                </button>
              )}
            </div>

            {inEmbeddedWebView && (
              <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2 leading-relaxed">
                <strong>Using &quot;Continue with Google&quot; inside Spotify?</strong> Google blocks sign-in inside embedded Android WebViews (including Median.co). Log in with your <strong>Spotify email &amp; password</strong>, enable <em>External Links / Custom Tabs</em> in Median.co, or tap <strong>Open in Chrome</strong> — after login, your Liked Songs &amp; Playlists sync automatically.
              </p>
            )}

            {!status?.configured && (
              <p className="text-[11px] text-white/60 leading-relaxed">
                To enable full Spotify account sign-in, add <code className="text-white/90">SPOTIFY_CLIENT_ID</code> and{' '}
                <code className="text-white/90">SPOTIFY_CLIENT_SECRET</code> in AI Studio Secrets with Redirect URI{' '}
                <code className="text-cyan-200 break-all">
                  {status?.callbackUrl || `${window.location.origin}/auth/callback`}
                </code>
                . While those keys aren&apos;t set, you can import any public Spotify playlist or track immediately below!
              </p>
            )}
          </div>
        )}

        {authError && (
          <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-xl px-3 py-2">
            {authError}
          </p>
        )}

        {syncMessage && (
          <p className="text-xs text-emerald-200 bg-emerald-500/15 border border-emerald-400/25 rounded-xl px-3 py-2 flex items-center gap-2">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{syncMessage}</span>
          </p>
        )}
      </div>

      {/* INSTANT PUBLIC SPOTIFY LINK IMPORTER (ZERO SETUP NEEDED!) */}
      <form onSubmit={handleImportPublicLink} className="glass-surface rounded-2xl p-4 space-y-3">
        <div>
          <p className="text-sm font-semibold text-white flex items-center gap-2">
            <Link2 size={16} className="text-[#1DB954]" />
            Instant Spotify Playlist / Album / Track Import
          </p>
          <p className="text-[11px] text-white/60 mt-0.5">
            Paste any public <code className="text-white/85">open.spotify.com</code> playlist, album, or track link to sync its songs into your Vishal Wave Library (online YouTube playback).
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={spotifyLink}
            onChange={(e) => setSpotifyLink(e.target.value)}
            placeholder="https://open.spotify.com/playlist/..."
            aria-label="Spotify playlist or track URL"
            disabled={!isOnline}
            className="flex-1 h-10 px-3.5 rounded-full bg-white/[0.08] border border-white/20 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/50 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={importingLink || !spotifyLink.trim() || !isOnline}
            className="h-10 px-5 rounded-full bg-pulse-gradient text-xs font-semibold text-white shadow-pulse-glow inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            {importingLink ? <Loader2 size={14} className="animate-spin" /> : <ListMusic size={14} />}
            {importingLink ? 'Importing...' : 'Import & Match'}
          </button>
        </div>

        {linkError && (
          <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-xl px-3 py-2">
            {linkError}
          </p>
        )}
      </form>

      {/* SYNCED TRACKS PREVIEW */}
      {allSyncedTracks.length > 0 && (
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-white flex items-center gap-1.5">
              <Heart size={14} className="text-[#1DB954] fill-[#1DB954]" />
              Synced Spotify Tracks ({allSyncedTracks.length})
            </p>
            <span className="text-[10px] text-white/55">
              {isOnline ? 'Streams online' : 'Requires internet'}
            </span>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {allSyncedTracks.map((track) => (
              <div
                key={track.id}
                className="flex items-center justify-between gap-2.5 rounded-xl bg-white/[0.05] border border-white/10 p-2"
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(track, allSyncedTracks, 'Spotify Sync')}
                  disabled={!isOnline}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left disabled:opacity-60"
                >
                  <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0">
                    <ArtworkImage src={track.thumbnail} alt={track.title} className="w-full h-full" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                    <p className="text-[10px] text-white/60 truncate">{track.artist}</p>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, allSyncedTracks, 'Spotify Sync')}
                    disabled={!isOnline}
                    aria-label={`Play ${track.title}`}
                    className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white disabled:opacity-40"
                  >
                    <Play size={12} className="fill-white ml-0.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

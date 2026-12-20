import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
export const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export interface SpotifyProfile {
  id: string;
  displayName: string;
  email?: string;
  image?: string;
  product?: string;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface SpotifySessionEntry {
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt: number;
  profile?: SpotifyProfile;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __vwSpotifyPendingStates?: Map<string, PendingStateEntry>;
  __vwSpotifySessions?: Map<string, SpotifySessionEntry>;
};

const pendingStates = (globalStore.__vwSpotifyPendingStates ??= new Map());
const sessions = (globalStore.__vwSpotifySessions ??= new Map());

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader?: string | string[]
): boolean {
  if (!originHeader) return false;
  try {
    const parsedOrigin = new URL(originHeader);
    if (parsedOrigin.origin === getExpectedOrigin()) return true;

    const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
    const normalizedHost = rawHost?.split(',')[0]?.trim().toLowerCase();
    if (normalizedHost && parsedOrigin.host.toLowerCase() === normalizedHost) {
      if (parsedOrigin.protocol === 'https:') return true;
      if (
        parsedOrigin.protocol === 'http:' &&
        (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function isSpotifyOAuthConfigured(): boolean {
  return Boolean(
    process.env['SPOTIFY_CLIENT_ID']?.trim() && process.env['SPOTIFY_CLIENT_SECRET']?.trim()
  );
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function saveSpotifySession(
  sessionId: string,
  tokens: {
    accessToken: string;
    refreshToken?: string;
    expiresInSec?: number;
    profile?: SpotifyProfile;
  }
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const expiresInMs = Math.max(60, tokens.expiresInSec ?? 3600) * 1000;
  sessions.set(sessionId, {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    tokenExpiresAt: now + expiresInMs - 60_000,
    profile: tokens.profile,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSpotifySession(sessionId: string | undefined): SpotifySessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSpotifySession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export async function getValidSpotifyAccessToken(sessionId: string | undefined): Promise<string | null> {
  const entry = getSpotifySession(sessionId);
  if (!entry) return null;
  if (Date.now() < entry.tokenExpiresAt) {
    return entry.accessToken;
  }
  if (!entry.refreshToken || !isSpotifyOAuthConfigured()) {
    return entry.accessToken;
  }

  try {
    const clientId = process.env['SPOTIFY_CLIENT_ID']!.trim();
    const clientSecret = process.env['SPOTIFY_CLIENT_SECRET']!.trim();
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const res = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: entry.refreshToken,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return entry.accessToken;
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (data.access_token) {
      entry.accessToken = data.access_token;
      if (data.refresh_token) entry.refreshToken = data.refresh_token;
      entry.tokenExpiresAt = Date.now() + Math.max(60, data.expires_in ?? 3600) * 1000 - 60_000;
      return entry.accessToken;
    }
  } catch {
    // Fall back to existing token
  }
  return entry.accessToken;
}

export async function fetchSpotifyProfile(accessToken: string): Promise<SpotifyProfile | undefined> {
  try {
    const res = await fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      id?: string;
      display_name?: string;
      email?: string;
      images?: Array<{ url?: string }>;
      product?: string;
    };
    if (!data.id) return undefined;
    return {
      id: data.id,
      displayName: data.display_name || data.id,
      email: data.email,
      image: data.images?.[0]?.url,
      product: data.product,
    };
  } catch {
    return undefined;
  }
}

export interface SpotifyTrackSeed {
  spotifyId: string;
  title: string;
  artist: string;
  album?: string;
  isrc?: string;
  cover?: string;
  durationSec: number;
}

export interface SpotifyPlaylistSeed {
  spotifyId: string;
  name: string;
  description?: string;
  cover?: string;
  tracks: SpotifyTrackSeed[];
}

export async function fetchSpotifyUserLibrary(accessToken: string): Promise<{
  profile?: SpotifyProfile;
  likedTracks: SpotifyTrackSeed[];
  playlists: SpotifyPlaylistSeed[];
}> {
  const headers = { Authorization: `Bearer ${accessToken}` };

  const [profile, savedRes, playlistsRes] = await Promise.all([
    fetchSpotifyProfile(accessToken),
    fetch('https://api.spotify.com/v1/me/tracks?limit=30', {
      headers,
      signal: AbortSignal.timeout(8000),
    }).catch(() => null),
    fetch('https://api.spotify.com/v1/me/playlists?limit=10', {
      headers,
      signal: AbortSignal.timeout(8000),
    }).catch(() => null),
  ]);

  if (savedRes?.status === 401 || playlistsRes?.status === 401) {
    throw new Error('Spotify session expired. Please log out and sign in with Spotify again.');
  }
  if (savedRes?.status === 403 && playlistsRes?.status === 403) {
    throw new Error(
      'Spotify returned 403 Forbidden. Make sure this Spotify account is added under Users and Access in your Spotify Developer Dashboard (Development Mode).'
    );
  }

  const likedTracks: SpotifyTrackSeed[] = [];
  if (savedRes?.ok) {
    const savedJson = (await savedRes.json()) as {
      items?: Array<{
        track?: {
          id?: string;
          type?: string;
          name?: string;
          duration_ms?: number;
          external_ids?: { isrc?: string };
          album?: { name?: string; images?: Array<{ url?: string }> };
          artists?: Array<{ name?: string }>;
        } | null;
      }>;
    };
    for (const item of savedJson.items || []) {
      const t = item.track;
      if (!t?.name || (t.type && t.type !== 'track')) continue;
      likedTracks.push({
        spotifyId: t.id || `sp_${likedTracks.length}`,
        title: t.name,
        artist: (t.artists || []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
        album: t.album?.name,
        isrc: t.external_ids?.isrc,
        cover: t.album?.images?.[0]?.url,
        durationSec: Math.round((t.duration_ms || 210000) / 1000),
      });
    }
  }

  const playlists: SpotifyPlaylistSeed[] = [];
  if (playlistsRes?.ok) {
    const plJson = (await playlistsRes.json()) as {
      items?: Array<{
        id?: string;
        name?: string;
        description?: string;
        images?: Array<{ url?: string }>;
      }>;
    };
    const rawPlaylists = (plJson.items || []).filter((p) => p?.id && p?.name).slice(0, 8);

    const fetchedPlaylists = await Promise.all(
      rawPlaylists.map(async (pl) => {
        const tracks: SpotifyTrackSeed[] = [];
        try {
          const trRes = await fetch(
            `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id!)}/tracks?limit=20`,
            { headers, signal: AbortSignal.timeout(7000) }
          );
          if (trRes.ok) {
            const trJson = (await trRes.json()) as {
              items?: Array<{
                track?: {
                  id?: string;
                  name?: string;
                  duration_ms?: number;
                  external_ids?: { isrc?: string };
                  album?: { name?: string; images?: Array<{ url?: string }> };
                  artists?: Array<{ name?: string }>;
                };
              }>;
            };
            for (const row of trJson.items || []) {
              const t = row.track;
              if (!t?.name) continue;
              tracks.push({
                spotifyId: t.id || `sp_pl_${tracks.length}`,
                title: t.name,
                artist:
                  (t.artists || []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
                album: t.album?.name,
                isrc: t.external_ids?.isrc,
                cover: t.album?.images?.[0]?.url,
                durationSec: Math.round((t.duration_ms || 210000) / 1000),
              });
            }
          }
        } catch {
          // Skip playlist track errors
        }
        return {
          spotifyId: pl.id!,
          name: pl.name!,
          description: pl.description || 'Synced from Spotify',
          cover: pl.images?.[0]?.url,
          tracks,
        };
      })
    );

    playlists.push(...fetchedPlaylists.filter((p) => p.tracks.length > 0));
  }

  return { profile, likedTracks, playlists };
}

/**
 * Public Spotify URL importer (playlist / album / track on open.spotify.com).
 * Strictly validates hostname & path format — zero SSRF, zero credentials needed!
 */
export async function extractPublicSpotifyUrlSeeds(rawUrl: string): Promise<{
  kind: 'playlist' | 'album' | 'track';
  name: string;
  cover?: string;
  tracks: SpotifyTrackSeed[];
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please paste a valid https://open.spotify.com/... link.');
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'open.spotify.com') {
    throw new Error('Only open.spotify.com playlist, album, or track links are supported.');
  }

  const match = parsed.pathname.match(/\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/([A-Za-z0-9]{22})/);
  if (!match) {
    throw new Error('Link must be a Spotify playlist, album, or track URL.');
  }

  const kind = match[1] as 'playlist' | 'album' | 'track';
  const spotifyId = match[2];
  const embedUrl = `https://open.spotify.com/embed/${kind}/${spotifyId}`;

  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error('Could not read that public Spotify link. Make sure the playlist is public.');
  }

  const html = await res.text();
  const nextDataMatch = html.match(
    /<script\s+id="__NEXT_DATA__"\s+type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!nextDataMatch?.[1]) {
    throw new Error('Spotify metadata was unavailable for this link.');
  }

  const nextData = JSON.parse(nextDataMatch[1]) as {
    props?: {
      pageProps?: {
        state?: {
          data?: {
            entity?: {
              name?: string;
              title?: string;
              subtitle?: string;
              duration?: number;
              coverArt?: { sources?: Array<{ url?: string }> };
              visualIdentity?: { image?: Array<{ url?: string }> };
              artists?: Array<{ name?: string }>;
              trackList?: Array<{
                uri?: string;
                title?: string;
                subtitle?: string;
                duration?: number;
              }>;
            };
          };
        };
      };
    };
  };

  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity) {
    throw new Error('No tracks found in that Spotify link.');
  }

  const cover =
    entity.coverArt?.sources?.[0]?.url || entity.visualIdentity?.image?.[0]?.url || undefined;
  const name = entity.name || entity.title || 'Spotify Import';
  const tracks: SpotifyTrackSeed[] = [];

  if (Array.isArray(entity.trackList) && entity.trackList.length > 0) {
    for (const t of entity.trackList.slice(0, 24)) {
      if (!t?.title) continue;
      const artist = (t.subtitle || 'Unknown Artist').replace(/\u00a0/g, ' ').trim();
      tracks.push({
        spotifyId: t.uri || `sp_pub_${tracks.length}`,
        title: t.title.trim(),
        artist,
        cover,
        durationSec: Math.round((t.duration || 210000) / 1000),
      });
    }
  } else if (kind === 'track' && (entity.name || entity.title)) {
    const artist =
      (entity.artists || []).map((a) => a.name).filter(Boolean).join(', ') ||
      entity.subtitle ||
      'Unknown Artist';
    tracks.push({
      spotifyId,
      title: (entity.name || entity.title)!.trim(),
      artist: artist.replace(/\u00a0/g, ' ').trim(),
      cover,
      durationSec: Math.round((entity.duration || 210000) / 1000),
    });
  }

  if (tracks.length === 0) {
    throw new Error('This Spotify playlist appears to be empty or private.');
  }

  return { kind, name, cover, tracks };
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Spotify connected to Vishal Wave! This window will close automatically.'
    : 'Spotify authentication could not complete. You can close this window and try again.';

  const fallbackRedirect = success
    ? '/?spotify_sync=1'
    : `/?spotify_error=${encodeURIComponent(errorMessage || 'Spotify authentication failed.')}`;
  const safeRedirectJson = JSON.stringify(fallbackRedirect).replace(/</g, '\\u003c');

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Vishal Wave — Spotify Auth</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0b0a14; color: #fff; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 360px; line-height: 1.5; opacity: 0.9; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        var redirectUrl = ${safeRedirectJson};
        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage(msg, window.location.origin);
            window.close();
            return;
          } catch (e) {}
        }
        window.location.replace(redirectUrl);
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

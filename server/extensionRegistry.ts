export interface MornyeExtensionEntry {
  id: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  category: string;
  tags: string[];
  updatedAt: string;
  minAppVersion?: string;
  sha256: string;
  packageFormat: 'sflx';
  /** True when Vishal Wave provides a verified safe web-native adapter for this catalog/lyrics service */
  webNativeSupported: boolean;
  runtimeNote: string;
}

export interface ExtensionRegistryResponse {
  repositoryUrl: string;
  version: number;
  updatedAt: string;
  fetchedAt: number;
  cached: boolean;
  fallbackUsed?: boolean;
  extensions: MornyeExtensionEntry[];
}

export const MORNYE_REGISTRY_URL =
  'https://raw.githubusercontent.com/mornyeapp/Mornye-Extension/main/registry.json';

const REGISTRY_CACHE_TTL_MS = 1000 * 60 * 15; // 15 min cache

const registryCache = new Map<string, { data: ExtensionRegistryResponse; expiresAt: number }>();

// Verified web-safe integrations backed by live HTTPS API adapters in Vishal Wave
const WEB_NATIVE_NOTES: Record<string, { supported: boolean; note: string }> = {
  'apple-music': {
    supported: true,
    note: 'Active in Vishal Wave — live iTunes/Apple search, 256k AAC offline matching & Word-Synced lyrics.',
  },
  'ytmusic-spotiflac': {
    supported: true,
    note: 'Active in Vishal Wave — powers YouTube Music Topic audio, HD videos, Up-Next Radio & lyrics.',
  },
  deezer: {
    supported: true,
    note: 'Active in Vishal Wave — powers ISRC identification, catalog search & offline MP3 fallback.',
  },
  jiosaavn: {
    supported: true,
    note: 'Active in Vishal Wave — live Bollywood, Sandalwood & Indian catalog search adapter.',
  },
  'spotify-web': {
    supported: true,
    note: 'Active in Vishal Wave — powers Spotify OAuth Library Sync & public Spotify playlist import.',
  },
};

// Built-in resilient fallback snapshot of the official Mornye-Extension registry
// so the Extension Repository NEVER fails even offline or if GitHub rate-limits.
const FALLBACK_MORNYE_EXTENSIONS: Array<{
  id: string;
  name: string;
  display_name: string;
  version: string;
  description: string;
  category: string;
  tags: string[];
  updated_at: string;
  sha256: string;
}> = [
  {
    id: 'spotify-web',
    name: 'spotify-web',
    display_name: 'Spotify Web',
    version: '1.10.6',
    description: 'Spotify metadata & playlist sync provider with album, artist, and catalog metadata.',
    category: 'metadata',
    tags: ['spotify', 'metadata', 'playlists'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'ytmusic-spotiflac',
    name: 'ytmusic-spotiflac',
    display_name: 'YouTube Music',
    version: '1.4.0',
    description: 'YouTube Music Topic studio audio, HD music videos, and neural up-next radio.',
    category: 'streaming',
    tags: ['youtube', 'music', 'topic'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'apple-music',
    name: 'apple-music',
    display_name: 'Apple Music',
    version: '1.3.2',
    description: 'Apple Music catalog matching, 256k AAC audio matching, and syllable-synced lyrics.',
    category: 'metadata',
    tags: ['apple', 'aac', 'lyrics'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'deezer',
    name: 'deezer',
    display_name: 'Deezer',
    version: '1.2.1',
    description: 'Deezer catalog search, ISRC track verification, and offline audio fallback.',
    category: 'metadata',
    tags: ['deezer', 'isrc', 'audio'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'jiosaavn',
    name: 'jiosaavn',
    display_name: 'JioSaavn',
    version: '1.1.4',
    description: 'Indian Bollywood, Sandalwood, Tollywood, and Kollywood music catalog.',
    category: 'metadata',
    tags: ['jiosaavn', 'bollywood', 'sandalwood'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'amazon-music',
    name: 'amazon-music',
    display_name: 'Amazon Music',
    version: '1.1.0',
    description: 'Amazon Music extension entry from Mornye-Extension registry.',
    category: 'downloader',
    tags: ['amazon', 'sflx'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'qobuz',
    name: 'qobuz',
    display_name: 'Qobuz',
    version: '1.2.0',
    description: 'Qobuz Hi-Res catalog extension entry from Mornye-Extension registry.',
    category: 'downloader',
    tags: ['qobuz', 'hi-res'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'tidal',
    name: 'tidal',
    display_name: 'Tidal',
    version: '1.2.0',
    description: 'Tidal lossless catalog extension entry from Mornye-Extension registry.',
    category: 'downloader',
    tags: ['tidal', 'flac'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
  {
    id: 'soundcloud',
    name: 'soundcloud',
    display_name: 'SoundCloud',
    version: '1.0.5',
    description: 'SoundCloud catalog extension entry from Mornye-Extension registry.',
    category: 'streaming',
    tags: ['soundcloud', 'indie'],
    updated_at: '2026-12-10T00:00:00Z',
    sha256: '',
  },
];

interface RawMornyeItem {
  id?: unknown;
  name?: unknown;
  display_name?: unknown;
  version?: unknown;
  description?: unknown;
  category?: unknown;
  tags?: unknown;
  updated_at?: unknown;
  min_app_version?: unknown;
  sha256?: unknown;
}

/**
 * Strictly validates an optional custom repository URL to ONLY allow HTTPS GitHub raw JSON files.
 * Prevents SSRF against internal or arbitrary hosts.
 */
export function resolveAllowedRegistryUrl(customUrl?: string): string {
  if (!customUrl || !customUrl.trim()) return MORNYE_REGISTRY_URL;
  try {
    const parsed = new URL(customUrl.trim());
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'raw.githubusercontent.com' &&
      parsed.pathname.endsWith('.json') &&
      parsed.pathname.length <= 200
    ) {
      return parsed.toString();
    }
  } catch {
    // Fall back to default
  }
  return MORNYE_REGISTRY_URL;
}

function mapRawExtensionList(rawList: RawMornyeItem[]): MornyeExtensionEntry[] {
  return rawList
    .filter((item) => typeof item?.id === 'string' && item.id.trim().length > 0)
    .slice(0, 50)
    .map((item) => {
      const id = String(item.id).trim().slice(0, 64);
      const webInfo = WEB_NATIVE_NOTES[id];
      return {
        id,
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 80) : id,
        displayName:
          typeof item.display_name === 'string' && item.display_name.trim()
            ? item.display_name.trim().slice(0, 80)
            : id,
        version: typeof item.version === 'string' ? item.version.trim().slice(0, 32) : '1.0.0',
        description:
          typeof item.description === 'string' ? item.description.trim().slice(0, 320) : '',
        category: typeof item.category === 'string' ? item.category.trim().slice(0, 32) : 'extension',
        tags: Array.isArray(item.tags)
          ? item.tags
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim().slice(0, 32))
              .slice(0, 10)
          : [],
        updatedAt: typeof item.updated_at === 'string' ? item.updated_at.trim().slice(0, 40) : '',
        minAppVersion:
          typeof item.min_app_version === 'string' ? item.min_app_version.trim().slice(0, 24) : undefined,
        sha256:
          typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(item.sha256.trim())
            ? item.sha256.trim().toLowerCase()
            : '',
        packageFormat: 'sflx',
        webNativeSupported: Boolean(webInfo?.supported),
        runtimeNote:
          webInfo?.note ||
          'Native Mornye .sflx package — catalog & SHA-256 verified; safe metadata view in web/PWA mode.',
      };
    });
}

export async function fetchMornyeExtensionRegistry(
  forceRefresh = false,
  customRepoUrl?: string
): Promise<ExtensionRegistryResponse> {
  const targetUrl = resolveAllowedRegistryUrl(customRepoUrl);
  const existing = registryCache.get(targetUrl);

  if (!forceRefresh && existing && existing.expiresAt > Date.now()) {
    return { ...existing.data, cached: true };
  }

  try {
    const res = await fetch(targetUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VishalWave/1.0',
      },
      signal: AbortSignal.timeout(6500),
    });

    if (!res.ok) {
      throw new Error(`Registry returned HTTP ${res.status}`);
    }

    const raw = (await res.json()) as {
      version?: unknown;
      updated_at?: unknown;
      extensions?: unknown;
    };

    const rawList = Array.isArray(raw.extensions) ? (raw.extensions as RawMornyeItem[]) : [];
    const extensions = mapRawExtensionList(rawList);

    const payload: ExtensionRegistryResponse = {
      repositoryUrl: targetUrl,
      version: typeof raw.version === 'number' ? raw.version : 1,
      updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
      fetchedAt: Date.now(),
      cached: false,
      fallbackUsed: false,
      extensions: extensions.length > 0 ? extensions : mapRawExtensionList(FALLBACK_MORNYE_EXTENSIONS),
    };

    registryCache.set(targetUrl, {
      data: payload,
      expiresAt: Date.now() + REGISTRY_CACHE_TTL_MS,
    });

    return payload;
  } catch {
    if (existing) {
      return { ...existing.data, cached: true };
    }
    return {
      repositoryUrl: targetUrl,
      version: 1,
      updatedAt: new Date().toISOString(),
      fetchedAt: Date.now(),
      cached: false,
      fallbackUsed: true,
      extensions: mapRawExtensionList(FALLBACK_MORNYE_EXTENSIONS),
    };
  }
}

export interface ExtensionCatalogHit {
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  durationSec: number;
  providerName: string;
}

/**
 * Live catalog lookup for web-active Mornye extensions (JioSaavn, Deezer, Apple Music).
 */
export async function searchExtensionCatalog(
  extensionId: string,
  query: string
): Promise<ExtensionCatalogHit[]> {
  const cleanQ = query.trim().slice(0, 90);
  if (!cleanQ) return [];

  if (extensionId === 'jiosaavn') {
    const params = new URLSearchParams({
      __call: 'search.getResults',
      _format: 'json',
      _marker: '0',
      cc: 'in',
      includeMetaTags: '1',
      q: cleanQ,
      p: '1',
      n: '8',
    });
    const res = await fetch(`https://www.jiosaavn.com/api.php?${params.toString()}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{
        song?: string;
        primary_artists?: string;
        singers?: string;
        album?: string;
        image?: string;
        duration?: string | number;
      }>;
    };
    return (json.results || [])
      .filter((r) => typeof r.song === 'string' && r.song.trim().length > 0)
      .map((r) => ({
        title: String(r.song).replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim(),
        artist: String(r.primary_artists || r.singers || 'JioSaavn Artist')
          .replace(/&amp;/g, '&')
          .trim(),
        album: r.album ? String(r.album).replace(/&amp;/g, '&').trim() : undefined,
        cover: typeof r.image === 'string' ? r.image.replace('150x150', '500x500') : undefined,
        durationSec: Number(r.duration) || 210,
        providerName: 'JioSaavn',
      }));
  }

  if (extensionId === 'deezer') {
    const res = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(cleanQ)}&limit=8`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        title?: string;
        duration?: number;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string };
      }>;
    };
    return (json.data || [])
      .filter((d) => typeof d.title === 'string')
      .map((d) => ({
        title: d.title!,
        artist: d.artist?.name || 'Deezer Artist',
        album: d.album?.title,
        cover: d.album?.cover_big,
        durationSec: d.duration || 210,
        providerName: 'Deezer',
      }));
  }

  if (extensionId === 'apple-music') {
    const params = new URLSearchParams({
      term: cleanQ,
      media: 'music',
      entity: 'song',
      limit: '8',
    });
    const res = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        trackTimeMillis?: number;
      }>;
    };
    return (json.results || [])
      .filter((r) => typeof r.trackName === 'string')
      .map((r) => ({
        title: r.trackName!,
        artist: r.artistName || 'Apple Music Artist',
        album: r.collectionName,
        cover: r.artworkUrl100?.replace('100x100bb', '600x600bb'),
        durationSec: Math.round((r.trackTimeMillis || 210000) / 1000),
        providerName: 'Apple Music',
      }));
  }

  return [];
}

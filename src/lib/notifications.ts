import { Track } from '../types/music';

export const APP_NOTIFICATION_NAME = 'Vishal Wave';
export const APP_NOTIFICATION_ICON =
  '/assets/aistudio/file_0000000000408211af48af6f7ec0d214_22bc1bc2.png';

/**
 * Strips noisy YouTube suffixes while preserving the Song Name and Movie/Album Name.
 * Example: "Sariyaagi (From \"Mungaru Male 2\") | Official Video 4K" -> "Sariyaagi · Mungaru Male 2"
 */
export function formatCleanNotificationTitle(track: Track): string {
  const raw = (track.title || 'Unknown Song')
    .replace(/\b(official\s*(music\s*)?video|full\s*video|lyrical\s*video|lyric\s*video|audio\s*song|hd|4k|8k|8d\s*audio|dolby\s*atmos|bass\s*boosted|slowed\s*\+?\s*reverb)\b/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\|\s*.*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const fromMatch = raw.match(/\(?\s*from\s+["'“”]?([^"'“”)]+)["'“”]?\)?/i);
  const movieFromTitle = fromMatch?.[1]?.trim();
  const baseTitle = raw
    .replace(/\(?\s*from\s+["'“”]?[^"'“”)]+["'“”]?\)?/gi, '')
    .replace(/\(\s*\)/g, '')
    .trim();

  const movieOrAlbum =
    movieFromTitle ||
    (track.album &&
    track.album.trim().toLowerCase() !== baseTitle.toLowerCase() &&
    !/youtube|topic|official/i.test(track.album)
      ? track.album.trim()
      : '');

  if (movieOrAlbum) {
    return `${baseTitle || track.title} · ${movieOrAlbum}`;
  }
  return baseTitle || track.title;
}

/**
 * Extracts clean movie/album name from "(From \"...\")" in title or track.album.
 */
export function extractSongFromLabel(track: Track): string {
  const rawTitle = track.title || '';
  const fromMatch = rawTitle.match(/[\(\[]\s*from\s+["'“”]?([^"'“”)\]]+)["'“”]?[\)\]]/i);
  const fromTitle = fromMatch?.[1]?.trim();
  if (fromTitle && fromTitle.length >= 2) {
    return fromTitle;
  }

  const baseTitle = rawTitle
    .replace(/\s*[\(\[]\s*from\s+[^)\]]+[\)\]]/gi, '')
    .replace(/\s*\|.*$/g, '')
    .trim()
    .toLowerCase();
  const album = (track.album || '').trim();
  if (
    album &&
    album.length >= 2 &&
    album.toLowerCase() !== baseTitle &&
    !/^(youtube|youtube music|topic|official|various artists|single)$/i.test(album) &&
    !/\b(official\s*audio|official\s*video|-\s*topic)\b/i.test(album)
  ) {
    return album;
  }
  return '';
}

/**
 * Clean concise song title for Android Control Centre / Lock-Screen MediaSession header.
 */
export function formatMediaSessionTitle(track: Track): string {
  const cleaned = (track.title || 'Unknown Song')
    .replace(
      /\s*[\(\[](?:from\s+[^)\]]+|official\s*(?:music\s*|full\s*|lyrical\s*)?(?:video|audio|lyric\s*video|visualizer|hd|4k|song)|full\s*(?:video\s*)?song|lyrical\s*video|lyrics?|audio|hd|4k|8k|hq|8d\s*audio|dolby\s*atmos|bass\s*boosted|slowed\s*\+?\s*reverb|remastered\s*\d*)[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*.*$/g, '')
    .replace(/\s*[-–—]\s*(?:official\s*)?(?:video\s*song|audio\s*song|full\s*song|lyrical\s*video|lyrics?)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || track.title || 'Unknown Song';
}

/**
 * Formats singers / composers cleanly without "- Topic" or "VEVO" noise.
 */
export function formatCleanNotificationArtist(track: Track): string {
  const clean = (track.artist || 'Various Artists')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\bvevo\b/gi, '')
    .replace(/\bofficial\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return clean || 'Various Artists';
}

/**
 * Formats the 2nd notification line so Android lock-screen / shade ALWAYS shows
 * both Singers AND "From <Movie/Album>" even on compact 2-line media controls!
 */
export function formatMediaSessionArtistLine(track: Track): string {
  const singers = formatCleanNotificationArtist(track);
  const fromLabel = extractSongFromLabel(track);
  return fromLabel ? `${singers} · From ${fromLabel}` : singers;
}

/**
 * Formats the 3rd notification line (album) cleanly for players that display it.
 */
export function formatMediaSessionAlbum(track: Track): string {
  const fromLabel = extractSongFromLabel(track);
  return fromLabel ? `From ${fromLabel}` : APP_NOTIFICATION_NAME;
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestReleaseNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Sends a clean OS/PWA notification for new song releases showing ONLY
 * Song/Movie name, Singers, and App name ("Vishal Wave").
 */
export async function sendNewReleaseNotification(track: Track): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const songAndMovie = formatCleanNotificationTitle(track);
  const singers = formatCleanNotificationArtist(track);
  const title = `${songAndMovie}`;
  const body = `${singers} · ${APP_NOTIFICATION_NAME}`;
  const icon = track.thumbnail || APP_NOTIFICATION_ICON;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon,
          badge: APP_NOTIFICATION_ICON,
          tag: `vw-release-${track.id}`,
          silent: false,
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon,
      tag: `vw-release-${track.id}`,
    });
    return true;
  } catch {
    return false;
  }
}

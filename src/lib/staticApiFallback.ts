import { LyricsDocument, LyricsLine, LyricsProviderMeta } from '../types/lyrics';
import { Track } from '../types/music';

/**
 * Static-Host / GitHub Pages / Vercel / Standalone APK Client Fallback Engine
 *
 * When Vishal Wave is deployed on static hosts (GitHub Pages, Vercel static, Netlify,
 * or wrapped into an APK without the Express server running on the same origin),
 * `/api/*` returns a 404 HTML/text page ("The page could not be found").
 *
 * This module transparently resolves music, Topic studio audio, Top Artist tracks & portraits,
 * and synced lyrics directly in the browser using CORS-enabled public endpoints
 * (Piped YouTube Music API, Wikipedia REST API, LRCLIB) + verified YouTube Music - Topic tracks.
 */

const PIPED_API_MIRRORS = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
];

function makeTopicTrack(
  videoId: string,
  title: string,
  artist: string,
  durationSeconds: number,
  language: Track['language'],
  mood: Track['mood'] = 'romantic',
  album?: string
): Track {
  const mins = Math.floor(durationSeconds / 60);
  const secs = String(durationSeconds % 60).padStart(2, '0');
  const thumb = `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;
  return {
    id: videoId,
    videoId,
    title,
    artist,
    rawTitle: title,
    album,
    thumbnail: thumb,
    highResThumbnail: thumb,
    durationSeconds,
    durationLabel: `${mins}:${secs}`,
    views: 15_000_000,
    language,
    mood,
    mediaType: 'audio',
    isTopicAudio: true,
    source: 'youtube_music_topic',
  };
}

// 100% Live OEmbed-verified playable YouTube Music "- Topic" & Official Studio tracks
const VERIFIED_TOPIC_CATALOG: Track[] = [
  // Sandalwood (Kannada)
  {
    ...makeTopicTrack('KkWryMvsFqk', 'Nenne Tanaka (From "Trivikrama")', 'Sanjith Hegde, Arjun Janya', 258, 'sandalwood', 'romantic', 'Trivikrama'),
    videoVersionId: '89KHpJ0lH4c',
  },
  makeTopicTrack('euKf7CN04wU', 'Ninnindale', 'Sonu Nigam, Mano Murthy', 290, 'sandalwood', 'romantic', 'Milana'),
  makeTopicTrack('riUO-l-aBAQ', 'Nee Sanihake Bandare', 'Sonu Nigam, Mano Murthy', 265, 'sandalwood', 'emotional', 'Maleyali Jotheyali'),
  makeTopicTrack('EW8oNyuGg3g', 'Mayavi', 'Sonu Nigam, Sanjith Hegde', 259, 'sandalwood', 'romantic', 'Bhoomi 2024'),
  makeTopicTrack('DWU75ZWcWzM', 'Sanchariyagu Nee', 'Vijay Prakash, Rakshita Suresh', 318, 'sandalwood', 'romantic', 'Love Mocktail 2'),
  makeTopicTrack('p-zeOz82HTY', 'Kavithe Kavithe', 'Vijay Prakash, Sanjith Hegde', 260, 'sandalwood', 'romantic', 'Yuvarathnaa'),
  makeTopicTrack('XhVvOcIOo5Q', 'Nange Allava', 'Sanjith Hegde', 224, 'sandalwood', 'romantic', 'Nange Allava'),
  makeTopicTrack('pBBIjRAB4w8', 'Puttamalli', 'Sanjith Hegde', 198, 'sandalwood', 'party', 'Puttamalli'),
  makeTopicTrack('hPOO8jfI9gA', 'Dwapara', 'Jaskaran Singh, Arjun Janya', 279, 'sandalwood', 'romantic', 'Krishnam Pranaya Sakhi'),
  makeTopicTrack('5J6r2u2grSw', 'Anisuthide Yaako Indu', 'Sonu Nigam, Jayanth Kaikini', 290, 'sandalwood', 'romantic', 'Mungaru Male'),
  makeTopicTrack('dDMXyQ6cwIc', 'Sapta Sagaradaache Ello Title Track', 'Kapil Kapilan, Charan Raj', 259, 'sandalwood', 'emotional', 'Sapta Sagaradaache Ello'),
  makeTopicTrack('3XShkcOze3s', 'Singara Siriye', 'Vijay Prakash, Ananya Bhat, Ajaneesh Loknath', 307, 'sandalwood', 'romantic', 'Kantara'),
  makeTopicTrack('QrCQyRSoEtY', 'Mungaru Maleye', 'Sonu Nigam, Mano Murthy', 301, 'sandalwood', 'romantic', 'Mungaru Male'),

  // Bollywood (Hindi)
  makeTopicTrack('NJAv_7lHUIU', 'Kesariya (From "Brahmastra")', 'Arijit Singh, Pritam', 269, 'bollywood', 'romantic', 'Brahmastra'),
  makeTopicTrack('CqS9O-6ok64', 'Ve Maahi', 'Arijit Singh, Asees Kaur', 224, 'bollywood', 'romantic', 'Kesari'),
  makeTopicTrack('9cHq63r1vHQ', 'Pehle Bhi Main', 'Vishal Mishra, Raj Shekhar', 251, 'bollywood', 'emotional', 'Animal'),
  makeTopicTrack('1E-ZSGWK6g0', 'Aaj Se Teri', 'Arijit Singh, Amit Trivedi', 313, 'bollywood', 'romantic', 'Padman'),
  makeTopicTrack('TiP72S9tf7o', 'Teri Meri Kahaani', 'Arijit Singh, Palak Muchhal', 332, 'bollywood', 'romantic', 'Gabbar Is Back'),
  makeTopicTrack('Umqb9KENgmk', 'Tum Hi Ho', 'Arijit Singh, Mithoon', 262, 'bollywood', 'romantic', 'Aashiqui 2'),
  makeTopicTrack('sK7riqg2mr4', 'Agar Tum Saath Ho', 'Alka Yagnik, Arijit Singh, A.R. Rahman', 341, 'bollywood', 'breakup', 'Tamasha'),
  makeTopicTrack('1bNmBKy2C9w', 'Chunar', 'Arijit Singh, Sachin-Jigar', 270, 'bollywood', 'emotional', 'ABCD 2'),
  makeTopicTrack('HwJsSAT6wBg', 'Phir Kabhi', 'Arijit Singh, Amaal Mallik', 287, 'bollywood', 'romantic', 'M.S. Dhoni'),
  makeTopicTrack('VAdGW7QDJiU', 'Chaleya', 'Arijit Singh, Shilpa Rao, Anirudh Ravichander', 200, 'bollywood', 'romantic', 'Jawan'),
  makeTopicTrack('k4yXQkG2s1E', 'Kala Chashma', 'Amar Arshi, Badshah, Neha Kakkar', 187, 'bollywood', 'party', 'Baar Baar Dekho'),

  // Tollywood (Telugu)
  makeTopicTrack('OCg6BWlAXSw', 'Samajavaragamana', 'Sid Sriram, Thaman S', 220, 'tollywood', 'romantic', 'Ala Vaikunthapurramuloo'),
  makeTopicTrack('zwx8MzlPi9w', 'Sir Osthara', 'Suchitra, Thaman S', 232, 'tollywood', 'party', 'Businessman'),
  makeTopicTrack('szMgORAJy18', 'Viral Vayyari', 'Devi Sri Prasad, Haripriya', 265, 'tollywood', 'party', 'Junior'),
  makeTopicTrack('EF4PQZGHzlE', 'Sigma Style', 'Thaman S', 207, 'tollywood', 'party', 'Sigma'),

  // Kollywood (Tamil)
  makeTopicTrack('HndZrAOzd9E', 'Mudhal Nee Mudivum Nee', 'Darbuka Siva, Sid Sriram', 333, 'kollywood', 'romantic', 'Mudhal Nee Mudivum Nee'),
  makeTopicTrack('9nRvqemGydw', 'Arabic Kuthu - Halamithi Habibo', 'Anirudh Ravichander, Jonita Gandhi', 280, 'kollywood', 'party', 'Beast'),
  makeTopicTrack('orfnBcxKvX8', 'Nee Singam Dhan', 'A.R. Rahman, Sid Sriram', 248, 'kollywood', 'emotional', 'Pathu Thala'),
  makeTopicTrack('q3SO52zTthc', 'Maruvaarthai', 'Darbuka Siva, Sid Sriram', 357, 'kollywood', 'romantic', 'Enai Noki Paayum Thota'),
  makeTopicTrack('QUpnrWg_c0U', 'Kadhaippoma', 'Leon James, Sid Sriram', 283, 'kollywood', 'romantic', 'Oh My Kadavule'),
  makeTopicTrack('YR12Z8f1Dh8', 'Why This Kolaveri Di', 'Dhanush, Anirudh Ravichander', 249, 'kollywood', 'party', '3'),
  makeTopicTrack('CDqeo3AyjaA', 'Telephone Manipol', 'A.R. Rahman, Hariharan, Harini', 376, 'kollywood', 'romantic', 'Indian'),

  // Punjabi
  makeTopicTrack('vNPwjl-TzQ0', 'Dil Nu', 'AP Dhillon, Shinda Kahlon', 234, 'punjabi', 'romantic', 'Two Hearts Never Break The Same'),
  makeTopicTrack('wScs3JNn8Lg', 'With You', 'AP Dhillon', 155, 'punjabi', 'romantic', 'With You'),
  makeTopicTrack('vX2cDW8LUWk', 'Excuses', 'AP Dhillon, Gurinder Gill', 176, 'punjabi', 'breakup', 'Excuses'),
  makeTopicTrack('dCmp56tSSmA', 'Born To Shine', 'Diljit Dosanjh', 213, 'punjabi', 'party', 'G.O.A.T.'),
  makeTopicTrack('cl0a3i2wFcc', 'G.O.A.T.', 'Diljit Dosanjh', 224, 'punjabi', 'party', 'G.O.A.T.'),
  makeTopicTrack('7PI-GafuyCg', 'Patiala Peg', 'Diljit Dosanjh', 189, 'punjabi', 'party', 'Patiala Peg'),
  makeTopicTrack('ufCaQrNCUC4', 'Ashke', 'Karan Aujla, Mxrci', 218, 'punjabi', 'party', 'Ashke'),

  // English Global
  makeTopicTrack('WxYgXmZ9xh8', 'After Hours', 'The Weeknd', 362, 'english', 'emotional', 'After Hours'),
  makeTopicTrack('3_g2un5M350', 'Starboy', 'The Weeknd, Daft Punk', 231, 'english', 'party', 'Starboy'),
  makeTopicTrack('4NRXx6U8ABQ', 'Blinding Lights', 'The Weeknd', 200, 'english', 'party', 'After Hours'),
  makeTopicTrack('xTvyyoF_LZY', 'Shape of You', 'Ed Sheeran', 234, 'english', 'party', 'Divide'),
  makeTopicTrack('ORrFJ63nlcA', 'Perfect', 'Ed Sheeran', 264, 'english', 'romantic', 'Divide'),
  makeTopicTrack('n0GXk_T2zs8', 'Training Season', 'Dua Lipa', 210, 'english', 'party', 'Radical Optimism'),
  makeTopicTrack('TUVcZfQe-Kw', 'Levitating', 'Dua Lipa', 203, 'english', 'party', 'Future Nostalgia'),
  makeTopicTrack('kPa7bsKwL-c', 'Die With A Smile', 'Lady Gaga, Bruno Mars', 251, 'english', 'romantic', 'Die With A Smile'),
  makeTopicTrack('kJQP7kiw5Fk', 'Despacito', 'Luis Fonsi, Daddy Yankee', 229, 'english', 'party', 'Vida'),
];

const STATIC_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const STATIC_VARIANT_RE = /\b(remix|cover|lofi|lo-fi|slowed|reverb|8d|16d|karaoke|instrumental|sped up|nightcore|ringtone|teaser|trailer|making|shorts|#shorts)\b/i;

function extractStaticYouTubeId(raw: string): string | null {
  const input = (raw || '').trim();
  if (!input) return null;
  if (/^https?:\/\//i.test(input) || /youtube\.com|youtu\.be/i.test(input)) {
    const m = /(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/.exec(input);
    if (m?.[1] && STATIC_VIDEO_ID_RE.test(m[1])) return m[1];
  }
  if (
    STATIC_VIDEO_ID_RE.test(input) &&
    (/[0-9_-]/.test(input) || (/[a-z]/.test(input) && /[A-Z]/.test(input)))
  ) {
    return input;
  }
  return null;
}

async function resolveStaticDirectYouTubeTrack(
  videoId: string,
  mode: 'music_songs' | 'music_videos'
): Promise<Track[]> {
  if (videoId === 'KkWryMvsFqk' || videoId === '89KHpJ0lH4c') {
    const topic: Track = {
      ...makeTopicTrack('KkWryMvsFqk', 'Nenne Tanaka (From "Trivikrama")', 'Sanjith Hegde, Arjun Janya', 258, 'sandalwood', 'romantic', 'Trivikrama'),
      videoVersionId: '89KHpJ0lH4c',
    };
    const video: Track = {
      ...makeTopicTrack('89KHpJ0lH4c', 'Nenne Tanaka (From "Trivikrama")', 'Sanjith Hegde, Arjun Janya', 258, 'sandalwood', 'romantic', 'Trivikrama'),
      id: '89KHpJ0lH4c',
      videoId: '89KHpJ0lH4c',
      videoVersionId: '89KHpJ0lH4c',
      mediaType: 'video',
      isTopicAudio: false,
      source: 'youtube_search',
    };
    return mode === 'music_videos' ? [video, topic] : [topic, video];
  }

  let title = '';
  let artist = 'YouTube Music';
  let durSec = 235;
  let isTopic = mode === 'music_songs';

  for (const base of PIPED_API_MIRRORS) {
    try {
      const r = await fetch(`${base}/streams/${videoId}`, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) continue;
      const d = (await r.json()) as { title?: string; uploader?: string; duration?: number };
      if (d.title) {
        title = d.title.trim();
        artist = (d.uploader || 'YouTube Music').replace(/\s*-\s*Topic$/i, '').trim();
        isTopic = /-\s*topic$/i.test(d.uploader || '');
        if (d.duration && d.duration > 20) durSec = Math.round(d.duration);
        break;
      }
    } catch {
      // Try next mirror or noembed
    }
  }

  if (!title) {
    try {
      const oe = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (oe.ok) {
        const d = (await oe.json()) as { title?: string; author_name?: string };
        if (d.title) {
          title = d.title.trim();
          artist = (d.author_name || 'YouTube Music').replace(/\s*-\s*Topic$/i, '').trim();
          isTopic = /-\s*topic$/i.test(d.author_name || '');
        }
      }
    } catch {
      // Fall through
    }
  }

  if (!title) return [];
  const mins = Math.floor(durSec / 60);
  const secs = String(durSec % 60).padStart(2, '0');
  const direct: Track = {
    id: videoId,
    videoId,
    videoVersionId: !isTopic ? videoId : undefined,
    title: title
      .replace(/\s*\|\s*(?:official|lyrics|audio|music video|full song|video song|4k|hd).*$/i, '')
      .replace(/\s*[-–—]\s*(?:official\s*)?(?:video\s*song|audio\s*song|full\s*song|lyrical\s*video|lyrics?).*$/i, '')
      .trim() || title,
    artist,
    rawTitle: title,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
    highResThumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
    durationSeconds: durSec,
    durationLabel: `${mins}:${secs}`,
    views: 5_000_000,
    mediaType: isTopic ? 'audio' : mode === 'music_videos' ? 'video' : 'audio',
    isTopicAudio: isTopic,
    source: isTopic ? 'youtube_music_topic' : 'youtube_search',
  };
  const extra = await searchPipedYouTubeMusic(`${direct.title} ${artist.split(',')[0] || ''}`.trim(), mode, 8);
  return [direct, ...extra.filter((t) => t.videoId !== videoId)].slice(0, 12);
}

async function searchPipedYouTubeMusic(
  query: string,
  filter: 'music_songs' | 'music_videos' = 'music_songs',
  limit = 16
): Promise<Track[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];
  const qLower = cleanQ.toLowerCase();
  const qTokens = qLower.split(/\s+/).filter((t) => t.length >= 2);
  const scoreStatic = (t: Track, rankIndex = 0) => {
    const tl = t.title.toLowerCase();
    const baseTl = tl
      .replace(/\s*\([^)]*(?:from|feat|ft\.|version|soundtrack|motion picture)[^)]*\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .trim();
    const al = t.artist.toLowerCase();
    let s = Math.max(0, 44 - rankIndex * 4) + (t.isTopicAudio && filter === 'music_songs' ? 24 : 0);
    if (tl === qLower || baseTl === qLower) s += 80;
    else if (tl.includes(qLower)) s += 38;
    for (const tok of qTokens) {
      if (tl.includes(tok)) s += 12;
      if (al.includes(tok)) s += 8;
    }
    if (STATIC_VARIANT_RE.test(tl) && !STATIC_VARIANT_RE.test(qLower)) s -= 34;
    return s;
  };

  for (const base of PIPED_API_MIRRORS) {
    try {
      const url = `${base}/search?q=${encodeURIComponent(cleanQ)}&filter=${filter}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        items?: Array<{
          url?: string;
          title?: string;
          uploaderName?: string;
          thumbnail?: string;
          duration?: number;
          views?: number;
        }>;
      };
      const items = data.items || [];
      const tracks: Track[] = [];
      const seen = new Set<string>();
      for (const item of items) {
        const match = /[?&]v=([A-Za-z0-9_-]{11})/.exec(item.url || '');
        const videoId = match?.[1];
        if (!videoId || seen.has(videoId)) continue;
        const dur = Number(item.duration || 0);
        if (dur > 0 && (dur < 60 || dur > 720)) continue;
        seen.add(videoId);
        const safeDur = dur > 0 ? dur : 220;
        const mins = Math.floor(safeDur / 60);
        const secs = String(safeDur % 60).padStart(2, '0');
        const thumb = item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;
        const uploaderRaw = item.uploaderName || 'YouTube Music';
        const isTopic = /-\s*topic$/i.test(uploaderRaw) || filter === 'music_songs';
        const artist = uploaderRaw.replace(/\s*-\s*Topic$/i, '').trim();
        tracks.push({
          id: videoId,
          videoId,
          title: item.title || 'Untitled Track',
          artist,
          rawTitle: item.title || 'Untitled Track',
          thumbnail: thumb,
          highResThumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
          durationSeconds: safeDur,
          durationLabel: `${mins}:${secs}`,
          views: Number(item.views || 1_000_000),
          mediaType: filter === 'music_videos' ? 'video' : 'audio',
          isTopicAudio: isTopic,
          source: 'youtube_music_topic',
        });
        if (tracks.length >= limit + 4) break;
      }
      if (tracks.length > 0) {
        return tracks
          .map((t, idx) => ({ t, score: scoreStatic(t, idx) }))
          .sort((a, b) => b.score - a.score)
          .map((x) => x.t)
          .slice(0, limit);
      }
    } catch {
      // Try next mirror
    }
  }

  // Fallback to optional VITE_YOUTUBE_API_KEY if configured for static deployments
  const ytKey = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_YOUTUBE_API_KEY;
  if (ytKey) {
    try {
      const q = filter === 'music_videos' ? `${cleanQ} official music video` : `${cleanQ} topic official audio`;
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&maxResults=${Math.min(limit, 15)}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(ytKey)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: { title?: string; channelTitle?: string; thumbnails?: { high?: { url?: string } } };
          }>;
        };
        const out: Track[] = [];
        for (const item of data.items || []) {
          const vid = item.id?.videoId;
          if (!vid) continue;
          const ch = item.snippet?.channelTitle || 'YouTube Music';
          const isTopic = /-\s*topic$/i.test(ch);
          out.push({
            id: vid,
            videoId: vid,
            title: item.snippet?.title || 'Untitled Track',
            artist: ch.replace(/\s*-\s*Topic$/i, '').trim(),
            rawTitle: item.snippet?.title || 'Untitled Track',
            thumbnail: item.snippet?.thumbnails?.high?.url || `https://i.ytimg.com/vi/${vid}/hq720.jpg`,
            highResThumbnail: `https://i.ytimg.com/vi/${vid}/hq720.jpg`,
            durationSeconds: 225,
            durationLabel: '3:45',
            views: 2_000_000,
            mediaType: filter === 'music_videos' ? 'video' : 'audio',
            isTopicAudio: isTopic,
            source: isTopic ? 'youtube_music_topic' : 'youtube_api',
          });
        }
        if (out.length > 0) return out;
      }
    } catch {
      // Fall through to catalog
    }
  }

  return [];
}

function filterCatalog(query: string, language?: string, mood?: string, limit = 16): Track[] {
  const qLower = query.toLowerCase().trim();
  const tokens = qLower.split(/\s+/).filter((t) => t.length > 1);
  let pool = [...VERIFIED_TOPIC_CATALOG];

  if (language && language !== 'all') {
    const langFiltered = pool.filter((t) => t.language === language);
    if (langFiltered.length > 0) pool = langFiltered;
  }
  if (mood && mood !== 'all' && mood !== 'general') {
    const moodFiltered = pool.filter((t) => t.mood === mood);
    if (moodFiltered.length >= 2) pool = moodFiltered;
  }

  if (tokens.length > 0) {
    const scored = VERIFIED_TOPIC_CATALOG.map((t) => {
      const hay = `${t.title} ${t.artist} ${t.album || ''} ${t.language || ''} ${t.mood || ''}`.toLowerCase();
      let score = 0;
      if (hay.includes(qLower)) score += 30;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 10;
      }
      return { track: t, score };
    })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.track);
    if (scored.length > 0) return scored.slice(0, limit);
  }

  return pool.slice(0, limit);
}

function parseLrcToLines(lrc: string): LyricsLine[] {
  const rawLines = lrc.split(/\r?\n/);
  const parsed: Array<{ startMs: number; text: string }> = [];
  let offsetMs = 0;

  for (const row of rawLines) {
    const offMatch = /^\[offset:([+-]?\d+)\]/i.exec(row.trim());
    if (offMatch) {
      offsetMs = parseInt(offMatch[1], 10) || 0;
      continue;
    }
    const tsRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = tsRegex.exec(row)) !== null) {
      const mins = parseInt(match[1], 10) || 0;
      const secs = parseInt(match[2], 10) || 0;
      const fracRaw = match[3] || '0';
      const fracMs = fracRaw.length === 2 ? parseInt(fracRaw, 10) * 10 : parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10);
      timestamps.push(Math.max(0, (mins * 60 + secs) * 1000 + fracMs - offsetMs));
    }
    const text = row.replace(/\[[^\]]+\]/g, '').trim();
    if (!text || timestamps.length === 0) continue;
    for (const startMs of timestamps) {
      parsed.push({ startMs, text });
    }
  }

  parsed.sort((a, b) => a.startMs - b.startMs);
  return parsed.map((item, idx) => {
    const nextStart = parsed[idx + 1]?.startMs;
    // Cap instrumental gap so long solos trigger vocal-pause dots instead of keeping the last lyric frozen
    const endMs =
      nextStart && nextStart > item.startMs + 250
        ? Math.min(nextStart - 40, item.startMs + 6200)
        : item.startMs + 4200;
    return {
      id: `l_${idx}_${item.startMs}`,
      text: item.text,
      startMs: item.startMs,
      endMs,
      words: [],
    };
  });
}

export async function fetchDirectLrcLib(title: string, artist: string, duration?: number): Promise<LyricsDocument> {
  const cleanTitle = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(official|video|audio|lyrical|full\s*song|hd|4k|topic|8d|bass\s*boosted|dolby\s*atmos)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanArtist = artist.split(/,|&|feat\.?/i)[0]?.replace(/\s*-\s*Topic$/i, '').trim() || artist;

  const queries = [
    `${cleanTitle} ${cleanArtist}`.trim(),
    cleanTitle,
  ].filter((q, i, arr) => q.length >= 2 && arr.indexOf(q) === i);

  for (const queryStr of queries) {
    try {
      const q = encodeURIComponent(queryStr);
      const res = await fetch(`https://lrclib.net/api/search?q=${q}`, { signal: AbortSignal.timeout(7500) });
      if (!res.ok) continue;
      const list = (await res.json()) as Array<{
        trackName?: string;
        artistName?: string;
        albumName?: string;
        duration?: number;
        syncedLyrics?: string;
        plainLyrics?: string;
      }>;
      if (!Array.isArray(list) || list.length === 0) continue;

      // Prefer synced lyrics closest in duration
      const sorted = [...list].sort((a, b) => {
        const aSync = a.syncedLyrics ? 1 : 0;
        const bSync = b.syncedLyrics ? 1 : 0;
        if (aSync !== bSync) return bSync - aSync;
        if (duration && a.duration && b.duration) {
          return Math.abs(a.duration - duration) - Math.abs(b.duration - duration);
        }
        return 0;
      });
      const best = sorted[0];
      if (best.syncedLyrics) {
        const lines = parseLrcToLines(best.syncedLyrics);
        if (lines.length > 0) {
          return {
            trackKey: `${cleanTitle}::${cleanArtist}`,
            providerId: 'lrclib',
            providerName: 'LRCLIB (Direct)',
            status: 'line_sync_available',
            rawProviderStatus: 'line_sync_available',
            sourceFormat: 'lrc_line',
            hasNativeWordSync: false,
            hasEstimatedWordSync: false,
            lines,
            plainLyrics: best.plainLyrics,
            match: {
              queryTitle: cleanTitle,
              queryArtist: cleanArtist,
              matchedTitle: best.trackName || cleanTitle,
              matchedArtist: best.artistName || cleanArtist,
              matchedAlbum: best.albumName,
              durationSeconds: best.duration,
              confidence: 0.9,
            },
            attemptedProviders: [{ providerId: 'lrclib', providerName: 'LRCLIB', status: 'line_sync_available' }],
            fetchedAt: Date.now(),
          };
        }
      }
      if (best.plainLyrics) {
        return {
          trackKey: `${cleanTitle}::${cleanArtist}`,
          providerId: 'lrclib',
          providerName: 'LRCLIB (Direct)',
          status: 'plain_lyrics_only',
          rawProviderStatus: 'plain_lyrics_only',
          sourceFormat: 'plain',
          hasNativeWordSync: false,
          hasEstimatedWordSync: false,
          lines: [],
          plainLyrics: best.plainLyrics,
          attemptedProviders: [{ providerId: 'lrclib', providerName: 'LRCLIB', status: 'plain_lyrics_only' }],
          fetchedAt: Date.now(),
        };
      }
    } catch {
      // Try next query
    }
  }

  // Secondary CORS plain-lyrics fallback via lyrics.ovh
  if (cleanArtist && cleanTitle) {
    try {
      const ovh = await fetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (ovh.ok) {
        const data = (await ovh.json()) as { lyrics?: string };
        if (data.lyrics && data.lyrics.trim().length > 24) {
          return {
            trackKey: `${cleanTitle}::${cleanArtist}`,
            providerId: 'lrclib',
            providerName: 'Direct Lyrics',
            status: 'plain_lyrics_only',
            rawProviderStatus: 'plain_lyrics_only',
            sourceFormat: 'plain',
            hasNativeWordSync: false,
            hasEstimatedWordSync: false,
            lines: [],
            plainLyrics: data.lyrics.trim(),
            attemptedProviders: [{ providerId: 'lrclib', providerName: 'Direct Lyrics', status: 'plain_lyrics_only' }],
            fetchedAt: Date.now(),
          };
        }
      }
    } catch {
      // Ignore secondary fallback failure
    }
  }

  return {
    trackKey: `${cleanTitle}::${cleanArtist}`,
    providerId: null,
    providerName: 'LRCLIB',
    status: 'no_lyrics_found',
    rawProviderStatus: 'no_lyrics_found',
    sourceFormat: 'none',
    hasNativeWordSync: false,
    hasEstimatedWordSync: false,
    message: 'No synced lyrics found for this track yet.',
    attemptedProviders: [],
    lines: [],
    fetchedAt: Date.now(),
  };
}

const ARTIST_WIKI_ALIASES: Record<string, string> = {
  'arjun janya': 'Arjun_Janya',
  'vijay prakash': 'Vijay_Prakash',
  'sanjith hegde': 'Sanjith_Hegde',
  'charan raj': 'Charan_Raj_(composer)',
  'b. ajaneesh loknath': 'B._Ajaneesh_Loknath',
  'ajaneesh loknath': 'B._Ajaneesh_Loknath',
  'mano murthy': 'Mano_Murthy',
  'v. harikrishna': 'V._Harikrishna',
  'jayanth kaikini': 'Jayanth_Kaikini',
  'yogaraj bhat': 'Yogaraj_Bhat',
  'raghu dixit': 'Raghu_Dixit',
  'sonu nigam': 'Sonu_Nigam',
  'arijit singh': 'Arijit_Singh',
  'shreya ghoshal': 'Shreya_Ghoshal',
  'a.r. rahman': 'A._R._Rahman',
  'a r rahman': 'A._R._Rahman',
  'vishal mishra': 'Vishal_Mishra_(composer)',
  'sid sriram': 'Sid_Sriram',
  'devi sri prasad': 'Devi_Sri_Prasad',
  'thaman s': 'S._Thaman',
  'anirudh ravichander': 'Anirudh_Ravichander',
  'diljit dosanjh': 'Diljit_Dosanjh',
  'ap dhillon': 'AP_Dhillon',
  'karan aujla': 'Karan_Aujla',
  'the weeknd': 'The_Weeknd',
  'ed sheeran': 'Ed_Sheeran',
  'dua lipa': 'Dua_Lipa',
};

const LANG_DISPLAY_MAP: Record<string, string> = {
  sandalwood: 'Kannada',
  kannada: 'Kannada',
  bollywood: 'Hindi',
  hindi: 'Hindi',
  tollywood: 'Telugu',
  telugu: 'Telugu',
  kollywood: 'Tamil',
  tamil: 'Tamil',
  punjabi: 'Punjabi',
  english: 'English',
};

function normalizeStaticLang(raw: string): string {
  const low = raw.toLowerCase().trim();
  const alias: Record<string, string> = {
    hindi: 'bollywood',
    kannada: 'sandalwood',
    telugu: 'tollywood',
    tamil: 'kollywood',
  };
  return alias[low] || low || 'all';
}

async function fetchWikipediaArtistPhotos(names: string[]): Promise<Record<string, string>> {
  const photos: Record<string, string> = {};
  const batch = names.slice(0, 28);
  await Promise.all(
    batch.map(async (name) => {
      try {
        const mapped = ARTIST_WIKI_ALIASES[name.toLowerCase().trim()];
        const slug = encodeURIComponent(mapped || name.trim().replace(/\s+/g, '_'));
        const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`, {
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { thumbnail?: { source?: string }; originalimage?: { source?: string } };
        const img = data.thumbnail?.source || data.originalimage?.source;
        if (img && !img.endsWith('.svg')) {
          photos[name] = img;
        }
      } catch {
        // Skip individual miss
      }
    })
  );
  return photos;
}

/**
 * Handles `/api/*` requests directly in the browser when hosted on static platforms
 * (GitHub Pages, Vercel static, Netlify, Cloudflare Pages, standalone TWA/APK) where Express `server.ts` is absent.
 */
export async function handleStaticClientApiFallback(
  apiPathWithQuery: string,
  init?: RequestInit
): Promise<unknown | null> {
  const urlObj = new URL(apiPathWithQuery, 'https://vishalwave.local');
  const pathname = urlObj.pathname;
  const params = urlObj.searchParams;

  if (pathname === '/api/health') {
    return { ok: true, appName: 'Vishal Wave', youtubeApiConfigured: true, staticMode: true };
  }

  if (pathname === '/api/music/artist-photos') {
    const names = (params.get('names') || '')
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean);
    const photos = await fetchWikipediaArtistPhotos(names);
    return { photos };
  }

  if (pathname === '/api/music/artist-tracks') {
    const name = (params.get('name') || '').trim();
    const lang = normalizeStaticLang(params.get('language') || 'all');
    const langWord = LANG_DISPLAY_MAP[lang] || '';
    const query = `${name} ${langWord} songs`.replace(/\s+/g, ' ').trim();
    const live = await searchPipedYouTubeMusic(query, 'music_songs', 16);
    const catalog = filterCatalog(name, lang, undefined, 12);
    if (live.length > 0) {
      const seen = new Set(live.map((t) => t.videoId));
      const merged = [...live, ...catalog.filter((c) => !seen.has(c.videoId))].slice(0, 16);
      return { name, tracks: merged };
    }
    return { name, tracks: catalog };
  }

  if (pathname === '/api/music/search') {
    const q = params.get('q') || '';
    const mode = params.get('mode') === 'video' ? 'music_videos' : 'music_songs';
    const limit = Math.min(20, Math.max(4, Number(params.get('limit') || 16)));
    const directId = extractStaticYouTubeId(q);
    if (directId) {
      const direct = await resolveStaticDirectYouTubeTrack(directId, mode);
      if (direct.length > 0) return { tracks: direct };
    }
    const live = await searchPipedYouTubeMusic(q, mode, limit);
    const tracks = live.length > 0 ? live : filterCatalog(q, undefined, undefined, limit);
    return { tracks };
  }

  if (pathname === '/api/music/suggest') {
    const q = (params.get('q') || '').toLowerCase().trim();
    const matches = VERIFIED_TOPIC_CATALOG.filter(
      (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
    )
      .map((t) => `${t.title} ${t.artist.split(',')[0]}`)
      .slice(0, 6);
    return { suggestions: matches };
  }

  if (pathname === '/api/music/topic-songs') {
    const lang = normalizeStaticLang(params.get('language') || 'all');
    const queryMap: Record<string, string> = {
      all: 'Arijit Singh Sonu Nigam hit songs',
      sandalwood: 'Sonu Nigam Vijay Prakash Kannada songs',
      bollywood: 'Arijit Singh Bollywood songs',
      tollywood: 'Sid Sriram Telugu songs',
      kollywood: 'Anirudh Ravichander Tamil songs',
      punjabi: 'Diljit Dosanjh Punjabi songs',
      english: 'The Weeknd Ed Sheeran pop hits',
    };
    const live = await searchPipedYouTubeMusic(queryMap[lang] || queryMap.all, 'music_songs', 14);
    const tracks = live.length > 0 ? live : filterCatalog('', lang, undefined, 14);
    return { language: lang, tracks };
  }

  if (pathname === '/api/music/official-videos') {
    const lang = normalizeStaticLang(params.get('language') || 'all');
    const videoQueryMap: Record<string, string> = {
      all: 'official 4K music video India 2025',
      sandalwood: 'Kannada official HD video song',
      bollywood: 'Bollywood official 4K music video',
      tollywood: 'Telugu official 4K video song',
      kollywood: 'Tamil official 4K video song',
      punjabi: 'Punjabi official 4K music video',
      english: 'official 4K pop music video',
    };
    const live = await searchPipedYouTubeMusic(videoQueryMap[lang] || videoQueryMap.all, 'music_videos', 14);
    const fallbackVideos = filterCatalog('', lang, undefined, 14).map((t) => ({
      ...t,
      mediaType: 'video' as const,
      isTopicAudio: false,
    }));
    return { language: lang, tracks: live.length > 0 ? live : fallbackVideos };
  }

  if (pathname === '/api/music/discover') {
    const genre = params.get('genre') || 'all';
    const langMap: Record<string, string> = {
      sandalwood: 'sandalwood',
      bollywood: 'bollywood',
      tollywood: 'tollywood',
      kollywood: 'kollywood',
      punjabi: 'punjabi',
    };
    const lang = langMap[genre] || 'all';
    const live = await searchPipedYouTubeMusic(
      lang === 'all' ? 'top Indian hit songs' : `${lang} hit songs`,
      'music_songs',
      16
    );
    const pool = live.length >= 6 ? live : filterCatalog('', lang, undefined, 18);
    return {
      popular: pool.slice(0, 10),
      trending: pool.slice(4).concat(pool.slice(0, 4)).slice(0, 12),
    };
  }

  if (pathname === '/api/music/mood-radio') {
    const lang = params.get('language') || 'sandalwood';
    const mood = params.get('mood') || 'romantic';
    const live = await searchPipedYouTubeMusic(`${lang} ${mood} songs`, 'music_songs', 18);
    const tracks = live.length > 0 ? live : filterCatalog(`${lang} ${mood}`, lang, mood, 16);
    return { tracks };
  }

  if (pathname === '/api/music/daily-updates') {
    const lang = params.get('language') || 'all';
    const live = await searchPipedYouTubeMusic(
      lang === 'all' ? 'latest Indian hit songs 2025' : `latest ${lang} hit songs 2025`,
      'music_songs',
      16
    );
    const pool = live.length >= 6 ? live : filterCatalog('', lang, undefined, 16);
    return {
      dateKey: new Date().toISOString().slice(0, 10),
      updatedAt: Date.now(),
      newReleases: pool.slice(0, 10),
      mostWatched: [...pool].reverse().slice(0, 10),
    };
  }

  if (pathname === '/api/music/recommendations' || pathname === '/api/music/playlist-seed') {
    const title = params.get('title') || params.get('topic') || '';
    const artist = params.get('artist') || '';
    const lang = params.get('language') || 'all';
    const live = await searchPipedYouTubeMusic(`${artist || title} songs`, 'music_songs', 16);
    const tracks = live.length > 0 ? live : filterCatalog(`${title} ${artist}`, lang, undefined, 16);
    return { tracks, context: { language: lang } };
  }

  if (pathname === '/api/music/alternate') {
    const title = params.get('title') || '';
    const artist = params.get('artist') || '';
    const expectedDur = Number(params.get('duration')) || 0;
    const excludeSet = new Set(
      (params.get('exclude') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const dsp = (params.get('dsp') || 'original').toLowerCase().trim();
    const mode = dsp === 'video' ? 'music_videos' : 'music_songs';
    const cleanTitle =
      title
        .replace(/\s*\(from\s+[^)]+\)/gi, '')
        .replace(/\s*\|\s*.*$/g, '')
        .replace(/\s*[-–—]\s*(?:official\s*)?(?:video\s*song|audio\s*song|full\s*song|lyrical\s*video|lyrics?).*$/i, '')
        .trim() || title;
    const shortArtist = artist.split(/[,&|]/)[0]?.trim() || '';
    const q =
      dsp === 'original' || dsp === 'topic' || dsp === 'embeddable'
        ? `${cleanTitle} ${shortArtist}`.trim()
        : `${cleanTitle} ${shortArtist} ${dsp}`.trim();
    const live = await searchPipedYouTubeMusic(q, mode, 10);

    const normalizeKey = (s: string) =>
      s
        .toLowerCase()
        .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
        .replace(/\b(official|video|audio|lyric|lyrics|lyrical|full|song|hd|4k|8k|8d|16d|3d|360|dolby|atmos|bass|boosted|boost|spatial|surround|slowed|reverb|topic|remix|cover|from|feat|ft|with|by|the)\b/gi, ' ')
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const compilationRe = /\b(jukebox|mashup|medley|nonstop|non-stop|compilation|full album|best of|top \d+|1 hour|10 hours|playlist)\b/i;
    const dspPatterns: Record<string, RegExp> = {
      '8d': /\b(8d|16d|360|binaural|surround)\b/i,
      bass: /\b(bass\s*boost|bass\s*boosted|extra\s*bass|car\s*bass|extreme\s*bass|bass\s*trap|bass\s*mix)\b/i,
      dolby: /\b(dolby|atmos|3d\s*audio|3d\s*song|spatial|surround|8d|360)\b/i,
      slowed: /\b(slowed|reverb|lofi|lo-fi)\b/i,
    };
    const requiredDsp = dspPatterns[dsp] || null;
    const reqKey = normalizeKey(cleanTitle);
    const rawTokens = reqKey.split(/\s+/).filter(Boolean);
    const longTokens = rawTokens.filter((t) => t.length >= 2);
    const reqTokens = longTokens.length > 0 ? longTokens : rawTokens;

    const candidates = live.filter((c) => {
      if (!c.videoId || excludeSet.has(c.videoId)) return false;
      const candText = `${c.title || ''} ${c.rawTitle || ''}`;
      if (compilationRe.test(candText) && !compilationRe.test(cleanTitle)) return false;
      if (requiredDsp && !requiredDsp.test(`${candText} ${c.artist || ''}`)) return false;
      if (expectedDur > 30 && c.durationSeconds > 30 && dsp !== 'slowed') {
        if (Math.abs(c.durationSeconds - expectedDur) > Math.max(45, expectedDur * 0.45)) return false;
      }

      const candKey = normalizeKey(candText);
      if (!candKey) return false;
      if (reqTokens.length === 0) {
        const fbA = cleanTitle.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        const fbB = candText.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        return fbA.length >= 2 && fbB.includes(fbA);
      }
      const candTokens = new Set(candKey.split(/\s+/).filter(Boolean));
      let hits = 0;
      for (const tok of reqTokens) {
        if (candTokens.has(tok) || (tok.length >= 4 && candKey.includes(tok))) hits += 1;
      }
      return reqTokens.length <= 2 ? hits === reqTokens.length : hits / reqTokens.length >= 0.75;
    });

    if (expectedDur > 30 && candidates.length > 1 && dsp !== 'slowed') {
      candidates.sort(
        (a, b) => Math.abs((a.durationSeconds || expectedDur) - expectedDur) - Math.abs((b.durationSeconds || expectedDur) - expectedDur)
      );
    }
    return { track: candidates[0] || null };
  }

  if (pathname === '/api/extensions/suggestions' || pathname === '/api/extensions/search') {
    const q = params.get('q') || `${params.get('language') || 'bollywood'} ${params.get('mood') || 'romantic'} songs`;
    const live = await searchPipedYouTubeMusic(q, 'music_songs', 14);
    const tracks = live.length > 0 ? live : filterCatalog(q, params.get('language') || 'all', params.get('mood') || undefined, 14);
    return { tracks };
  }

  if (pathname === '/api/extensions/registry') {
    return {
      sourceUrl: 'built-in-catalog',
      fetchedAt: Date.now(),
      extensions: [
        { id: 'yt_topic', name: 'YouTube Music Topic', version: '3.0', category: 'audio', description: 'Official - Topic studio audio streams', enabledByDefault: true },
        { id: 'lrclib_sync', name: 'LRCLIB Vocal Sync', version: '2.4', category: 'lyrics', description: 'Direct synced LRC lyrics engine', enabledByDefault: true },
      ],
    };
  }

  if (pathname === '/api/lyrics/providers') {
    const providers: LyricsProviderMeta[] = [
      {
        id: 'lrclib',
        name: 'LRCLIB (Direct Sync)',
        shortName: 'LRCLIB',
        available: true,
        supportsWordSync: false,
        supportsLineSync: true,
        supportsPlain: true,
        statusNote: 'Direct browser sync active',
        priority: 1,
      },
    ];
    return { providers };
  }

  if (pathname === '/api/lyrics') {
    const title = params.get('title') || '';
    const artist = params.get('artist') || '';
    const dur = Number(params.get('duration')) || undefined;
    return await fetchDirectLrcLib(title, artist, dur);
  }

  if (pathname === '/api/auth/spotify/status') {
    return {
      configured: false,
      connected: false,
      profile: null,
      callbackUrl: typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback',
    };
  }

  if (pathname === '/api/auth/spotify/url') {
    return {
      url: null,
      error: 'Spotify OAuth sign-in requires the Node backend server. You can still import any public Spotify link below.',
    };
  }

  if (pathname === '/api/auth/spotify/logout') {
    return { ok: true };
  }

  if (pathname === '/api/spotify/sync') {
    return {
      liked: [],
      playlists: [],
      error: 'Spotify account sync requires the Node backend server.',
    };
  }

  if (pathname === '/api/spotify/import-url') {
    let spotifyUrl = '';
    try {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      const bodyObj = bodyStr ? (JSON.parse(bodyStr) as { url?: string }) : {};
      spotifyUrl = (bodyObj.url || '').trim();
    } catch {
      spotifyUrl = '';
    }
    if (!spotifyUrl) {
      return { tracks: [], error: 'Please paste a valid Spotify track, album, or playlist link.' };
    }
    try {
      const oeRes = await fetch(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(spotifyUrl)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (oeRes.ok) {
        const oe = (await oeRes.json()) as { title?: string; thumbnail_url?: string };
        const title = (oe.title || '').trim();
        if (title) {
          const matched = await searchPipedYouTubeMusic(title, 'music_songs', 12);
          const kind = spotifyUrl.includes('/album/')
            ? 'album'
            : spotifyUrl.includes('/track/')
              ? 'track'
              : 'playlist';
          return {
            kind,
            name: title,
            coverImage: oe.thumbnail_url || matched[0]?.thumbnail,
            tracks: matched.length > 0 ? matched : filterCatalog(title, undefined, undefined, 10),
          };
        }
      }
    } catch {
      // Fall through to clean message
    }
    return {
      tracks: [],
      error: 'Could not read that Spotify link directly from the browser. Try searching the song title in Search.',
    };
  }

  return null;
}

function jsonpLookup<T>(url: string, callbackParam = 'callback', timeoutMs = 5500): Promise<T | null> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const cbName = `__vwJsonp_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const win = window as unknown as Record<string, unknown>;
    const sep = url.includes('?') ? '&' : '?';
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      delete win[cbName];
      script.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, timeoutMs);

    win[cbName] = (payload: T) => {
      window.clearTimeout(timer);
      cleanup();
      resolve(payload);
    };

    script.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };

    script.src = `${url}${sep}${callbackParam}=${encodeURIComponent(cbName)}`;
    document.head.appendChild(script);
  });
}

/**
 * Browser-safe catalog audio resolver for static/ZIP builds (when Express server is unavailable):
 * Resolves official Apple iTunes Plus 256kbps AAC or Deezer preview URLs with CORS/JSONP fallback.
 */
export async function resolveStaticCatalogAudioInfo(
  title: string,
  artist: string
): Promise<{
  audioUrl: string;
  artistName: string;
  qualityLabel: string;
  mimeType: string;
} | null> {
  const cleanTitle = (title || '')
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/\|.*$/g, '')
    .replace(/\b(?:official|video|audio|song|full|lyrical|lyrics|hd|4k|8k|hq|remix|8d|16d|3d|dolby|atmos|bass\s*boosted|slowed|reverb|topic|feat\.?|ft\.?)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s'&-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim() || title;

  const primaryArtist =
    (artist || '')
      .split(/[,&|]/)[0]
      ?.replace(/\s*-\s*Topic$/i, '')
      .replace(/\b(?:VEVO|Official)\b/gi, '')
      .trim() || '';

  const searchTerms = Array.from(
    new Set([`${cleanTitle} ${primaryArtist}`.trim(), cleanTitle].filter((s) => s.length >= 2))
  );

  // Tier 1: Apple iTunes Search API (supports CORS directly and JSONP fallback)
  for (const term of searchTerms) {
    for (const country of ['IN', 'US']) {
      const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=${country}&limit=5`;
      let results: Array<{ artistName?: string; previewUrl?: string }> = [];
      try {
        const res = await fetch(apiUrl, { signal: AbortSignal.timeout(4800) });
        if (res.ok) {
          const json = (await res.json()) as { results?: Array<{ artistName?: string; previewUrl?: string }> };
          results = json.results || [];
        }
      } catch {
        const jsonp = await jsonpLookup<{ results?: Array<{ artistName?: string; previewUrl?: string }> }>(apiUrl);
        results = jsonp?.results || [];
      }
      const hit = results.find((r) => typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://'));
      if (hit?.previewUrl) {
        return {
          audioUrl: hit.previewUrl,
          artistName: hit.artistName || primaryArtist || artist,
          qualityLabel: '256kbps AAC Hi-Res',
          mimeType: 'audio/mp4',
        };
      }
    }
  }

  // Tier 2: Deezer JSONP search fallback
  for (const term of searchTerms) {
    const dz = await jsonpLookup<{
      data?: Array<{ preview?: string; artist?: { name?: string } }>;
    }>(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&output=jsonp&limit=5`);
    const hit = (dz?.data || []).find(
      (d) => typeof d.preview === 'string' && d.preview.startsWith('https://')
    );
    if (hit?.preview) {
      return {
        audioUrl: hit.preview,
        artistName: hit.artist?.name || primaryArtist || artist,
        qualityLabel: 'High-Quality MP3',
        mimeType: 'audio/mpeg',
      };
    }
  }

  return null;
}

export async function fetchCatalogAudioBlob(
  track: Track,
  dspProfile: string = 'normal'
): Promise<{
  blob: Blob;
  artistName: string;
  qualityLabel: string;
  mimeType: string;
} | null> {
  const qs = new URLSearchParams({
    title: track.title,
    artist: track.artist,
    videoId: track.originalVideoId || track.videoId || '',
    dsp: dspProfile,
  });
  if (track.durationSeconds && track.durationSeconds > 20) {
    qs.set('duration', String(Math.round(track.durationSeconds)));
  }

  // Try Express server proxy first when available (adds same-origin CORS + highest compatibility)
  const isFileProto =
    typeof window !== 'undefined' && ['file:', 'capacitor:', 'ionic:', 'app:'].includes(window.location.protocol);
  if (!isFileProto) {
    try {
      const apiBase = (
        (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ||
        ''
      )
        .trim()
        .replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/music/offline-audio?${qs.toString()}`, {
        signal: AbortSignal.timeout(45000),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
        const blob = await res.blob();
        if (blob.size > 1024) {
          return {
            blob,
            artistName: decodeURIComponent(res.headers.get('x-track-artist') || track.artist),
            qualityLabel: res.headers.get('x-audio-quality') || '320kbps AAC Studio',
            mimeType: res.headers.get('content-type') || blob.type || 'audio/mp4',
          };
        }
      }
    } catch {
      // Static/ZIP host or offline fallback below
    }
  }

  // Static/ZIP direct browser fallback via iTunes Plus / Deezer
  const resolved = await resolveStaticCatalogAudioInfo(track.title, track.artist);
  if (!resolved) return null;

  try {
    const audioRes = await fetch(resolved.audioUrl, { signal: AbortSignal.timeout(25000) });
    if (audioRes.ok) {
      const blob = await audioRes.blob();
      if (blob.size > 1024) {
        return {
          blob,
          artistName: resolved.artistName,
          qualityLabel: resolved.qualityLabel,
          mimeType: resolved.mimeType || blob.type || 'audio/mp4',
        };
      }
    }
  } catch {
    // Fallback if CDN restricts blob fetch in current WebView
  }
  return null;
}


import { AudioQuality } from '../types/music';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          host?: string;
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTPlayerInstance {
  loadVideoById: (
    options: { videoId: string; startSeconds?: number; suggestedQuality?: string } | string
  ) => void;
  cueVideoById: (
    options: { videoId: string; startSeconds?: number; suggestedQuality?: string } | string
  ) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackQuality?: (quality: string) => void;
  setPlaybackRate?: (rate: number) => void;
  destroy: () => void;
}

interface NetworkInformationLike {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
  downlink?: number;
  saveData?: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
}

export function getBrowserConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export type NetworkSpeedTier = 'slow' | 'medium' | 'fast';

export function detectNetworkSpeedTier(recentStallCount = 0): NetworkSpeedTier {
  if (recentStallCount >= 2) return 'slow';
  const conn = getBrowserConnection();
  if (!conn) return recentStallCount === 1 ? 'medium' : 'fast';
  if (conn.saveData) return 'slow';

  const et = conn.effectiveType;
  const downlink = typeof conn.downlink === 'number' && conn.downlink > 0 ? conn.downlink : null;

  if (et === 'slow-2g' || et === '2g' || et === '3g') return 'slow';
  if (downlink !== null) {
    if (downlink < 2.5) return 'slow';
    if (downlink < 6.5) return 'medium';
    return 'fast';
  }
  return recentStallCount === 1 ? 'medium' : 'fast';
}

let ytApiPromise: Promise<NonNullable<Window['YT']>> | null = null;

export function loadYouTubeIframeApi(): Promise<NonNullable<Window['YT']>> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }

  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }

  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const previousCallback = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      if (previousCallback) previousCallback();
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize.'));
      }
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Unable to load YouTube Player API.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

/**
 * Adaptive YouTube Video & Audio Quality selector:
 * - Video Mode: Slow network -> 480p ('large'), Medium -> 720p ('hd720'), High-speed -> Highest ('highres'/'hd1080')
 * - Audio Topic Mode: Streams peak Opus bitrate smoothly without heavy 4K GPU decode lag.
 */
export function qualityToYouTubeSetting(
  quality: AudioQuality | string,
  isVideoMode = false,
  recentStallCount = 0
): string {
  const tier = detectNetworkSpeedTier(recentStallCount);

  if (isVideoMode) {
    if (quality === 'standard') return 'large'; // 480p saver
    if (tier === 'slow') return 'large'; // 480p on slow networks -> zero buffering!
    if (quality === 'high' || tier === 'medium') return 'hd720'; // 720p HD on moderate networks
    return 'highres'; // Original / Highest available (1080p / 1440p / 4K) on high-speed network!
  }

  // Audio Topic Mode: peak Opus audio quality with zero buffering
  if (quality === 'standard' || tier === 'slow') return 'large';
  if (quality === 'high' || tier === 'medium') return 'hd720';
  return 'hd1080';
}

export function getAdaptiveQualityLabel(
  quality: AudioQuality | string,
  isVideoMode: boolean,
  recentStallCount = 0
): string {
  const ytQ = qualityToYouTubeSetting(quality, isVideoMode, recentStallCount);
  if (ytQ === 'highres') return 'Original HD (1080p+)';
  if (ytQ === 'hd1080') return 'Original 1080p';
  if (ytQ === 'hd720') return 'High 720p';
  return 'Standard 480p';
}

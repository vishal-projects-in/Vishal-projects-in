import {
  AlertCircle,
  AlignLeft,
  Check,
  ChevronDown,
  Crosshair,
  Loader2,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getVocalSyncSnapshot, VocalSyncSnapshot } from '../lib/vocalAlignment';
import {
  getSyncStatusLabel,
  KineticCameraMode,
  KineticColorTheme,
  KineticNeonGlow,
  KineticRgbEffect,
  LyricsDocument,
  LyricsLine,
  LyricsProviderId,
  LyricsProviderMeta,
  LyricsSettings,
  LyricsSyncStatus,
  LyricsWord,
} from '../types/lyrics';
import { Track } from '../types/music';

interface KineticLyricsStageProps {
  track: Track | null;
  lyricsDoc: LyricsDocument | null;
  loading: boolean;
  providers: LyricsProviderMeta[];
  manualProviderOverride: LyricsProviderId | null;
  lyricsSettings: LyricsSettings;
  isPlaying: boolean;
  duration: number;
  getPreciseCurrentTimeMs: () => number;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onSelectProvider: (id: LyricsProviderId | 'auto') => void;
  onTryAnotherSource: () => void;
  onUpdateLyricsSettings: (next: LyricsSettings) => void;
  onOpenLyricsSettings: () => void;
}

// Reference-video vibrant neon editorial palettes (pure white + vivid high-contrast accents)
const PALETTES: Record<KineticColorTheme, string[]> = {
  neon_video: [
    '#22ff44', // Electric Lime (like "Kesa" in video)
    '#ff2d6b', // Hot Pink/Coral (like "Mein")
    '#2563ff', // Vivid Cobalt Blue (like "Mein" / "MAN")
    '#ffe600', // Canary Yellow (like "Surat" / "Ye kehne")
    '#ff22cc', // Neon Magenta (like "Mein jese")
    '#ff6a1a', // Vivid Orange (like "Whatever" / "Karu")
    '#38bdf8', // Electric Sky (like "AAYE")
    '#ef233c', // Crimson Red
  ],
  rgb_chromatic: ['#ff1744', '#00e5ff', '#39ff14', '#ffea00', '#d500f9', '#ff6d00'],
  cyber_vivid: ['#00f5ff', '#ff2a9d', '#b84dff', '#39ff14', '#ffb703', '#ff4d6d'],
  high_contrast: ['#ffffff', '#ffe600', '#00f0ff', '#ff3366', '#ffffff'],
  song_sync: [
    'var(--vw-primary)',
    'var(--vw-tertiary)',
    'var(--vw-secondary)',
    '#ffffff',
    '#ffe600',
  ],
};

type CameraPreset = {
  rotZ: number;
  rotX: number;
  rotY: number;
  scale: number;
  shiftX: number;
  shiftY: number;
  enterClass: string;
  whipClass: string;
};

const CAMERA_PRESETS: CameraPreset[] = [
  {
    rotZ: -4,
    rotX: 8,
    rotY: -6,
    scale: 1.05,
    shiftX: 0,
    shiftY: 0,
    enterClass: 'kinetic-enter-slam',
    whipClass: 'kinetic-camera-whip-left',
  },
  {
    rotZ: -14,
    rotX: 12,
    rotY: 16,
    scale: 1.09,
    shiftX: -8,
    shiftY: 4,
    enterClass: 'kinetic-enter-flip',
    whipClass: 'kinetic-camera-whip-90',
  },
  {
    rotZ: 11,
    rotX: -9,
    rotY: -16,
    scale: 1.07,
    shiftX: 8,
    shiftY: -4,
    enterClass: 'kinetic-enter-slide',
    whipClass: 'kinetic-camera-whip-right',
  },
  {
    rotZ: -7,
    rotX: 16,
    rotY: 10,
    scale: 1.11,
    shiftX: 0,
    shiftY: 6,
    enterClass: 'kinetic-enter-slam',
    whipClass: 'kinetic-camera-whip-left',
  },
  {
    rotZ: 15,
    rotX: 11,
    rotY: -12,
    scale: 1.06,
    shiftX: -6,
    shiftY: -6,
    enterClass: 'kinetic-enter-flip',
    whipClass: 'kinetic-camera-whip-90',
  },
  {
    rotZ: -10,
    rotX: -12,
    rotY: 16,
    scale: 1.09,
    shiftX: 6,
    shiftY: 4,
    enterClass: 'kinetic-enter-slide',
    whipClass: 'kinetic-camera-whip-right',
  },
];

function hashWordSeed(text: string, idx: number): number {
  let h = idx * 31 + 7;
  for (let i = 0; i < text.length; i++) {
    h = (h * 33 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function statusBadgeColors(status: LyricsSyncStatus): string {
  switch (status) {
    case 'word_sync_available':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40';
    case 'estimated_word_sync':
      return 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40';
    case 'line_sync_available':
      return 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40';
    case 'plain_lyrics_only':
      return 'bg-amber-500/20 text-amber-200 border-amber-400/40';
    case 'provider_unavailable':
      return 'bg-rose-500/20 text-rose-200 border-rose-400/40';
    case 'no_lyrics_found':
    default:
      return 'bg-white/10 text-white/75 border-white/20';
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface KineticRowItem {
  word: LyricsWord;
  wordIndex: number;
  isHero: boolean;
  color: string;
  sizeClass: string;
}

interface KineticPosterLayout {
  /** Optional 90-degree vertical accent word locked flush beside the stacked poster rows (signature Hola Amigo reference style!) */
  verticalPillar: KineticRowItem | null;
  pillarSide: 'left' | 'right';
  rows: KineticRowItem[][];
}

function buildPosterCollageLayout(
  line: LyricsLine,
  lineIndex: number,
  palette: string[],
  fontScale: LyricsSettings['fontScale']
): KineticPosterLayout {
  const words =
    line.words.length > 0
      ? line.words
      : [
          {
            text: line.text,
            startMs: line.startMs,
            endMs: line.endMs,
            isExact: false,
            isEstimated: false,
            emphasis: 0.9,
          },
        ];

  const scaleHero =
    fontScale === 'huge'
      ? 'text-[66px] sm:text-[98px]'
      : fontScale === 'large'
        ? 'text-[54px] sm:text-[82px]'
        : 'text-[44px] sm:text-[66px]';
  const scaleMid =
    fontScale === 'huge'
      ? 'text-[42px] sm:text-[60px]'
      : fontScale === 'large'
        ? 'text-[35px] sm:text-[50px]'
        : 'text-[29px] sm:text-[40px]';
  const scaleSmall =
    fontScale === 'huge'
      ? 'text-[28px] sm:text-[38px]'
      : fontScale === 'large'
        ? 'text-[23px] sm:text-[32px]'
        : 'text-[19px] sm:text-[26px]';

  // Pick a punchy short word as a 90° perpendicular vertical pillar on alternating phrases
  let pillarWordIdx = -1;
  if (words.length >= 3 && lineIndex % 2 === 1) {
    const candidateIdx = words.findIndex(
      (w, idx) => idx <= 2 && w.text.length >= 2 && w.text.length <= 8
    );
    if (candidateIdx >= 0) {
      pillarWordIdx = candidateIdx;
    }
  }

  let verticalPillar: KineticRowItem | null = null;
  const rows: KineticRowItem[][] = [];
  let currentRow: KineticRowItem[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const seed = hashWordSeed(w.text, lineIndex * 17 + i);
    const emphasis = w.emphasis ?? 0.55;
    const isHero =
      emphasis >= 0.72 ||
      (words.length <= 3 && i === words.length - 1) ||
      (i > 0 && i % 3 === 0 && w.text.length >= 4);
    const isAccentColor = i === pillarWordIdx || isHero || seed % 3 === 0;
    const color = isAccentColor
      ? palette[(lineIndex * 2 + i + (seed % 3)) % palette.length]
      : '#ffffff';

    const item: KineticRowItem = {
      word: w,
      wordIndex: i,
      isHero,
      color,
      sizeClass:
        i === pillarWordIdx
          ? scaleHero
          : isHero
            ? scaleHero
            : emphasis >= 0.45
              ? scaleMid
              : scaleSmall,
    };

    if (i === pillarWordIdx) {
      verticalPillar = item;
      continue;
    }

    if (isHero) {
      if (currentRow.length > 0) {
        rows.push(currentRow);
        currentRow = [];
      }
      rows.push([item]);
    } else {
      currentRow.push(item);
      if (
        currentRow.length >= 3 ||
        currentRow.reduce((sum, x) => sum + x.word.text.length, 0) > 14
      ) {
        rows.push(currentRow);
        currentRow = [];
      }
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  return {
    verticalPillar,
    pillarSide: lineIndex % 4 === 1 ? 'left' : 'right',
    rows,
  };
}

function buildTextShadow(
  color: string,
  isCurrentWord: boolean,
  neonGlow: KineticNeonGlow,
  rgbEffect: KineticRgbEffect
): string {
  const shadows: string[] = [];

  if (rgbEffect === 'intense') {
    shadows.push('-3px 0 0 rgba(0,245,255,0.85)', '3px 0 0 rgba(255,23,68,0.85)');
  } else if (rgbEffect === 'subtle' && isCurrentWord) {
    shadows.push('-1.5px 0 0 rgba(0,245,255,0.65)', '1.5px 0 0 rgba(255,29,98,0.65)');
  }

  if (neonGlow === 'max') {
    if (isCurrentWord) {
      shadows.push(
        '0 0 8px rgba(255,255,255,0.75)',
        `0 0 24px ${color}`,
        `0 0 52px ${color}cc`
      );
    } else {
      shadows.push(`0 0 18px ${color}88`);
    }
  } else if (neonGlow === 'soft') {
    if (isCurrentWord) {
      shadows.push(`0 0 26px ${color}aa`);
    } else {
      shadows.push(`0 0 10px ${color}44`);
    }
  }

  shadows.push('0 10px 26px rgba(0,0,0,0.95)');
  return shadows.join(', ');
}

const TRACK_OFFSETS_STORAGE_KEY = 'vishalwave_lyrics_track_offsets_v1';

function readTrackOffsetMs(trackId: string | undefined): number {
  if (!trackId) return 0;
  try {
    const raw = localStorage.getItem(TRACK_OFFSETS_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[trackId];
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function saveTrackOffsetMs(trackId: string | undefined, offsetMs: number): void {
  if (!trackId) return;
  try {
    const raw = localStorage.getItem(TRACK_OFFSETS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    if (offsetMs === 0) delete map[trackId];
    else map[trackId] = Math.max(-8000, Math.min(8000, Math.round(offsetMs)));
    const keys = Object.keys(map);
    if (keys.length > 120) {
      for (const k of keys.slice(0, keys.length - 120)) delete map[k];
    }
    localStorage.setItem(TRACK_OFFSETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export const KineticLyricsStage = React.memo(function KineticLyricsStage({
  track,
  lyricsDoc,
  loading,
  providers,
  manualProviderOverride,
  lyricsSettings,
  isPlaying,
  duration,
  getPreciseCurrentTimeMs,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onSelectProvider,
  onTryAnotherSource,
  onUpdateLyricsSettings,
  onOpenLyricsSettings,
}: KineticLyricsStageProps) {
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [effectsMenuOpen, setEffectsMenuOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [trackOffsetMs, setTrackOffsetMs] = useState<number>(() => readTrackOffsetMs(track?.id));
  const [syncFlashMsg, setSyncFlashMsg] = useState<string | null>(null);

  useEffect(() => {
    setTrackOffsetMs(readTrackOffsetMs(track?.id));
  }, [track?.id]);

  const totalOffsetMs = lyricsSettings.syncOffsetMs + trackOffsetMs;
  const rgbEffect: KineticRgbEffect = lyricsSettings.rgbEffect ?? 'subtle';
  const neonGlow: KineticNeonGlow = lyricsSettings.neonGlow ?? 'soft';
  const cameraMode: KineticCameraMode = lyricsSettings.cameraMode ?? 'whip_90';
  const bgBlurPx = typeof lyricsSettings.bgBlurPx === 'number' ? lyricsSettings.bgBlurPx : 10;

  const updatePerTrackOffset = (nextTrackOffset: number) => {
    const clamped = Math.max(-8000, Math.min(8000, Math.round(nextTrackOffset)));
    setTrackOffsetMs(clamped);
    saveTrackOffsetMs(track?.id, clamped);
    lastDiscreteKeyRef.current = '';
  };

  const handleSyncLineToCurrentVocal = (lineStartMs: number) => {
    const rawMs = getPreciseCurrentTimeMs();
    const desiredTotalOffset = Math.round(lineStartMs - rawMs);
    const nextTrackOffset = desiredTotalOffset - lyricsSettings.syncOffsetMs;
    updatePerTrackOffset(nextTrackOffset);
    setSyncFlashMsg(
      `Synced to vocal (${desiredTotalOffset >= 0 ? '+' : ''}${(desiredTotalOffset / 1000).toFixed(2)}s)`
    );
    window.setTimeout(() => setSyncFlashMsg(null), 2200);
  };

  const [syncState, setSyncState] = useState<{
    snapshot: VocalSyncSnapshot;
    timeSec: number;
  }>(() => ({
    snapshot: getVocalSyncSnapshot(lyricsDoc, getPreciseCurrentTimeMs() + totalOffsetMs),
    timeSec: getPreciseCurrentTimeMs() / 1000,
  }));

  const activeWordElRef = useRef<HTMLSpanElement | null>(null);
  const cameraWorldRef = useRef<HTMLDivElement | null>(null);
  const activeScrollLineRef = useRef<HTMLButtonElement | null>(null);
  const lastDiscreteKeyRef = useRef<string>('');
  const lastUiSecRef = useRef<number>(-1);

  const lyricsDocRef = useRef(lyricsDoc);
  const offsetRef = useRef(totalOffsetMs);
  const intensityRef = useRef(lyricsSettings.kineticIntensity);
  const cameraModeRef = useRef(cameraMode);
  lyricsDocRef.current = lyricsDoc;
  offsetRef.current = totalOffsetMs;
  intensityRef.current = lyricsSettings.kineticIntensity;
  cameraModeRef.current = cameraMode;

  // Immediately clear cached discrete key and resync snapshot whenever track or lyricsDoc changes
  useEffect(() => {
    lastDiscreteKeyRef.current = '';
    lastUiSecRef.current = -1;
    const rawMs = getPreciseCurrentTimeMs();
    const effectiveMs = Math.max(0, rawMs + offsetRef.current);
    setSyncState({
      snapshot: getVocalSyncSnapshot(lyricsDoc, effectiveMs),
      timeSec: rawMs / 1000,
    });
  }, [track?.id, lyricsDoc, totalOffsetMs, getPreciseCurrentTimeMs]);

  // 60fps RAF loop anchored strictly to the single audio player's clock
  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        rafId = 0;
        return;
      }

      const rawMs = getPreciseCurrentTimeMs();
      const effectiveMs = Math.max(0, rawMs + offsetRef.current);
      const snap = getVocalSyncSnapshot(lyricsDocRef.current, effectiveMs);
      const discreteKey = `${snap.activeLineIndex}:${snap.activeWordIndex}:${snap.isVocalPause ? 1 : 0}`;
      const uiSec = Math.floor(rawMs / 1000);

      if (activeWordElRef.current && snap.activeWord) {
        const wDur = Math.max(80, snap.activeWord.endMs - snap.activeWord.startMs);
        const p = snap.wordProgress;
        const mult =
          intensityRef.current === 'extreme'
            ? 1.38
            : intensityRef.current === 'subtle'
              ? 0.55
              : 1.0;

        activeWordElRef.current.style.setProperty('--wp', `${Math.round(p * 100)}%`);

        if (wDur > 460) {
          const stretchScale = 1 + Math.sin(p * Math.PI * 0.72) * 0.15 * mult;
          const zPush = Math.round(p * 44 * mult);
          activeWordElRef.current.style.transform = `translate3d(0, 0, ${zPush}px) scale3d(${stretchScale.toFixed(3)}, ${stretchScale.toFixed(3)}, 1)`;
        } else {
          const punch = 1 + (1 - p) * 0.08 * mult;
          activeWordElRef.current.style.transform = `translate3d(0, 0, 16px) scale3d(${punch.toFixed(3)}, ${punch.toFixed(3)}, 1)`;
        }
      }

      if (cameraWorldRef.current && !snap.isVocalPause && snap.activeLineIndex >= 0) {
        const preset = CAMERA_PRESETS[snap.activeLineIndex % CAMERA_PRESETS.length];
        const intensityMult =
          intensityRef.current === 'extreme'
            ? 1.35
            : intensityRef.current === 'subtle'
              ? 0.45
              : 1.0;
        const modeMult =
          cameraModeRef.current === 'extreme'
            ? 1.3
            : cameraModeRef.current === 'smooth'
              ? 0.48
              : 1.0;
        const mult = intensityMult * modeMult;
        const drift = (snap.lineProgress - 0.5) * 7 * mult;
        const rz = (preset.rotZ * mult + drift * 0.45).toFixed(2);
        const rx = (preset.rotX * mult).toFixed(2);
        const ry = (preset.rotY * mult - drift * 0.5).toFixed(2);
        const sc = (
          1 +
          (preset.scale - 1) * mult +
          snap.lineProgress * 0.05 * mult
        ).toFixed(3);
        cameraWorldRef.current.style.transform = `translate3d(${preset.shiftX}px, ${preset.shiftY}px, 0px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale3d(${sc}, ${sc}, 1)`;
      }

      if (discreteKey !== lastDiscreteKeyRef.current || uiSec !== lastUiSecRef.current) {
        lastDiscreteKeyRef.current = discreteKey;
        lastUiSecRef.current = uiSec;
        setSyncState({ snapshot: snap, timeSec: rawMs / 1000 });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      rafId = window.requestAnimationFrame(tick);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [getPreciseCurrentTimeMs]);

  useEffect(() => {
    if (lyricsSettings.displayMode === 'synced_lines' && activeScrollLineRef.current) {
      activeScrollLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [syncState.snapshot.activeLineIndex, lyricsSettings.displayMode]);

  const palette = useMemo(
    () => PALETTES[lyricsSettings.kineticColorTheme] || PALETTES.neon_video,
    [lyricsSettings.kineticColorTheme]
  );

  const sortedProviders = useMemo(
    () => [...providers].sort((a, b) => Number(b.available) - Number(a.available)),
    [providers]
  );

  const { snapshot, timeSec } = syncState;
  const safeDuration = Math.max(duration || track?.durationSeconds || 1, 1);
  const progressPct = Math.min(100, Math.max(0, (timeSec / safeDuration) * 100));

  const activeLine = snapshot.activeLine;
  const previousLine =
    lyricsDoc && snapshot.activeLineIndex > 0
      ? lyricsDoc.lines[snapshot.activeLineIndex - 1]
      : null;

  const revealedWordCount = useMemo(() => {
    if (!activeLine) return 0;
    if (activeLine.words.length === 0) return 1;
    return Math.max(0, snapshot.activeWordIndex + 1);
  }, [activeLine, snapshot.activeWordIndex]);

  const posterLayout = useMemo(() => {
    if (!activeLine) return null;
    return buildPosterCollageLayout(
      activeLine,
      Math.max(0, snapshot.activeLineIndex),
      palette,
      lyricsSettings.fontScale
    );
  }, [activeLine, snapshot.activeLineIndex, palette, lyricsSettings.fontScale]);

  const visiblePoster = useMemo(() => {
    if (!posterLayout || snapshot.isVocalPause || revealedWordCount <= 0) {
      return { pillar: null, rows: [] as Array<{ origRowIdx: number; items: KineticRowItem[] }> };
    }
    const maxWordIdx = revealedWordCount - 1;
    const pillar =
      posterLayout.verticalPillar && posterLayout.verticalPillar.wordIndex <= maxWordIdx
        ? posterLayout.verticalPillar
        : null;
    const rows = posterLayout.rows
      .map((row, origRowIdx) => ({
        origRowIdx,
        items: row.filter((item) => item.wordIndex <= maxWordIdx),
      }))
      .filter((r) => r.items.length > 0)
      .slice(-4);
    return { pillar, rows };
  }, [posterLayout, snapshot.isVocalPause, revealedWordCount]);

  const hasTimedLines = Boolean(lyricsDoc && lyricsDoc.lines.length > 0);
  const hasPlainOnly = Boolean(lyricsDoc && !hasTimedLines && lyricsDoc.plainLyrics);
  const activeStatus: LyricsSyncStatus = lyricsDoc?.status || 'no_lyrics_found';
  const currentPreset =
    CAMERA_PRESETS[Math.max(0, snapshot.activeLineIndex) % CAMERA_PRESETS.length];

  const backdropArt = track?.highResThumbnail || track?.thumbnail;
  const rgbWordClass =
    rgbEffect === 'intense'
      ? 'kinetic-rgb-intense'
      : rgbEffect === 'subtle'
        ? 'kinetic-rgb-subtle'
        : '';

  const renderKineticWord = (item: KineticRowItem, vertical = false) => {
    const isCurrentWord = item.wordIndex === snapshot.activeWordIndex;
    const wordDur = Math.max(80, item.word.endMs - item.word.startMs);
    const enterMs = wordDur < 240 ? 45 : wordDur > 550 ? 95 : 70;
    const blurMs = wordDur < 240 ? 55 : 90;
    const enterClass = lyricsSettings.motionBlurEnabled
      ? 'kinetic-motion-blur'
      : currentPreset.enterClass;

    return (
      <span
        key={`w_${snapshot.activeLineIndex}_${item.wordIndex}`}
        ref={isCurrentWord ? activeWordElRef : undefined}
        className={`inline-block will-change-transform ${rgbWordClass}`}
        style={{
          transformOrigin: 'center center',
          writingMode: vertical ? 'vertical-rl' : undefined,
        }}
      >
        <span
          className={`font-kinetic uppercase inline-block leading-[0.84] tracking-tight ${item.sizeClass} ${enterClass}`}
          style={
            {
              color: item.color,
              opacity: isCurrentWord ? 1 : 0.84,
              transform: vertical ? 'rotate(180deg)' : undefined,
              textShadow: buildTextShadow(item.color, isCurrentWord, neonGlow, rgbEffect),
              transition: 'opacity 120ms ease',
              '--kw-enter-ms': `${enterMs}ms`,
              '--kw-blur-ms': `${blurMs}ms`,
            } as React.CSSProperties
          }
        >
          {item.word.text}
        </span>
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[72] bg-black text-white flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Vocal Synchronized 3D Kinetic Lyrics"
    >
      {/* SLIGHTLY BLURRED ALBUM ART BACKDROP (configurable 0–28px blur, default 10px!) */}
      {backdropArt && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={backdropArt}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-center scale-110 opacity-45 transition-all duration-500"
            style={{
              filter: `blur(${bgBlurPx}px) saturate(1.28) brightness(0.62)`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/58 to-black/88" />
        </div>
      )}

      {/* Subtle dynamic edge glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35 transition-opacity duration-500"
        style={{
          background:
            snapshot.isVocalPause || !isPlaying
              ? 'radial-gradient(60% 45% at 50% 50%, rgba(255,255,255,0.02) 0%, rgba(0,0,0,0.68) 78%)'
              : 'radial-gradient(58% 42% at 50% 50%, color-mix(in srgb, var(--vw-primary) 20%, transparent) 0%, rgba(0,0,0,0.68) 78%)',
        }}
      />

      {/* TOP BAR */}
      <header className="relative z-30 px-4 sm:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-b from-black/90 via-black/65 to-transparent">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lyrics view"
            className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 shrink-0"
          >
            <ChevronDown size={20} />
          </button>

          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate leading-tight">
              {track?.title || 'No Track Selected'}
            </p>
            <p className="text-[11px] text-white/65 truncate">{track?.artist || ''}</p>
          </div>
        </div>

        {/* Dedicated 3D Kinetic / Synced Switcher + Live Style & Effects Button */}
        <div className="flex items-center gap-1.5">
          <div className="p-1 rounded-full bg-white/[0.08] border border-white/15 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() =>
                onUpdateLyricsSettings({ ...lyricsSettings, displayMode: 'kinetic_3d' })
              }
              className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                lyricsSettings.displayMode === 'kinetic_3d'
                  ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Sparkles size={13} />
              3D Kinetic
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateLyricsSettings({ ...lyricsSettings, displayMode: 'synced_lines' })
              }
              className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                lyricsSettings.displayMode === 'synced_lines'
                  ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <AlignLeft size={13} />
              Synced
            </button>
          </div>

          <button
            type="button"
            onClick={() => setEffectsMenuOpen((v) => !v)}
            aria-label="Kinetic 3D Style, RGB, Neon & Blur Effects"
            title="Style, RGB, Neon & Background Blur"
            className={`h-10 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all ${
              effectsMenuOpen
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/90 hover:text-white'
            }`}
          >
            <Palette size={15} />
            <span className="hidden sm:inline">Style &amp; FX</span>
          </button>

          <button
            type="button"
            onClick={onOpenLyricsSettings}
            aria-label="Lyrics & Sync Settings"
            title="Lyrics & Sync Settings"
            className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white/85 hover:text-white shrink-0"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* LIVE IN-STAGE KINETIC 3D STYLE, RGB, NEON & BLUR DRAWER */}
      {effectsMenuOpen && (
        <div
          className="relative z-40 mx-4 sm:mx-6 mb-2 rounded-3xl glass-surface-strong p-4 space-y-3.5 shadow-2xl border border-white/20 max-h-[55vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-white/90 flex items-center gap-1.5">
              <Sparkles size={13} style={{ color: 'var(--vw-tertiary)' }} />
              Kinetic 3D Style &amp; Effects (Live Preview)
            </span>
            <button
              type="button"
              onClick={() => setEffectsMenuOpen(false)}
              aria-label="Close style controls"
              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center text-white/75"
            >
              <X size={14} />
            </button>
          </div>

          {/* Color Palette Presets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-white/65">Color Style</span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'neon_video', label: 'Neon Video' },
                  { id: 'rgb_chromatic', label: 'RGB Neon' },
                  { id: 'cyber_vivid', label: 'Cyber Vivid' },
                  { id: 'high_contrast', label: 'Contrast' },
                  { id: 'song_sync', label: 'Song Sync' },
                ] as Array<{ id: KineticColorTheme; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    onUpdateLyricsSettings({ ...lyricsSettings, kineticColorTheme: t.id })
                  }
                  className={`h-8 rounded-full text-[11px] font-semibold transition-all ${
                    lyricsSettings.kineticColorTheme === t.id
                      ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                      : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.15]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* RGB Split + Neon Text Glow */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-white/65">RGB Split Effect</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'subtle', label: 'Subtle' },
                    { id: 'intense', label: 'Intense RGB' },
                  ] as Array<{ id: KineticRgbEffect; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLyricsSettings({ ...lyricsSettings, rgbEffect: opt.id })}
                    className={`h-8 rounded-full text-[11px] font-semibold ${
                      rgbEffect === opt.id
                        ? 'bg-pulse-gradient text-white'
                        : 'bg-white/[0.08] text-white/75'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-white/65">Neon Text Glow</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'off', label: 'Clean' },
                    { id: 'soft', label: 'Soft Neon' },
                    { id: 'max', label: 'Max Neon' },
                  ] as Array<{ id: KineticNeonGlow; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLyricsSettings({ ...lyricsSettings, neonGlow: opt.id })}
                    className={`h-8 rounded-full text-[11px] font-semibold ${
                      neonGlow === opt.id
                        ? 'bg-pulse-gradient text-white'
                        : 'bg-white/[0.08] text-white/75'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Camera Whip + Font Size + Motion Blur */}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-white/65">3D Camera Whip</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'smooth', label: 'Smooth' },
                    { id: 'whip_90', label: 'Whip' },
                    { id: 'extreme', label: '90° Pro' },
                  ] as Array<{ id: KineticCameraMode; label: string }>
                ).map((cm) => (
                  <button
                    key={cm.id}
                    type="button"
                    onClick={() => onUpdateLyricsSettings({ ...lyricsSettings, cameraMode: cm.id })}
                    className={`h-8 rounded-full text-[10px] font-semibold ${
                      cameraMode === cm.id
                        ? 'bg-pulse-gradient text-white'
                        : 'bg-white/[0.08] text-white/75'
                    }`}
                  >
                    {cm.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-white/65">Text Size</span>
              <div className="grid grid-cols-3 gap-1">
                {(['normal', 'large', 'huge'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onUpdateLyricsSettings({ ...lyricsSettings, fontScale: sz })}
                    className={`h-8 rounded-full text-[10px] font-semibold capitalize ${
                      lyricsSettings.fontScale === sz
                        ? 'bg-pulse-gradient text-white'
                        : 'bg-white/[0.08] text-white/75'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 bg-white/[0.06] rounded-2xl px-3 py-2">
              <span className="text-[11px] font-semibold text-white">Motion Blur</span>
              <button
                type="button"
                role="switch"
                aria-checked={lyricsSettings.motionBlurEnabled}
                onClick={() =>
                  onUpdateLyricsSettings({
                    ...lyricsSettings,
                    motionBlurEnabled: !lyricsSettings.motionBlurEnabled,
                  })
                }
                className={`w-10 h-5 rounded-full p-0.5 shrink-0 ${
                  lyricsSettings.motionBlurEnabled ? 'bg-pulse-gradient' : 'bg-white/20'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    lyricsSettings.motionBlurEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Background Album Blur Slider */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white/75 font-medium">Background Album Blur</span>
              <span className="font-mono text-white/80 tabular-nums">{bgBlurPx}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={28}
              step={1}
              value={bgBlurPx}
              onChange={(e) =>
                onUpdateLyricsSettings({ ...lyricsSettings, bgBlurPx: Number(e.target.value) })
              }
              aria-label="Background blur intensity"
              className="pulse-slider w-full"
              style={{
                background: 'linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))',
              }}
            />
          </div>
        </div>
      )}

      {/* PROVIDER STATUS + SWITCHER STRIP */}
      {lyricsSettings.showStatusBadge && (
        <div className="relative z-30 px-4 sm:px-6 pb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setProviderMenuOpen((v) => !v)}
              className="h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <span>
                Source:{' '}
                {manualProviderOverride
                  ? providers.find((p) => p.id === manualProviderOverride)?.name ||
                    manualProviderOverride
                  : lyricsDoc?.providerName || 'Auto'}
              </span>
              <ChevronDown
                size={13}
                className={providerMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'}
              />
            </button>

            <span
              className={`h-8 px-3 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 ${statusBadgeColors(
                activeStatus
              )}`}
            >
              {loading ? (
                <>
                  <Loader2 size={12} className="animate-spin" />
                  Matching recording…
                </>
              ) : (
                <>
                  {getSyncStatusLabel(activeStatus)}
                  {lyricsDoc?.audioAligned ? ' · Audio Aligned' : ''}
                </>
              )}
            </span>

            {providerMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setProviderMenuOpen(false)}
                />
                <div className="absolute left-0 top-10 z-50 w-72 sm:w-80 max-h-[60vh] overflow-y-auto rounded-2xl bg-[#0d0e17]/95 border border-white/20 shadow-2xl p-2 space-y-1">
                  <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/10">
                    <span className="text-[11px] font-semibold text-white/75">
                      Select Lyrics Provider (Active Sources First)
                    </span>
                    <button
                      type="button"
                      onClick={() => setProviderMenuOpen(false)}
                      className="text-white/60 hover:text-white"
                      aria-label="Close provider menu"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectProvider('auto');
                      setProviderMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between text-xs ${
                      !manualProviderOverride
                        ? 'bg-pulse-gradient text-white font-semibold'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    <span>Auto Smart Priority (Recommended)</span>
                    {!manualProviderOverride && <Check size={14} />}
                  </button>

                  {sortedProviders.map((p) => {
                    const isSelected = manualProviderOverride === p.id;
                    const isActive = lyricsDoc?.providerId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectProvider(p.id);
                          setProviderMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'bg-white/18 text-white'
                            : 'hover:bg-white/[0.08] text-white/85'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                p.available ? 'bg-emerald-400' : 'bg-rose-400/80'
                              }`}
                            />
                            <span className="text-xs font-semibold truncate">{p.name}</span>
                            {isActive && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-white/15 text-white">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-white/50 truncate mt-0.5">
                            {p.available
                              ? p.supportsWordSync
                                ? 'Word & Line Sync'
                                : p.supportsLineSync
                                  ? 'Line Sync'
                                  : 'Plain Lyrics'
                              : 'Requires API Key'}
                          </p>
                        </div>
                        {isSelected && <Check size={14} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {hasTimedLines && (
              <div
                className="h-8 px-1.5 rounded-full bg-white/[0.07] border border-white/12 flex items-center gap-1 text-[11px] font-mono tabular-nums"
                title="Adjust this song's vocal sync timing (saved per song)"
              >
                <button
                  type="button"
                  onClick={() => updatePerTrackOffset(trackOffsetMs - 100)}
                  aria-label="Delay lyrics by 100ms for this song"
                  className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center"
                >
                  <Minus size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => updatePerTrackOffset(0)}
                  title="Tap to reset this song's vocal offset"
                  className="px-1 text-white/85 hover:text-white"
                >
                  {totalOffsetMs >= 0 ? '+' : ''}
                  {(totalOffsetMs / 1000).toFixed(1)}s
                </button>
                <button
                  type="button"
                  onClick={() => updatePerTrackOffset(trackOffsetMs + 100)}
                  aria-label="Advance lyrics by 100ms for this song"
                  className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center"
                >
                  <Plus size={11} />
                </button>
              </div>
            )}

            {hasTimedLines && (
              <button
                type="button"
                onClick={() => {
                  const targetLine =
                    snapshot.activeLine ||
                    (lyricsDoc?.lines.find((l) => l.startMs >= timeSec * 1000) ??
                      lyricsDoc?.lines[0]);
                  if (targetLine) handleSyncLineToCurrentVocal(targetLine.startMs);
                }}
                title="Tap right when the singer starts this line to lock vocal sync"
                className="h-8 px-2.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/35 text-[11px] font-semibold text-cyan-100 inline-flex items-center gap-1"
              >
                <Crosshair size={12} />
                Sync Vocal
              </button>
            )}

            <button
              type="button"
              onClick={onTryAnotherSource}
              disabled={loading || !track}
              className="h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-45"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              Try Another Source
            </button>
          </div>
        </div>
      )}

      {syncFlashMsg && (
        <div className="relative z-30 flex justify-center px-4 pb-1">
          <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200">
            {syncFlashMsg}
          </span>
        </div>
      )}

      {/* MAIN LYRICS STAGE */}
      <div
        className="relative z-10 flex-1 flex items-center justify-center overflow-hidden px-4 sm:px-8"
        onClick={() => {
          if (effectsMenuOpen) {
            setEffectsMenuOpen(false);
            return;
          }
          if (lyricsSettings.displayMode === 'kinetic_3d') {
            setControlsVisible((v) => !v);
          }
        }}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <Loader2 size={34} className="animate-spin text-white/85" />
            <p className="text-sm font-semibold text-white/95">
              Verifying recording &amp; syncing vocal timestamps…
            </p>
            <p className="text-xs text-white/60">
              Checking Apple Music, BetterLyrics, Kugou KRC, NetEase &amp; LRCLIB
            </p>
          </div>
        ) : !hasTimedLines && !hasPlainOnly ? (
          <div className="max-w-md text-center space-y-4 p-6 rounded-3xl bg-black/55 backdrop-blur-md border border-white/15">
            <AlertCircle size={32} className="mx-auto text-white/70" />
            <div className="space-y-1">
              <p className="text-lg font-bold text-white">{getSyncStatusLabel(activeStatus)}</p>
              <p className="text-xs text-white/70 leading-relaxed">
                {lyricsDoc?.message ||
                  'No verified lyrics matched this exact track. Tap Try Another Source to query additional providers.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTryAnotherSource();
                }}
                className="h-10 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <RefreshCw size={13} />
                Try Another Source
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setProviderMenuOpen(true);
                }}
                className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white"
              >
                Pick Provider
              </button>
            </div>
          </div>
        ) : hasPlainOnly ? (
          <div
            className="w-full max-w-2xl h-full overflow-y-auto py-8 px-2 space-y-4 text-center no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200 mb-2">
              Plain Lyrics Only — Timestamps unavailable for this provider. Try Another Source for synced timing.
            </div>
            {(lyricsDoc?.plainLyrics || '').split(/\r?\n/).map((line, i) => (
              <p
                key={`plain_${i}`}
                className={
                  line.trim()
                    ? 'font-display text-xl sm:text-2xl font-bold text-white/90 leading-snug'
                    : 'h-3'
                }
              >
                {line}
              </p>
            ))}
          </div>
        ) : lyricsSettings.displayMode === 'kinetic_3d' ? (
          /* ================================================================
             REFERENCE-VIDEO ALIGHT MOTION 3D KINETIC CAMERA TYPOGRAPHY STAGE
             Stacked poster blocks + 90° vertical accent pillars + camera whips
             + RGB split + neon glow + slightly blurred album art backdrop
             ================================================================ */
          <div className="relative w-full h-full flex items-center justify-center kinetic-stage-3d overflow-hidden">
            {snapshot.isVocalPause || (visiblePoster.rows.length === 0 && !visiblePoster.pillar) ? (
              <div className="flex flex-col items-center gap-4">
                <div className="flex items-center gap-2.5">
                  {[0, 1, 2].map((dot) => (
                    <span
                      key={dot}
                      className="w-3 h-3 rounded-full bg-white/80 animate-pulse"
                      style={{ animationDelay: `${dot * 220}ms` }}
                    />
                  ))}
                </div>
                {snapshot.msUntilNextLine !== null && snapshot.msUntilNextLine < 12000 && (
                  <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-white/55">
                    Vocals in {(snapshot.msUntilNextLine / 1000).toFixed(1)}s
                  </p>
                )}
              </div>
            ) : (
              <>
                {/* Ghosted previous phrase tucked behind in 3D depth for continuous collage continuity */}
                {previousLine && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[12%] inset-x-6 flex justify-center opacity-[0.16] blur-[1.2px] scale-[0.74] -rotate-3"
                  >
                    <p className="font-kinetic uppercase text-3xl sm:text-5xl text-white/80 text-center leading-none tracking-tight max-w-xl truncate">
                      {previousLine.text}
                    </p>
                  </div>
                )}

                <div
                  key={`whip_${snapshot.activeLineIndex}`}
                  className={
                    cameraMode === 'smooth'
                      ? 'w-full flex items-center justify-center'
                      : `w-full flex items-center justify-center ${currentPreset.whipClass}`
                  }
                >
                  <div
                    ref={cameraWorldRef}
                    className="kinetic-world-3d w-full max-w-3xl flex items-center justify-center gap-2 sm:gap-3 px-2 will-change-transform"
                  >
                    {visiblePoster.pillar && posterLayout?.pillarSide === 'left' && (
                      <div className="shrink-0 flex items-center justify-center">
                        {renderKineticWord(visiblePoster.pillar, true)}
                      </div>
                    )}

                    <div className="flex flex-col items-center justify-center gap-0.5 sm:gap-1.5 min-w-0">
                      {visiblePoster.rows.map(({ origRowIdx, items }) => (
                        <div
                          key={`row_${snapshot.activeLineIndex}_${origRowIdx}`}
                          className="flex flex-wrap items-center justify-center gap-x-2.5 sm:gap-x-4 gap-y-0.5 max-w-full"
                          style={{ transformStyle: 'preserve-3d' }}
                        >
                          {items.map((item) => renderKineticWord(item, false))}
                        </div>
                      ))}
                    </div>

                    {visiblePoster.pillar && posterLayout?.pillarSide === 'right' && (
                      <div className="shrink-0 flex items-center justify-center">
                        {renderKineticWord(visiblePoster.pillar, true)}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          /* SYNCED KARAOKE LINES VIEW */
          <div
            className="w-full max-w-2xl h-full overflow-y-auto py-20 px-2 space-y-5 no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            {(lyricsDoc?.lines || []).map((line, lIdx) => {
              const isCurrentLine = lIdx === snapshot.activeLineIndex && !snapshot.isVocalPause;
              const isPast = snapshot.activeLineIndex >= 0 && lIdx < snapshot.activeLineIndex;
              return (
                <div
                  key={line.id}
                  className="group flex items-start justify-between gap-2 rounded-2xl px-2 py-1 hover:bg-white/[0.06] transition-colors"
                >
                  <button
                    ref={isCurrentLine ? activeScrollLineRef : undefined}
                    type="button"
                    onClick={() => onSeek(Math.max(0, (line.startMs - totalOffsetMs) / 1000))}
                    className={`flex-1 text-left transition-all duration-200 py-0.5 ${
                      isCurrentLine
                        ? 'scale-[1.01] opacity-100'
                        : isPast
                          ? 'opacity-45 hover:opacity-80'
                          : 'opacity-65 hover:opacity-95'
                    }`}
                  >
                    {line.words.length > 0 && isCurrentLine ? (
                      <p className="font-display text-2xl sm:text-3xl font-extrabold leading-snug flex flex-wrap gap-x-2 gap-y-1">
                        {line.words.map((w, wIdx) => {
                          const isWordActive = wIdx === snapshot.activeWordIndex;
                          const isWordSung = wIdx < snapshot.activeWordIndex;
                          return (
                            <span
                              key={`${line.id}_w_${wIdx}`}
                              className="transition-all duration-100"
                              style={{
                                color: isWordActive
                                  ? palette[0]
                                  : isWordSung
                                    ? '#ffffff'
                                    : 'rgba(255,255,255,0.45)',
                                transform: isWordActive ? 'scale(1.08)' : 'scale(1)',
                                textShadow: isWordActive ? `0 0 20px ${palette[0]}90` : undefined,
                              }}
                            >
                              {w.text}
                            </span>
                          );
                        })}
                      </p>
                    ) : (
                      <p
                        className={`font-display font-bold leading-snug ${
                          isCurrentLine
                            ? 'text-2xl sm:text-3xl text-white'
                            : 'text-xl sm:text-2xl text-white/80'
                        }`}
                      >
                        {line.text}
                      </p>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSyncLineToCurrentVocal(line.startMs)}
                    title="Singer is on this line now — sync timing here"
                    aria-label={`Sync vocal timing to line: ${line.text}`}
                    className="mt-1.5 px-2.5 h-7 rounded-full bg-white/[0.08] hover:bg-pulse-gradient text-[10px] font-semibold text-white/75 hover:text-white inline-flex items-center gap-1 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all shrink-0"
                  >
                    <Crosshair size={11} />
                    Sync
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* COMPACT BOTTOM TRANSPORT BAR */}
      <footer
        className={`relative z-30 px-5 sm:px-8 pb-5 pt-3 bg-gradient-to-t from-black/95 via-black/75 to-transparent transition-opacity duration-200 ${
          controlsVisible || lyricsSettings.displayMode === 'synced_lines'
            ? 'opacity-100'
            : 'opacity-20 hover:opacity-100'
        }`}
      >
        <div className="max-w-2xl mx-auto space-y-3">
          <div className="space-y-1">
            <input
              type="range"
              min={0}
              max={Math.floor(safeDuration)}
              value={Math.floor(Math.min(timeSec, safeDuration))}
              onChange={(e) => onSeek(Number(e.target.value))}
              disabled={!track}
              aria-label="Seek song position"
              className="pulse-slider w-full h-1.5 rounded-full"
              style={{
                background: `linear-gradient(90deg, var(--vw-primary) 0%, var(--vw-tertiary) ${progressPct}%, rgba(255,255,255,0.25) ${progressPct}%)`,
              }}
            />
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/65">
              <span>{formatTime(timeSec)}</span>
              <span className="text-[10px] text-white/50 font-sans">
                {lyricsSettings.displayMode === 'kinetic_3d'
                  ? 'Tap Style & FX for RGB, Neon & Blur · Tap stage to hide controls'
                  : 'Tap any lyric line to seek'}
              </span>
              <span>{formatTime(safeDuration)}</span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-5">
            <button
              type="button"
              onClick={onPrev}
              disabled={!track}
              aria-label="Previous song"
              className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 disabled:opacity-40"
            >
              <SkipBack size={18} className="fill-white" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!track}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-14 h-14 rounded-full bg-pulse-gradient shadow-pulse-glow flex items-center justify-center text-white active:scale-95 transition-transform disabled:opacity-40"
            >
              {isPlaying ? (
                <Pause size={22} className="fill-white" />
              ) : (
                <Play size={22} className="fill-white ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!track}
              aria-label="Next song"
              className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 disabled:opacity-40"
            >
              <SkipForward size={18} className="fill-white" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
});

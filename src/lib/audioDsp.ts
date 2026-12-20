import { AudioEngineSettings, DolbyMode } from '../types/music';

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export function resolveEffectiveDolbyMode(settings: AudioEngineSettings): DolbyMode {
  if (
    settings.dolbyMode === 'normal' ||
    settings.dolbyMode === 'atmos_3d' ||
    settings.dolbyMode === 'off'
  ) {
    return settings.dolbyMode;
  }
  return settings.dolbyAtmos ? 'atmos_3d' : 'off';
}

export function hasActiveDspEffect(settings: AudioEngineSettings): boolean {
  if (resolveEffectiveDolbyMode(settings) !== 'off') return true;
  if ((settings.bassBoostLevel || 0) > 0) return true;
  if ((settings.loudnessLevel || 0) > 0) return true;
  if (settings.effect8D) return true;
  if (Array.isArray(settings.eqBands) && settings.eqBands.some((b) => Math.abs(Number(b) || 0) > 0.01)) {
    return true;
  }
  return false;
}

function createHallImpulse(ctx: AudioContext, durationSec = 1.15, decay = 2.2): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(2048, Math.floor(rate * durationSec));
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let seed = ch === 0 ? 1337 : 7919;
    for (let i = 0; i < length; i++) {
      // Deterministic decorrelated noise gives wide, silky L/R stereo hall image
      seed = (seed * 16807) % 2147483647;
      const white = (seed / 2147483647) * 2 - 1;
      const t = i / length;
      const earlyBoost = i < rate * 0.045 ? 1.35 : 1.0;
      data[i] = white * Math.pow(1 - t, decay) * earlyBoost;
    }
  }
  return impulse;
}

/**
 * Dual-Deck Web Audio API Studio DSP Chain:
 * - Connects BOTH Deck A and Deck B into a single shared DSP bus via per-deck GainNodes
 *   for genuine overlapping equal-power crossfade with ZERO clicks or silence gaps!
 * - Lazy attachment: only routes <audio> through AudioContext once DSP is actually enabled
 *   (protects background playback on Android WebView / Median.co when flat).
 * - Distinct **Normal Dolby** (warm studio loudness & clarity) AND **3D Dolby Atmos**
 *   (lush decorrelated hall convolver + dual-tap Haas stereo widener + airy vocal lift).
 * - Punchy **Bass Boosted** (68Hz sub-bass + 125Hz chest punch + vocal protection + limiter).
 * - **8D 360° Orbital Auto-Panning** + **5-Band Graphic Equalizer**.
 */
export class VishalWaveDspChain {
  private ctx: AudioContext | null = null;
  private deckSources: Map<HTMLAudioElement, MediaElementAudioSourceNode> = new Map();
  private deckGains: Map<HTMLAudioElement, GainNode> = new Map();
  private inputBus: GainNode | null = null;
  private preAmpGain: GainNode | null = null;
  private subRumbleHighPass: BiquadFilterNode | null = null;

  private eqFilters: BiquadFilterNode[] = [];
  private subBassFilter: BiquadFilterNode | null = null;
  private punchBassFilter: BiquadFilterNode | null = null;
  private mudCutFilter: BiquadFilterNode | null = null;
  private vocalPresenceFilter: BiquadFilterNode | null = null;

  private dolbyWarmthFilter: BiquadFilterNode | null = null;
  private atmosAirFilter: BiquadFilterNode | null = null;

  // Real zero-latency Mid/Side (M/S) Stereo Matrix for unmistakable Normal Dolby & 3D Dolby Atmos width!
  private msMidGain: GainNode | null = null;
  private msSideGain: GainNode | null = null;
  private msSideHPF: BiquadFilterNode | null = null;

  // High-passes Haas & hall reverb sends at 240Hz so sub-bass stays 100% dead-center, phase-locked, and punchy!
  private spatialSendHPF: BiquadFilterNode | null = null;
  private haasDelayLeft: DelayNode | null = null;
  private haasDelayRight: DelayNode | null = null;
  private haasMerger: ChannelMergerNode | null = null;
  private haasWetGain: GainNode | null = null;

  private atmosConvolver: ConvolverNode | null = null;
  private atmosHallGain: GainNode | null = null;

  private panner: StereoPannerNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private loudnessMakeupGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  private convolverConnected = false;
  private isPlayingAudio = false;
  private panTimer: number | null = null;
  private panPhase = 0;
  private lastPanTickMs = 0;
  private keepAliveSource: AudioBufferSourceNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private resumeWatchTimer: number | null = null;
  private currentSettings: AudioEngineSettings | null = null;
  private attachedElements: Set<HTMLAudioElement> = new Set();
  private onStateChangeCb: ((state: AudioContextState | 'uninitialized') => void) | null = null;

  setStateChangeListener(cb: ((state: AudioContextState | 'uninitialized') => void) | null): void {
    this.onStateChangeCb = cb;
  }

  isAttachedTo(audioElement: HTMLAudioElement): boolean {
    return this.attachedElements.has(audioElement) && this.ctx !== null;
  }

  getContextState(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  getDiagnostics(audioElement?: HTMLAudioElement | null): {
    attached: boolean;
    state: AudioContextState | 'uninitialized';
    activeEffect: boolean;
  } {
    return {
      attached: audioElement ? this.isAttachedTo(audioElement) : this.attachedElements.size > 0,
      state: this.getContextState(),
      activeEffect: this.currentSettings ? hasActiveDspEffect(this.currentSettings) : false,
    };
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }

      const inputBus = ctx.createGain();
      inputBus.gain.value = 1;

      // Clean pre-EQ headroom stage prevents internal filter clipping when stacking Bass + EQ boosts
      const preAmpGain = ctx.createGain();
      preAmpGain.gain.value = 1;

      // Removes only inaudible sub-24Hz DC/rumble so deep 35–80Hz bass hits cleanly
      const subRumbleHighPass = ctx.createBiquadFilter();
      subRumbleHighPass.type = 'highpass';
      subRumbleHighPass.frequency.value = 24;
      subRumbleHighPass.Q.value = 0.707;

      const eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.05;
        filter.gain.value = 0;
        return filter;
      });

      // Deep, tight, high-impact Bass Boost (60Hz sub-bass rumble + separated 125Hz chest punch)
      const subBassFilter = ctx.createBiquadFilter();
      subBassFilter.type = 'lowshelf';
      subBassFilter.frequency.value = 60;
      subBassFilter.gain.value = 0;

      const punchBassFilter = ctx.createBiquadFilter();
      punchBassFilter.type = 'peaking';
      punchBassFilter.frequency.value = 125;
      punchBassFilter.Q.value = 1.35;
      punchBassFilter.gain.value = 0;

      // Single unified low-mid mud carve separates booming bass from crystal-clear vocals
      const mudCutFilter = ctx.createBiquadFilter();
      mudCutFilter.type = 'peaking';
      mudCutFilter.frequency.value = 260;
      mudCutFilter.Q.value = 1.15;
      mudCutFilter.gain.value = 0;

      // Crisp vocal clarity / HD presence lift
      const vocalPresenceFilter = ctx.createBiquadFilter();
      vocalPresenceFilter.type = 'peaking';
      vocalPresenceFilter.frequency.value = 3200;
      vocalPresenceFilter.Q.value = 0.9;
      vocalPresenceFilter.gain.value = 0;

      // Dolby warmth + silky high-air sparkle stage
      const dolbyWarmthFilter = ctx.createBiquadFilter();
      dolbyWarmthFilter.type = 'lowshelf';
      dolbyWarmthFilter.frequency.value = 88;
      dolbyWarmthFilter.gain.value = 0;

      const atmosAirFilter = ctx.createBiquadFilter();
      atmosAirFilter.type = 'highshelf';
      atmosAirFilter.frequency.value = 9200;
      atmosAirFilter.gain.value = 0;

      // Real Mid/Side (M/S) Stereo Width Matrix:
      //   Mid  = 0.5 * (L + R)   -> keeps vocals & sub-bass tight & centered
      //   Side = 0.5 * (L - R)   -> expands instruments & cinema width far outside the ears!
      //   L' = Mid + Side,  R' = Mid - Side
      const msSplit = ctx.createChannelSplitter(2);
      const msMidSum = ctx.createGain();
      msMidSum.gain.value = 0.5;
      const msMidGain = ctx.createGain();
      msMidGain.gain.value = 1.0;

      const msSideInvR = ctx.createGain();
      msSideInvR.gain.value = -1.0;
      const msSideSum = ctx.createGain();
      msSideSum.gain.value = 0.5;
      const msSideHPF = ctx.createBiquadFilter();
      msSideHPF.type = 'highpass';
      msSideHPF.frequency.value = 180;
      msSideHPF.Q.value = 0.707;
      const msSideGain = ctx.createGain();
      msSideGain.gain.value = 1.0;

      const msSideNeg = ctx.createGain();
      msSideNeg.gain.value = -1.0;
      const msMerge = ctx.createChannelMerger(2);

      // Mono-bass-safe spatial send HPF: keeps 20Hz–240Hz sub-bass & kick 100% phase-locked!
      const spatialSendHPF = ctx.createBiquadFilter();
      spatialSendHPF.type = 'highpass';
      spatialSendHPF.frequency.value = 240;
      spatialSendHPF.Q.value = 0.707;

      // Stereo Haas decorrelated early reflections (mids/highs ONLY — zero comb filtering on bass!)
      const splitter = ctx.createChannelSplitter(2);
      const haasDelayLeft = ctx.createDelay(0.15);
      haasDelayLeft.delayTime.value = 0.009;
      const haasDelayRight = ctx.createDelay(0.15);
      haasDelayRight.delayTime.value = 0.026;
      const haasMerger = ctx.createChannelMerger(2);
      const haasWetGain = ctx.createGain();
      haasWetGain.gain.value = 0;

      // 3D Dolby Atmos lush stereo hall convolver — pre-built & connected for 0ms instant toggle!
      const atmosConvolver = ctx.createConvolver();
      try {
        atmosConvolver.buffer = createHallImpulse(ctx, 1.45, 1.95);
      } catch {
        // Ignore impulse init error on restricted WebViews
      }
      const atmosHallGain = ctx.createGain();
      atmosHallGain.gain.value = 0;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      // Gentle transparent glue compressor (slow 24ms attack lets bass kicks punch through cleanly!)
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 1.6;
      compressor.attack.value = 0.024;
      compressor.release.value = 0.18;

      // Clean Loudness / Volume Enhancer makeup gain (runs BEFORE safety limiter)
      const loudnessMakeupGain = ctx.createGain();
      loudnessMakeupGain.gain.value = 1;

      // Soft-knee studio limiter lets bass kicks hit physically without squashing or muddying vocals
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.4;
      limiter.knee.value = 6;
      limiter.ratio.value = 10;
      limiter.attack.value = 0.006;
      limiter.release.value = 0.16;

      // Final master ceiling stays <= 0.98 so output stays crisp and clip-free
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.98;

      // Serial tone shaping chain
      inputBus.connect(preAmpGain);
      preAmpGain.connect(subRumbleHighPass);
      let lastNode: AudioNode = subRumbleHighPass;
      for (const f of eqFilters) {
        lastNode.connect(f);
        lastNode = f;
      }
      lastNode.connect(subBassFilter);
      subBassFilter.connect(punchBassFilter);
      punchBassFilter.connect(mudCutFilter);
      mudCutFilter.connect(vocalPresenceFilter);
      vocalPresenceFilter.connect(dolbyWarmthFilter);
      dolbyWarmthFilter.connect(atmosAirFilter);

      // Dry stereo path through real Mid/Side matrix (keeps bass punch centered, expands stereo!)
      atmosAirFilter.connect(msSplit);
      // Mid = 0.5 * (L + R)
      msSplit.connect(msMidSum, 0);
      msSplit.connect(msMidSum, 1);
      msMidSum.connect(msMidGain);
      // Side = 0.5 * (L - R) -> high-passed at 180Hz so bass never smears
      msSplit.connect(msSideSum, 0);
      msSplit.connect(msSideInvR, 1);
      msSideInvR.connect(msSideSum);
      msSideSum.connect(msSideHPF);
      msSideHPF.connect(msSideGain);
      // Decode back: L' = Mid + Side, R' = Mid - Side
      msMidGain.connect(msMerge, 0, 0);
      msMidGain.connect(msMerge, 0, 1);
      msSideGain.connect(msMerge, 0, 0);
      msSideGain.connect(msSideNeg);
      msSideNeg.connect(msMerge, 0, 1);
      msMerge.connect(panner);

      // Spatial send path (high-passed at 240Hz so bass NEVER cancels out!)
      atmosAirFilter.connect(spatialSendHPF);
      spatialSendHPF.connect(splitter);
      splitter.connect(haasDelayLeft, 0);
      splitter.connect(haasDelayRight, 1);
      haasDelayLeft.connect(haasMerger, 0, 1);
      haasDelayRight.connect(haasMerger, 0, 0);
      haasMerger.connect(haasWetGain);
      haasWetGain.connect(panner);

      // Hall convolver path (always wired to high-passed spatial send; gain = 0 when Off!)
      spatialSendHPF.connect(atmosConvolver);
      atmosConvolver.connect(atmosHallGain);
      atmosHallGain.connect(panner);

      panner.connect(compressor);
      compressor.connect(loudnessMakeupGain);
      loudnessMakeupGain.connect(limiter);
      limiter.connect(masterGain);
      masterGain.connect(ctx.destination);

      ctx.addEventListener('statechange', () => {
        this.onStateChangeCb?.(ctx.state);
        if (this.isPlayingAudio && ctx.state === 'suspended') {
          ctx.resume().catch(() => undefined);
        }
      });

      this.ctx = ctx;
      this.inputBus = inputBus;
      this.preAmpGain = preAmpGain;
      this.subRumbleHighPass = subRumbleHighPass;
      this.eqFilters = eqFilters;
      this.subBassFilter = subBassFilter;
      this.punchBassFilter = punchBassFilter;
      this.mudCutFilter = mudCutFilter;
      this.vocalPresenceFilter = vocalPresenceFilter;
      this.dolbyWarmthFilter = dolbyWarmthFilter;
      this.atmosAirFilter = atmosAirFilter;
      this.msMidGain = msMidGain;
      this.msSideGain = msSideGain;
      this.msSideHPF = msSideHPF;
      this.spatialSendHPF = spatialSendHPF;
      this.haasDelayLeft = haasDelayLeft;
      this.haasDelayRight = haasDelayRight;
      this.haasMerger = haasMerger;
      this.haasWetGain = haasWetGain;
      this.atmosConvolver = atmosConvolver;
      this.atmosHallGain = atmosHallGain;
      this.convolverConnected = true;
      this.panner = panner;
      this.compressor = compressor;
      this.loudnessMakeupGain = loudnessMakeupGain;
      this.limiter = limiter;
      this.masterGain = masterGain;

      if (this.currentSettings) {
        this.applySettings(this.currentSettings);
      }
      if (this.isPlayingAudio) {
        this.startKeepAlive();
      }
      return ctx;
    } catch {
      return null;
    }
  }

  attach(audioElement: HTMLAudioElement, initialGain = 1): boolean {
    if (this.attachedElements.has(audioElement)) return true;
    const ctx = this.ensureContext();
    if (!ctx || !this.inputBus) return false;

    try {
      const source = ctx.createMediaElementSource(audioElement);
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, initialGain));
      source.connect(gain);
      gain.connect(this.inputBus);
      // Once connected to Web Audio, keep element volume at 1.0 so per-deck GainNode owns mixing cleanly
      audioElement.volume = 1;

      this.deckSources.set(audioElement, source);
      this.deckGains.set(audioElement, gain);
      this.attachedElements.add(audioElement);

      if (this.currentSettings) {
        this.applySettings(this.currentSettings);
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Sets a deck's linear gain (0..1) cleanly via its Web Audio GainNode if attached,
   * or falls back to native HTMLAudioElement.volume if not yet routed through Web Audio.
   */
  setDeckGain(audioElement: HTMLAudioElement, linearGain: number): void {
    const safe = Math.max(0, Math.min(1, Number.isFinite(linearGain) ? linearGain : 0));
    const gainNode = this.deckGains.get(audioElement);
    if (gainNode && this.ctx) {
      audioElement.volume = 1;
      try {
        gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
        gainNode.gain.setTargetAtTime(safe, this.ctx.currentTime, 0.025);
      } catch {
        gainNode.gain.value = safe;
      }
      return;
    }
    try {
      audioElement.volume = safe;
    } catch {
      // Ignore mobile volume write errors
    }
  }

  private startKeepAlive(): void {
    if (!this.ctx || this.keepAliveSource) return;
    try {
      const silentBuf = this.ctx.createBuffer(
        1,
        Math.max(256, Math.floor(this.ctx.sampleRate * 0.5)),
        this.ctx.sampleRate
      );
      const src = this.ctx.createBufferSource();
      src.buffer = silentBuf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();
      this.keepAliveSource = src;
      this.keepAliveGain = gain;
    } catch {
      // Ignore keepalive failure
    }
  }

  private stopKeepAlive(): void {
    if (this.keepAliveSource) {
      try {
        this.keepAliveSource.stop();
        this.keepAliveSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.keepAliveSource = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {
        // Ignore
      }
      this.keepAliveGain = null;
    }
  }

  private startResumeWatch(): void {
    if (this.resumeWatchTimer !== null || typeof window === 'undefined') return;
    this.resumeWatchTimer = window.setInterval(() => {
      if (this.isPlayingAudio && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
    }, 2500);
  }

  private stopResumeWatch(): void {
    if (this.resumeWatchTimer !== null) {
      window.clearInterval(this.resumeWatchTimer);
      this.resumeWatchTimer = null;
    }
  }

  setPlayingState(playing: boolean): void {
    this.isPlayingAudio = playing;
    if (playing) {
      this.resumeIfSuspended();
      this.startKeepAlive();
      this.startResumeWatch();
    } else {
      this.stopResumeWatch();
      this.stopKeepAlive();
    }
  }

  resumeIfSuspended(): void {
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => undefined);
    }
  }

  applySettings(settings: AudioEngineSettings): void {
    this.currentSettings = settings;
    if (
      !this.ctx ||
      !this.preAmpGain ||
      !this.subRumbleHighPass ||
      !this.subBassFilter ||
      !this.punchBassFilter ||
      !this.mudCutFilter ||
      !this.vocalPresenceFilter ||
      !this.dolbyWarmthFilter ||
      !this.atmosAirFilter ||
      !this.spatialSendHPF ||
      !this.haasDelayLeft ||
      !this.haasDelayRight ||
      !this.haasWetGain ||
      !this.atmosConvolver ||
      !this.atmosHallGain ||
      !this.compressor ||
      !this.panner
    ) {
      return;
    }

    if (this.ctx.state !== 'running' && this.isPlayingAudio) {
      this.ctx.resume().catch(() => undefined);
    }

    const now = this.ctx.currentTime;
    const dolbyMode = resolveEffectiveDolbyMode(settings);

    // 1. 5-band Graphic Equalizer
    if (Array.isArray(settings.eqBands)) {
      this.eqFilters.forEach((f, idx) => {
        const gainVal = Number(settings.eqBands[idx] || 0);
        f.gain.setTargetAtTime(Math.max(-10, Math.min(14, gainVal)), now, 0.04);
      });
    }

    // 2. Deep, clean, high-impact Bass Boost (60Hz sub-bass rumble + separated 125Hz chest punch)
    const bassLevel = Math.max(0, Math.min(16, settings.bassBoostLevel || 0));
    const subGain =
      bassLevel === 0 ? 0 : bassLevel === 4 ? 5.0 : bassLevel === 8 ? 8.0 : bassLevel === 12 ? 10.5 : 13.0;
    const punchGain =
      bassLevel === 0 ? 0 : bassLevel === 4 ? 2.0 : bassLevel === 8 ? 3.6 : bassLevel === 12 ? 5.0 : 6.2;

    this.subBassFilter.frequency.setTargetAtTime(60, now, 0.045);
    this.punchBassFilter.frequency.setTargetAtTime(125, now, 0.045);
    this.punchBassFilter.Q.setTargetAtTime(1.35, now, 0.045);
    this.subBassFilter.gain.setTargetAtTime(subGain, now, 0.045);
    this.punchBassFilter.gain.setTargetAtTime(punchGain, now, 0.045);

    // Unified 260Hz mud carve prevents boomy bass from clouding vocals
    const unifiedMudCut =
      bassLevel >= 16 ? -3.2 : bassLevel >= 12 ? -2.6 : bassLevel >= 8 ? -2.0 : dolbyMode !== 'off' ? -1.6 : bassLevel >= 4 ? -1.2 : 0;
    this.mudCutFilter.gain.setTargetAtTime(unifiedMudCut, now, 0.05);

    // Remove only extreme sub-24Hz speaker-rattling rumble so 35–80Hz bass stays tight and weighty
    this.subRumbleHighPass.frequency.setTargetAtTime(
      bassLevel > 0 || dolbyMode !== 'off' ? 24 : 18,
      now,
      0.05
    );

    // Proper clean headroom prevents filter clipping & limiter pumping on loud mastered songs!
    const maxEqBoost = Array.isArray(settings.eqBands)
      ? Math.max(0, ...settings.eqBands.map((b) => Number(b) || 0))
      : 0;
    const preTrimDb = Math.max(
      -7.8,
      -(subGain * 0.36 + punchGain * 0.18 + (dolbyMode !== 'off' ? 1.1 : 0) + maxEqBoost * 0.28)
    );
    this.preAmpGain.gain.setTargetAtTime(Math.pow(10, preTrimDb / 20), now, 0.045);

    // 3. Real Mid/Side stereo widening + lush Dolby Atmos hall & crystal vocal/air sparkle!
    // In non-widened modes (original / pure bass), drop msSideHPF to 20Hz to keep full stereo low-end!
    const isWidened = dolbyMode !== 'off' || settings.effect8D;
    this.msSideHPF?.frequency.setTargetAtTime(isWidened ? 180 : 20, now, 0.05);

    const warmthCap = bassLevel > 0 ? 2.2 : 4.8;
    const bassPresence = bassLevel === 0 ? 0 : bassLevel <= 4 ? 1.4 : bassLevel <= 8 ? 2.2 : bassLevel <= 12 ? 3.0 : 3.6;
    const bassAir = bassLevel === 0 ? 0 : bassLevel <= 4 ? 1.8 : bassLevel <= 8 ? 2.6 : bassLevel <= 12 ? 3.4 : 4.2;

    if (dolbyMode === 'normal') {
      // Normal Dolby: wider studio stereo (1.85x Side), crystal vocal lift, warm body, crisp loudness
      this.dolbyWarmthFilter.gain.setTargetAtTime(Math.min(3.8, warmthCap), now, 0.045);
      this.mudCutFilter.gain.setTargetAtTime(Math.min(unifiedMudCut, -1.8), now, 0.045);
      this.vocalPresenceFilter.gain.setTargetAtTime(Math.max(4.0, bassPresence), now, 0.045);
      this.atmosAirFilter.gain.setTargetAtTime(Math.max(4.8, bassAir), now, 0.045);
      this.msMidGain?.gain.setTargetAtTime(0.96, now, 0.05);
      this.msSideGain?.gain.setTargetAtTime(1.85, now, 0.05);
      this.haasDelayLeft.delayTime.setTargetAtTime(0.006, now, 0.05);
      this.haasDelayRight.delayTime.setTargetAtTime(0.015, now, 0.05);
      this.haasWetGain.gain.setTargetAtTime(0.24, now, 0.05);
      this.atmosHallGain.gain.setTargetAtTime(0.12, now, 0.05);
      this.compressor.threshold.setTargetAtTime(-16, now, 0.05);
      this.compressor.ratio.setTargetAtTime(2.2, now, 0.05);
    } else if (dolbyMode === 'atmos_3d') {
      // 3D Dolby Atmos: huge holographic theater stage, 2.3x–3.15x M/S expansion, lush concert hall & slow 3D drift!
      const stageMap = {
        studio: { warmth: 3.4, presence: 3.8, air: 5.2, side: 2.3, dL: 0.01, dR: 0.026, wet: 0.42, hall: 0.36 },
        concert: { warmth: 4.2, presence: 4.4, air: 6.0, side: 2.75, dL: 0.013, dR: 0.034, wet: 0.54, hall: 0.52 },
        club: { warmth: 4.8, presence: 4.6, air: 6.6, side: 3.15, dL: 0.016, dR: 0.041, wet: 0.62, hall: 0.62 },
      };
      const cfg = stageMap[settings.spatialStage] || stageMap.concert;
      this.dolbyWarmthFilter.gain.setTargetAtTime(Math.min(cfg.warmth, warmthCap), now, 0.045);
      this.mudCutFilter.gain.setTargetAtTime(Math.min(unifiedMudCut, -2.2), now, 0.045);
      this.vocalPresenceFilter.gain.setTargetAtTime(Math.max(cfg.presence, bassPresence), now, 0.045);
      this.atmosAirFilter.gain.setTargetAtTime(Math.max(cfg.air, bassAir), now, 0.045);
      this.msMidGain?.gain.setTargetAtTime(0.92, now, 0.05);
      this.msSideGain?.gain.setTargetAtTime(cfg.side, now, 0.05);
      this.haasDelayLeft.delayTime.setTargetAtTime(cfg.dL, now, 0.05);
      this.haasDelayRight.delayTime.setTargetAtTime(cfg.dR, now, 0.05);
      this.haasWetGain.gain.setTargetAtTime(cfg.wet, now, 0.05);
      this.atmosHallGain.gain.setTargetAtTime(cfg.hall, now, 0.05);
      this.compressor.threshold.setTargetAtTime(-17, now, 0.05);
      this.compressor.ratio.setTargetAtTime(2.4, now, 0.05);
    } else {
      this.dolbyWarmthFilter.gain.setTargetAtTime(bassLevel > 0 ? 1.2 : 0, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(bassPresence, now, 0.05);
      this.atmosAirFilter.gain.setTargetAtTime(bassAir, now, 0.05);
      this.msMidGain?.gain.setTargetAtTime(1.0, now, 0.05);
      this.msSideGain?.gain.setTargetAtTime(settings.effect8D ? 1.85 : 1.0, now, 0.05);
      this.haasWetGain.gain.setTargetAtTime(settings.effect8D ? 0.3 : 0, now, 0.05);
      this.atmosHallGain.gain.setTargetAtTime(settings.effect8D ? 0.34 : 0, now, 0.05);
      this.compressor.threshold.setTargetAtTime(-12, now, 0.05);
      this.compressor.ratio.setTargetAtTime(1.4, now, 0.05);
    }

    // 4. Smart headroom restoration + Dolby lift + Loudness Enhancer (avoids slamming the limiter!)
    const loudLevel = Math.max(0, Math.min(9, settings.loudnessLevel || 0));
    if (this.loudnessMakeupGain) {
      const baseRestore = Math.pow(10, Math.min(3.8, -preTrimDb * 0.65) / 20);
      const dolbyLift = dolbyMode === 'normal' ? 1.18 : dolbyMode === 'atmos_3d' ? 1.14 : 1.0;
      const loudBoost =
        loudLevel === 0 ? 1.0 : loudLevel === 3 ? 1.24 : loudLevel === 6 ? 1.48 : 1.76;
      this.loudnessMakeupGain.gain.setTargetAtTime(
        Math.min(2.65, baseRestore * dolbyLift * loudBoost),
        now,
        0.045
      );
      if (loudLevel > 0) {
        this.compressor.threshold.setTargetAtTime(loudLevel >= 9 ? -18 : loudLevel >= 6 ? -16 : -14, now, 0.05);
        this.compressor.ratio.setTargetAtTime(loudLevel >= 9 ? 2.6 : loudLevel >= 6 ? 2.2 : 1.8, now, 0.05);
      }
    }

    // 5. Strict clip-free master ceiling (<= 0.98) AFTER the soft-knee limiter!
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.98, now, 0.05);
    }

    // 6. 8D 360° Orbital Auto-Panning OR gentle 3D Dolby Atmos spatial drift
    if (settings.effect8D) {
      this.startSpatialLoop('8d', settings.effect8DSpeed, settings.spatialStage);
    } else if (dolbyMode === 'atmos_3d') {
      this.startSpatialLoop('atmos', 'slow', settings.spatialStage);
    } else {
      this.stop8DLoop();
      this.panner.pan.setTargetAtTime(0, now, 0.08);
    }
  }

  private startSpatialLoop(
    mode: '8d' | 'atmos',
    speed: 'slow' | 'medium' | 'fast',
    stage: 'studio' | 'concert' | 'club'
  ): void {
    this.stop8DLoop();
    const angularVelocityRadPerSec =
      mode === 'atmos'
        ? 0.42
        : speed === 'slow'
          ? 0.9
          : speed === 'fast'
            ? 2.4
            : 1.5;
    const depth =
      mode === 'atmos'
        ? stage === 'club'
          ? 0.28
          : stage === 'concert'
            ? 0.22
            : 0.14
        : 0.94;
    this.lastPanTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.panTimer = window.setInterval(() => {
      if (!this.panner || !this.ctx || !this.isPlayingAudio) {
        this.lastPanTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        return;
      }
      const s = this.currentSettings;
      if (!s || (mode === '8d' && !s.effect8D) || (mode === 'atmos' && resolveEffectiveDolbyMode(s) !== 'atmos_3d')) {
        return;
      }
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dtSec = Math.min(0.5, Math.max(0.01, (nowMs - this.lastPanTickMs) / 1000));
      this.lastPanTickMs = nowMs;
      this.panPhase = (this.panPhase + angularVelocityRadPerSec * dtSec) % (Math.PI * 200);
      this.panner.pan.setTargetAtTime(Math.sin(this.panPhase) * depth, this.ctx.currentTime, 0.06);
    }, 55);
  }

  private stop8DLoop(): void {
    if (this.panTimer !== null) {
      window.clearInterval(this.panTimer);
      this.panTimer = null;
    }
  }

  destroy(): void {
    this.isPlayingAudio = false;
    this.stopResumeWatch();
    this.stopKeepAlive();
    this.stop8DLoop();
    this.deckSources.clear();
    this.deckGains.clear();
    this.attachedElements.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

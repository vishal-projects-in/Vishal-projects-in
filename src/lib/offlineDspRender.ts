import { AudioQuality, DownloadSoundProfile } from '../types/music';

export const DOWNLOAD_PROFILE_LABELS: Record<DownloadSoundProfile, string> = {
  normal: 'Normal',
  normal_dolby: 'Normal Dolby',
  bass: 'Bass Boosted',
  dolby: '3D Dolby Atmos',
  '8d': '8D Spatial',
};

export const DOWNLOAD_QUALITY_LABELS: Record<AudioQuality, string> = {
  standard: 'Standard',
  high: 'High',
  original: 'Original',
};

function createOfflineHallImpulse(
  ctx: BaseAudioContext,
  durationSec = 1.4,
  decay = 2.4
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(2048, Math.floor(rate * durationSec));
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let seed = ch === 0 ? 1337 : 7919;
    for (let i = 0; i < length; i++) {
      seed = (seed * 16807) % 2147483647;
      const white = (seed / 2147483647) * 2 - 1;
      const env = Math.pow(1 - i / length, decay);
      data[i] = white * env;
    }
  }
  return impulse;
}

function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const wavBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuf);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuf], { type: 'audio/wav' });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error('Offline DSP render timed out')), ms);
    promise.then(
      (v) => {
        window.clearTimeout(id);
        resolve(v);
      },
      (err) => {
        window.clearTimeout(id);
        reject(err);
      }
    );
  });
}

/**
 * Renders downloaded audio with the chosen studio DSP profile baked directly into the file:
 * - 'normal': returns original clean studio AAC audio blob without re-encoding
 * - 'normal_dolby': warm studio loudness curve, vocal presence, subtle 11ms width & crisp highs
 * - 'bass': dual-stage sub-bass (68Hz +14.5dB) & chest punch (125Hz +8.5dB) with limiter
 * - 'dolby': 3D Dolby Atmos spatial hall convolver + dual-tap Haas width + 7.5kHz air
 * - '8d': continuous 360-degree orbital stereo panning + spatial ambience
 * Includes safe mobile timeout fallback so WebView/Median.co downloads always complete cleanly!
 */
export async function renderDownloadedAudioWithProfile(
  sourceBlob: Blob,
  profile: DownloadSoundProfile,
  baseQualityLabel: string,
  quality: AudioQuality = 'original',
  loudnessLevel: 0 | 3 | 6 | 9 = 0
): Promise<{
  blob: Blob;
  mimeType: string;
  qualityLabel: string;
  durationSeconds: number;
}> {
  const qualityTag = DOWNLOAD_QUALITY_LABELS[quality] || 'Original';
  if (profile === 'normal' && quality === 'original' && loudnessLevel === 0) {
    return {
      blob: sourceBlob,
      mimeType: sourceBlob.type || 'audio/mp4',
      qualityLabel: `${DOWNLOAD_PROFILE_LABELS.normal} · ${qualityTag}${baseQualityLabel ? ` (${baseQualityLabel})` : ''}`,
      durationSeconds: 0,
    };
  }
  if (typeof window === 'undefined') {
    return {
      blob: sourceBlob,
      mimeType: sourceBlob.type || 'audio/mp4',
      qualityLabel: `${DOWNLOAD_PROFILE_LABELS[profile]} · ${qualityTag}`,
      durationSeconds: 0,
    };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (!AudioCtx || !OfflineCtx) {
    return {
      blob: sourceBlob,
      mimeType: sourceBlob.type || 'audio/mp4',
      qualityLabel: `${DOWNLOAD_PROFILE_LABELS[profile]} · ${qualityTag}`,
      durationSeconds: 0,
    };
  }

  let tempCtx: AudioContext | null = null;
  try {
    const rawBuffer = await withTimeout(sourceBlob.arrayBuffer(), 8000);
    tempCtx = new AudioCtx();
    const decoded = await withTimeout(tempCtx.decodeAudioData(rawBuffer.slice(0)), 14000);
    await tempCtx.close().catch(() => undefined);
    tempCtx = null;

    // Cap offline WAV sample rate so full 5-minute songs stay fast & memory-safe on mobile phones
    const isLongTrack = decoded.duration > 210;
    const targetSampleRate =
      quality === 'standard'
        ? Math.min(24000, decoded.sampleRate || 24000)
        : quality === 'high' || isLongTrack
          ? Math.min(44100, decoded.sampleRate || 44100)
          : Math.min(48000, decoded.sampleRate || 44100);
    const tailSec = profile === 'dolby' || profile === '8d' ? 0.55 : 0.08;
    const totalSamples = Math.ceil((decoded.duration + tailSec) * targetSampleRate);
    const offline = new OfflineCtx(2, totalSamples, targetSampleRate);

    const src = offline.createBufferSource();
    src.buffer = decoded;

    const preGain = offline.createGain();
    preGain.gain.value = profile === 'bass' ? 0.56 : profile === 'dolby' ? 0.72 : 0.82;

    const subRumble = offline.createBiquadFilter();
    subRumble.type = 'highpass';
    subRumble.frequency.value = 24;
    subRumble.Q.value = 0.707;

    const subBass = offline.createBiquadFilter();
    subBass.type = 'lowshelf';
    subBass.frequency.value = 60;
    subBass.gain.value =
      profile === 'bass'
        ? 11.5
        : profile === 'dolby'
          ? 3.2
          : profile === 'normal_dolby'
            ? 2.8
            : 0;

    const punchBass = offline.createBiquadFilter();
    punchBass.type = 'peaking';
    punchBass.frequency.value = 125;
    punchBass.Q.value = 1.35;
    punchBass.gain.value =
      profile === 'bass'
        ? 5.6
        : profile === 'dolby'
          ? 1.8
          : profile === 'normal_dolby'
            ? 1.4
            : 0;

    const mudCut = offline.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.value = 260;
    mudCut.Q.value = 1.15;
    mudCut.gain.value =
      profile === 'bass'
        ? -2.8
        : profile === 'normal_dolby' || profile === 'dolby'
          ? -1.8
          : 0;

    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.Q.value = 0.9;
    presence.gain.value =
      profile === 'normal_dolby'
        ? 4.0
        : profile === 'dolby'
          ? 4.4
          : profile === 'bass'
            ? 3.2
            : 0;

    const vocalAir = offline.createBiquadFilter();
    vocalAir.type = 'highshelf';
    vocalAir.frequency.value = 9200;
    vocalAir.gain.value =
      profile === 'dolby'
        ? 6.0
        : profile === 'normal_dolby'
          ? 4.8
          : profile === 'bass'
            ? 3.6
            : profile === '8d'
              ? 3.4
              : 0;

    const panner = offline.createStereoPanner();
    panner.pan.value = 0;

    const makeupGain = offline.createGain();
    const profileRestore = profile === 'bass' ? 1.32 : profile === 'dolby' ? 1.28 : profile === 'normal_dolby' ? 1.24 : 1.08;
    const loudBoost =
      loudnessLevel === 9 ? 1.72 : loudnessLevel === 6 ? 1.46 : loudnessLevel === 3 ? 1.24 : 1.0;
    makeupGain.gain.value = Math.min(2.6, profileRestore * loudBoost);

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.4;
    limiter.knee.value = 6;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.006;
    limiter.release.value = 0.16;

    const masterGain = offline.createGain();
    masterGain.gain.value = 0.98;

    src.connect(preGain);
    preGain.connect(subRumble);
    subRumble.connect(subBass);
    subBass.connect(punchBass);
    punchBass.connect(mudCut);
    mudCut.connect(presence);
    presence.connect(vocalAir);

    if (profile === 'normal_dolby' || profile === 'dolby' || profile === '8d') {
      // Real Mid/Side Stereo Widener (keeps bass centered, opens stereo field wide!)
      const msSplit = offline.createChannelSplitter(2);
      const msMidSum = offline.createGain();
      msMidSum.gain.value = 0.5;
      const msMidGain = offline.createGain();
      msMidGain.gain.value = profile === 'dolby' ? 0.92 : 0.96;

      const msSideInvR = offline.createGain();
      msSideInvR.gain.value = -1.0;
      const msSideSum = offline.createGain();
      msSideSum.gain.value = 0.5;
      const msSideHPF = offline.createBiquadFilter();
      msSideHPF.type = 'highpass';
      msSideHPF.frequency.value = 180;
      const msSideGain = offline.createGain();
      msSideGain.gain.value = profile === 'dolby' ? 2.75 : profile === 'normal_dolby' ? 1.85 : 1.8;

      const msSideNeg = offline.createGain();
      msSideNeg.gain.value = -1.0;
      const msMerge = offline.createChannelMerger(2);

      vocalAir.connect(msSplit);
      msSplit.connect(msMidSum, 0);
      msSplit.connect(msMidSum, 1);
      msMidSum.connect(msMidGain);
      msSplit.connect(msSideSum, 0);
      msSplit.connect(msSideInvR, 1);
      msSideInvR.connect(msSideSum);
      msSideSum.connect(msSideHPF);
      msSideHPF.connect(msSideGain);
      msMidGain.connect(msMerge, 0, 0);
      msMidGain.connect(msMerge, 0, 1);
      msSideGain.connect(msMerge, 0, 0);
      msSideGain.connect(msSideNeg);
      msSideNeg.connect(msMerge, 0, 1);
      msMerge.connect(panner);

      // High-pass spatial sends at 240Hz so sub-bass stays pure, centered, and punchy!
      const spatialSendHPF = offline.createBiquadFilter();
      spatialSendHPF.type = 'highpass';
      spatialSendHPF.frequency.value = 240;
      spatialSendHPF.Q.value = 0.707;
      vocalAir.connect(spatialSendHPF);

      const haasDelay = offline.createDelay(0.15);
      haasDelay.delayTime.value =
        profile === 'dolby' ? 0.032 : profile === 'normal_dolby' ? 0.014 : 0.022;
      const wetGain = offline.createGain();
      wetGain.gain.value =
        profile === 'dolby' ? 0.54 : profile === 'normal_dolby' ? 0.24 : 0.3;

      const convolver = offline.createConvolver();
      convolver.buffer = createOfflineHallImpulse(
        offline,
        profile === 'normal_dolby' ? 0.65 : 1.45,
        2.0
      );
      const hallGain = offline.createGain();
      hallGain.gain.value =
        profile === 'dolby' ? 0.56 : profile === 'normal_dolby' ? 0.12 : 0.34;

      spatialSendHPF.connect(haasDelay);
      haasDelay.connect(wetGain);
      wetGain.connect(panner);

      spatialSendHPF.connect(convolver);
      convolver.connect(hallGain);
      hallGain.connect(panner);
    } else {
      vocalAir.connect(panner);
    }

    if (profile === '8d') {
      const stepSec = 0.05;
      const steps = Math.ceil(decoded.duration / stepSec);
      const angularVelocity = 1.45;
      for (let i = 0; i <= steps; i++) {
        const t = i * stepSec;
        panner.pan.setValueAtTime(Math.sin(t * angularVelocity) * 0.9, t);
      }
    } else if (profile === 'dolby') {
      const stepSec = 0.08;
      const steps = Math.ceil(decoded.duration / stepSec);
      for (let i = 0; i <= steps; i++) {
        const t = i * stepSec;
        panner.pan.setValueAtTime(Math.sin(t * 0.42) * 0.22, t);
      }
    }

    panner.connect(makeupGain);
    makeupGain.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(offline.destination);

    src.start(0);
    const rendered = await withTimeout(offline.startRendering(), 18000);
    const wavBlob = encodeAudioBufferToWavBlob(rendered);

    return {
      blob: wavBlob,
      mimeType: 'audio/wav',
      qualityLabel: `${DOWNLOAD_PROFILE_LABELS[profile]} · ${qualityTag} WAV`,
      durationSeconds: Math.round(decoded.duration),
    };
  } catch {
    if (tempCtx) {
      await tempCtx.close().catch(() => undefined);
    }
    return {
      blob: sourceBlob,
      mimeType: sourceBlob.type || 'audio/mp4',
      qualityLabel: `${DOWNLOAD_PROFILE_LABELS[profile]} · ${qualityTag}${baseQualityLabel ? ` (${baseQualityLabel})` : ''}`,
      durationSeconds: 0,
    };
  }
}

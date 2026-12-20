import { ColorGradePreset } from '../types/music';
import { isStaticHostMode, resolveApiUrl } from './network';

export interface DynamicPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  glowRgba: string;
  secondaryGlowRgba: string;
}

export const PRESET_PALETTES: Record<
  Exclude<ColorGradePreset, 'dynamic_sync' | 'custom_color'>,
  DynamicPalette
> = {
  cyber_magenta: {
    primary: '#ff2a9d',
    secondary: '#b84dff',
    tertiary: '#2ecbff',
    glowRgba: 'rgba(255, 42, 157, 0.34)',
    secondaryGlowRgba: 'rgba(46, 203, 255, 0.24)',
  },
  emerald_aurora: {
    primary: '#10f5a8',
    secondary: '#06b6d4',
    tertiary: '#38bdf8',
    glowRgba: 'rgba(16, 245, 168, 0.30)',
    secondaryGlowRgba: 'rgba(6, 182, 212, 0.24)',
  },
  sunset_amber: {
    primary: '#ff5e3a',
    secondary: '#ff2a85',
    tertiary: '#fbbf24',
    glowRgba: 'rgba(255, 94, 58, 0.34)',
    secondaryGlowRgba: 'rgba(251, 191, 36, 0.22)',
  },
  royal_violet: {
    primary: '#a855f7',
    secondary: '#6366f1',
    tertiary: '#ec4899',
    glowRgba: 'rgba(168, 85, 247, 0.34)',
    secondaryGlowRgba: 'rgba(236, 72, 153, 0.24)',
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r || 0, g || 229, b || 255];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [0, 229, 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function paletteFromCustomColors(
  primaryHex: string,
  secondaryHex: string
): DynamicPalette {
  const [r1, g1, b1] = hexToRgb(primaryHex);
  const [r2, g2, b2] = hexToRgb(secondaryHex);
  const midHex = rgbToHex((r1 + r2) / 2, (g1 + g2) / 2, (b1 + b2) / 2);

  return {
    primary: primaryHex,
    secondary: midHex,
    tertiary: secondaryHex,
    glowRgba: `rgba(${r1}, ${g1}, ${b1}, 0.38)`,
    secondaryGlowRgba: `rgba(${r2}, ${g2}, ${b2}, 0.28)`,
  };
}

function boostVibrancy(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const avg = (r + g + b) / 3;
  const factor = max - min < 45 ? 1.45 : 1.25;
  let nr = avg + (r - avg) * factor;
  let ng = avg + (g - avg) * factor;
  let nb = avg + (b - avg) * factor;

  const newMax = Math.max(nr, ng, nb, 1);
  if (newMax < 190) {
    const scale = 225 / newMax;
    nr *= scale;
    ng *= scale;
    nb *= scale;
  }

  return [
    Math.min(255, Math.max(35, nr)),
    Math.min(255, Math.max(35, ng)),
    Math.min(255, Math.max(35, nb)),
  ];
}

export async function extractPaletteFromVideoId(videoId: string): Promise<DynamicPalette> {
  if (!videoId || videoId.startsWith('local_') || isStaticHostMode()) {
    return PRESET_PALETTES.cyber_magenta;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const timeout = window.setTimeout(() => {
      resolve(PRESET_PALETTES.cyber_magenta);
    }, 3500);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        const size = 28;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(PRESET_PALETTES.cyber_magenta);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let r1 = 0, g1 = 0, b1 = 0, w1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, w2 = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r + g + b) / 3;
          if (lum < 25 || lum > 245) continue;

          const weight = 0.25 + sat * 2.5;
          if (i / 4 < (size * size) / 2) {
            r1 += r * weight; g1 += g * weight; b1 += b * weight; w1 += weight;
          } else {
            r2 += r * weight; g2 += g * weight; b2 += b * weight; w2 += weight;
          }
        }

        if (w1 < 1 || w2 < 1) {
          resolve(PRESET_PALETTES.cyber_magenta);
          return;
        }

        const [pr, pg, pb] = boostVibrancy(r1 / w1, g1 / w1, b1 / w1);
        const [sr, sg, sb] = boostVibrancy(r2 / w2, g2 / w2, b2 / w2);
        const [tr, tg, tb] = boostVibrancy((pr + sb) / 2, (pg + sr) / 2, (pb + sg) / 2);

        resolve({
          primary: rgbToHex(pr, pg, pb),
          secondary: rgbToHex(sr, sg, sb),
          tertiary: rgbToHex(tr, tg, tb),
          glowRgba: `rgba(${Math.round(pr)}, ${Math.round(pg)}, ${Math.round(pb)}, 0.36)`,
          secondaryGlowRgba: `rgba(${Math.round(sr)}, ${Math.round(sg)}, ${Math.round(sb)}, 0.26)`,
        });
      } catch {
        resolve(PRESET_PALETTES.cyber_magenta);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(PRESET_PALETTES.cyber_magenta);
    };

    img.src = resolveApiUrl(`/api/music/cover/${encodeURIComponent(videoId)}`);
  });
}

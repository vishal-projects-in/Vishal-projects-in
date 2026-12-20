import { Disc3 } from 'lucide-react';
import { useEffect, useState } from 'react';

interface ArtworkImageProps {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  eager?: boolean;
}

function isAllowedArtworkUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('/api/music/cover/') ||
    url.startsWith('/src/assets/') ||
    url.startsWith('/assets/') ||
    url.startsWith('blob:')
  );
}

export function ArtworkImage({
  src,
  fallbackSrc,
  alt,
  className = '',
  iconSize = 24,
  eager = false,
}: ArtworkImageProps) {
  const [stage, setStage] = useState<'primary' | 'fallback' | 'error'>('primary');

  // Reset error state whenever the track image URL changes
  useEffect(() => {
    setStage('primary');
  }, [src, fallbackSrc]);

  const activeUrl =
    stage === 'primary'
      ? isAllowedArtworkUrl(src)
        ? src
        : isAllowedArtworkUrl(fallbackSrc)
          ? fallbackSrc
          : undefined
      : stage === 'fallback' && isAllowedArtworkUrl(fallbackSrc)
        ? fallbackSrc
        : undefined;

  if (!activeUrl || stage === 'error') {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#3a163d] via-[#1c1738] to-[#113044] text-white/75 ${className}`}
        aria-label={alt}
        role="img"
      >
        <Disc3 size={iconSize} className="opacity-80" />
      </div>
    );
  }

  return (
    <img
      src={activeUrl}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (stage === 'primary' && fallbackSrc && fallbackSrc !== src && isAllowedArtworkUrl(fallbackSrc)) {
          setStage('fallback');
        } else {
          setStage('error');
        }
      }}
      className={`object-cover ${className}`}
    />
  );
}

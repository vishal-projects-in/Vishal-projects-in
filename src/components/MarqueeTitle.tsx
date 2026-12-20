import React, { useEffect, useMemo, useRef, useState } from 'react';

interface MarqueeTitleProps {
  text: string;
  animate?: boolean;
  isPlaying?: boolean;
  pauseOnTap?: boolean;
  className?: string;
  as?: 'h3' | 'p' | 'span';
}

export const MarqueeTitle = React.memo(function MarqueeTitle({
  text,
  animate = true,
  isPlaying = true,
  pauseOnTap = false,
  className = '',
  as = 'p',
}: MarqueeTitleProps) {
  const Tag = as;
  const viewportRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [tapPaused, setTapPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    setTapPaused(false);
  }, [text]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    const measure = measureRef.current;
    if (!viewport || !measure) {
      setIsOverflowing(false);
      return;
    }

    const checkOverflow = () => {
      const availableWidth = viewport.clientWidth;
      const contentWidth = measure.scrollWidth;
      setIsOverflowing(availableWidth > 0 && contentWidth > availableWidth + 2);
    };

    checkOverflow();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(checkOverflow);
      ro.observe(viewport);
      ro.observe(measure);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [text]);

  const durationSec = useMemo(() => {
    const len = text.length;
    return Math.max(9, Math.min(24, Math.round(len * 0.32 + 5)));
  }, [text]);

  const shouldScroll = animate && !prefersReducedMotion && isOverflowing;

  if (!animate || prefersReducedMotion) {
    return (
      <Tag className={`truncate block w-full min-w-0 ${className}`} title={text}>
        {text}
      </Tag>
    );
  }

  return (
    <Tag
      className={`block w-full min-w-0 relative ${pauseOnTap && shouldScroll ? 'cursor-pointer select-none' : ''} ${className}`}
      title={text}
      onClick={
        pauseOnTap && shouldScroll
          ? () => setTapPaused((prev) => !prev)
          : undefined
      }
    >
      <span
        ref={viewportRef}
        className={`block relative w-full min-w-0 ${
          shouldScroll
            ? `vw-marquee-viewport ${tapPaused ? 'vw-marquee-paused' : ''}`
            : 'overflow-hidden'
        }`}
      >
        {/* Hidden single-line probe to measure exact natural text width cleanly */}
        <span
          ref={measureRef}
          aria-hidden="true"
          className="invisible absolute top-0 left-0 whitespace-nowrap pointer-events-none"
        >
          {text}
        </span>

        {shouldScroll ? (
          <span
            className="vw-marquee-track"
            style={{
              ['--vw-marquee-duration' as string]: `${durationSec}s`,
              animationPlayState: isPlaying && !tapPaused ? 'running' : 'paused',
            }}
          >
            <span className="inline-block pr-10">{text}</span>
            <span className="vw-marquee-duplicate inline-block pr-10" aria-hidden="true">
              {text}
            </span>
          </span>
        ) : (
          <span className="block truncate">{text}</span>
        )}
      </span>
    </Tag>
  );
});

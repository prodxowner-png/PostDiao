import { useId } from 'react';

export interface PostDiaoLogoProps {
  variant?: 'horizontal' | 'vertical' | 'icon' | 'full';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const ICON_DIM: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-8 w-8 rounded-[10px]',
  md: 'h-[34px] w-[34px] rounded-[11px]',
  lg: 'h-16 w-16 rounded-[18px]',
};

const TEXT_SIZE: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-[18px]',
  md: 'text-[21px]',
  lg: 'text-[28px]',
};

/**
 * Official PostDiao v3.1 Polished 3D Dimensional Squircle Emblem & Geometric Wordmark.
 * Features deep saturated blue-to-violet gradient (#1D4ED8 -> #4F46E5 -> #7C3AED),
 * subtle top-edge bevel highlight, dual-tone 45deg paper plane, 2 broadcast signal arcs,
 * and a crisp 4-point AI sparkle star at top-left.
 */
export function PostDiaoLogo({
  variant = 'horizontal',
  size = 'md',
  className = '',
}: PostDiaoLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `pd-bg-${uid}`;
  const bevelGradId = `pd-bevel-${uid}`;
  const wingShadeId = `pd-wing-${uid}`;

  const resolvedVariant = variant === 'full' ? 'horizontal' : variant;

  const emblem = (
    <span
      className={`${ICON_DIM[size]} relative inline-flex items-center justify-center shrink-0 overflow-hidden shadow-[0_6px_16px_-4px_rgba(124,58,237,0.42)]`}
      style={{
        boxShadow:
          'inset 0 1px 1px rgba(255,255,255,0.45), 0 6px 16px -4px rgba(124,58,237,0.42)',
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
      >
        <defs>
          <linearGradient id={bgGradId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4F46E5" />
            <stop offset="52%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#7C3AED" />
          </linearGradient>
          <linearGradient id={bevelGradId} x1="32" y1="0" x2="32" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={wingShadeId} x1="20" y1="30" x2="46" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E0E7FF" />
            <stop offset="100%" stopColor="#C7D2FE" />
          </linearGradient>
        </defs>

        {/* 3D Dimensional Squircle Base */}
        <rect width="64" height="64" rx="16" fill={`url(#${bgGradId})`} />
        {/* Top-Edge Bevel Gloss Highlight */}
        <rect x="1" y="1" width="62" height="28" rx="15" fill={`url(#${bevelGradId})`} />
        <rect
          x="0.75"
          y="0.75"
          width="62.5"
          height="62.5"
          rx="15.25"
          stroke="#FFFFFF"
          strokeOpacity="0.22"
          strokeWidth="1.5"
        />

        {/* Sharp 4-Point AI Sparkle Star at Top-Left */}
        <path
          d="M17.5 11.5L19.1 15.9L23.5 17.5L19.1 19.1L17.5 23.5L15.9 19.1L11.5 17.5L15.9 15.9L17.5 11.5Z"
          fill="#FFFFFF"
        />

        {/* Dual-Tone Shaded Paper Plane Angled 45deg Upward-Right */}
        {/* Upper bright wing */}
        <path
          d="M14.5 34.2L44.2 21.4C45.3 20.9 46.4 22.0 45.9 23.1L34.4 49.4C33.9 50.5 32.3 50.4 31.9 49.3L27.8 39.2L14.8 36.6C13.6 36.3 13.4 34.7 14.5 34.2Z"
          fill="#FFFFFF"
        />
        {/* Inner fold shadow for 3D depth */}
        <path
          d="M27.8 39.2L44.8 22.2L33.1 48.9L27.8 39.2Z"
          fill={`url(#${wingShadeId})`}
        />
        <path
          d="M27.8 39.2L35.4 31.6L32.1 42.1L27.8 39.2Z"
          fill="#7C3AED"
          fillOpacity="0.45"
        />

        {/* 2 Curved Broadcast Signal Arcs on the Right */}
        <path
          d="M46.5 29.8C49.0 32.3 49.6 36.2 48.0 39.4"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M50.6 25.8C54.9 30.1 55.9 36.8 53.0 42.2"
          stroke="#FFFFFF"
          strokeOpacity="0.82"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );

  const wordmark = (
    <span className={`font-bold tracking-[-0.025em] leading-none ${TEXT_SIZE[size]}`}>
      <span className="text-[#0F172A]">Post</span>
      <span className="text-[#7C3AED]">Diao</span>
    </span>
  );

  if (resolvedVariant === 'icon') {
    return (
      <span className={`inline-flex items-center ${className}`} aria-label="PostDiao">
        {emblem}
      </span>
    );
  }

  if (resolvedVariant === 'vertical') {
    return (
      <span
        className={`inline-flex flex-col items-center gap-3 select-none whitespace-nowrap ${className}`}
      >
        {emblem}
        {wordmark}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}
    >
      {emblem}
      {wordmark}
    </span>
  );
}

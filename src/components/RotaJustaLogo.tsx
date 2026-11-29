import { useState } from 'react';

interface RotaJustaLogoProps {
  variant?: 'navbar' | 'hero' | 'compact';
  theme?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  subtitleText?: string;
  hideSubtitleOnMobile?: boolean;
  className?: string;
}

export function RotaJustaLogo({
  variant,
  theme = 'light',
  size = 'md',
  showSubtitle = true,
  subtitleText = 'Entregas Urbanas e Vitrine Local',
  hideSubtitleOnMobile = false,
  className = '',
}: RotaJustaLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedVariant: 'navbar' | 'hero' | 'compact' =
    variant ?? (size === 'lg' ? 'hero' : size === 'sm' ? 'navbar' : 'compact');

  const imgSizeClass =
    resolvedVariant === 'hero'
      ? 'h-16 sm:h-20 w-auto mx-auto object-contain shrink-0 select-none'
      : resolvedVariant === 'navbar'
      ? 'h-9 sm:h-10 w-auto max-w-[150px] sm:max-w-[180px] object-contain shrink-0 select-none'
      : 'h-11 sm:h-12 w-auto max-w-[200px] sm:max-w-[240px] object-contain shrink-0 select-none';

  if (!imgFailed) {
    return (
      <img
        src="/logo-rota-justa.png"
        alt="Rota Justa — Entregas Urbanas e Vitrine Local"
        onError={() => setImgFailed(true)}
        className={`${imgSizeClass} ${
          theme === 'dark' ? 'rounded-lg bg-white/95 px-2 py-1' : ''
        } ${className}`.trim()}
      />
    );
  }

  const rotaTextColor = theme === 'dark' ? '#FFFFFF' : '#333333';

  return (
    <span
      className={`inline-flex items-center gap-2 shrink-0 select-none ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden="true"
        className="h-9 w-9 object-contain shrink-0"
      >
        <rect x="2" y="2" width="60" height="60" rx="16" fill="#00A86B" />
        <path
          d="M15 47C20 35 28 28 40 23L45 17L48 28L41 26C31 31 25 38 21 47H15Z"
          fill="#FFFFFF"
        />
        <path
          d="M16 47H28"
          stroke="#FFFFFF"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M27 39.5L31 35.5"
          stroke="#00A86B"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="44" cy="43" r="10.5" fill="#FFFFFF" />
        <path
          d="M39.5 43.2L42.7 46.4L48.8 40"
          stroke="#00A86B"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="flex flex-col leading-none min-w-0">
        <span className="font-display text-base sm:text-lg font-extrabold tracking-tight leading-none whitespace-nowrap">
          <span style={{ color: rotaTextColor }}>ROTA</span>{' '}
          <span style={{ color: '#00A86B' }}>JUSTA</span>
        </span>
        {showSubtitle && (
          <span
            className={`text-[10px] font-semibold tracking-tight leading-tight mt-0.5 whitespace-nowrap ${
              hideSubtitleOnMobile ? 'hidden sm:block' : 'block'
            } ${theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600'}`}
          >
            {subtitleText}
          </span>
        )}
      </span>
    </span>
  );
}

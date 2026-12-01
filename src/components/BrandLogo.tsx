interface BrandLogoProps {
  variant?: 'navbar' | 'hero' | 'compact';
  theme?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  subtitleText?: string;
  hideSubtitleOnMobile?: boolean;
  layout?: 'horizontal' | 'stacked';
  align?: 'start' | 'center';
  className?: string;
}

export function BrandLogo({
  variant,
  theme = 'light',
  size = 'md',
  showSubtitle = true,
  subtitleText = 'Entregas Urbanas e Vitrine Local',
  hideSubtitleOnMobile = false,
  layout,
  align,
  className = '',
}: BrandLogoProps) {
  const resolvedVariant: 'navbar' | 'hero' | 'compact' =
    variant ?? (size === 'lg' ? 'hero' : size === 'sm' ? 'navbar' : 'compact');

  const isHero = resolvedVariant === 'hero';
  const isCompact = resolvedVariant === 'compact';
  const isStacked = layout ? layout === 'stacked' : isHero;
  const resolvedAlign = align ?? (isHero ? 'center' : 'start');

  const iconSizeClass = isHero
    ? 'h-14 sm:h-16 w-auto object-contain shrink-0'
    : isCompact
    ? 'h-9 sm:h-10 w-auto object-contain shrink-0'
    : 'h-8 sm:h-9 w-auto object-contain shrink-0';

  const rotaColor = theme === 'dark' ? '#FFFFFF' : '#0C150F';
  const subtitleColorClass =
    theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600';

  return (
    <span
      className={`inline-flex ${
        isStacked
          ? `flex-col ${
              resolvedAlign === 'center'
                ? 'items-center text-center'
                : 'items-start text-left'
            } gap-2`
          : 'flex-row items-center gap-2.5 sm:gap-3'
      } shrink-0 select-none ${className}`.trim()}
    >
      {/* Clean Transparent Vector SVG of the Official Green S-Curve Road Arrow (#029D64) */}
      <svg
        viewBox="0 0 148 112"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid meet"
        className={iconSizeClass}
      >
        <path
          d="M12 104 C44 92 54 78 38 58 C22 38 36 16 92 16 L92 4 L136 26 L92 48 L92 34 C54 34 46 44 59 60 C74 78 66 94 54 104 Z"
          fill="#029D64"
        />
        <path
          d="M72 104 C84 92 88 76 72 58 C60 44 66 37 88 37 L88 45 C77 46 77 50 86 60 C106 81 112 94 106 104 Z"
          fill="#029D64"
        />
      </svg>

      {/* Styled HTML Brand Typography: ROTA (white/graphite) + JUSTA (#029D64) */}
      <span
        className={`flex flex-col leading-none min-w-0 ${
          isStacked && resolvedAlign === 'center' ? 'items-center' : 'items-start'
        }`}
      >
        {isHero ? (
          <span className="font-display flex flex-col font-extrabold tracking-tight leading-[0.94] whitespace-nowrap">
            <span
              className="text-3xl sm:text-4xl"
              style={{ color: rotaColor }}
            >
              ROTA
            </span>
            <span className="text-3xl sm:text-4xl text-[#029D64]">
              JUSTA
            </span>
          </span>
        ) : (
          <span
            className={`font-display font-extrabold leading-none whitespace-nowrap tracking-tight ${
              isCompact ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
            }`}
          >
            <span style={{ color: rotaColor }}>ROTA</span>{' '}
            <span className="text-[#029D64]">JUSTA</span>
          </span>
        )}

        {showSubtitle && (
          <span
            className={`font-semibold tracking-tight leading-tight whitespace-nowrap ${
              isHero
                ? 'text-xs sm:text-sm mt-1.5'
                : 'text-[10px] sm:text-[11px] mt-0.5'
            } ${subtitleColorClass} ${
              hideSubtitleOnMobile ? 'hidden sm:block' : 'block'
            }`}
          >
            {subtitleText}
          </span>
        )}
      </span>
    </span>
  );
}

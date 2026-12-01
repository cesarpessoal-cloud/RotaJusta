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
  const resolvedVariant: 'navbar' | 'hero' | 'compact' =
    variant ?? (size === 'lg' ? 'hero' : size === 'sm' ? 'navbar' : 'compact');

  const sizeClass =
    resolvedVariant === 'hero'
      ? 'h-20 sm:h-24 w-auto mx-auto object-contain shrink-0 select-none'
      : resolvedVariant === 'navbar'
      ? 'h-10 sm:h-12 w-auto object-contain shrink-0 select-none'
      : 'h-12 sm:h-14 w-auto object-contain shrink-0 select-none';

  const rotaFill = theme === 'dark' ? '#FFFFFF' : '#2E3133';
  const subtitleFill = theme === 'dark' ? '#CBD5E1' : '#52525B';

  return (
    <svg
      viewBox={showSubtitle ? '0 0 420 100' : '0 0 420 92'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={`Rota Justa — ${subtitleText}`}
      preserveAspectRatio="xMidYMid meet"
      className={`${sizeClass} ${className}`.trim()}
    >
      {/* Official Green Rounded-Square Emblem (Cropped Tightly with Zero Margin) */}
      <g>
        <rect x="0" y="2" width="96" height="96" rx="22" fill="#00A86B" />
        {/* Road curve sweeping up-right to arrowhead */}
        <path
          d="M19 69C26 51 39 39 59 31.5L66 22L73 41L62 38C46 44.5 35.5 55.5 29.5 69H19Z"
          fill="#FFFFFF"
        />
        {/* Bottom-left horizontal road base */}
        <rect x="17" y="66" width="23" height="6.8" rx="3.4" fill="#FFFFFF" />
        {/* Bottom-right white circle with green checkmark */}
        <circle cx="67.5" cy="67.5" r="17.5" fill="#FFFFFF" />
        <path
          d="M60 67.8L65.2 73L75.5 62.2"
          stroke="#00A86B"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Wordmark: ROTA (white/graphite) + JUSTA (#00A86B) */}
      <text
        x="116"
        y={showSubtitle ? '54' : '60'}
        fontFamily="'Outfit', 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
        fontSize="47"
        fontWeight="800"
        letterSpacing="-1.2"
      >
        <tspan fill={rotaFill}>ROTA</tspan>
        <tspan fill="#00A86B" dx="9">
          JUSTA
        </tspan>
      </text>

      {/* Crisp Proportional Subtitle */}
      {showSubtitle && (
        <text
          x="118"
          y="85"
          fontFamily="'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
          fontSize="18.2"
          fontWeight="600"
          letterSpacing="0.1"
          fill={subtitleFill}
          className={hideSubtitleOnMobile ? 'hidden sm:block' : undefined}
        >
          {subtitleText}
        </text>
      )}
    </svg>
  );
}

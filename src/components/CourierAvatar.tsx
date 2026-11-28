import { useEffect, useState } from 'react';
import { Store } from 'lucide-react';
import { getNameInitials, normalizePlateForDisplay } from '../utils/courierIdentity';
import { isSafeImageUrl } from '../utils/storefront';

interface CourierAvatarProps {
  name?: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'person' | 'store';
  className?: string;
}

export function CourierAvatar({
  name,
  avatarUrl,
  size = 'md',
  variant = 'person',
  className = '',
}: CourierAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const sizeClasses =
    size === 'lg'
      ? 'h-16 w-16 text-lg rounded-2xl'
      : size === 'sm'
      ? 'h-9 w-9 text-xs rounded-xl'
      : size === 'xs'
      ? 'h-5 w-5 text-[9px] rounded-md'
      : 'h-12 w-12 text-sm rounded-xl';

  const safeUrl = isSafeImageUrl(avatarUrl) ? avatarUrl!.trim() : '';

  if (safeUrl && !imgFailed) {
    return (
      <img
        src={safeUrl}
        alt={
          variant === 'store'
            ? `Logomarca de ${name || 'Loja'}`
            : `Foto de ${name || 'Usuário'}`
        }
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClasses} object-cover border border-zinc-200 bg-white shrink-0 ${className}`}
      />
    );
  }

  if (variant === 'store') {
    const iconSize =
      size === 'lg'
        ? 'h-7 w-7'
        : size === 'sm'
        ? 'h-4 w-4'
        : size === 'xs'
        ? 'h-3 w-3'
        : 'h-5 w-5';

    return (
      <span
        aria-label={`Logomarca padrão de ${name || 'Loja'}`}
        className={`${sizeClasses} inline-flex items-center justify-center bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 select-none ${className}`}
      >
        <Store className={iconSize} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      aria-label={`Iniciais de ${name || 'Usuário'}`}
      className={`${sizeClasses} inline-flex items-center justify-center bg-zinc-900 text-emerald-400 font-display font-bold border border-zinc-800 shrink-0 select-none ${className}`}
    >
      {getNameInitials(name)}
    </span>
  );
}

interface VehiclePlateBadgeProps {
  plate?: string | null;
  size?: 'sm' | 'md';
  compact?: boolean;
}

export function VehiclePlateBadge({
  plate,
  size = 'md',
  compact = false,
}: VehiclePlateBadgeProps) {
  const formatted = normalizePlateForDisplay(plate);
  if (!formatted) return null;

  const resolvedSize = compact ? 'sm' : size;
  if (resolvedSize === 'sm') {
    return (
      <span className="inline-flex flex-col overflow-hidden rounded border border-zinc-900 bg-white shadow-2xs shrink-0">
        <span className="bg-blue-700 px-1.5 py-[1px] text-[7px] font-extrabold tracking-widest text-white text-center leading-none">
          BRASIL
        </span>
        <span className="px-2 py-0.5 font-mono text-xs font-black tracking-wider text-zinc-950 leading-none">
          {formatted}
        </span>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col overflow-hidden rounded-md border-2 border-zinc-900 bg-white shadow-xs shrink-0">
      <span className="bg-blue-700 px-2.5 py-[2px] text-[8px] font-extrabold tracking-widest text-white text-center leading-none">
        BRASIL · POA
      </span>
      <span className="px-3 py-1 font-mono text-sm sm:text-base font-black tracking-widest text-zinc-950 leading-none text-center">
        {formatted}
      </span>
    </span>
  );
}

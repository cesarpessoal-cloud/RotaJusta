import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Package } from 'lucide-react';
import { normalizeProductImages } from '../utils/storefront';

interface ProductImageGalleryProps {
  productName: string;
  imageUrl?: string;
  images?: string[];
  aspectClass?: string;
}

export function ProductImageGallery({
  productName,
  imageUrl,
  images,
  aspectClass = 'aspect-[4/3]',
}: ProductImageGalleryProps) {
  const gallery = useMemo(
    () => normalizeProductImages(images, imageUrl),
    [images, imageUrl]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setActiveIndex(0);
  }, [gallery.length, imageUrl]);

  const safeIndex =
    gallery.length > 0 ? Math.min(activeIndex, gallery.length - 1) : 0;
  const currentUrl = gallery[safeIndex];
  const isCurrentBroken = !currentUrl || Boolean(failedUrls[currentUrl]);
  const hasMultiple = gallery.length > 1;

  return (
    <div className="bg-zinc-100">
      <div className={`relative ${aspectClass} w-full overflow-hidden bg-zinc-100`}>
        {!isCurrentBroken ? (
          <img
            src={currentUrl}
            alt={`${productName}${hasMultiple ? ` (foto ${safeIndex + 1})` : ''}`}
            referrerPolicy="no-referrer"
            onError={() =>
              setFailedUrls((prev) => ({
                ...prev,
                [currentUrl]: true,
              }))
            }
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-zinc-100 text-zinc-400 px-3 text-center">
            <Package className="h-7 w-7" aria-hidden="true" />
            <span className="text-xs font-medium line-clamp-2">
              {productName}
            </span>
          </div>
        )}

        {hasMultiple && (
          <>
            <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-zinc-950/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-xs">
              {safeIndex + 1}/{gallery.length}
            </span>

            <button
              type="button"
              aria-label={`Foto anterior de ${productName}`}
              onClick={() =>
                setActiveIndex((prev) =>
                  prev <= 0 ? gallery.length - 1 : prev - 1
                )
              }
              className="absolute left-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-zinc-900 shadow-xs hover:bg-white transition-colors"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label={`Próxima foto de ${productName}`}
              onClick={() =>
                setActiveIndex((prev) =>
                  prev >= gallery.length - 1 ? 0 : prev + 1
                )
              }
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-zinc-900 shadow-xs hover:bg-white transition-colors"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {hasMultiple && (
        <div
          className="flex items-center gap-1.5 border-t border-zinc-200/80 bg-white px-2.5 py-2 overflow-x-auto"
          role="tablist"
          aria-label={`Miniaturas de ${productName}`}
        >
          {gallery.map((thumbUrl, idx) => {
            const isSelected = idx === safeIndex;
            const isThumbBroken = Boolean(failedUrls[thumbUrl]);
            return (
              <button
                key={`${thumbUrl}-${idx}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`Ver foto ${idx + 1} de ${productName}`}
                onClick={() => setActiveIndex(idx)}
                className={`relative h-10 w-10 shrink-0 overflow-hidden rounded-md border-2 transition-all ${
                  isSelected
                    ? 'border-emerald-600 ring-1 ring-emerald-600/30'
                    : 'border-zinc-200 opacity-75 hover:opacity-100'
                }`}
              >
                {!isThumbBroken ? (
                  <img
                    src={thumbUrl}
                    alt={`${productName} miniatura ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedUrls((prev) => ({
                        ...prev,
                        [thumbUrl]: true,
                      }))
                    }
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-zinc-100 text-zinc-400">
                    <Package className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

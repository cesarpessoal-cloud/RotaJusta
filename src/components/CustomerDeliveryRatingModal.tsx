import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Star, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Order } from '../types';

export const CUSTOMER_RATING_POSITIVE_TAGS = [
  'Atendimento rápido',
  'Endereço fácil',
  'Cliente cordial',
] as const;

export const CUSTOMER_RATING_NEGATIVE_TAGS = [
  'Demora para atender',
  'Endereço confuso',
  'Dificuldade com código',
] as const;

export interface CustomerDeliveryRatingSubmitPayload {
  deliveryId: string;
  orderCode?: string;
  courierId: string;
  courierName?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerCpf?: string;
  stars: number;
  tags: string[];
  comment?: string;
}

interface CustomerDeliveryRatingModalProps {
  order: Order | null;
  courierId: string;
  courierName?: string;
  onSubmit: (payload: CustomerDeliveryRatingSubmitPayload) => Promise<void>;
  onSkip: () => void;
}

export function resolveOrderCustomerIdentity(order: Order): {
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerCpf?: string;
} {
  const firstStop = order.stops[0];
  const customerId =
    order.buyerId ||
    order.storefrontOrder?.customerId ||
    (!order.storefrontOrder ? order.merchantId : undefined);
  const customerName =
    order.storefrontOrder?.customerName?.trim() ||
    firstStop?.expectedRecipient?.trim() ||
    order.merchantName?.trim() ||
    'Cliente';
  const customerPhone =
    order.buyerPhone ||
    order.storefrontOrder?.customerPhone ||
    (!order.storefrontOrder ? order.merchantPhone : undefined);
  const customerCpf = order.buyerCpf || undefined;

  return {
    customerId: customerId || undefined,
    customerName,
    customerPhone: customerPhone || undefined,
    customerCpf,
  };
}

export function CustomerDeliveryRatingModal({
  order,
  courierId,
  courierName,
  onSubmit,
  onSkip,
}: CustomerDeliveryRatingModalProps) {
  const [stars, setStars] = useState<number>(5);
  const [hoverStars, setHoverStars] = useState<number | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setStars(5);
    setHoverStars(null);
    setSelectedTags([]);
    setComment('');
    setIsSubmitting(false);
    setErrorMsg(null);
  }, [order?.id]);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, isSubmitting, onSkip]);

  if (!order) return null;

  const customerInfo = resolveOrderCustomerIdentity(order);
  const displayedStars = hoverStars ?? stars;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stars < 1 || stars > 5) {
      setErrorMsg('Escolha de 1 a 5 estrelas para avaliar.');
      return;
    }
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await onSubmit({
        deliveryId: order.id,
        orderCode: order.code,
        courierId,
        courierName,
        customerId: customerInfo.customerId,
        customerName: customerInfo.customerName,
        customerPhone: customerInfo.customerPhone,
        customerCpf: customerInfo.customerCpf,
        stars,
        tags: selectedTags,
        comment: comment.trim() || undefined,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar agora. Você pode Pular sem travar sua rota.'
      );
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/65 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="courier-rate-customer-title"
    >
      <form
        onSubmit={handleConfirmSubmit}
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden animate-in fade-in duration-150"
      >
        <div className="flex items-start justify-between gap-3 border-b border-emerald-200 bg-emerald-50/70 px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Entrega {order.code} concluída!</span>
            </div>
            <h2
              id="courier-rate-customer-title"
              className="font-display text-lg font-bold text-zinc-950"
            >
              Avaliar Cliente
            </h2>
            <p className="text-xs text-zinc-700 truncate">
              Destinatário:{' '}
              <strong className="text-zinc-950">{customerInfo.customerName}</strong>
            </p>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onSkip}
            aria-label="Pular avaliação"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-emerald-100 hover:text-zinc-900 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* 1 a 5 estrelas */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2 text-center">
            <p className="text-xs font-semibold text-zinc-800">
              Como foi a entrega para este cliente?
            </p>
            <div
              className="flex items-center justify-center gap-1.5"
              role="radiogroup"
              aria-label="Avaliação de 1 a 5 estrelas"
            >
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  onMouseEnter={() => setHoverStars(value)}
                  onMouseLeave={() => setHoverStars(null)}
                  onClick={() => setStars(value)}
                  aria-label={`${value} estrela${value > 1 ? 's' : ''}`}
                  aria-checked={stars === value}
                  role="radio"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <Star
                    className={`h-7 w-7 ${
                      value <= displayedStars
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-zinc-300'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
            <p className="font-mono text-xs font-bold text-amber-900 tabular-nums">
              {stars} de 5 estrela{stars > 1 ? 's' : ''}
            </p>
          </div>

          {/* Tags rápidas de 1 clique */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <p className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                <span>Pontos positivos (1 clique)</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CUSTOMER_RATING_POSITIVE_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      aria-pressed={active}
                      className={`min-h-[36px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                          : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-900">
                <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                <span>Pontos de atenção (1 clique)</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CUSTOMER_RATING_NEGATIVE_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      aria-pressed={active}
                      className={`min-h-[36px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-red-600 bg-red-600 text-white shadow-2xs'
                          : 'border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Observação opcional */}
          <div className="space-y-1">
            <label
              htmlFor="courier-customer-rating-note"
              className="block text-xs font-semibold text-zinc-700"
            >
              Observação (opcional)
            </label>
            <textarea
              id="courier-customer-rating-note"
              rows={2}
              maxLength={240}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Ex.: Portaria liberou rápido, fácil estacionar..."
              className="w-full resize-none rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2.5 border-t border-zinc-200 bg-zinc-50 px-5 py-3.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onSkip}
            className="min-h-[44px] rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 whitespace-nowrap"
          >
            Pular
          </button>

          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 shadow-xs whitespace-nowrap"
          >
            <Star className="h-4 w-4 fill-white" aria-hidden="true" />
            <span>{isSubmitting ? 'Salvando...' : 'Enviar Avaliação'}</span>
          </button>
        </div>
      </form>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
}

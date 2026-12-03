import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Bike,
  CheckCircle2,
  Hash,
  KeyRound,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  fetchDeliveryByIdWithStops,
  fetchPublicOrderTrackingByCode,
} from '../lib/supabaseService';
import { CourierQuickNotice, Order, OrderStatus } from '../types';
import { formatVehicleModelAndColor } from '../utils/courierIdentity';
import { formatDateTimeBR } from '../utils/pricing';
import {
  getRealTimeStageLabel,
  isOrderAssignedActive,
  isOrderFinished,
  QUICK_NOTICE_META,
} from '../utils/quickNotice';
import {
  playDiscreteQuickNoticeChime,
  unlockAudioEngine,
} from '../utils/soundAlert';
import { CourierAvatar, VehiclePlateBadge } from './CourierAvatar';
import { OrderStatusBadge } from './EvBadge';
import { RotaJustaLogo } from './RotaJustaLogo';

interface PublicThirdPartyTrackingPageProps {
  initialCode?: string;
  onBackToHome: () => void;
}

function getSimpleStatusLabel(status: OrderStatus): string {
  if (status === 'Aguardando') return 'Aguardando entregador';
  if (status === 'Em Rota') return 'Em Rota';
  if (status === 'Coletado / Retirado') return 'Coletado / Retirado';
  if (status === 'Cancelado') return 'Cancelado';
  return 'Entregue';
}

export function PublicThirdPartyTrackingPage({
  initialCode = '',
  onBackToHome,
}: PublicThirdPartyTrackingPageProps) {
  const [codeInput, setCodeInput] = useState<string>(initialCode);
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(initialCode.trim()));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [activeAlertNotice, setActiveAlertNotice] =
    useState<CourierQuickNotice | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const lastSeenNoticeKeyRef = useRef<string | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const applyFetchedOrder = useCallback(
    (freshOrder: Order | null, notifyIfNew: boolean) => {
      if (!freshOrder) {
        setOrder(null);
        return;
      }

      const nextNotice = freshOrder.courierQuickNotice;
      const nextKey = nextNotice
        ? `${nextNotice.type}|${nextNotice.updatedAt}`
        : null;

      if (
        notifyIfNew &&
        nextNotice &&
        nextKey &&
        nextKey !== lastSeenNoticeKeyRef.current
      ) {
        setActiveAlertNotice(nextNotice);
        if (soundEnabledRef.current) {
          void playDiscreteQuickNoticeChime();
        }
      }

      if (nextKey) {
        lastSeenNoticeKeyRef.current = nextKey;
      }

      setOrder(freshOrder);
      setLastUpdatedAt(new Date().toISOString());
    },
    []
  );

  const loadByCode = useCallback(
    async (rawCode: string, silent = false) => {
      const clean = rawCode.trim();
      if (!clean) {
        setErrorMsg('Informe o código do pedido (ex.: #RS-XXXX).');
        return;
      }

      if (!silent) {
        setIsLoading(true);
        setErrorMsg(null);
        lastSeenNoticeKeyRef.current = null;
        setActiveAlertNotice(null);
      }

      try {
        const found = await fetchPublicOrderTrackingByCode(clean);
        if (!found) {
          if (!silent) {
            setOrder(null);
            setErrorMsg(
              `Pedido "${clean}" não encontrado. Confira o código #RS-XXXX compartilhado com você.`
            );
          }
          return;
        }

        if (typeof window !== 'undefined') {
          const cleanCode = found.code.replace(/^#/, '');
          const url = new URL(window.location.href);
          url.searchParams.delete('acompanhar');
          url.pathname = `/acompanhar/${encodeURIComponent(cleanCode)}`;
          window.history.replaceState({}, '', url.toString());
        }

        applyFetchedOrder(found, silent);
      } catch (err) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Não foi possível consultar este pedido agora.'
          );
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [applyFetchedOrder]
  );

  useEffect(() => {
    if (initialCode.trim()) {
      void loadByCode(initialCode, false);
    }
  }, [initialCode, loadByCode]);

  useEffect(() => {
    const handleFirstInteraction = () => {
      if (soundEnabledRef.current) {
        void unlockAudioEngine();
      }
    };
    window.addEventListener('pointerdown', handleFirstInteraction, {
      once: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
    };
  }, []);

  useEffect(() => {
    if (!order?.id) return;
    const deliveryId = order.id;

    const refreshCurrentOrder = async () => {
      setIsRefreshing(true);
      try {
        const fresh = await fetchDeliveryByIdWithStops(deliveryId);
        if (fresh) {
          applyFetchedOrder(fresh, true);
        }
      } catch {
        // Ignora erro transitório em background
      } finally {
        setIsRefreshing(false);
      }
    };

    const channel = supabase
      .channel(`rotajusta-share-track-${deliveryId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'deliveries',
          filter: `id=eq.${deliveryId}`,
        },
        () => {
          void refreshCurrentOrder();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'delivery_stops',
          filter: `delivery_id=eq.${deliveryId}`,
        },
        () => {
          void refreshCurrentOrder();
        }
      )
      .subscribe();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshCurrentOrder();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const pollInterval = window.setInterval(() => {
      void refreshCurrentOrder();
    }, 5000);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      void supabase.removeChannel(channel);
      window.clearInterval(pollInterval);
    };
  }, [order?.id, applyFetchedOrder]);

  useEffect(() => {
    if (!activeAlertNotice) return;
    const timer = window.setTimeout(() => setActiveAlertNotice(null), 25000);
    return () => window.clearTimeout(timer);
  }, [activeAlertNotice]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void unlockAudioEngine();
    void loadByCode(codeInput, false);
  };

  const handleToggleSound = async () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      await unlockAudioEngine();
      await playDiscreteQuickNoticeChime();
    }
  };

  const allStopsDelivered =
    Boolean(order) &&
    (order?.stops.length ?? 0) > 0 &&
    Boolean(order?.stops.every((s) => s.delivered));
  const isOrderDelivered =
    Boolean(order) &&
    (order?.status === 'Entregue' ||
      (order?.status !== 'Cancelado' && allStopsDelivered));
  const effectiveDisplayStatus: OrderStatus = order
    ? isOrderDelivered
      ? 'Entregue'
      : order.status
    : 'Aguardando';
  const stageLabel = order ? getRealTimeStageLabel(order) : '';
  const activeNoticeMeta = order?.courierQuickNotice
    ? QUICK_NOTICE_META[order.courierQuickNotice.type]
    : null;
  const primaryStop = order?.stops[0];

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <RotaJustaLogo variant="navbar" />
            <span className="hidden sm:inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              Recebimento de Pedido
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleSound()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
              }`}
              title="Ativar ou silenciar aviso sonoro quando o entregador chegar"
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {soundEnabled ? 'Som Ativo' : 'Som Mudo'}
              </span>
            </button>

            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Início</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 space-y-5">
        {activeAlertNotice && order && (
          <div
            role="alert"
            aria-live="assertive"
            className="rounded-2xl border-2 border-emerald-500 bg-emerald-600 p-4 text-white shadow-lg flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 shrink-0">
                <BellRing className="h-5 w-5 text-white animate-bounce" aria-hidden="true" />
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-extrabold leading-snug">
                  {QUICK_NOTICE_META[activeAlertNotice.type].clientHeadline}
                </p>
                <p className="text-xs text-emerald-50">
                  {QUICK_NOTICE_META[activeAlertNotice.type].clientSubtext}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveAlertNotice(null)}
              className="self-start sm:self-center rounded-xl border border-white/40 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              Ok, entendi
            </button>
          </div>
        )}

        {!initialCode.trim() && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <label
                  htmlFor="share-track-code"
                  className="block text-xs font-semibold text-zinc-700 mb-1"
                >
                  Código do pedido compartilhado (#RS-XXXX)
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    id="share-track-code"
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Ex.: #RS-A1B2"
                    className="w-full rounded-xl border border-zinc-300 bg-white pl-9 pr-3 py-2.5 font-mono text-sm font-semibold uppercase text-zinc-900 placeholder:normal-case placeholder:font-normal focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Consultando...</span>
                  </>
                ) : (
                  <span>Acompanhar</span>
                )}
              </button>
            </form>
          </section>
        )}

        {isLoading && !order && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 flex flex-col items-center justify-center gap-3 text-sm text-zinc-600">
            <Loader2
              className="h-6 w-6 animate-spin text-emerald-600"
              aria-hidden="true"
            />
            <span>Carregando status da entrega em tempo real...</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 space-y-2">
            <p className="font-semibold">{errorMsg}</p>
          </div>
        )}

        {order && (
          <article className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-xs space-y-5">
            {/* Cabeçalho do Pedido + Atualização */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-zinc-950 px-2.5 py-1 font-mono text-sm font-black tracking-wider text-white">
                    <Hash className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    <span>{order.code.replace(/^#/, '')}</span>
                  </span>
                  <OrderStatusBadge
                    status={effectiveDisplayStatus}
                    timestamp={
                      effectiveDisplayStatus === 'Coletado / Retirado'
                        ? order.collectedAt
                        : undefined
                    }
                  />
                </div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-zinc-950">
                  Entrega RotaJusta · {order.merchantName}
                </h1>
                {primaryStop && (
                  <p className="text-xs text-zinc-600 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>
                      Destino: {primaryStop.address} ({primaryStop.neighborhood})
                    </span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void loadByCode(order.code, false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-emerald-600' : ''}`}
                  aria-hidden="true"
                />
                <span>Atualizar</span>
              </button>
            </div>

            {/* Status em Tempo Real */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-bold text-zinc-900">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      isOrderFinished(effectiveDisplayStatus)
                        ? 'bg-zinc-400'
                        : 'bg-emerald-500 animate-pulse'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    Status atual: {stageLabel || getSimpleStatusLabel(effectiveDisplayStatus)}
                  </span>
                </span>
                {lastUpdatedAt && (
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    Atualizado às{' '}
                    {new Date(lastUpdatedAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                )}
              </div>

              {effectiveDisplayStatus !== 'Cancelado' && (() => {
                const steps = [
                  {
                    key: 'aguardando',
                    label:
                      order.storefrontOrder &&
                      effectiveDisplayStatus === 'Aguardando' &&
                      !order.readyForPickupAt
                        ? 'Em Preparo'
                        : 'Aguardando',
                  },
                  { key: 'coletado', label: 'Em Coleta' },
                  { key: 'em_rota', label: 'Em Rota' },
                  { key: 'entregue', label: 'Entregue' },
                ] as const;

                const hasCollected =
                  order.courierStage === 'em_rota' ||
                  order.courierStage === 'chegou_no_local' ||
                  effectiveDisplayStatus === 'Coletado / Retirado' ||
                  Boolean(order.collectedAt);

                const hasAssigned =
                  isOrderAssignedActive(effectiveDisplayStatus) ||
                  Boolean(order.assignedCourierId);

                const currentIdx =
                  isOrderDelivered || effectiveDisplayStatus === 'Entregue'
                    ? 3
                    : hasCollected
                    ? 2
                    : hasAssigned
                    ? 1
                    : 0;

                return (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {steps.map((step, idx) => {
                      const isReached = idx <= currentIdx;
                      const isCurrent = idx === currentIdx;
                      return (
                        <div
                          key={step.key}
                          className={`rounded-lg border px-2.5 py-2 text-xs ${
                            isCurrent
                              ? 'border-emerald-600 bg-emerald-600 text-white font-bold shadow-xs'
                              : isReached
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-zinc-200 bg-white text-zinc-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[10px]">
                              0{idx + 1}
                            </span>
                            {isReached && (
                              <CheckCircle2
                                className={`h-3.5 w-3.5 ${
                                  isCurrent ? 'text-white' : 'text-emerald-600'
                                }`}
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <p className="mt-0.5 truncate">{step.label}</p>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Aviso Rápido do Entregador */}
            {!isOrderDelivered &&
              isOrderAssignedActive(effectiveDisplayStatus) &&
              order.courierQuickNotice &&
              activeNoticeMeta && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3.5 space-y-1 text-emerald-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold uppercase tracking-wider">
                    <span className="inline-flex items-center gap-1.5">
                      <BellRing className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                      <span>Aviso do Entregador</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold">
                      {formatDateTimeBR(order.courierQuickNotice.updatedAt)}
                    </span>
                  </div>
                  <p className="text-sm font-bold">{activeNoticeMeta.clientHeadline}</p>
                  <p className="text-xs text-emerald-900">{activeNoticeMeta.clientSubtext}</p>
                </div>
              )}

            {/* Nome do Entregador */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              {order.assignedCourierName ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <CourierAvatar
                      name={order.assignedCourierName}
                      avatarUrl={order.assignedCourierAvatarUrl}
                      size="lg"
                    />
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        <span>Entregador Responsável</span>
                      </span>
                      <p className="font-display text-base font-bold text-zinc-950">
                        {order.assignedCourierName}
                      </p>
                      <p className="text-xs text-zinc-600">
                        {order.assignedCourierVehicleType || 'Veículo'}
                        {formatVehicleModelAndColor(
                          order.assignedCourierVehicleModel,
                          order.assignedCourierVehicleColor
                        )
                          ? ` · ${formatVehicleModelAndColor(
                              order.assignedCourierVehicleModel,
                              order.assignedCourierVehicleColor
                            )}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {order.assignedCourierVehicleType === 'Bike' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                        <Bike className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                        <span>Bicicleta</span>
                      </span>
                    ) : (
                      <VehiclePlateBadge plate={order.assignedCourierPlate} />
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-zinc-600 flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-zinc-400 shrink-0" aria-hidden="true" />
                  <span>
                    Entregador ainda não vinculado — o nome aparecerá aqui assim que a coleta for aceita.
                  </span>
                </div>
              )}
            </div>

            {/* Código de 4 Dígitos para Recebimento por Terceiro */}
            {order.confirmationCode && order.status !== 'Cancelado' && (
              <div className="print:hidden rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-950">
                    <KeyRound className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <span>CÓDIGO DE CONFIRMAÇÃO DE ENTREGA</span>
                  </span>
                  <p className="text-xs font-medium text-emerald-900 leading-relaxed">
                    Informe este código de 4 dígitos ao entregador <strong>somente no ato do recebimento</strong> da encomenda.
                  </p>
                </div>

                <div className="shrink-0 rounded-xl border-2 border-emerald-600 bg-white px-5 py-3 text-center shadow-xs">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                    4 Dígitos
                  </span>
                  <strong className="font-mono text-3xl font-black tracking-[0.25em] text-emerald-800 tabular-nums">
                    {order.confirmationCode}
                  </strong>
                </div>
              </div>
            )}
          </article>
        )}
      </main>
    </div>
  );
}

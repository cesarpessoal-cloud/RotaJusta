import { useState } from 'react';
import {
  ArrowUpRight,
  BellRing,
  Bike,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Hash,
  MessageCircle,
  PackageCheck,
  Printer,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import {
  Order,
  OrderStatus,
  Profile,
  Rating,
  VehicleType,
} from '../types';
import { formatVehicleModelAndColor } from '../utils/courierIdentity';
import { phonesMatch } from '../lib/supabaseService';
import { onlyDigits } from '../utils/documentValidation';
import { normalizeEmail } from '../utils/emailValidation';
import { formatPaymentMethodLabel } from '../utils/pix';
import { formatPickupCode } from '../utils/pickupCode';
import {
  formatBRL,
  formatDateTimeBR,
  formatVehicleModalDisplayName,
  getCompatibleVehiclesForOrderType,
  getDefaultVehicleForOrderType,
  hasCleanMobilityDiscount,
} from '../utils/pricing';
import {
  buildMerchantShareWhatsAppMessage,
  buildThirdPartyShareUrl,
  buildThirdPartyShareWhatsAppMessage,
  buildTrackingUrl,
  buildWhatsAppUrl,
  extractBrPhoneDigits,
  formatShortTimeBR,
  getOrderShortSummary,
  getRealTimeStageLabel,
  isOrderAssignedActive,
  isOrderInProgress,
  QUICK_NOTICE_META,
} from '../utils/quickNotice';
import { formatPickupScheduleLabel } from '../utils/schedule';
import {
  getNextAvailableSuperiorVehicle,
  getNextSuperiorVehicle,
  OnlineCourierCountsByVehicle,
} from '../utils/vehicleCompatibility';
import { CourierAvatar, VehiclePlateBadge } from './CourierAvatar';
import {
  OrderStatusBadge,
  PaymentStatusBadge,
  PropulsionTag,
} from './EvBadge';
import { PixQrCodeSettlement } from './PixQrCodeSettlement';
import { PortoAlegreMap } from './PortoAlegreMap';
import { OrderRatingBox, RatingBadge } from './RatingWidgets';

interface MerchantOrdersListSectionProps {
  sectionId?: string;
  isPfAccount: boolean;
  scopedOwnerId: string;
  scopedUserCpf?: string;
  scopedUserEmail?: string;
  scopedUserPhone?: string;
  ordersScopeTab: 'em_curso' | 'finalizados';
  onChangeOrdersScopeTab: (tab: 'em_curso' | 'finalizados') => void;
  onResetStatusFilter: (status: 'Todos' | OrderStatus) => void;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  filteredOrders: Order[];
  counts: {
    inProgress: number;
    finished: number;
  };
  expandedOrderId: string | null;
  onToggleExpandOrder: (orderId: string | null) => void;
  collectingOrderId: string | null;
  dispatchingOrderId?: string | null;
  upgradingOrderId: string | null;
  confirmingPayOrderId: string | null;
  copiedOrderId: string | null;
  openPixQrOrderIds: Record<string, boolean>;
  onTogglePixQrOrder: (orderId: string, nextOpen: boolean) => void;
  nowMs: number;
  onlineCountsByVehicle: OnlineCourierCountsByVehicle;
  platformPixKey: string | null;
  ratings: Rating[];
  evaluatorId: string;
  onDispatchToCouriers?: (orderId: string) => Promise<void>;
  onUpgradeOrderVehicle?: (
    orderId: string,
    nextVehicle: VehicleType
  ) => Promise<void>;
  onConfirmOrderCollected?: (orderId: string) => Promise<void>;
  onConfirmPixPayment: (orderId: string) => Promise<void>;
  onCopyPixKey: (orderId: string, key: string) => Promise<void>;
  onOpenOrderTracking?: (orderCode: string) => void;
  onPrintLabel: (order: Order) => void;
  onOpenPhotoModal: (modal: { src: string; caption: string }) => void;
  onSubmitRating: (params: {
    deliveryId: string;
    fromProfileId: string;
    toProfileId: string;
    stars: number;
    comment?: string;
  }) => Promise<void>;
  profilesList?: Profile[];
}

export function MerchantOrdersListSection({
  sectionId = 'merchant-orders-priority-section',
  isPfAccount,
  scopedOwnerId,
  scopedUserCpf,
  scopedUserEmail,
  scopedUserPhone,
  ordersScopeTab,
  onChangeOrdersScopeTab,
  onResetStatusFilter,
  searchQuery,
  onChangeSearchQuery,
  filteredOrders,
  counts,
  expandedOrderId,
  onToggleExpandOrder,
  collectingOrderId,
  dispatchingOrderId,
  upgradingOrderId,
  confirmingPayOrderId,
  copiedOrderId,
  openPixQrOrderIds,
  onTogglePixQrOrder,
  nowMs,
  onlineCountsByVehicle,
  platformPixKey,
  ratings,
  evaluatorId,
  onDispatchToCouriers,
  onUpgradeOrderVehicle,
  onConfirmOrderCollected,
  onConfirmPixPayment,
  onCopyPixKey,
  onOpenOrderTracking,
  onPrintLabel,
  onOpenPhotoModal,
  onSubmitRating,
}: MerchantOrdersListSectionProps) {
  const [openShareOrderIds, setOpenShareOrderIds] = useState<
    Record<string, boolean>
  >({});
  const [copiedShareOrderId, setCopiedShareOrderId] = useState<string | null>(
    null
  );

  const handleCopyThirdPartyShareLink = async (
    orderId: string,
    shareUrl: string
  ) => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShareOrderId(orderId);
      window.setTimeout(() => {
        setCopiedShareOrderId((prev) => (prev === orderId ? null : prev));
      }, 2600);
    } catch {
      // Fallback silencioso caso clipboard esteja bloqueado
    }
  };

  return (
    <section
      id={sectionId}
      className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 shadow-xs space-y-4 scroll-mt-24"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-950">
              {isPfAccount
                ? 'Minhas Compras e Entregas'
                : 'Minhas Vendas e Pedidos'}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
                aria-hidden="true"
              />
              <span>Tempo Real</span>
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isPfAccount
              ? 'Acompanhe suas compras da vitrine e entregas solicitadas em tempo real.'
              : 'Pedidos da vitrine e solicitações de entrega ficam em destaque no topo até a conclusão — separados por status e cor.'}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div
            role="tablist"
            aria-label="Separar entregas ativas e concluídas"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={ordersScopeTab === 'em_curso'}
              onClick={() => {
                onChangeOrdersScopeTab('em_curso');
                onResetStatusFilter('Todos');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                ordersScopeTab === 'em_curso'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <span>Ativas / Em Curso</span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800 tabular-nums">
                {counts.inProgress}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ordersScopeTab === 'finalizados'}
              onClick={() => {
                onChangeOrdersScopeTab('finalizados');
                onResetStatusFilter('Todos');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                ordersScopeTab === 'finalizados'
                  ? 'bg-white text-sky-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <span>Concluídas / Entregues</span>
              <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-800 tabular-nums">
                {counts.finished}
              </span>
            </button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="Buscar #RS-XXXX, cliente..."
              aria-label="Buscar pedidos por código #RS-XXXX, cliente ou bairro"
              className="w-full sm:w-56 rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Color legend for quick operational scanning */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-zinc-600 border-b border-zinc-100 pb-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
          <span className="text-amber-900">Aguardando / Pendente</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" />
          <span className="text-emerald-900">Em Rota / Coletado / Pago</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-600" aria-hidden="true" />
          <span className="text-slate-700">Concluída / Histórico</span>
        </span>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-8 text-center space-y-1.5">
          <p className="text-sm font-semibold text-zinc-800">
            {ordersScopeTab === 'em_curso'
              ? isPfAccount
                ? 'Nenhuma compra ou entrega ativa no momento.'
                : 'Nenhuma venda ou entrega ativa no momento.'
              : 'Nenhum pedido concluído encontrado.'}
          </p>
          <p className="text-xs text-zinc-500">
            {ordersScopeTab === 'em_curso'
              ? isPfAccount
                ? 'Compre na vitrine de uma loja ou solicite uma nova entrega abaixo.'
                : 'Novas vendas da vitrine ou entregas solicitadas abaixo aparecerão aqui em tempo real.'
              : 'Pedidos entregues ou cancelados ficarão registrados aqui.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const deliveredStops = order.stops.filter((s) => s.delivered).length;
            const isExpanded = expandedOrderId === order.id;
            const orderScheduleLabel = formatPickupScheduleLabel(
              order.pickupSchedule
            );
            const customerDisplay =
              order.storefrontOrder?.customerName ||
              order.stops[0]?.expectedRecipient ||
              order.destinationNeighborhood;
            const shortSummary = getOrderShortSummary(order);
            const isInProgress = isOrderInProgress(order.status);
            const isAssignedActive = isOrderAssignedActive(order.status);
            const isCollecting = collectingOrderId === order.id;
            const isBuyerPurchase =
              order.merchantId !== scopedOwnerId &&
              ((Boolean(scopedOwnerId) &&
                (order.buyerId === scopedOwnerId ||
                  order.storefrontOrder?.customerId === scopedOwnerId)) ||
                (Boolean(scopedUserCpf) &&
                  Boolean(order.buyerCpf) &&
                  onlyDigits(order.buyerCpf || '') ===
                    onlyDigits(scopedUserCpf || '')) ||
                (Boolean(scopedUserEmail) &&
                  normalizeEmail(
                    order.buyerEmail ||
                      order.storefrontOrder?.customerEmail ||
                      ''
                  ) === normalizeEmail(scopedUserEmail || '')) ||
                (Boolean(scopedUserPhone) &&
                  phonesMatch(
                    order.buyerPhone || order.storefrontOrder?.customerPhone,
                    scopedUserPhone
                  )));
            const canShareThirdPartyTracking = isBuyerPurchase || isPfAccount;
            const realTimeStageLabel = getRealTimeStageLabel(order);
            const isAwaitingStorefrontPix =
              Boolean(order.storefrontOrder) &&
              (!order.financialStatus ||
                order.financialStatus === 'aguardando_pagamento') &&
              (!order.paymentStatus ||
                order.paymentStatus === 'pendente_pagamento');

            const isVitrinePreparing =
              Boolean(order.storefrontOrder) &&
              order.status === 'Aguardando' &&
              !order.readyForPickupAt;
            const isVitrineDispatchedWaiting =
              Boolean(order.storefrontOrder) &&
              order.status === 'Aguardando' &&
              Boolean(order.readyForPickupAt);
            const isDispatching = dispatchingOrderId === order.id;

            const referenceTimestamp =
              order.storefrontOrder && order.readyForPickupAt
                ? order.readyForPickupAt
                : order.createdAt;
            const createdMs = new Date(referenceTimestamp).getTime();
            const elapsedMs = Number.isNaN(createdMs)
              ? 0
              : Math.max(0, nowMs - createdMs);
            const canShowUpgrade =
              order.status === 'Aguardando' &&
              !isVitrinePreparing &&
              elapsedMs >= 3 * 60 * 1000;
            const currentVehicle =
              order.requestedVehicle || getDefaultVehicleForOrderType(order.type);
            const allowedForType = getCompatibleVehiclesForOrderType(order.type);
            const nextAvailableVehicle = canShowUpgrade
              ? getNextAvailableSuperiorVehicle(
                  currentVehicle,
                  onlineCountsByVehicle,
                  allowedForType
                ) || getNextSuperiorVehicle(currentVehicle, allowedForType)
              : null;
            const isUpgrading = upgradingOrderId === order.id;
            const isPaymentPending =
              !order.paymentStatus ||
              order.paymentStatus === 'pendente_pagamento';
            const orderTrackingUrl = buildTrackingUrl(order.code);
            const collectedShortTime = formatShortTimeBR(order.collectedAt);

            // Visual color separation by status
            const cardToneClass = !isInProgress
              ? 'border-slate-300 border-l-4 border-l-sky-600 bg-slate-50/85 hover:bg-slate-100/75'
              : order.status === 'Aguardando'
              ? 'border-amber-300 border-l-4 border-l-amber-500 bg-amber-50/75 hover:bg-amber-50'
              : 'border-emerald-300 border-l-4 border-l-emerald-600 bg-emerald-50/65 hover:bg-emerald-50';

            const displayOrderValue = order.storefrontOrder
              ? order.storefrontOrder.grandTotal
              : order.grossTotal;

            return (
              <div
                key={order.id}
                className={`rounded-xl border p-4 sm:p-5 transition-colors ${cardToneClass}`}
              >
                {/* Primary Row */}
                <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-zinc-950">
                        {order.code}
                      </span>
                      {order.storefrontOrder && (
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            isBuyerPurchase
                              ? 'bg-sky-700 text-white'
                              : 'bg-emerald-700 text-white'
                          }`}
                        >
                          <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {isBuyerPurchase ? 'Compra Vitrine' : 'Venda Vitrine'}
                          </span>
                        </span>
                      )}
                      <span className="text-sm font-semibold text-zinc-900 truncate">
                        {isBuyerPurchase ? order.merchantName : customerDisplay}
                      </span>
                      <OrderStatusBadge
                        status={order.status}
                        timestamp={
                          order.status === 'Coletado / Retirado'
                            ? order.collectedAt
                            : undefined
                        }
                      />
                      {order.assignedCourierName && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white/90 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                          <span>Entregador: {order.assignedCourierName}</span>
                        </span>
                      )}
                      {isInProgress && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-zinc-700">
                          <span>Etapa: {realTimeStageLabel}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-zinc-700">
                      {shortSummary}
                      <span aria-hidden="true"> · </span>
                      <strong className="font-mono font-bold text-zinc-950 tabular-nums">
                        {formatBRL(displayOrderValue)}
                      </strong>
                      {order.storefrontOrder && (
                        <span className="text-zinc-600">
                          {' '}
                          (Frete: {formatBRL(order.storefrontOrder.freightTotal)})
                        </span>
                      )}
                      {order.status === 'Coletado / Retirado' &&
                        collectedShortTime && (
                          <span className="text-indigo-700 font-medium">
                            {' '}
                            · Retirado às {collectedShortTime}
                          </span>
                        )}
                    </p>

                    {isInProgress &&
                      isBuyerPurchase &&
                      isAwaitingStorefrontPix && (
                        <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950">
                          <span>
                            Aguardando Pagamento PIX ({order.code}) — confirme o PIX para enviar o pedido para preparo na loja
                          </span>
                        </p>
                      )}

                    {isInProgress &&
                      !isBuyerPurchase &&
                      isVitrinePreparing && (
                        <p
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold ${
                            isAwaitingStorefrontPix
                              ? 'border-amber-300 bg-amber-50 text-amber-950'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-950'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {isAwaitingStorefrontPix
                              ? 'Aguardando pagamento PIX do cliente antes de chamar entregador.'
                              : 'Em Preparo / Embalagem — clique em "Produto Embalado / Chamar Entregador" quando estiver pronto para retirada.'}
                          </span>
                        </p>
                      )}

                    {isInProgress &&
                      !isBuyerPurchase &&
                      isVitrineDispatchedWaiting && (
                        <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-900">
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-emerald-700 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            Pronto para Retirada · Oferta enviada para a fila dos entregadores
                          </span>
                        </p>
                      )}

                    {isInProgress && order.confirmationCode && (
                      <div
                        className={`print:hidden inline-flex flex-col gap-0.5 rounded-xl border-2 px-3 py-2 shadow-2xs ${
                          isBuyerPurchase && isAwaitingStorefrontPix
                            ? 'border-amber-300 bg-amber-50/70 text-amber-950'
                            : 'border-emerald-400 bg-emerald-50 text-emerald-950'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[11px] font-extrabold uppercase tracking-wide ${
                              isBuyerPurchase && isAwaitingStorefrontPix
                                ? 'text-amber-900'
                                : 'text-emerald-900'
                            }`}
                          >
                            CÓDIGO DE CONFIRMAÇÃO DE ENTREGA:
                          </span>
                          <strong
                            className={`rounded-md px-2.5 py-0.5 font-mono text-sm font-black tracking-[0.2em] text-white tabular-nums ${
                              isBuyerPurchase && isAwaitingStorefrontPix
                                ? 'bg-amber-700'
                                : 'bg-emerald-700'
                            }`}
                          >
                            {order.confirmationCode}
                          </strong>
                        </div>
                        {isBuyerPurchase && (
                          <span
                            className={`text-[11px] font-medium ${
                              isAwaitingStorefrontPix
                                ? 'text-amber-900'
                                : 'text-emerald-800'
                            }`}
                          >
                            Informe ao entregador somente no ato do recebimento.
                          </span>
                        )}
                      </div>
                    )}

                    {isAssignedActive && order.courierQuickNotice && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                        <BellRing
                          className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {QUICK_NOTICE_META[order.courierQuickNotice.type].clientHeadline}{' '}
                          <span className="font-mono text-[11px] text-emerald-700 tabular-nums">
                            ({formatShortTimeBR(order.courierQuickNotice.updatedAt)})
                          </span>
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isInProgress && (
                      <>
                        {!isBuyerPurchase &&
                        isVitrinePreparing &&
                        onDispatchToCouriers ? (
                          <button
                            type="button"
                            disabled={isDispatching || isAwaitingStorefrontPix}
                            onClick={() => void onDispatchToCouriers(order.id)}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold shadow-xs transition-colors whitespace-nowrap ${
                              isAwaitingStorefrontPix
                                ? 'border border-amber-300 bg-amber-100 text-amber-900 cursor-not-allowed opacity-75'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60'
                            }`}
                          >
                            <PackageCheck
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {isDispatching
                                ? 'Chamando entregador...'
                                : isAwaitingStorefrontPix
                                ? 'Aguardando PIX para Chamar Entregador'
                                : 'Produto Embalado / Chamar Entregador'}
                            </span>
                          </button>
                        ) : !isBuyerPurchase &&
                        canShowUpgrade &&
                        nextAvailableVehicle &&
                        onUpgradeOrderVehicle ? (
                          <button
                            type="button"
                            disabled={isUpgrading}
                            onClick={() =>
                              void onUpgradeOrderVehicle(
                                order.id,
                                nextAvailableVehicle
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap"
                          >
                            <ArrowUpRight
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {isUpgrading
                                ? 'Ampliando...'
                                : 'Ampliar para próxima categoria'}
                            </span>
                          </button>
                        ) : !isBuyerPurchase &&
                          order.status === 'Em Rota' &&
                          onConfirmOrderCollected ? (
                          <button
                            type="button"
                            disabled={isCollecting}
                            onClick={() =>
                              void onConfirmOrderCollected(order.id)
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
                          >
                            <PackageCheck
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {isCollecting
                                ? 'Confirmando...'
                                : 'Pedido coletado / retirado'}
                            </span>
                          </button>
                        ) : !isBuyerPurchase &&
                          order.status === 'Coletado / Retirado' &&
                          isPaymentPending ? (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleExpandOrder(order.id);
                              onTogglePixQrOrder(order.id, true);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 whitespace-nowrap"
                          >
                            <QrCode
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Pagar / Confirmar Pix</span>
                          </button>
                        ) : onOpenOrderTracking ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrderTracking(order.code)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 whitespace-nowrap"
                          >
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Acompanhar Rastreio</span>
                          </button>
                        ) : (
                          <a
                            href={orderTrackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 whitespace-nowrap"
                          >
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Acompanhar Rastreio</span>
                          </a>
                        )}
                      </>
                    )}

                    {!isInProgress && (
                      <PaymentStatusBadge status={order.paymentStatus} compact />
                    )}

                    {isInProgress && canShareThirdPartyTracking && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenShareOrderIds((prev) => ({
                            ...prev,
                            [order.id]: !prev[order.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <Share2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>Compartilhar Acompanhamento / Código</span>
                      </button>
                    )}

                    {!isBuyerPurchase && (
                      <button
                        type="button"
                        onClick={() => onPrintLabel(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Imprimir Comanda / Etiqueta</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onToggleExpandOrder(isExpanded ? null : order.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
                    >
                      <span>
                        {isExpanded ? 'Ocultar detalhes' : 'Detalhes e Mapa'}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {isInProgress &&
                  canShareThirdPartyTracking &&
                  openShareOrderIds[order.id] &&
                  (() => {
                    const thirdPartyShareUrl = buildThirdPartyShareUrl(order.code);
                    const thirdPartyWhatsAppHref = buildWhatsAppUrl({
                      message: buildThirdPartyShareWhatsAppMessage({
                        orderCode: order.code,
                        confirmationCode: order.confirmationCode,
                        statusLabel: realTimeStageLabel || order.status,
                        courierName: order.assignedCourierName,
                        shareUrl: thirdPartyShareUrl,
                      }),
                    });
                    const isShareCopied = copiedShareOrderId === order.id;
                    return (
                      <div className="mt-3 rounded-xl border border-emerald-300 bg-white p-3.5 space-y-2.5 shadow-2xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <p className="text-xs font-bold text-emerald-950">
                              Compartilhar Acompanhamento e Código com Recebedor ({order.code})
                            </p>
                            <p className="text-[11px] text-zinc-600">
                              Quem for receber no endereço pode abrir este link sem login para ver o status ao vivo, o nome do entregador e o código de 4 dígitos.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyThirdPartyShareLink(
                                order.id,
                                thirdPartyShareUrl
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap"
                          >
                            {isShareCopied ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-600"
                                  aria-hidden="true"
                                />
                                <span>Link Copiado!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copiar Link</span>
                              </>
                            )}
                          </button>

                          <a
                            href={thirdPartyWhatsAppHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-green-700 whitespace-nowrap"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Abrir no WhatsApp</span>
                            <ExternalLink className="h-3 w-3 opacity-80" aria-hidden="true" />
                          </a>

                          <a
                            href={thirdPartyShareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Visualizar Página Pública</span>
                          </a>
                        </div>
                      </div>
                    );
                  })()}

                {/* Expanded Secondary Details */}
                {isExpanded && (
                  <div className="mt-4 space-y-4 border-t border-black/10 pt-4 bg-white/80 rounded-xl p-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                      <span>
                        Coleta: <strong>{order.pickupAddress}</strong> (
                        {order.pickupNeighborhood})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Criado em{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateTimeBR(order.createdAt)}
                        </span>
                      </span>
                      {order.requestedVehicle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Modal:{' '}
                            {formatVehicleModalDisplayName(
                              order.requestedVehicle
                            )}
                          </span>
                        </>
                      )}
                      {orderScheduleLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-amber-800">
                            {orderScheduleLabel}
                          </span>
                        </>
                      )}
                      {order.assignedCourierName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {deliveredStops}/{order.stops.length} paradas concluídas
                          </span>
                        </>
                      )}
                    </div>

                    {order.type === 'frete' && order.freightDetails && (
                      <p className="text-xs text-zinc-600">
                        Carga:{' '}
                        <strong>{order.freightDetails.cargoDescription}</strong>{' '}
                        · Porte{' '}
                        {order.freightDetails.cargoSize === 'grande'
                          ? 'Grande/Volumoso'
                          : 'Médio'}{' '}
                        ·{' '}
                        {order.freightDetails.includeHelper
                          ? 'Com ajudante'
                          : 'Sem ajudante'}{' '}
                        · Acesso: {order.freightDetails.accessNote}
                      </p>
                    )}

                    {order.storefrontOrder && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-950">
                            <ShoppingBag
                              className="h-3.5 w-3.5 text-emerald-700"
                              aria-hidden="true"
                            />
                            <span>
                              Pedido da Vitrine · Cliente:{' '}
                              {order.storefrontOrder.customerName}
                              {order.storefrontOrder.customerPhone
                                ? ` (${order.storefrontOrder.customerPhone})`
                                : ''}
                            </span>
                          </span>
                          <span className="font-mono font-bold text-emerald-900 tabular-nums">
                            Total c/ frete:{' '}
                            {formatBRL(order.storefrontOrder.grandTotal)}
                          </span>
                        </div>
                        <ul className="space-y-1 text-zinc-700">
                          {order.storefrontOrder.items.map((item) => (
                            <li
                              key={`${order.id}-${item.productId}-${item.name}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>
                                <strong className="font-mono text-zinc-900">
                                  {item.quantity}x
                                </strong>{' '}
                                {item.name}
                              </span>
                              <span className="font-mono text-zinc-900 tabular-nums">
                                {formatBRL(item.lineTotal)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="border-t border-emerald-200/80 pt-1.5 text-[11px] text-emerald-950 flex flex-wrap gap-x-3 gap-y-0.5 font-mono tabular-nums">
                          <span>
                            Produtos:{' '}
                            {formatBRL(order.storefrontOrder.productsSubtotal)}
                          </span>
                          <span>
                            Frete RotaJusta:{' '}
                            {formatBRL(order.storefrontOrder.freightTotal)}
                          </span>
                        </p>
                      </div>
                    )}

                    {/* Courier ID Card */}
                    {order.status !== 'Aguardando' &&
                      order.assignedCourierName &&
                      (() => {
                        const vehicleModelAndColor = formatVehicleModelAndColor(
                          order.assignedCourierVehicleModel,
                          order.assignedCourierVehicleColor
                        );
                        const isBikeCourier =
                          order.assignedCourierVehicleType === 'Bike';

                        return (
                          <div
                            className={`rounded-xl border-2 p-3.5 sm:p-4 space-y-3 ${
                              isAssignedActive
                                ? 'border-emerald-300 bg-emerald-50/50'
                                : 'border-zinc-200 bg-zinc-50/70'
                            }`}
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="flex items-center gap-3">
                                <CourierAvatar
                                  name={order.assignedCourierName}
                                  avatarUrl={order.assignedCourierAvatarUrl}
                                  size="lg"
                                />
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center gap-1 rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                      <ShieldCheck
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      <span>Entregador Identificado</span>
                                    </span>
                                    <RatingBadge
                                      avg={order.assignedCourierRatingAvg}
                                      count={order.assignedCourierRatingCount}
                                      compact
                                    />
                                    <PropulsionTag
                                      propulsion={order.assignedCourierPropulsion}
                                      vehicleType={
                                        order.assignedCourierVehicleType
                                      }
                                    />
                                  </div>
                                  <p className="font-display text-sm sm:text-base font-bold text-zinc-900">
                                    {order.assignedCourierName}
                                  </p>
                                  <p className="text-xs text-zinc-600">
                                    {order.assignedCourierVehicleType || 'Veículo'}
                                    {vehicleModelAndColor
                                      ? ` · ${vehicleModelAndColor}`
                                      : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                {isBikeCourier ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs">
                                    <Bike
                                      className="h-4 w-4 text-emerald-600"
                                      aria-hidden="true"
                                    />
                                    <span>Entrega de Bicicleta</span>
                                  </span>
                                ) : (
                                  <VehiclePlateBadge
                                    plate={order.assignedCourierPlate}
                                  />
                                )}
                              </div>
                            </div>

                            {order.status === 'Em Rota' && (
                              <p className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                                <ShieldCheck
                                  className="h-4 w-4 text-amber-700 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  Confira a foto, a{' '}
                                  {isBikeCourier ? 'bicicleta' : 'placa'} e o
                                  código{' '}
                                  <strong className="font-mono">
                                    {order.code}
                                  </strong>{' '}
                                  antes de entregar o pacote.
                                </span>
                              </p>
                            )}
                          </div>
                        );
                      })()}

                    {/* Código de Retirada & Rastreamento / WhatsApp */}
                    {isInProgress && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="inline-flex items-center gap-1 rounded-md bg-zinc-950 px-2.5 py-1 font-mono text-sm font-black tracking-wider text-white">
                              <Hash
                                className="h-3.5 w-3.5 text-amber-400"
                                aria-hidden="true"
                              />
                              <span>{order.code.replace(/^#/, '')}</span>
                            </span>
                            <span className="text-xs font-semibold text-zinc-900">
                              Código de Retirada
                            </span>
                            {order.confirmationCode && (
                              <div className="print:hidden inline-flex items-center gap-1.5 rounded-md border border-emerald-400 bg-emerald-50 px-2.5 py-1">
                                <span className="text-[11px] font-bold uppercase text-emerald-900">
                                  Código Confirmação (4 dígitos):
                                </span>
                                <strong className="font-mono text-sm font-black tracking-[0.18em] text-emerald-800 tabular-nums">
                                  {order.confirmationCode}
                                </strong>
                              </div>
                            )}
                          </div>

                          {(() => {
                            const nextStop =
                              order.stops.find((s) => !s.delivered) ||
                              order.stops[0];
                            const recipientPhone =
                              (nextStop &&
                                extractBrPhoneDigits(nextStop.recipientNote)) ||
                              (nextStop &&
                                extractBrPhoneDigits(
                                  nextStop.expectedRecipient
                                )) ||
                              undefined;
                            const shareWhatsAppUrl = buildWhatsAppUrl({
                              phone: recipientPhone,
                              message: buildMerchantShareWhatsAppMessage({
                                orderCode: order.code,
                                statusLabel: order.status,
                                activeNotice: order.courierQuickNotice,
                                courierName: order.assignedCourierName,
                                vehicleSummary: formatVehicleModelAndColor(
                                  order.assignedCourierVehicleModel,
                                  order.assignedCourierVehicleColor
                                ),
                                plate:
                                  order.assignedCourierVehicleType === 'Bike'
                                    ? undefined
                                    : order.assignedCourierPlate,
                                trackingUrl: orderTrackingUrl,
                              }),
                            });
                            return (
                              <div className="flex flex-wrap items-center gap-2">
                                {!isBuyerPurchase && (
                                  <button
                                    type="button"
                                    onClick={() => onPrintLabel(order)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-950 px-3 py-1.5 text-xs font-bold text-white hover:bg-zinc-800 whitespace-nowrap"
                                  >
                                    <Printer
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>Imprimir Comanda / Etiqueta</span>
                                  </button>
                                )}
                                {!isBuyerPurchase && (
                                  <a
                                    href={shareWhatsAppUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-green-700 whitespace-nowrap"
                                  >
                                    <MessageCircle
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>WhatsApp ({order.code})</span>
                                  </a>
                                )}
                                {canShareThirdPartyTracking && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyThirdPartyShareLink(
                                        order.id,
                                        buildThirdPartyShareUrl(order.code)
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                                  >
                                    {copiedShareOrderId === order.id ? (
                                      <>
                                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                        <span>Link Copiado!</span>
                                      </>
                                    ) : (
                                      <>
                                        <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Compartilhar Acompanhamento / Código</span>
                                      </>
                                    )}
                                  </button>
                                )}
                                <a
                                  href={orderTrackingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 whitespace-nowrap"
                                >
                                  <ExternalLink
                                    className="h-3.5 w-3.5 text-emerald-600"
                                    aria-hidden="true"
                                  />
                                  <span>Rastreio</span>
                                </a>
                              </div>
                            );
                          })()}
                        </div>

                        {order.type === 'rota' && order.stops.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-amber-200/80 pt-2 text-[11px]">
                            <span className="font-semibold text-amber-950 mr-1">
                              Pacotes:
                            </span>
                            {order.stops.map((stop) => (
                              <span
                                key={stop.id}
                                className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-zinc-800"
                              >
                                <span>#{stop.sequence}:</span>
                                <strong className="font-mono text-zinc-950">
                                  {stop.pickupCode || formatPickupCode(stop.id)}
                                </strong>
                              </span>
                            ))}
                          </div>
                        )}

                        {order.courierNoticeHistory &&
                          order.courierNoticeHistory.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 border-t border-amber-200/80 pt-2">
                              {order.courierNoticeHistory.map((evt, idx) => (
                                <span
                                  key={`${evt.type}-${evt.updatedAt}-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-black/10 bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-800"
                                >
                                  <Clock
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {QUICK_NOTICE_META[evt.type].courierButtonLabel}
                                  </span>
                                  <span className="font-mono text-zinc-500">
                                    {formatDateTimeBR(evt.updatedAt)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                      </div>
                    )}

                    {/* Financial Pix Card when order is accepted */}
                    {order.status !== 'Aguardando' &&
                      !isBuyerPurchase &&
                      (() => {
                        const hasOrderDiscount = hasCleanMobilityDiscount(
                          order.assignedCourierPropulsion,
                          order.assignedCourierVehicleType
                        );
                        const appliedFee =
                          order.appliedPlatformFee ??
                          (hasOrderDiscount
                            ? Number((order.standardPlatformFee * 0.5).toFixed(2))
                            : order.standardPlatformFee);
                        const netCourierValue =
                          order.netCourierPayout ??
                          Number((order.grossTotal - appliedFee).toFixed(2));
                        const isPlatformPix =
                          order.paymentMethod === 'pix_plataforma';
                        const settlementPixKey = isPlatformPix
                          ? platformPixKey
                          : order.assignedCourierPixKey;
                        const settlementAmount = isPlatformPix
                          ? order.grossTotal
                          : netCourierValue;
                        const settlementRecipient = isPlatformPix
                          ? 'RotaJusta Porto Alegre'
                          : order.assignedCourierName || 'Entregador';
                        const isQrVisible =
                          openPixQrOrderIds[order.id] ?? isPaymentPending;

                        return (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-emerald-200/60 pb-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <QrCode
                                  className="h-4 w-4 text-emerald-700 shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="text-xs font-semibold text-zinc-900">
                                  Pagamento Pix ({order.code}) ·{' '}
                                  {formatPaymentMethodLabel(order.paymentMethod)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onTogglePixQrOrder(order.id, !isQrVisible)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
                                >
                                  <QrCode
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {isQrVisible
                                      ? 'Ocultar QR Code Pix'
                                      : 'Pagar via QR Code Pix'}
                                  </span>
                                </button>
                                <PaymentStatusBadge
                                  status={order.paymentStatus}
                                  compact
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                              <div>
                                <span className="text-zinc-500 block">
                                  Valor Total da Entrega
                                </span>
                                <strong className="font-mono text-sm font-bold text-zinc-900 tabular-nums">
                                  {formatBRL(order.grossTotal)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-zinc-500 block">
                                  Ganho Líquido do Entregador
                                </span>
                                <strong className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                                  {formatBRL(netCourierValue)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-zinc-500 block">
                                  {hasOrderDiscount
                                    ? 'Taxa Operacional (-50% Bike/EV)'
                                    : 'Taxa Operacional Inicial'}
                                </span>
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  {hasOrderDiscount && (
                                    <span className="font-mono text-xs text-zinc-400 line-through tabular-nums">
                                      {formatBRL(order.standardPlatformFee)}
                                    </span>
                                  )}
                                  <strong className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                                    {formatBRL(appliedFee)}
                                  </strong>
                                </div>
                              </div>
                            </div>

                            {isQrVisible && (
                              <PixQrCodeSettlement
                                orderCode={order.code}
                                amount={settlementAmount}
                                recipientName={settlementRecipient}
                                pixKey={settlementPixKey}
                                paymentStatus={order.paymentStatus}
                                viewerRole="merchant"
                                isConfirming={confirmingPayOrderId === order.id}
                                onConfirmAction={() =>
                                  onConfirmPixPayment(order.id)
                                }
                                confirmButtonLabel="Confirmar Pagamento Enviado"
                              />
                            )}

                            {!isPlatformPix ? (
                              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-xs">
                                <div className="space-y-0.5">
                                  <p className="text-zinc-600">
                                    Chave Pix:{' '}
                                    {order.assignedCourierPixKey ? (
                                      <code className="font-mono font-semibold text-zinc-900">
                                        {order.assignedCourierPixKey}
                                      </code>
                                    ) : (
                                      <span className="text-amber-700 font-medium">
                                        Chave Pix ainda não cadastrada pelo
                                        entregador
                                      </span>
                                    )}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {order.assignedCourierPixKey && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onCopyPixKey(
                                          order.id,
                                          order.assignedCourierPixKey!
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 whitespace-nowrap"
                                    >
                                      {copiedOrderId === order.id ? (
                                        <>
                                          <Check
                                            className="h-3.5 w-3.5 text-emerald-600"
                                            aria-hidden="true"
                                          />
                                          <span>Chave Copiada</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                          <span>Copiar Chave Pix</span>
                                        </>
                                      )}
                                    </button>
                                  )}

                                  {isPaymentPending && (
                                    <button
                                      type="button"
                                      disabled={confirmingPayOrderId === order.id}
                                      onClick={() =>
                                        void onConfirmPixPayment(order.id)
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                                    >
                                      <CheckCircle2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {confirmingPayOrderId === order.id
                                          ? 'Confirmando...'
                                          : 'Confirmar Pix Realizado'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-xs">
                                <div className="space-y-0.5">
                                  <p className="text-zinc-600">
                                    Chave Pix Oficial{' '}
                                    <strong className="text-zinc-900">
                                      RotaJusta
                                    </strong>
                                    :{' '}
                                    {platformPixKey ? (
                                      <code className="font-mono font-semibold text-zinc-900">
                                        {platformPixKey}
                                      </code>
                                    ) : (
                                      <span className="text-amber-700 font-medium">
                                        Não configurada no Admin
                                      </span>
                                    )}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {platformPixKey && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onCopyPixKey(order.id, platformPixKey)
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 whitespace-nowrap"
                                    >
                                      {copiedOrderId === order.id ? (
                                        <>
                                          <Check
                                            className="h-3.5 w-3.5 text-emerald-600"
                                            aria-hidden="true"
                                          />
                                          <span>Chave Copiada</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                          <span>Copiar Chave Pix</span>
                                        </>
                                      )}
                                    </button>
                                  )}

                                  {isPaymentPending && (
                                    <button
                                      type="button"
                                      disabled={confirmingPayOrderId === order.id}
                                      onClick={() =>
                                        void onConfirmPixPayment(order.id)
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                                    >
                                      <CheckCircle2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {confirmingPayOrderId === order.id
                                          ? 'Confirmando...'
                                          : 'Confirmar Pagamento'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                    {/* Map & Stops */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
                      <div className="lg:col-span-6">
                        <PortoAlegreMap
                          pickup={{
                            label: order.merchantName,
                            address: order.pickupAddress,
                            neighborhood: order.pickupNeighborhood,
                            lat: order.pickupLat,
                            lng: order.pickupLng,
                          }}
                          stops={order.stops}
                          orderCode={order.code}
                          heightClass="h-[270px]"
                          title={`Mapa ${order.code}`}
                        />
                      </div>

                      <div className="lg:col-span-6 space-y-2.5">
                        {order.stops.map((stop) => (
                          <div
                            key={stop.id}
                            className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs ${
                              stop.delivered
                                ? 'border-emerald-200 bg-emerald-50/40'
                                : 'border-zinc-200 bg-zinc-50'
                            }`}
                          >
                            <div className="space-y-1 flex-1 min-w-0">
                              <p className="font-medium text-zinc-900">
                                <span className="font-mono text-zinc-500 mr-1.5">
                                  #{stop.sequence}
                                </span>
                                {order.type === 'rota' && (
                                  <span className="mr-1.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-zinc-900">
                                    {stop.pickupCode || formatPickupCode(stop.id)}
                                  </span>
                                )}
                                {stop.address}
                              </p>
                              <p className="text-zinc-500">
                                Bairro {stop.neighborhood}
                                {stop.expectedRecipient
                                  ? ` · Recebedor: ${stop.expectedRecipient}`
                                  : ''}
                                {stop.recipientNote ? ` · ${stop.recipientNote}` : ''}
                              </p>
                              {stop.delivered && stop.receiverName && (
                                <p className="text-emerald-700 font-semibold">
                                  Entregue para {stop.receiverName}
                                  {stop.deliveredAt
                                    ? ` (${formatDateTimeBR(stop.deliveredAt)})`
                                    : ''}
                                </p>
                              )}

                              {stop.proofPhotoDataUrl && (
                                <div className="pt-1.5 flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenPhotoModal({
                                        src: stop.proofPhotoDataUrl!,
                                        caption: `${order.code} · Parada #${stop.sequence} — Recebido por ${stop.receiverName || 'Destinatário'}`,
                                      })
                                    }
                                    className="group relative overflow-hidden rounded-md border border-zinc-300 bg-white focus-visible:outline-2 focus-visible:outline-emerald-600"
                                  >
                                    <img
                                      src={stop.proofPhotoDataUrl}
                                      alt={`Comprovante visual da parada ${stop.sequence}`}
                                      className="h-14 w-20 object-cover transition-transform group-hover:scale-105"
                                    />
                                  </button>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600">
                                    <Camera
                                      className="h-3.5 w-3.5 text-emerald-600"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      Comprovante anexado (clique p/ ampliar)
                                    </span>
                                  </span>
                                </div>
                              )}
                            </div>

                            {stop.delivered ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold shrink-0">
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Entregue</span>
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium shrink-0">
                                Pendente
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Mutual Rating Box after Delivery Completed */}
                {order.status === 'Entregue' && (
                  <div className="mt-3">
                    <OrderRatingBox
                      buttonLabel="Avaliar Entregador"
                      targetName={order.assignedCourierName || 'Entregador'}
                      commentPlaceholder="Comentário opcional: pontualidade, educação e cuidado com a carga..."
                      existingRating={ratings.find(
                        (r) =>
                          r.deliveryId === order.id &&
                          r.fromProfileId === evaluatorId
                      )}
                      canRate={Boolean(evaluatorId && order.assignedCourierId)}
                      unavailableNote="Avaliação disponível quando condutor e solicitante estiverem vinculados."
                      onSubmit={async (stars, comment) => {
                        if (!evaluatorId || !order.assignedCourierId) return;
                        await onSubmitRating({
                          deliveryId: order.id,
                          fromProfileId: evaluatorId,
                          toProfileId: order.assignedCourierId,
                          stars,
                          comment,
                        });
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

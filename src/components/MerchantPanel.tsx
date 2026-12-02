import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  BellRing,
  Bike,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Hash,
  MapPin,
  MessageCircle,
  Package,
  PackageCheck,
  Plus,
  Printer,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import {
  resolvePortoAlegreCoordinates,
  SAMPLE_POA_CONSOLIDATED_STOPS,
} from '../constants/portoAlegre';
import {
  calculateUrbanDistanceKm,
  formatFullAddressLine,
  geocodePortoAlegreWithNominatim,
  parseFullAddressLine,
  StructuredAddressValue,
} from '../utils/addressLookup';
import { calculateOsrmDistanceKmWithFallback } from '../utils/osrmRouting';
import { generateConfirmationCode4Digits } from '../lib/supabaseService';
import { AddressAutocompleteFields } from './AddressAutocompleteFields';
import { CourierAvatar, VehiclePlateBadge } from './CourierAvatar';
import {
  CargoSize,
  DeliveryStop,
  MerchantStorefrontConfig,
  Order,
  OrderFlowDirection,
  OrderStatus,
  OrderType,
  PickupSchedule,
  PickupScheduleMode,
  PixPaymentMethod,
  PjFleetVehicle,
  Profile,
  Rating,
  StoreProduct,
  VehicleType,
} from '../types';
import { formatVehicleModelAndColor } from '../utils/courierIdentity';
import { formatPaymentMethodLabel } from '../utils/pix';
import {
  calculatePricing,
  formatBRL,
  formatDateTimeBR,
  formatVehicleModalDisplayName,
  getCompatibleVehiclesForOrderType,
  getDefaultVehicleForOrderType,
  getVehicleModalPricing,
  hasCleanMobilityDiscount,
  PRICING_RULES,
  PROGRESSIVE_PLATFORM_FEE_NOTE,
  roundCurrency,
  VEHICLE_MODAL_PRICING,
} from '../utils/pricing';
import {
  formatPickupCode,
  normalizeCodeSearchQuery,
} from '../utils/pickupCode';
import {
  buildMerchantShareWhatsAppMessage,
  buildTrackingUrl,
  buildWhatsAppUrl,
  extractBrPhoneDigits,
  formatShortTimeBR,
  getOrderShortSummary,
  isOrderAssignedActive,
  isOrderFinished,
  isOrderInProgress,
  QUICK_NOTICE_META,
} from '../utils/quickNotice';
import {
  formatPickupScheduleLabel,
  getTodayDateInputValue,
  getTomorrowDateInputValue,
} from '../utils/schedule';
import {
  countOnlineCouriersByVehicle,
  getNextAvailableSuperiorVehicle,
  getNextSuperiorVehicle,
  getTotalOnlineCouriersFromMap,
  resolveVehicleWithOnlineFallback,
} from '../utils/vehicleCompatibility';
import {
  calculatePjFleetOfferTotal,
  canAccessMerchantStorefront,
  isPendingPjMerchant,
  isPessoaJuridicaProfile,
  mapPjFleetCategoryToVehicleType,
} from '../utils/storefront';
import { EvBadge, FreightBadge, OrderStatusBadge, PaymentStatusBadge, PropulsionTag } from './EvBadge';
import { MapStopPoint, PortoAlegreMap } from './PortoAlegreMap';
import { PixQrCodeSettlement } from './PixQrCodeSettlement';
import { OrderRatingBox, RatingBadge } from './RatingWidgets';
import { DeliveryLabelPrintModal } from './DeliveryLabelPrintModal';
import { MerchantFleetTab } from './MerchantFleetTab';
import { MerchantVitrineTab } from './MerchantVitrineTab';

interface MerchantPanelProps {
  lockedMerchant?: Profile;
  currentEvaluatorId?: string;
  initialFlowDirection?: OrderFlowDirection;
  orders: Order[];
  merchants: Profile[];
  onlineCouriers: Profile[];
  ratings: Rating[];
  activeMerchantId: string;
  platformPixKey: string | null;
  onSelectMerchant: (id: string) => void;
  onCreateOrder: (
    newOrder: Order
  ) => Promise<{ order: Order | null; errorMessage?: string }>;
  onConfirmPixPayment: (orderId: string) => Promise<void>;
  onConfirmOrderCollected?: (orderId: string) => Promise<void>;
  onUpgradeOrderVehicle?: (
    orderId: string,
    nextVehicle: VehicleType
  ) => Promise<void>;
  onSubmitRating: (params: {
    deliveryId: string;
    fromProfileId: string;
    toProfileId: string;
    stars: number;
    comment?: string;
  }) => Promise<void>;
  onSaveStorefront?: (params: {
    profileId: string;
    storefront: MerchantStorefrontConfig;
    storePixKey?: string;
  }) => Promise<Profile>;
  onSaveFleetVehicles?: (params: {
    profileId: string;
    fleetVehicles: PjFleetVehicle[];
  }) => Promise<Profile>;
  onUpsertStoreProduct?: (params: {
    profileId: string;
    product: StoreProduct;
    storefrontMeta?: MerchantStorefrontConfig;
    storePixKey?: string;
  }) => Promise<StoreProduct>;
  onToggleStoreProductActive?: (params: {
    profileId: string;
    productId: string;
    isActive: boolean;
  }) => Promise<StoreProduct>;
  onDeleteStoreProduct?: (params: {
    profileId: string;
    productId: string;
  }) => Promise<void>;
  onPreviewStorefront?: (merchantId: string) => void;
  onOpenOrderTracking?: (orderCode: string) => void;
  activeTab?: 'entregas' | 'vitrine' | 'veiculos';
  onTabChange?: (tab: 'entregas' | 'vitrine' | 'veiculos') => void;
  formRef?: React.RefObject<HTMLFormElement | null>;
}

interface RouteStopDraft {
  id: string;
  addressData: StructuredAddressValue;
  expectedRecipient: string;
  recipientNote: string;
}

function createEmptyAddress(): StructuredAddressValue {
  return {
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    cityUf: 'Porto Alegre / RS',
  };
}

function createEmptyStopDraft(neighborhood = ''): RouteStopDraft {
  return {
    id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    addressData: {
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood,
      cityUf: 'Porto Alegre / RS',
    },
    expectedRecipient: '',
    recipientNote: '',
  };
}

export function MerchantPanel({
  lockedMerchant,
  currentEvaluatorId,
  initialFlowDirection = 'enviar',
  orders,
  merchants,
  onlineCouriers,
  ratings,
  activeMerchantId,
  platformPixKey,
  onSelectMerchant,
  onCreateOrder,
  onConfirmPixPayment,
  onConfirmOrderCollected,
  onUpgradeOrderVehicle,
  onSubmitRating,
  onSaveStorefront,
  onSaveFleetVehicles,
  onUpsertStoreProduct,
  onToggleStoreProductActive,
  onDeleteStoreProduct,
  onPreviewStorefront,
  onOpenOrderTracking,
  activeTab,
  onTabChange,
  formRef,
}: MerchantPanelProps) {
  const activeMerchant = useMemo(
    () =>
      lockedMerchant ||
      merchants.find((m) => m.id === activeMerchantId) ||
      merchants[0],
    [lockedMerchant, merchants, activeMerchantId]
  );

  const canManageVitrine = canAccessMerchantStorefront(activeMerchant);
  const isPendingPj = isPendingPjMerchant(activeMerchant);
  const isPfAccount = Boolean(
    activeMerchant && !isPessoaJuridicaProfile(activeMerchant)
  );

  const evaluatorId = currentEvaluatorId || activeMerchant?.id || '';

  const [internalMerchantTab, setInternalMerchantTab] = useState<
    'entregas' | 'vitrine' | 'veiculos'
  >('entregas');
  const merchantTab: 'entregas' | 'vitrine' | 'veiculos' = canManageVitrine
    ? activeTab ?? internalMerchantTab
    : 'entregas';
  const setMerchantTab = (next: 'entregas' | 'vitrine' | 'veiculos') => {
    if ((next === 'vitrine' || next === 'veiculos') && !canManageVitrine) {
      setInternalMerchantTab('entregas');
      onTabChange?.('entregas');
      return;
    }
    setInternalMerchantTab(next);
    onTabChange?.(next);
  };

  useEffect(() => {
    if (!canManageVitrine && internalMerchantTab !== 'entregas') {
      setInternalMerchantTab('entregas');
    }
  }, [canManageVitrine, internalMerchantTab]);
  const [flowDirection, setFlowDirection] = useState<OrderFlowDirection>(
    initialFlowDirection
  );
  const [orderType, setOrderType] = useState<OrderType>('rapida');
  const [requestedVehicle, setRequestedVehicle] = useState<VehicleType>('Moto');
  const [paymentMethod, setPaymentMethod] =
    useState<PixPaymentMethod>('pix_direto');

  const buildSavedUserAddress = (
    merchant?: Profile
  ): StructuredAddressValue | null => {
    if (!merchant?.address || !merchant.address.trim()) return null;
    return parseFullAddressLine(
      merchant.address,
      merchant.neighborhood && merchant.neighborhood !== 'Porto Alegre'
        ? merchant.neighborhood
        : ''
    );
  };

  const [pickupAddr, setPickupAddr] = useState<StructuredAddressValue>(() =>
    createEmptyAddress()
  );

  // Entrega Rápida & Pequeno Frete shared destination fields (inicializados vazios)
  const [destAddr, setDestAddr] = useState<StructuredAddressValue>(() =>
    createEmptyAddress()
  );

  const thirdPartyRecipientRef = useRef<{ name: string; note: string }>({
    name: '',
    note: '',
  });

  const buildSelfRecipientName = (merchant?: Profile) =>
    merchant?.businessName || merchant?.name || '';

  const buildSelfRecipientNote = (merchant?: Profile) =>
    merchant?.phone
      ? `Destinatário cadastrado · Tel: ${merchant.phone}`
      : '';

  const [singleRecipientName, setSingleRecipientName] = useState<string>('');
  const [recipientNote, setRecipientNote] = useState<string>('');
  const [distanceInput, setDistanceInput] = useState<string>('');
  const [distanceAutoCalculated, setDistanceAutoCalculated] =
    useState<boolean>(false);
  const [distanceManualOverride, setDistanceManualOverride] =
    useState<boolean>(false);

  // Agendamento e Prazo Limite de Retirada (Rotas Consolidadas & PJ)
  const [scheduleMode, setScheduleMode] =
    useState<PickupScheduleMode>('imediata');
  const [readyDate, setReadyDate] = useState<string>(() =>
    getTomorrowDateInputValue()
  );
  const [readyTime, setReadyTime] = useState<string>('09:00');
  const [deadlineDate, setDeadlineDate] = useState<string>(() =>
    getTomorrowDateInputValue()
  );
  const [deadlineTime, setDeadlineTime] = useState<string>('14:00');
  const [useImmediateDeadline, setUseImmediateDeadline] =
    useState<boolean>(false);
  const [immediateDeadlineTime, setImmediateDeadlineTime] =
    useState<string>('17:30');

  // Pequeno Frete / Mudança specific fields (inicializados vazios)
  const [cargoDescription, setCargoDescription] = useState<string>('');
  const [cargoSize, setCargoSize] = useState<CargoSize>('medio');
  const [includeHelper, setIncludeHelper] = useState<boolean>(false);
  const [accessNote, setAccessNote] = useState<string>('');
  const [selectedFleetVehicleId, setSelectedFleetVehicleId] = useState<
    string | null
  >(null);

  // Rota Consolidada individual stops (inicializados vazios)
  const [routeStops, setRouteStops] = useState<RouteStopDraft[]>(() => [
    createEmptyStopDraft(''),
    createEmptyStopDraft(''),
  ]);

  const [customMerchantName, setCustomMerchantName] = useState<string>('');
  const [ordersScopeTab, setOrdersScopeTab] = useState<'em_curso' | 'finalizados'>(
    'em_curso'
  );
  const [statusFilter, setStatusFilter] = useState<'Todos' | OrderStatus>('Todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [confirmingPayOrderId, setConfirmingPayOrderId] = useState<string | null>(
    null
  );
  const [collectingOrderId, setCollectingOrderId] = useState<string | null>(null);
  const [openPixQrOrderIds, setOpenPixQrOrderIds] = useState<
    Record<string, boolean>
  >({});
  const [photoModal, setPhotoModal] = useState<{
    src: string;
    caption: string;
  } | null>(null);
  const [upgradingOrderId, setUpgradingOrderId] = useState<string | null>(null);
  const [autoFallbackNotice, setAutoFallbackNotice] = useState<string | null>(
    null
  );
  const [singleRecipientPhone, setSingleRecipientPhone] = useState<string>('');
  const [lastCreatedOrder, setLastCreatedOrder] = useState<Order | null>(null);
  const [printingLabelOrder, setPrintingLabelOrder] = useState<Order | null>(
    null
  );
  const [submissionAlertError, setSubmissionAlertError] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const distanceRouteReqRef = useRef<number>(0);
  const osrmAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      osrmAbortRef.current?.abort();
    };
  }, []);

  const scopedOwnerId = lockedMerchant?.id || activeMerchant?.id || '';
  const scopedOrders = useMemo(() => {
    if (!scopedOwnerId) return [];
    return orders.filter((order) => order.merchantId === scopedOwnerId);
  }, [orders, scopedOwnerId]);

  const hasWaitingOrders = useMemo(
    () => scopedOrders.some((o) => o.status === 'Aguardando'),
    [scopedOrders]
  );

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasWaitingOrders) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, [hasWaitingOrders]);

  const onlineCountsByVehicle = useMemo(
    () => countOnlineCouriersByVehicle(onlineCouriers),
    [onlineCouriers]
  );

  const totalOnlineAll = useMemo(
    () => getTotalOnlineCouriersFromMap(onlineCountsByVehicle),
    [onlineCountsByVehicle]
  );

  const handleCopyPixKey = async (orderId: string, key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedOrderId(orderId);
      window.setTimeout(() => setCopiedOrderId(null), 2500);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const handleConfirmPixClick = async (orderId: string) => {
    setConfirmingPayOrderId(orderId);
    try {
      await onConfirmPixPayment(orderId);
    } finally {
      setConfirmingPayOrderId(null);
    }
  };

  const handleUpgradeOrderVehicleClick = async (
    orderId: string,
    nextVehicle: VehicleType
  ) => {
    if (!onUpgradeOrderVehicle) return;
    setUpgradingOrderId(orderId);
    try {
      await onUpgradeOrderVehicle(orderId, nextVehicle);
    } finally {
      setUpgradingOrderId(null);
    }
  };

  const effectivePackageCount = orderType === 'rota' ? routeStops.length : 1;

  const compatibleVehicles = useMemo(
    () => getCompatibleVehiclesForOrderType(orderType),
    [orderType]
  );

  const hasAnyCompatibleOnline = useMemo(
    () => compatibleVehicles.some((v) => (onlineCountsByVehicle[v] || 0) > 0),
    [compatibleVehicles, onlineCountsByVehicle]
  );

  useEffect(() => {
    if (!hasAnyCompatibleOnline) {
      setAutoFallbackNotice(null);
      if (totalOnlineAll === 0) {
        setScheduleMode('agendada');
      }
      return;
    }

    if ((onlineCountsByVehicle[requestedVehicle] || 0) === 0) {
      const resolved = resolveVehicleWithOnlineFallback({
        preferredVehicle: requestedVehicle,
        onlineCounts: onlineCountsByVehicle,
        allowedVehicles: compatibleVehicles,
      });
      if (
        resolved.hasAnyAvailableInAllowed &&
        resolved.selectedVehicle !== requestedVehicle
      ) {
        setAutoFallbackNotice(
          `Sem entregadores de ${formatVehicleModalDisplayName(
            requestedVehicle
          )} online agora — ajustado automaticamente para ${formatVehicleModalDisplayName(
            resolved.selectedVehicle
          )} com frete recalculado.`
        );
        setRequestedVehicle(resolved.selectedVehicle);
      }
    }
  }, [
    hasAnyCompatibleOnline,
    totalOnlineAll,
    onlineCountsByVehicle,
    requestedVehicle,
    compatibleVehicles,
  ]);

  const selectedModalRule = useMemo(
    () => getVehicleModalPricing(requestedVehicle),
    [requestedVehicle]
  );

  const parsedDistanceNumber = useMemo(() => {
    const raw = distanceInput.trim().replace(',', '.');
    if (!raw) return 0;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }, [distanceInput]);

  const distanceKm = parsedDistanceNumber;

  const hasOriginInput = Boolean(pickupAddr.street.trim());
  const hasDestinationInput =
    orderType === 'rota'
      ? routeStops.length > 0 &&
        routeStops.every((s) => Boolean(s.addressData.street.trim()))
      : Boolean(destAddr.street.trim());

  const rankedFleetOffers = useMemo(() => {
    if (orderType !== 'frete') return [];
    const providerMap = new Map<string, Profile>();
    for (const m of merchants) {
      if (canAccessMerchantStorefront(m)) {
        providerMap.set(m.id, m);
      }
    }
    if (activeMerchant && canAccessMerchantStorefront(activeMerchant)) {
      providerMap.set(activeMerchant.id, activeMerchant);
    }

    const distForCalc = distanceKm > 0 ? distanceKm : 1;
    const offers: Array<{
      vehicle: PjFleetVehicle;
      company: Profile;
      companyDisplayName: string;
      calc: ReturnType<typeof calculatePjFleetOfferTotal>;
    }> = [];

    for (const company of providerMap.values()) {
      const fleet = company.storefront?.fleetVehicles || [];
      for (const vehicle of fleet) {
        if (!vehicle.active || vehicle.costPerKm <= 0) continue;
        const calc = calculatePjFleetOfferTotal({
          vehicle,
          distanceKm: distForCalc,
          cargoSize,
          includeHelper,
        });
        offers.push({
          vehicle,
          company,
          companyDisplayName:
            company.storefront?.storeName ||
            company.businessName ||
            company.name,
          calc,
        });
      }
    }

    offers.sort((a, b) => {
      if (a.calc.totalPrice !== b.calc.totalPrice) {
        return a.calc.totalPrice - b.calc.totalPrice;
      }
      return a.vehicle.costPerKm - b.vehicle.costPerKm;
    });

    return offers;
  }, [
    orderType,
    merchants,
    activeMerchant,
    distanceKm,
    cargoSize,
    includeHelper,
  ]);

  const selectedFleetOffer = useMemo(() => {
    if (orderType !== 'frete' || !selectedFleetVehicleId) return null;
    return (
      rankedFleetOffers.find(
        (offer) => offer.vehicle.id === selectedFleetVehicleId
      ) || null
    );
  }, [orderType, selectedFleetVehicleId, rankedFleetOffers]);

  useEffect(() => {
    if (orderType !== 'frete') {
      if (selectedFleetVehicleId !== null) {
        setSelectedFleetVehicleId(null);
      }
      return;
    }
    if (
      selectedFleetVehicleId &&
      !rankedFleetOffers.some((o) => o.vehicle.id === selectedFleetVehicleId)
    ) {
      setSelectedFleetVehicleId(null);
    }
  }, [orderType, selectedFleetVehicleId, rankedFleetOffers]);

  const pricing = useMemo(() => {
    const basePricing = calculatePricing(
      orderType,
      distanceKm > 0 ? distanceKm : 1,
      effectivePackageCount,
      {
        cargoSize,
        includeHelper,
      },
      requestedVehicle
    );

    if (orderType === 'frete' && selectedFleetOffer && distanceKm > 0) {
      const customGross = selectedFleetOffer.calc.totalPrice;
      const customFee = Math.min(
        basePricing.standardPlatformFee,
        roundCurrency(customGross * 0.1)
      );
      const customBasePayout = roundCurrency(
        Math.max(0, customGross - customFee)
      );
      const customEvFee = roundCurrency(customFee * 0.5);
      const customEvBonus = roundCurrency(customFee - customEvFee);
      const customEvNet = roundCurrency(Math.max(0, customGross - customEvFee));

      return {
        ...basePricing,
        grossTotal: customGross,
        baseComponent: selectedFleetOffer.calc.baseFee,
        extraDistanceComponent: selectedFleetOffer.calc.distanceCharge,
        extraKm: selectedFleetOffer.calc.safeDistanceKm,
        perKmRate: selectedFleetOffer.vehicle.costPerKm,
        standardPlatformFee: customFee,
        basePayout: customBasePayout,
        evDiscountedFee: customEvFee,
        evBonus: customEvBonus,
        evNetPayout: customEvNet,
        combustionPlatformFee: customFee,
        combustionNetPayout: customBasePayout,
      };
    }

    return basePricing;
  }, [
    orderType,
    distanceKm,
    effectivePackageCount,
    cargoSize,
    includeHelper,
    requestedVehicle,
    selectedFleetOffer,
  ]);

  const hasAddressData = (addr: StructuredAddressValue): boolean =>
    Boolean(
      addr.street.trim() ||
        addr.neighborhood.trim() ||
        (addr.lat !== undefined && addr.lng !== undefined)
    );

  const recalculateDistanceFromEndpoints = (
    nextPickup: StructuredAddressValue,
    nextDest: StructuredAddressValue,
    forceUpdate = false
  ) => {
    if (!hasAddressData(nextPickup) || !hasAddressData(nextDest)) {
      osrmAbortRef.current?.abort();
      if (!distanceManualOverride) {
        setDistanceInput('');
        setDistanceAutoCalculated(false);
      }
      return;
    }

    if (distanceManualOverride && !forceUpdate) return;

    const pickupLine = formatFullAddressLine(nextPickup);
    const pickupNb = nextPickup.neighborhood.trim() || 'Centro Histórico';
    const destLine = formatFullAddressLine(nextDest);
    const destNb = nextDest.neighborhood.trim() || 'Menino Deus';

    const pCoords =
      nextPickup.lat !== undefined && nextPickup.lng !== undefined
        ? { lat: nextPickup.lat, lng: nextPickup.lng }
        : resolvePortoAlegreCoordinates(pickupLine, pickupNb, 0);

    const dCoords =
      nextDest.lat !== undefined && nextDest.lng !== undefined
        ? { lat: nextDest.lat, lng: nextDest.lng }
        : resolvePortoAlegreCoordinates(destLine, destNb, 1);

    // Estimativa imediata (Haversine * 1.35) enquanto consulta Nominatim + OSRM
    const immediateKm = calculateUrbanDistanceKm(
      pCoords.lat,
      pCoords.lng,
      dCoords.lat,
      dCoords.lng
    );
    setDistanceInput(immediateKm.toFixed(1));
    setDistanceAutoCalculated(true);
    if (forceUpdate) {
      setDistanceManualOverride(false);
    }

    const reqId = distanceRouteReqRef.current + 1;
    distanceRouteReqRef.current = reqId;
    osrmAbortRef.current?.abort();
    const controller = new AbortController();
    osrmAbortRef.current = controller;

    void (async () => {
      try {
        const [resolvedPickup, resolvedDest] = await Promise.all([
          nextPickup.lat !== undefined && nextPickup.lng !== undefined
            ? Promise.resolve({ lat: nextPickup.lat, lng: nextPickup.lng })
            : geocodePortoAlegreWithNominatim(
                pickupLine,
                pickupNb,
                'Porto Alegre',
                controller.signal
              ),
          nextDest.lat !== undefined && nextDest.lng !== undefined
            ? Promise.resolve({ lat: nextDest.lat, lng: nextDest.lng })
            : geocodePortoAlegreWithNominatim(
                destLine,
                destNb,
                'Porto Alegre',
                controller.signal
              ),
        ]);

        if (
          controller.signal.aborted ||
          distanceRouteReqRef.current !== reqId
        ) {
          return;
        }

        const route = await calculateOsrmDistanceKmWithFallback(
          { lat: resolvedPickup.lat, lng: resolvedPickup.lng },
          { lat: resolvedDest.lat, lng: resolvedDest.lng },
          controller.signal
        );

        if (
          controller.signal.aborted ||
          distanceRouteReqRef.current !== reqId
        ) {
          return;
        }

        setDistanceInput(route.distanceKm.toFixed(1));
        setDistanceAutoCalculated(true);
      } catch {
        // Fallback local Haversine * 1.35 já aplicado acima
      }
    })();
  };

  const handlePickupChange = (
    next: StructuredAddressValue,
    meta?: { fromLookup?: boolean }
  ) => {
    setPickupAddr(next);
    recalculateDistanceFromEndpoints(next, destAddr, Boolean(meta?.fromLookup));
  };

  const handleDestChange = (
    next: StructuredAddressValue,
    meta?: { fromLookup?: boolean }
  ) => {
    setDestAddr(next);
    recalculateDistanceFromEndpoints(
      pickupAddr,
      next,
      Boolean(meta?.fromLookup)
    );
  };

  const handleFillSavedAddress = (target: 'pickup' | 'dest') => {
    const saved = buildSavedUserAddress(activeMerchant);
    if (!saved) return;
    if (target === 'pickup') {
      setPickupAddr(saved);
      recalculateDistanceFromEndpoints(saved, destAddr, true);
    } else {
      setDestAddr(saved);
      recalculateDistanceFromEndpoints(pickupAddr, saved, true);
    }
  };

  const applyFlowDirectionSwitch = (
    nextDir: OrderFlowDirection,
    scrollToForm = false
  ) => {
    setFormError('');
    if (nextDir !== flowDirection) {
      if (nextDir === 'receber') {
        thirdPartyRecipientRef.current = {
          name: singleRecipientName,
          note: recipientNote,
        };
        const currentPickup = pickupAddr;
        const currentDest = destAddr;
        setPickupAddr(currentDest);
        setDestAddr(currentPickup);
        if (activeMerchant?.name) {
          setSingleRecipientName(buildSelfRecipientName(activeMerchant));
          setRecipientNote(buildSelfRecipientNote(activeMerchant));
        }
        if (orderType === 'rota') {
          setOrderType('rapida');
        }
      } else {
        const currentPickup = pickupAddr;
        const currentDest = destAddr;
        setPickupAddr(currentDest);
        setDestAddr(currentPickup);
        setSingleRecipientName(thirdPartyRecipientRef.current.name);
        setRecipientNote(thirdPartyRecipientRef.current.note);
      }
      setFlowDirection(nextDir);
    }

    if (scrollToForm && formRef?.current) {
      formRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (initialFlowDirection !== flowDirection) {
      applyFlowDirectionSwitch(initialFlowDirection, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFlowDirection]);

  const handleOrderTypeChange = (nextType: OrderType) => {
    setOrderType(nextType);
    setFormError('');
    const allowed = getCompatibleVehiclesForOrderType(nextType);
    if (!allowed.includes(requestedVehicle)) {
      setRequestedVehicle(getDefaultVehicleForOrderType(nextType));
    }
  };

  const handleMerchantChange = (id: string) => {
    onSelectMerchant(id);
  };

  const handleAddStopDraft = () => {
    const lastNeighborhood =
      routeStops[routeStops.length - 1]?.addressData.neighborhood ||
      'Cidade Baixa';
    setRouteStops((prev) => [...prev, createEmptyStopDraft(lastNeighborhood)]);
  };

  const handleRemoveStopDraft = (id: string) => {
    if (routeStops.length <= 2) return;
    setRouteStops((prev) => prev.filter((s) => s.id !== id));
  };

  const handleUpdateStopAddress = (
    id: string,
    addressData: StructuredAddressValue
  ) => {
    setRouteStops((prev) =>
      prev.map((s) => (s.id === id ? { ...s, addressData } : s))
    );
  };

  const handleUpdateStopText = (
    id: string,
    field: 'expectedRecipient' | 'recipientNote',
    value: string
  ) => {
    setRouteStops((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: value } : s))
    );
  };

  const handleFillSamplePoaStops = () => {
    setFormError('');
    setRouteStops(
      SAMPLE_POA_CONSOLIDATED_STOPS.map((sample, idx) => ({
        id: `sample-${Date.now()}-${idx}`,
        addressData: parseFullAddressLine(sample.address, sample.neighborhood),
        expectedRecipient: sample.expectedRecipient,
        recipientNote: sample.recipientNote,
      }))
    );
  };

  const pickupAddressFormatted = useMemo(
    () => formatFullAddressLine(pickupAddr),
    [pickupAddr]
  );
  const pickupNeighborhoodValue =
    pickupAddr.neighborhood.trim() || 'Porto Alegre';

  const singleDestinationFormatted = useMemo(
    () => formatFullAddressLine(destAddr),
    [destAddr]
  );
  const destNeighborhoodValue = destAddr.neighborhood.trim() || 'Porto Alegre';

  // Live map preview points based on current form state
  const previewPickup = useMemo(() => {
    const coords =
      pickupAddr.lat !== undefined && pickupAddr.lng !== undefined
        ? { lat: pickupAddr.lat, lng: pickupAddr.lng }
        : resolvePortoAlegreCoordinates(
            pickupAddressFormatted,
            pickupNeighborhoodValue,
            0
          );
    return {
      label: activeMerchant?.businessName || activeMerchant?.name || 'Coleta',
      address: pickupAddressFormatted || 'Endereço de coleta',
      neighborhood: pickupNeighborhoodValue,
      lat: coords.lat,
      lng: coords.lng,
    };
  }, [pickupAddr, pickupAddressFormatted, pickupNeighborhoodValue, activeMerchant]);

  const previewStops: MapStopPoint[] = useMemo(() => {
    if (orderType === 'rapida' || orderType === 'frete') {
      const coords =
        destAddr.lat !== undefined && destAddr.lng !== undefined
          ? { lat: destAddr.lat, lng: destAddr.lng }
          : resolvePortoAlegreCoordinates(
              singleDestinationFormatted,
              destNeighborhoodValue,
              1
            );
      return [
        {
          id: 'preview-single',
          sequence: 1,
          address: singleDestinationFormatted || 'Endereço de entrega',
          neighborhood: destNeighborhoodValue,
          expectedRecipient: singleRecipientName || undefined,
          recipientNote:
            orderType === 'frete'
              ? `${cargoDescription}${accessNote ? ` · Acesso: ${accessNote}` : ''}`
              : recipientNote || undefined,
          lat: coords.lat,
          lng: coords.lng,
          delivered: false,
        },
      ];
    }

    return routeStops.map((stop, idx) => {
      const formatted = formatFullAddressLine(stop.addressData);
      const nb = stop.addressData.neighborhood.trim() || 'Cidade Baixa';
      const coords =
        stop.addressData.lat !== undefined && stop.addressData.lng !== undefined
          ? { lat: stop.addressData.lat, lng: stop.addressData.lng }
          : resolvePortoAlegreCoordinates(formatted, nb, idx + 1);
      return {
        id: stop.id,
        sequence: idx + 1,
        address: formatted || `Parada #${idx + 1}`,
        neighborhood: nb,
        expectedRecipient: stop.expectedRecipient || undefined,
        recipientNote: stop.recipientNote || undefined,
        lat: coords.lat,
        lng: coords.lng,
        delivered: false,
      };
    });
  }, [
    orderType,
    destAddr,
    singleDestinationFormatted,
    destNeighborhoodValue,
    singleRecipientName,
    recipientNote,
    cargoDescription,
    accessNote,
    routeStops,
  ]);

  const showSchedulingSection =
    !hasAnyCompatibleOnline ||
    orderType === 'rota' ||
    activeMerchant?.personType !== 'PF';

  const schedulePreviewLabel = useMemo(() => {
    if (!showSchedulingSection) return null;
    if (scheduleMode === 'agendada') {
      return formatPickupScheduleLabel({
        mode: 'agendada',
        readyAt: `${readyDate}T${readyTime}`,
        deadlineAt: `${deadlineDate}T${deadlineTime}`,
      });
    }
    if (useImmediateDeadline && immediateDeadlineTime) {
      return formatPickupScheduleLabel({
        mode: 'imediata',
        deadlineAt: `${getTodayDateInputValue()}T${immediateDeadlineTime}`,
      });
    }
    return 'Retirada imediata (Hoje) · Disponível agora';
  }, [
    showSchedulingSection,
    scheduleMode,
    readyDate,
    readyTime,
    deadlineDate,
    deadlineTime,
    useImmediateDeadline,
    immediateDeadlineTime,
  ]);

  const handleApplyTomorrowMorningPreset = () => {
    const tomorrow = getTomorrowDateInputValue();
    setScheduleMode('agendada');
    setReadyDate(tomorrow);
    setReadyTime('09:00');
    setDeadlineDate(tomorrow);
    setDeadlineTime('14:00');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmissionAlertError('');

    if (!pickupAddr.street.trim()) {
      setFormError('Informe a rua e endereço de coleta em Porto Alegre.');
      return;
    }

    let pickupSchedule: PickupSchedule | undefined;
    if (showSchedulingSection) {
      if (scheduleMode === 'agendada') {
        if (!readyDate || !readyTime || !deadlineDate || !deadlineTime) {
          setFormError(
            'Informe a data/horário de liberação e o prazo limite para retirada.'
          );
          return;
        }
        const readyMs = new Date(`${readyDate}T${readyTime}`).getTime();
        const deadlineMs = new Date(`${deadlineDate}T${deadlineTime}`).getTime();
        if (Number.isNaN(readyMs) || Number.isNaN(deadlineMs) || deadlineMs <= readyMs) {
          setFormError(
            'O prazo limite para retirada deve ser posterior à data e horário de liberação.'
          );
          return;
        }
        pickupSchedule = {
          mode: 'agendada',
          readyAt: `${readyDate}T${readyTime}`,
          deadlineAt: `${deadlineDate}T${deadlineTime}`,
        };
      } else if (useImmediateDeadline && immediateDeadlineTime) {
        pickupSchedule = {
          mode: 'imediata',
          deadlineAt: `${getTodayDateInputValue()}T${immediateDeadlineTime}`,
        };
      } else {
        pickupSchedule = { mode: 'imediata' };
      }
    }

    let stops: DeliveryStop[] = [];
    let resolvedDestNeighborhood = destNeighborhoodValue;

    if (orderType === 'rapida' || orderType === 'frete') {
      if (!destAddr.street.trim()) {
        setFormError('Informe a rua e endereço completo de entrega.');
        return;
      }
      if (distanceKm <= 0) {
        setFormError(
          'Informe a distância estimada em km ou preencha origem e destino para calcular.'
        );
        return;
      }
      if (orderType === 'frete' && !cargoDescription.trim()) {
        setFormError('Descreva a carga para o Pequeno Frete / Mudança.');
        return;
      }

      const coords =
        destAddr.lat !== undefined && destAddr.lng !== undefined
          ? { lat: destAddr.lat, lng: destAddr.lng }
          : await geocodePortoAlegreWithNominatim(
              singleDestinationFormatted,
              destNeighborhoodValue,
              'Porto Alegre'
            );
      const stopId = crypto.randomUUID();
      const phoneNoteChunk = singleRecipientPhone.trim()
        ? `Tel: ${singleRecipientPhone.trim()}`
        : '';
      const combinedNote =
        orderType === 'frete'
          ? [phoneNoteChunk, cargoDescription.trim(), accessNote.trim()]
              .filter(Boolean)
              .join(' · ')
          : [phoneNoteChunk, recipientNote.trim()].filter(Boolean).join(' · ');

      stops = [
        {
          id: stopId,
          pickupCode: formatPickupCode(stopId),
          sequence: 1,
          address: singleDestinationFormatted,
          neighborhood: destNeighborhoodValue,
          expectedRecipient: singleRecipientName.trim() || undefined,
          recipientNote: combinedNote || undefined,
          lat: coords.lat,
          lng: coords.lng,
          delivered: false,
        },
      ];
    } else {
      const incompleteStop = routeStops.find(
        (s) => !s.addressData.street.trim()
      );
      if (incompleteStop) {
        setFormError(
          'Preencha a rua e endereço de todas as paradas da Rota Consolidada (ou use "Preencher Paradas de Exemplo em POA").'
        );
        return;
      }

      stops = await Promise.all(
        routeStops.map(async (draft, idx) => {
          const formatted = formatFullAddressLine(draft.addressData);
          const nb = draft.addressData.neighborhood.trim() || 'Porto Alegre';
          const coords =
            draft.addressData.lat !== undefined &&
            draft.addressData.lng !== undefined
              ? { lat: draft.addressData.lat, lng: draft.addressData.lng }
              : await geocodePortoAlegreWithNominatim(
                  formatted,
                  nb,
                  'Porto Alegre'
                );
          const stopId = crypto.randomUUID();
          return {
            id: stopId,
            pickupCode: formatPickupCode(stopId),
            sequence: idx + 1,
            address: formatted,
            neighborhood: nb,
            expectedRecipient: draft.expectedRecipient.trim() || undefined,
            recipientNote: draft.recipientNote.trim() || undefined,
            lat: coords.lat,
            lng: coords.lng,
            delivered: false,
          };
        })
      );

      const uniqueNeighborhoods = Array.from(
        new Set(stops.map((s) => s.neighborhood))
      );
      resolvedDestNeighborhood =
        uniqueNeighborhoods.length === 1
          ? uniqueNeighborhoods[0]
          : `${uniqueNeighborhoods[0]} +${uniqueNeighborhoods.length - 1} bairros`;
    }

    const pickupCoords =
      pickupAddr.lat !== undefined && pickupAddr.lng !== undefined
        ? { lat: pickupAddr.lat, lng: pickupAddr.lng }
        : await geocodePortoAlegreWithNominatim(
            pickupAddressFormatted,
            pickupNeighborhoodValue,
            'Porto Alegre'
          );

    const newOrderId = crypto.randomUUID();
    const resolvedVehicleForOrder =
      orderType === 'frete' && selectedFleetOffer
        ? mapPjFleetCategoryToVehicleType(selectedFleetOffer.vehicle.category)
        : requestedVehicle;

    const newOrder: Order = {
      id: newOrderId,
      code: formatPickupCode(newOrderId),
      type: orderType,
      requestedVehicle: resolvedVehicleForOrder,
      flowDirection,
      pickupSchedule,
      merchantId: lockedMerchant?.id || activeMerchant?.id || '',
      merchantName:
        lockedMerchant?.businessName ||
        lockedMerchant?.name ||
        activeMerchant?.businessName ||
        activeMerchant?.name ||
        customMerchantName.trim() ||
        'Solicitante Porto Alegre',
      pickupAddress: pickupAddressFormatted,
      pickupNeighborhood: pickupNeighborhoodValue,
      pickupLat: pickupCoords.lat,
      pickupLng: pickupCoords.lng,
      destinationNeighborhood: resolvedDestNeighborhood,
      distanceKm: orderType === 'rota' ? undefined : distanceKm,
      packageCount: stops.length,
      freightDetails:
        orderType === 'frete'
          ? {
              cargoDescription: cargoDescription.trim(),
              cargoSize,
              includeHelper,
              accessNote: accessNote.trim() || 'Térreo',
              ...(selectedFleetOffer
                ? {
                    selectedFleetVehicleId: selectedFleetOffer.vehicle.id,
                    selectedFleetCompanyId: selectedFleetOffer.company.id,
                    selectedFleetCompanyName:
                      selectedFleetOffer.companyDisplayName,
                    selectedFleetVehicleLabel: `${selectedFleetOffer.vehicle.category} · ${selectedFleetOffer.vehicle.model}`,
                    selectedFleetCostPerKm:
                      selectedFleetOffer.vehicle.costPerKm,
                    selectedFleetBaseFee: selectedFleetOffer.vehicle.baseFee,
                  }
                : {}),
            }
          : undefined,
      stops,
      grossTotal: pricing.grossTotal,
      standardPlatformFee: pricing.standardPlatformFee,
      basePayout: pricing.basePayout,
      status: 'Aguardando',
      paymentMethod,
      paymentStatus: 'pendente_pagamento',
      financialStatus: 'aguardando_pagamento',
      confirmationCode: generateConfirmationCode4Digits(),
      storePayout: 0,
      courierSplitPayout: pricing.basePayout,
      platformCommission: pricing.standardPlatformFee,
      createdAt: new Date().toISOString(),
    };

    setIsSubmitting(true);
    try {
      const result = await onCreateOrder(newOrder);
      if (result.order) {
        setLastCreatedOrder(result.order);
        setExpandedOrderId(result.order.id);
        setSingleRecipientPhone('');
        if (onOpenOrderTracking && isPfAccount) {
          onOpenOrderTracking(result.order.code);
        }
      } else {
        const errMsg =
          result.errorMessage ||
          'Não foi possível salvar o pedido no Supabase.';
        setFormError(errMsg);
        setSubmissionAlertError(errMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCollectedClick = async (orderId: string) => {
    if (!onConfirmOrderCollected) return;
    setCollectingOrderId(orderId);
    try {
      await onConfirmOrderCollected(orderId);
    } finally {
      setCollectingOrderId(null);
    }
  };

  const filteredOrders = useMemo(() => {
    return scopedOrders.filter((order) => {
      const matchesScope =
        ordersScopeTab === 'em_curso'
          ? isOrderInProgress(order.status)
          : isOrderFinished(order.status);
      if (!matchesScope) {
        return false;
      }
      if (statusFilter !== 'Todos' && order.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const normalizedCodeQuery = normalizeCodeSearchQuery(searchQuery);
        return (
          order.code.toLowerCase().includes(q) ||
          normalizeCodeSearchQuery(order.code).includes(normalizedCodeQuery) ||
          order.stops.some((s) => {
            const code = s.pickupCode || formatPickupCode(s.id);
            return (
              code.toLowerCase().includes(q) ||
              normalizeCodeSearchQuery(code).includes(normalizedCodeQuery)
            );
          }) ||
          order.merchantName.toLowerCase().includes(q) ||
          order.pickupNeighborhood.toLowerCase().includes(q) ||
          order.destinationNeighborhood.toLowerCase().includes(q) ||
          (order.freightDetails?.cargoDescription.toLowerCase().includes(q) ??
            false) ||
          (order.storefrontOrder?.customerName.toLowerCase().includes(q) ??
            false) ||
          (order.storefrontOrder?.items.some((it) =>
            it.name.toLowerCase().includes(q)
          ) ??
            false)
        );
      }
      return true;
    });
  }, [scopedOrders, ordersScopeTab, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: scopedOrders.length,
      inProgress: scopedOrders.filter((o) => isOrderInProgress(o.status)).length,
      finished: scopedOrders.filter((o) => isOrderFinished(o.status)).length,
      aguardando: scopedOrders.filter((o) => o.status === 'Aguardando').length,
      emRota: scopedOrders.filter((o) => o.status === 'Em Rota').length,
      coletado: scopedOrders.filter((o) => o.status === 'Coletado / Retirado').length,
      entregue: scopedOrders.filter((o) => o.status === 'Entregue').length,
    };
  }, [scopedOrders]);

  const catalogProductsCount = activeMerchant?.storefront?.products.length ?? 0;
  const fleetVehiclesCount =
    activeMerchant?.storefront?.fleetVehicles?.length ?? 0;
  const savedUserAddress = buildSavedUserAddress(activeMerchant);

  return (
    <div className="space-y-6">
      {activeMerchant && onSaveStorefront && canManageVitrine && (
        <div
          role="tablist"
          aria-label="Menu principal do painel"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-2xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={merchantTab === 'entregas'}
            onClick={() => setMerchantTab('entregas')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              merchantTab === 'entregas'
                ? 'border-zinc-900 bg-zinc-900 text-white shadow-xs'
                : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Solicitar Entregas &amp; Pedidos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={merchantTab === 'vitrine'}
            onClick={() => setMerchantTab('vitrine')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              merchantTab === 'vitrine'
                ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
            }`}
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>
              Minha Vitrine / Catálogo ({catalogProductsCount})
            </span>
          </button>

          {onSaveFleetVehicles && (
            <button
              type="button"
              role="tab"
              aria-selected={merchantTab === 'veiculos'}
              onClick={() => setMerchantTab('veiculos')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                merchantTab === 'veiculos'
                  ? 'border-sky-700 bg-sky-600 text-white shadow-xs'
                  : 'border-sky-200 bg-sky-50 text-sky-950 hover:bg-sky-100'
              }`}
            >
              <Truck className="h-4 w-4" aria-hidden="true" />
              <span>
                Meus Veículos e Tarifa por Km ({fleetVehiclesCount})
              </span>
            </button>
          )}
        </div>
      )}

      {isPendingPj && (
        <div
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-amber-950 flex items-start gap-3"
        >
          <Clock
            className="h-5 w-5 text-amber-600 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <p className="text-xs sm:text-sm font-bold">
              Cadastro PJ/CNPJ aguardando aprovação da administração
            </p>
            <p className="text-xs text-amber-900 leading-relaxed">
              A sua vitrine/loja, o cadastro de produtos e a frota de veículos
              serão liberados assim que o cadastro PJ/CNPJ for aprovado pela
              administração. Enquanto isso, você já pode solicitar entregas e
              acompanhar seus pedidos normalmente.
            </p>
          </div>
        </div>
      )}

      {merchantTab === 'vitrine' &&
      canManageVitrine &&
      activeMerchant &&
      onSaveStorefront ? (
        <MerchantVitrineTab
          merchant={activeMerchant}
          onSaveStorefront={onSaveStorefront}
          onUpsertStoreProduct={onUpsertStoreProduct}
          onToggleStoreProductActive={onToggleStoreProductActive}
          onDeleteStoreProduct={onDeleteStoreProduct}
          onPreviewStorefront={onPreviewStorefront}
        />
      ) : merchantTab === 'veiculos' &&
        canManageVitrine &&
        activeMerchant &&
        onSaveFleetVehicles ? (
        <MerchantFleetTab
          merchant={activeMerchant}
          onSaveFleetVehicles={onSaveFleetVehicles}
        />
      ) : (
        <>
          {/* Intro / Business Rules Summary Strip */}
          <section className="flex flex-col gap-4 border-b border-zinc-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-1.5">
              <p className="text-xs font-medium text-emerald-700">
                Porto Alegre · RS · Logística Urbana com Taxa Fixa
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
                {isPfAccount ? 'Solicitar Entregas & Pedidos' : 'Painel do Lojista'}
              </h1>
              <p className="text-sm leading-relaxed text-zinc-600">
                Solicite entregas rápidas, rotas consolidadas ou{' '}
                <strong className="font-semibold text-zinc-900">
                  pequenos fretes de utilitário
                </strong>{' '}
                com repasse transparente e 50% de desconto na taxa para bicicletas e
                veículos elétricos.
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    onlineCouriers.length > 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-zinc-200 bg-zinc-100 text-zinc-600'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      onlineCouriers.length > 0
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-zinc-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {onlineCouriers.length > 0
                      ? `${onlineCouriers.length} entregador(es) ONLINE agora em Porto Alegre`
                      : 'Nenhum entregador online no momento em Porto Alegre'}
                  </span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 border border-zinc-200 bg-white px-4 py-3 rounded-xl shrink-0">
              <div>
                <p className="text-xs text-zinc-500">Aguardando</p>
                <p className="font-mono text-lg font-semibold text-zinc-900 tabular-nums">
                  {counts.aguardando}
                </p>
              </div>
              <div className="border-l border-zinc-200 pl-4">
                <p className="text-xs text-zinc-500">Em Rota</p>
                <p className="font-mono text-lg font-semibold text-zinc-900 tabular-nums">
                  {counts.emRota}
                </p>
              </div>
              <div className="border-l border-zinc-200 pl-4">
                <p className="text-xs text-zinc-500">Entregues</p>
                <p className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                  {counts.entregue}
                </p>
              </div>
            </div>
          </section>

          {/* Atalhos Intuitivos: Quero enviar um item vs Quero receber um item */}
          <section aria-label="Ações rápidas do solicitante" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => applyFlowDirectionSwitch('enviar', true)}
          className={`flex items-start gap-3.5 rounded-2xl border-2 p-4 text-left transition-all ${
            flowDirection === 'enviar'
              ? 'border-emerald-600 bg-emerald-50/70 shadow-xs'
              : 'border-zinc-200 bg-white hover:border-emerald-300 hover:bg-zinc-50'
          }`}
        >
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-xl shrink-0 ${
              flowDirection === 'enviar'
                ? 'bg-emerald-600 text-white'
                : 'bg-zinc-100 text-zinc-700'
            }`}
          >
            <Send className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold text-zinc-950">
                Quero enviar um item
              </span>
              {flowDirection === 'enviar' && (
                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  Ativo
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Coleta no seu endereço cadastrado e entrega no destino do cliente ou destinatário.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => applyFlowDirectionSwitch('receber', true)}
          className={`flex items-start gap-3.5 rounded-2xl border-2 p-4 text-left transition-all ${
            flowDirection === 'receber'
              ? 'border-sky-600 bg-sky-50/70 shadow-xs'
              : 'border-zinc-200 bg-white hover:border-sky-300 hover:bg-zinc-50'
          }`}
        >
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-xl shrink-0 ${
              flowDirection === 'receber'
                ? 'bg-sky-600 text-white'
                : 'bg-zinc-100 text-zinc-700'
            }`}
          >
            <PackageCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold text-zinc-950">
                Quero receber um item
              </span>
              {flowDirection === 'receber' && (
                <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  Ativo
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Retirada no endereço de terceiros e entrega no seu endereço (com seus dados já preenchidos).
            </p>
          </div>
        </button>
      </section>

      {submissionAlertError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-red-900 shadow-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 text-red-600 shrink-0"
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-xs sm:text-sm">
              <p className="font-bold">
                Erro ao gravar corrida no Supabase
              </p>
              <p className="text-red-800">{submissionAlertError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubmissionAlertError('')}
            className="self-end sm:self-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Dispensar
          </button>
        </div>
      )}

      {lastCreatedOrder && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4 text-emerald-950 shadow-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 text-emerald-600 shrink-0"
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-xs sm:text-sm">
              <p className="font-bold">
                Solicitação <span className="font-mono">{lastCreatedOrder.code}</span> confirmada e publicada!
              </p>
              <p className="text-emerald-900">
                A entrega foi gravada no Supabase e já está disponível no mural dos entregadores online.
              </p>
              {lastCreatedOrder.confirmationCode && (
                <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-900">
                  <span>Código de Confirmação do Cliente (Split):</span>
                  <strong className="font-mono font-black tracking-widest text-zinc-950">
                    {lastCreatedOrder.confirmationCode}
                  </strong>
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPrintingLabelOrder(lastCreatedOrder)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-zinc-800"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Imprimir Comanda / Etiqueta</span>
            </button>
            {onOpenOrderTracking && (
              <button
                type="button"
                onClick={() => onOpenOrderTracking(lastCreatedOrder.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Acompanhar Rastreio</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Fechar confirmação"
              onClick={() => setLastCreatedOrder(null)}
              className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Form + Live Map Preview & Transparent Pricing Breakdown */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5 scroll-mt-24"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-100 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-900">
                Nova Solicitação em Porto Alegre
              </h2>
              <p className="text-xs text-zinc-500">
                Geocodificação via OpenStreetMap (Nominatim) e rota viária via OSRM com fallback automático.
              </p>
            </div>

            {lockedMerchant ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-900">
                {lockedMerchant.personType === 'PF' ? 'Solicitante (PF): ' : 'Loja (PJ): '}
                {lockedMerchant.businessName || lockedMerchant.name}
              </div>
            ) : merchants.length > 0 ? (
              <div className="min-w-[200px]">
                <label htmlFor="merchant-select" className="sr-only">
                  Loja remetente
                </label>
                <select
                  id="merchant-select"
                  value={activeMerchant?.id || ''}
                  onChange={(e) => handleMerchantChange(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  {merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.businessName || m.name} ({m.neighborhood})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="min-w-[210px]">
                <label htmlFor="custom-merchant-name" className="sr-only">
                  Nome da loja remetente
                </label>
                <input
                  id="custom-merchant-name"
                  type="text"
                  value={customMerchantName}
                  onChange={(e) => setCustomMerchantName(e.target.value)}
                  placeholder="Nome da Loja / Remetente"
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* 3-option Segmented Service Type Switch */}
          <div>
            <span className="block text-xs font-semibold text-zinc-700 mb-2">
              Modalidade de Serviço
            </span>
            <div className="grid grid-cols-1 gap-1.5 rounded-lg bg-zinc-100 p-1 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => handleOrderTypeChange('rapida')}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  orderType === 'rapida'
                    ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <MapPin className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Entrega Rápida</span>
              </button>
              <button
                type="button"
                onClick={() => handleOrderTypeChange('rota')}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  orderType === 'rota'
                    ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Package className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Rota Consolidada</span>
              </button>
              <button
                type="button"
                onClick={() => handleOrderTypeChange('frete')}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  orderType === 'frete'
                    ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Truck className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Pequena Mudança / Frete</span>
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              <strong>Entrega Rápida:</strong> pacotes, sacolas e documentos (Moto, Bike ou Carro compacto).{' '}
              <strong>Pequena Mudança / Frete:</strong> móveis, geladeira, sofá e volumes maiores com comparação por menor preço.
            </p>
            {orderType === 'frete' && (
              <div className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50/90 px-3.5 py-2.5 text-xs text-sky-950 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-sky-900">
                  <Truck className="h-4 w-4 text-sky-700 shrink-0" aria-hidden="true" />
                  <span>Pequena Mudança / Frete compara veículos PJ por R$/km + tarifa padrão</span>
                </p>
                <p className="leading-relaxed text-sky-900">
                  Preencha a Origem e o Destino abaixo para calcular a distância estimada e
                  visualizar os veículos cadastrados ordenados automaticamente do menor para o maior valor.
                </p>
                <p className="font-mono text-[11px] text-sky-800">
                  Referência padrão RotaJusta: base {formatBRL(VEHICLE_MODAL_PRICING['Utilitário / Picape / Van'].baseFare)}{' '}
                  (até {VEHICLE_MODAL_PRICING['Utilitário / Picape / Van'].baseKm} km) +{' '}
                  {formatBRL(VEHICLE_MODAL_PRICING['Utilitário / Picape / Van'].perKmRate)}/km adicional.
                </p>
              </div>
            )}

            {(() => {
              const hasOrigin = hasOriginInput;
              const hasDestination = hasDestinationInput;
              const hasDistanceReady = orderType === 'rota' || distanceKm > 0;
              const hasSimulation =
                hasOrigin && hasDestination && hasDistanceReady && pricing.grossTotal > 0;
              const journeySteps = [
                {
                  num: '1',
                  label: 'Origem',
                  done: hasOrigin,
                  active: !hasOrigin,
                },
                {
                  num: '2',
                  label: 'Destino',
                  done: hasOrigin && hasDestination,
                  active: hasOrigin && !hasDestination,
                },
                {
                  num: '3',
                  label: 'Simulação de valor/veículo',
                  done: hasSimulation,
                  active: hasOrigin && hasDestination && !hasSimulation,
                },
                {
                  num: '4',
                  label: 'Confirmação',
                  done: false,
                  active: hasSimulation,
                },
                {
                  num: '5',
                  label: 'Acompanhamento do status',
                  done: false,
                  active: false,
                },
              ];

              return (
                <div
                  aria-label="Etapas do pedido"
                  className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-950">
                      Progresso da Solicitação
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
                      {!hasOrigin
                        ? 'Etapa 1: Preencha a Origem'
                        : !hasDestination
                        ? 'Etapa 2: Preencha o Destino'
                        : !hasSimulation
                        ? 'Etapa 3: Informe a distância / veículo'
                        : selectedFleetOffer
                        ? `Etapa 3/4: ${selectedFleetOffer.companyDisplayName} · ${formatBRL(
                            pricing.grossTotal
                          )}`
                        : `Etapa 3/4: ${selectedModalRule.shortLabel} · ${formatBRL(
                            pricing.grossTotal
                          )}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {journeySteps.map((step) => (
                      <div
                        key={step.num}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-tight transition-colors ${
                          step.done
                            ? 'border-emerald-400 bg-emerald-100 text-emerald-950 font-semibold'
                            : step.active
                            ? 'border-emerald-600 bg-emerald-600 text-white font-bold shadow-xs'
                            : 'border-zinc-200 bg-white/80 text-zinc-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-bold">
                            Etapa {step.num}
                          </span>
                          {step.done && (
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-emerald-700 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <p className="mt-0.5">{step.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Categoria de Veículo (Precificação Diferenciada por Modal + Disponibilidade Online) */}
          <div className="space-y-2.5">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="block text-xs font-semibold text-zinc-700">
                Categoria de Veículo (Tarifa, Taxa e Entregadores Online)
              </span>
              <span className="text-[11px] text-zinc-500">
                Filtra automaticamente apenas entregadores compatíveis
              </span>
            </div>

            {autoFallbackNotice && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="h-4 w-4 text-amber-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{autoFallbackNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoFallbackNotice(null)}
                  className="text-[11px] font-semibold text-amber-900 underline shrink-0"
                >
                  Ok
                </button>
              </div>
            )}

            <div
              className={`grid grid-cols-1 gap-2 ${
                compatibleVehicles.length === 1
                  ? 'sm:grid-cols-1'
                  : compatibleVehicles.length === 4
                  ? 'sm:grid-cols-2'
                  : 'sm:grid-cols-3'
              }`}
            >
              {compatibleVehicles.map((vType) => {
                const rule = VEHICLE_MODAL_PRICING[vType];
                const isSelected = requestedVehicle === vType;
                const onlineInModal = onlineCountsByVehicle[vType] || 0;
                const isDisabled =
                  hasAnyCompatibleOnline && onlineInModal === 0;

                return (
                  <button
                    key={vType}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      setAutoFallbackNotice(null);
                      setRequestedVehicle(vType);
                    }}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 shadow-2xs'
                        : isDisabled
                        ? 'border-zinc-200 bg-zinc-100/80 text-zinc-400 cursor-not-allowed opacity-75'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{rule.label}</span>
                      {isSelected && (
                        <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                          Selecionado
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-1 font-mono text-[11px] tabular-nums ${
                        isDisabled ? 'text-zinc-400' : 'text-zinc-600'
                      }`}
                    >
                      {orderType === 'rota'
                        ? `${formatBRL(rule.rotaPerPackage)}/pacote · Taxa ${formatBRL(
                            rule.rotaInitialPlatformFeePerPackage
                          )}/pct`
                        : `Base ${formatBRL(rule.baseFare)} (até ${rule.baseKm} km) + ${formatBRL(
                            rule.perKmRate
                          )}/km`}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                      {orderType !== 'rota' && (
                        <span
                          className={`font-mono tabular-nums ${
                            isDisabled ? 'text-zinc-400' : 'text-emerald-800'
                          }`}
                        >
                          Taxa op. inicial: {formatBRL(rule.initialPlatformFee)}
                        </span>
                      )}
                      <span
                        className={`font-semibold ${
                          onlineInModal === 0
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {onlineInModal === 0
                          ? 'Sem entregadores online agora'
                          : `${onlineInModal} online agora`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {!hasAnyCompatibleOnline && (
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-amber-950">
                  <CalendarClock
                    className="h-4 w-4 text-amber-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      {totalOnlineAll === 0
                        ? 'Nenhum entregador online em nenhuma categoria — Entrega agendada / Combinar com a loja liberada'
                        : 'Sem entregadores online nas categorias desta modalidade — use Entrega agendada / Combinar com a loja'}
                    </p>
                    <p className="text-[11px] text-amber-900">
                      Você ainda pode publicar o pedido normalmente em modo agendado
                      para não perder a venda ou combinar a coleta com sua loja.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleMode('agendada');
                    if (
                      !recipientNote
                        .toLowerCase()
                        .includes('entrega agendada / combinar com a loja')
                    ) {
                      setRecipientNote((prev) =>
                        prev.trim()
                          ? `${prev.trim()} · Entrega agendada / Combinar com a loja`
                          : 'Entrega agendada / Combinar com a loja'
                      );
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    scheduleMode === 'agendada'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {scheduleMode === 'agendada'
                      ? '✓ Entrega agendada / Combinar com a loja ativa'
                      : 'Ativar Entrega agendada / Combinar com a loja'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Visual Flow Direction Context Banner */}
          {flowDirection === 'receber' && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
              <div className="flex items-start gap-2">
                <ArrowRightLeft
                  className="h-4 w-4 text-sky-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  <strong>Modo Receber Item:</strong> o entregador retira no
                  endereço de terceiros abaixo e entrega para você no seu
                  endereço cadastrado.
                </span>
              </div>
              <button
                type="button"
                onClick={() => applyFlowDirectionSwitch('enviar', false)}
                className="font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950 self-start sm:self-center shrink-0"
              >
                Mudar para Enviar
              </button>
            </div>
          )}

          {/* Pickup Details */}
          <div
            className={`rounded-xl border p-4 space-y-2.5 ${
              flowDirection === 'receber'
                ? 'border-sky-200 bg-sky-50/40'
                : 'border-zinc-200 bg-zinc-50/60'
            }`}
          >
            {savedUserAddress && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleFillSavedAddress('pickup')}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 transition-colors"
                >
                  <MapPin className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span>Usar meu endereço cadastrado na Origem</span>
                </button>
              </div>
            )}
            <AddressAutocompleteFields
              idPrefix="pickup"
              sectionLabel={
                flowDirection === 'receber'
                  ? '1. Origem — Retirada de Terceiros (Onde buscar)'
                  : orderType === 'frete'
                  ? '1. Origem da Carga / Coleta'
                  : '1. Origem — Endereço de Coleta'
              }
              value={pickupAddr}
              onChange={handlePickupChange}
              streetPlaceholder={
                flowDirection === 'receber'
                  ? 'Ex: Rua onde o item será retirado'
                  : 'Ex: Rua dos Andradas'
              }
              complementPlaceholder="Ex: Loja 2 / Fundos / Portaria"
            />
          </div>

          {/* Service-specific fields */}
          {orderType === 'rapida' || orderType === 'frete' ? (
            <div className="space-y-4 border-t border-zinc-100 pt-4">
              <div
                className={`rounded-xl border p-4 space-y-2.5 ${
                  flowDirection === 'receber'
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-zinc-200 bg-zinc-50/60'
                }`}
              >
                {savedUserAddress && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleFillSavedAddress('dest')}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 transition-colors"
                    >
                      <MapPin className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                      <span>Usar meu endereço cadastrado no Destino</span>
                    </button>
                  </div>
                )}
                <AddressAutocompleteFields
                  idPrefix="dest"
                  sectionLabel={
                    flowDirection === 'receber'
                      ? '2. Destino — Entrega para Você'
                      : orderType === 'frete'
                      ? '2. Destino do Pequeno Frete (CEP ou Busca Inteligente)'
                      : '2. Destino — Endereço de Entrega (Destinatário)'
                  }
                  value={destAddr}
                  onChange={handleDestChange}
                  streetPlaceholder="Ex: Av. Getúlio Vargas"
                  complementPlaceholder="Ex: Apto 402 / Bloco B"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="distance-km"
                    className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-700 mb-1.5"
                  >
                    <span>Distância Estimada (km)</span>
                    {distanceAutoCalculated ? (
                      <span className="text-[10px] font-semibold text-emerald-700">
                        Calculada pelo mapa
                      </span>
                    ) : (
                      distanceManualOverride &&
                      hasOriginInput &&
                      hasDestinationInput && (
                        <button
                          type="button"
                          onClick={() =>
                            recalculateDistanceFromEndpoints(
                              pickupAddr,
                              destAddr,
                              true
                            )
                          }
                          className="text-[10px] font-semibold text-emerald-700 underline"
                        >
                          Recalcular
                        </button>
                      )
                    )}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="distance-km"
                      type="text"
                      inputMode="decimal"
                      value={distanceInput}
                      onChange={(e) => {
                        setDistanceManualOverride(true);
                        setDistanceAutoCalculated(false);
                        setDistanceInput(
                          e.target.value.replace(/[^0-9.,]/g, '')
                        );
                      }}
                      placeholder="Ex: 4,5"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                    <span className="text-xs font-medium text-zinc-500 shrink-0">
                      km
                    </span>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="single-recipient"
                    className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-700 mb-1.5"
                  >
                    <span>
                      {flowDirection === 'receber'
                        ? 'Destinatário (Você)'
                        : 'Nome do Recebedor'}
                    </span>
                  </label>
                  <input
                    id="single-recipient"
                    type="text"
                    value={singleRecipientName}
                    onChange={(e) => setSingleRecipientName(e.target.value)}
                    placeholder="Ex: Marcos Teixeira"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {orderType === 'rapida' ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="recipient-phone"
                      className="block text-xs font-semibold text-zinc-700 mb-1.5"
                    >
                      Telefone / WhatsApp do Cliente (opcional)
                    </label>
                    <input
                      id="recipient-phone"
                      type="tel"
                      value={singleRecipientPhone}
                      onChange={(e) => setSingleRecipientPhone(e.target.value)}
                      placeholder="Ex: (51) 99999-0000"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="recipient-note"
                      className="block text-xs font-semibold text-zinc-700 mb-1.5"
                    >
                      Observação / Complemento
                    </label>
                    <input
                      id="recipient-note"
                      type="text"
                      value={recipientNote}
                      onChange={(e) => setRecipientNote(e.target.value)}
                      placeholder="Ex: Apto 402 · Entregar na portaria / Frágil"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Ranking de Veículos PJ ordenados pelo menor preço */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-zinc-900 flex items-center gap-1.5">
                          <Truck
                            className="h-4 w-4 text-emerald-700 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            Veículos &amp; Empresas PJ Ordenados pelo Menor Preço
                          </span>
                        </h3>
                        <p className="text-[11px] text-zinc-600">
                          Ordenação automática pelo valor total estimado para a distância do trajeto.
                        </p>
                      </div>
                      {selectedFleetOffer && (
                        <button
                          type="button"
                          onClick={() => setSelectedFleetVehicleId(null)}
                          className="self-start sm:self-auto text-[11px] font-semibold text-zinc-700 underline hover:text-zinc-950"
                        >
                          Usar tarifa padrão RotaJusta
                        </button>
                      )}
                    </div>

                    {!hasOriginInput || !hasDestinationInput || distanceKm <= 0 ? (
                      <div className="rounded-lg border border-dashed border-emerald-300 bg-white/80 px-3.5 py-3 text-xs text-zinc-600">
                        Preencha a <strong>Origem</strong> e o <strong>Destino</strong> acima para calcular a distância em km e comparar os veículos cadastrados pelo menor preço.
                      </div>
                    ) : rankedFleetOffers.length === 0 ? (
                      <div className="rounded-lg border border-zinc-200 bg-white px-3.5 py-3 text-xs text-zinc-600">
                        Nenhuma empresa PJ possui veículo ativo com tarifa por km cadastrada no momento. Será aplicada a tarifa padrão RotaJusta ({selectedModalRule.shortLabel}).
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {rankedFleetOffers.map((offer, index) => {
                          const isChosen =
                            selectedFleetVehicleId === offer.vehicle.id;
                          return (
                            <div
                              key={offer.vehicle.id}
                              className={`flex flex-col gap-3 rounded-xl border p-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                                isChosen
                                  ? 'border-emerald-600 bg-emerald-50 shadow-xs'
                                  : 'border-zinc-200 bg-white hover:border-emerald-300'
                              }`}
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                      index === 0
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-zinc-100 text-zinc-700'
                                    }`}
                                  >
                                    {index === 0
                                      ? '#1 Menor Preço'
                                      : `#${index + 1}`}
                                  </span>
                                  <span className="text-xs sm:text-sm font-bold text-zinc-900">
                                    {offer.vehicle.category} ·{' '}
                                    {offer.vehicle.model}
                                  </span>
                                </div>
                                <p className="text-xs font-medium text-zinc-700">
                                  Empresa: <strong>{offer.companyDisplayName}</strong>
                                  {offer.company.neighborhood
                                    ? ` (${offer.company.neighborhood})`
                                    : ''}
                                  {offer.vehicle.capacityDescription
                                    ? ` · ${offer.vehicle.capacityDescription}`
                                    : ''}
                                </p>
                                <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                  {distanceKm.toLocaleString('pt-BR', {
                                    maximumFractionDigits: 1,
                                  })}{' '}
                                  km × {formatBRL(offer.vehicle.costPerKm)}/km
                                  {offer.calc.baseFee > 0
                                    ? ` + taxa base ${formatBRL(
                                        offer.calc.baseFee
                                      )}`
                                    : ''}
                                  {offer.calc.extrasTotal > 0
                                    ? ` + adicionais (porte/ajudante) ${formatBRL(
                                        offer.calc.extrasTotal
                                      )}`
                                    : ''}
                                </p>
                              </div>

                              <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end shrink-0">
                                <div className="text-left sm:text-right">
                                  <span className="block text-[10px] uppercase tracking-wide text-zinc-500">
                                    Total Estimado
                                  </span>
                                  <span className="font-mono text-base font-extrabold text-emerald-700 tabular-nums">
                                    {formatBRL(offer.calc.totalPrice)}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedFleetVehicleId(
                                      isChosen ? null : offer.vehicle.id
                                    )
                                  }
                                  className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                                    isChosen
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                      : 'border border-emerald-600 bg-white text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {isChosen ? 'Selecionado ✓' : 'Selecionar'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/30 p-4">
                    <div>
                      <label
                        htmlFor="cargo-description"
                        className="block text-xs font-semibold text-zinc-800 mb-1.5"
                      >
                        Descrição da Carga (Obrigatório)
                      </label>
                      <input
                        id="cargo-description"
                        type="text"
                        value={cargoDescription}
                        onChange={(e) => setCargoDescription(e.target.value)}
                        placeholder="Ex: Geladeira, sofá e 4 caixas"
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-semibold text-zinc-800 mb-1.5">
                        Porte da Carga
                      </span>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setCargoSize('medio')}
                          className={`rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                            cargoSize === 'medio'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <div>Médio (caixas/eletrodoméstico leve)</div>
                          <div className="font-mono text-[11px] text-zinc-500 mt-0.5">
                            +R$ 0,00
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCargoSize('grande')}
                          className={`rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                            cargoSize === 'grande'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <div>Grande/Volumoso (móveis/geladeira)</div>
                          <div className="font-mono text-[11px] text-emerald-700 mt-0.5">
                            +R$ 25,00
                          </div>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-start">
                      <label className="flex items-start gap-2.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeHelper}
                          onChange={(e) => setIncludeHelper(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                        />
                        <span className="text-xs text-zinc-800 leading-snug">
                          <strong>Incluir Ajudante de Carga/Descarga</strong>
                          <span className="block font-mono text-[11px] text-emerald-700 mt-0.5">
                            +R$ 40,00
                          </span>
                        </span>
                      </label>

                      <div>
                        <label
                          htmlFor="access-note"
                          className="block text-xs font-semibold text-zinc-800 mb-1.5"
                        >
                          Observação de Acesso
                        </label>
                        <input
                          id="access-note"
                          type="text"
                          value={accessNote}
                          onChange={(e) => setAccessNote(e.target.value)}
                          placeholder="Ex: Térreo, Elevador, 2º andar de escada"
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 border-t border-zinc-100 pt-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    Paradas da Rota Consolidada ({routeStops.length} pacotes)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Adicione cada entrega com endereço, bairro, recebedor e complemento.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleFillSamplePoaStops}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Preencher Paradas de Exemplo em POA</span>
                </button>
              </div>

              <div className="space-y-3">
                {routeStops.map((stop, idx) => (
                  <div
                    key={stop.id}
                    className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 font-mono text-[11px] font-bold text-white">
                          {idx + 1}
                        </span>
                        <span>Parada #{idx + 1}</span>
                      </span>

                      {routeStops.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStopDraft(stop.id)}
                          aria-label={`Remover parada ${idx + 1}`}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-zinc-500 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>

                    <AddressAutocompleteFields
                      idPrefix={`stop-${stop.id}`}
                      value={stop.addressData}
                      onChange={(nextAddr) =>
                        handleUpdateStopAddress(stop.id, nextAddr)
                      }
                      compact
                      streetPlaceholder="Ex: Rua João Alfredo"
                      complementPlaceholder="Ex: Apto 204 / Fundos"
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`stop-rec-${stop.id}`}
                          className="block text-[11px] font-medium text-zinc-600 mb-1"
                        >
                          Nome do Recebedor
                        </label>
                        <input
                          id={`stop-rec-${stop.id}`}
                          type="text"
                          value={stop.expectedRecipient}
                          onChange={(e) =>
                            handleUpdateStopText(
                              stop.id,
                              'expectedRecipient',
                              e.target.value
                            )
                          }
                          placeholder="Ex: Carla Menezes"
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`stop-note-${stop.id}`}
                          className="block text-[11px] font-medium text-zinc-600 mb-1"
                        >
                          Observação para Entrega
                        </label>
                        <input
                          id={`stop-note-${stop.id}`}
                          type="text"
                          value={stop.recipientNote}
                          onChange={(e) =>
                            handleUpdateStopText(
                              stop.id,
                              'recipientNote',
                              e.target.value
                            )
                          }
                          placeholder="Ex: Portaria 24h / Frágil"
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={handleAddStopDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Adicionar Parada</span>
              </button>
            </div>
          )}

          {/* Agendamento e Prazo Limite de Retirada (Rotas Consolidadas e Pedidos PJ) */}
          {showSchedulingSection && (
            <div className="border-t border-zinc-100 pt-4 space-y-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                  <CalendarClock
                    className="h-4 w-4 text-emerald-600 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Agendamento e Prazo Limite de Retirada</span>
                </span>
                <button
                  type="button"
                  onClick={handleApplyTomorrowMorningPreset}
                  className="self-start sm:self-auto text-[11px] font-semibold text-emerald-700 hover:underline"
                >
                  Atalho: Amanhã (09:00 → 14:00)
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setScheduleMode('imediata')}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    scheduleMode === 'imediata'
                      ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <p className="text-xs font-semibold">
                    Retirada Imediata (Hoje)
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Pacotes já prontos ou liberação imediata para hoje
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleMode('agendada')}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    scheduleMode === 'agendada'
                      ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <p className="text-xs font-semibold">
                    Agendar Retirada (Dia Seguinte / Data Específica)
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Defina quando os pacotes estarão prontos e o prazo máximo
                  </p>
                </button>
              </div>

              {scheduleMode === 'imediata' ? (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useImmediateDeadline}
                      onChange={(e) => setUseImmediateDeadline(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>Informar horário limite de retirada hoje (ex: fechamento da loja)</span>
                  </label>
                  {useImmediateDeadline && (
                    <div className="flex items-center gap-2 shrink-0">
                      <label
                        htmlFor="immediate-deadline-time"
                        className="text-xs font-medium text-zinc-600"
                      >
                        Até:
                      </label>
                      <input
                        id="immediate-deadline-time"
                        type="time"
                        value={immediateDeadlineTime}
                        onChange={(e) => setImmediateDeadlineTime(e.target.value)}
                        className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-zinc-800">
                        Data e Horário de Liberação
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          aria-label="Data de liberação"
                          type="date"
                          value={readyDate}
                          onChange={(e) => setReadyDate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <input
                          aria-label="Horário de liberação"
                          type="time"
                          value={readyTime}
                          onChange={(e) => setReadyTime(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-zinc-800">
                        Prazo Limite para Retirada
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          aria-label="Data limite para retirada"
                          type="date"
                          value={deadlineDate}
                          onChange={(e) => setDeadlineDate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <input
                          aria-label="Horário limite para retirada"
                          type="time"
                          value={deadlineTime}
                          onChange={(e) => setDeadlineTime(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {schedulePreviewLabel && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                      <CalendarClock
                        className="h-3.5 w-3.5 text-amber-700 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Prévia no mural: {schedulePreviewLabel}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Forma de Pagamento Pix */}
          <div className="border-t border-zinc-100 pt-4 space-y-2.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
              <QrCode className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Forma de Pagamento (Pix)</span>
            </span>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('pix_direto')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  paymentMethod === 'pix_direto'
                    ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <p className="text-xs font-semibold">
                  Pix Direto ao Entregador (Recomendado para Bike/Elétrico · -50% na Taxa)
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Pague via QR Code Pix, Copia e Cola ou Chave Pix direto ao condutor
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('pix_plataforma')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  paymentMethod === 'pix_plataforma'
                    ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <p className="text-xs font-semibold">
                  Pix para Plataforma RotaJusta
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Transferência para a chave oficial RotaJusta com repasse gerido no Admin
                </p>
              </button>
            </div>
          </div>

          {formError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {formError}
            </p>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-2">
            <p className="text-xs text-zinc-500">
              {isPfAccount || orderType === 'frete' ? (
                <>
                  <strong>4. Confirmação:</strong> ao confirmar, o pedido vai para
                  o mural como{' '}
                  <span className="font-medium text-zinc-800">Aguardando</span> e
                  você segue direto para o{' '}
                  <span className="font-medium text-emerald-700">
                    acompanhamento de status ao vivo (5s)
                  </span>
                  .
                </>
              ) : (
                <>
                  O pedido entra imediatamente no Mural do Entregador como{' '}
                  <span className="font-medium text-zinc-800">Aguardando</span>.
                </>
              )}
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {isSubmitting
                  ? 'Confirmando pedido...'
                  : orderType === 'rapida'
                  ? isPfAccount
                    ? 'Confirmar Entrega Rápida'
                    : 'Publicar Entrega Rápida'
                  : orderType === 'frete'
                  ? 'Confirmar Pequeno Frete'
                  : 'Publicar Rota de Pacotes'}
              </span>
            </button>
          </div>
        </form>

        {/* Right Column: Live Porto Alegre Map + Transparent Pricing */}
        <aside className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
          <PortoAlegreMap
            pickup={previewPickup}
            stops={previewStops}
            heightClass="h-[290px]"
            title="Prévia da Rota (Simulação Operacional)"
          />

          <div className="rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-4">
              <div>
                <p className="text-xs font-medium text-emerald-700">
                  3. Simulação de Valor e Veículo ·{' '}
                  {orderType === 'frete' && selectedFleetOffer
                    ? `${selectedFleetOffer.vehicle.category} (${selectedFleetOffer.companyDisplayName})`
                    : selectedModalRule.label}
                </p>
                <h3 className="font-display text-lg font-semibold text-zinc-900">
                  Resumo do Cálculo (Simulação)
                </h3>
              </div>
              <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-800">
                {orderType === 'frete' && selectedFleetOffer
                  ? selectedFleetOffer.vehicle.model
                  : `Modal: ${selectedModalRule.shortLabel}`}
              </span>
            </div>

            {(!hasOriginInput ||
              !hasDestinationInput ||
              (orderType !== 'rota' && distanceKm <= 0)) && (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
                Preencha a <strong>Origem</strong> e o <strong>Destino</strong> para liberar a simulação exata da rota e comparar valores.
              </div>
            )}

            <div className="space-y-3 text-sm">
              {orderType === 'rapida' && (
                <>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>
                      Tarifa base {selectedModalRule.shortLabel} (até{' '}
                      {pricing.baseKm} km)
                    </span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(pricing.baseComponent)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>
                      Adicional ({pricing.extraKm.toLocaleString('pt-BR')} km ×{' '}
                      {formatBRL(pricing.perKmRate)}/km)
                    </span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(pricing.extraDistanceComponent)}
                    </span>
                  </div>
                </>
              )}

              {orderType === 'rota' && (
                <div className="flex items-center justify-between text-zinc-600">
                  <span>
                    {effectivePackageCount} paradas/pacotes ({selectedModalRule.shortLabel}) ×{' '}
                    {formatBRL(pricing.perPackageRate)}
                  </span>
                  <span className="font-mono font-medium text-zinc-900 tabular-nums">
                    {formatBRL(pricing.grossTotal)}
                  </span>
                </div>
              )}

              {orderType === 'frete' && selectedFleetOffer ? (
                <>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
                    Veículo selecionado: <strong>{selectedFleetOffer.vehicle.category} · {selectedFleetOffer.vehicle.model}</strong> ({selectedFleetOffer.companyDisplayName})
                  </div>
                  {selectedFleetOffer.calc.baseFee > 0 && (
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>Taxa base do veículo</span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatBRL(selectedFleetOffer.calc.baseFee)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>
                      Percurso ({selectedFleetOffer.calc.safeDistanceKm.toLocaleString('pt-BR')} km ×{' '}
                      {formatBRL(selectedFleetOffer.vehicle.costPerKm)}/km)
                    </span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(selectedFleetOffer.calc.distanceCharge)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>
                      Porte ({cargoSize === 'grande' ? 'Grande/Volumoso' : 'Médio'})
                    </span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(pricing.cargoSizeComponent)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>Ajudante de carga/descarga</span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatBRL(pricing.helperComponent)}
                    </span>
                  </div>
                </>
              ) : (
                orderType === 'frete' && (
                  <>
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>
                        Base {selectedModalRule.shortLabel} (até {pricing.baseKm} km)
                      </span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatBRL(pricing.baseComponent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>
                        Km adicional ({pricing.extraKm.toLocaleString('pt-BR')} km ×{' '}
                        {formatBRL(pricing.perKmRate)}/km)
                      </span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatBRL(pricing.extraDistanceComponent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>
                        Porte ({cargoSize === 'grande' ? 'Grande/Volumoso' : 'Médio'})
                      </span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatBRL(pricing.cargoSizeComponent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>Ajudante de carga/descarga</span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatBRL(pricing.helperComponent)}
                      </span>
                    </div>
                  </>
                )
              )}

              <div className="space-y-2.5 border-t border-zinc-200 pt-3">
                <div className="flex items-center justify-between font-semibold text-zinc-900">
                  <span>Valor Total do Frete</span>
                  <span className="font-mono text-lg tabular-nums">
                    {formatBRL(pricing.grossTotal)}
                  </span>
                </div>

                {requestedVehicle === 'Bike' ? (
                  <>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-zinc-600">
                        <span>Taxa operacional padrão (combustão)</span>
                        <span className="font-mono line-through tabular-nums">
                          {formatBRL(pricing.standardPlatformFee)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-emerald-800">
                        <span className="font-semibold">
                          Desconto Bike / E-Bike (-50%)
                        </span>
                        <span className="font-mono font-semibold tabular-nums">
                          -{formatBRL(pricing.evBonus)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-zinc-900 border-t border-emerald-200/80 pt-1.5">
                        <span className="font-semibold">
                          Taxa Operacional com Desconto
                        </span>
                        <span className="font-mono font-bold text-emerald-800 tabular-nums">
                          -{formatBRL(pricing.evDiscountedFee)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-zinc-600">
                        {PROGRESSIVE_PLATFORM_FEE_NOTE}
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5">
                      <span className="text-xs sm:text-sm font-bold text-emerald-950">
                        Ganho Líquido do Entregador
                      </span>
                      <span className="font-mono text-base font-extrabold text-emerald-700 tabular-nums">
                        {formatBRL(pricing.evNetPayout)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 space-y-1">
                      <div className="flex items-center justify-between text-xs text-zinc-700">
                        <span className="font-semibold">
                          Taxa Operacional Inicial (Combustão)
                        </span>
                        <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                          -{formatBRL(pricing.standardPlatformFee)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-zinc-500">
                        {PROGRESSIVE_PLATFORM_FEE_NOTE}
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                      <span className="text-xs sm:text-sm font-bold text-emerald-950">
                        Ganho Líquido do Entregador (Combustão)
                      </span>
                      <span className="font-mono text-base font-extrabold text-emerald-700 tabular-nums">
                        {formatBRL(pricing.basePayout)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {requestedVehicle !== 'Bike' && (
              <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 text-[11px] text-emerald-900 flex items-start gap-2">
                <Zap className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Desconto 50% Mobilidade Elétrica:</strong> se aceito por veículo{' '}
                  <strong>Elétrico</strong> (moto, ciclo ou carro elétrico), a taxa cai
                  automaticamente em 50% para{' '}
                  <strong className="font-mono">{formatBRL(pricing.evDiscountedFee)}</strong>{' '}
                  (desconto de <strong className="font-mono">{formatBRL(pricing.evBonus)}</strong>),
                  elevando o ganho líquido do entregador para{' '}
                  <strong className="font-mono">{formatBRL(pricing.evNetPayout)}</strong>.
                </span>
              </div>
            )}
          </div>
        </aside>
      </section>

      {/* Orders List: Em curso vs Finalizados */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Pedidos e Entregas
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                <span>Auto-atualização 5s</span>
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Acompanhe pedidos em curso em tempo real (sem recarregar a página) ou consulte os finalizados.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div
              role="tablist"
              aria-label="Filtrar pedidos em curso ou finalizados"
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ordersScopeTab === 'em_curso'}
                onClick={() => {
                  setOrdersScopeTab('em_curso');
                  setStatusFilter('Todos');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ordersScopeTab === 'em_curso'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <span>Em curso</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800 tabular-nums">
                  {counts.inProgress}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ordersScopeTab === 'finalizados'}
                onClick={() => {
                  setOrdersScopeTab('finalizados');
                  setStatusFilter('Todos');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ordersScopeTab === 'finalizados'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <span>Finalizados</span>
                <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-zinc-700 tabular-nums">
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
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar #RS-XXXX, cliente..."
                aria-label="Buscar pedidos por código #RS-XXXX, cliente ou bairro"
                className="w-full sm:w-56 rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-800">
              {ordersScopeTab === 'em_curso'
                ? 'Nenhum pedido em curso no momento.'
                : 'Nenhum pedido finalizado encontrado.'}
            </p>
            <p className="text-xs text-zinc-500">
              {ordersScopeTab === 'em_curso'
                ? 'Publique uma nova entrega acima ou altere sua busca.'
                : 'Pedidos entregues ou cancelados aparecerão aqui.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white overflow-hidden">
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

              // Compute 3-min upgrade info for Aguardando orders
              const createdMs = new Date(order.createdAt).getTime();
              const elapsedMs = Number.isNaN(createdMs)
                ? 0
                : Math.max(0, nowMs - createdMs);
              const canShowUpgrade =
                order.status === 'Aguardando' && elapsedMs >= 3 * 60 * 1000;
              const currentVehicle =
                order.requestedVehicle ||
                getDefaultVehicleForOrderType(order.type);
              const allowedForType = getCompatibleVehiclesForOrderType(
                order.type
              );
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

              return (
                <div
                  key={order.id}
                  className="p-4 sm:p-5 transition-colors hover:bg-zinc-50/40"
                >
                  {/* Clean Primary Row: Code/Customer · Status Badge · Short Summary · Primary Next Action */}
                  <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-zinc-950">
                          {order.code}
                        </span>
                        <span className="text-sm font-semibold text-zinc-900 truncate">
                          {customerDisplay}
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
                          <span className="text-xs text-zinc-500">
                            · {order.assignedCourierName}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-zinc-600">
                        {shortSummary}
                        <span aria-hidden="true"> · </span>
                        <strong className="font-mono font-semibold text-zinc-900 tabular-nums">
                          {formatBRL(order.grossTotal)}
                        </strong>
                        {order.status === 'Coletado / Retirado' &&
                          collectedShortTime && (
                            <span className="text-indigo-700 font-medium">
                              {' '}
                              · Retirado às {collectedShortTime}
                            </span>
                          )}
                      </p>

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
                      {/* Primary Next-Action CTA on Em Curso cards */}
                      {isInProgress && (
                        <>
                          {canShowUpgrade &&
                          nextAvailableVehicle &&
                          onUpgradeOrderVehicle ? (
                            <button
                              type="button"
                              disabled={isUpgrading}
                              onClick={() =>
                                void handleUpgradeOrderVehicleClick(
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
                                  : 'Ampliar para próxima categoria disponível'}
                              </span>
                            </button>
                          ) : order.status === 'Em Rota' &&
                            onConfirmOrderCollected ? (
                            <button
                              type="button"
                              disabled={isCollecting}
                              onClick={() =>
                                void handleConfirmCollectedClick(order.id)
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
                          ) : order.status === 'Coletado / Retirado' &&
                            isPaymentPending ? (
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedOrderId(order.id);
                                setOpenPixQrOrderIds((prev) => ({
                                  ...prev,
                                  [order.id]: true,
                                }));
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

                      <button
                        type="button"
                        onClick={() => setPrintingLabelOrder(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Imprimir Comanda / Etiqueta</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOrderId(isExpanded ? null : order.id)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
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

                  {/* Expanded Secondary Details (Map, Courier ID, Pickup Code, Pix QR, Stops) */}
                  {isExpanded && (
                    <div className="mt-4 space-y-4 border-t border-zinc-100 pt-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                        <span>
                          Coleta: <strong>{order.pickupAddress}</strong> ({order.pickupNeighborhood})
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
                              Modal: {formatVehicleModalDisplayName(order.requestedVehicle)}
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
                          Carga: <strong>{order.freightDetails.cargoDescription}</strong>{' '}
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
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2 text-xs">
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

                      {/* Cartão de Identificação Visual e Segurança do Entregador */}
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
                                        vehicleType={order.assignedCourierVehicleType}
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
                                    {isBikeCourier ? 'bicicleta' : 'placa'} e o código{' '}
                                    <strong className="font-mono">{order.code}</strong>{' '}
                                    antes de entregar o pacote.
                                  </span>
                                </p>
                              )}
                            </div>
                          );
                        })()}

                      {/* Código Único de Retirada & Rastreamento / WhatsApp */}
                      {isInProgress && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-950 px-2.5 py-1 font-mono text-sm font-black tracking-wider text-white">
                                <Hash className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                                <span>{order.code.replace(/^#/, '')}</span>
                              </span>
                              <span className="text-xs font-semibold text-zinc-900">
                                Código de Retirada
                              </span>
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
                                      setOpenPixQrOrderIds((prev) => ({
                                        ...prev,
                                        [order.id]: !isQrVisible,
                                      }))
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
                                    Valor Total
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
                                    handleConfirmPixClick(order.id)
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
                                          void handleCopyPixKey(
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
                                          void handleConfirmPixClick(order.id)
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
                                          void handleCopyPixKey(
                                            order.id,
                                            platformPixKey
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
                                          void handleConfirmPixClick(order.id)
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
                                        setPhotoModal({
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
                                      <Camera className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                      <span>Comprovante anexado (clique p/ ampliar)</span>
                                    </span>
                                  </div>
                                )}
                              </div>

                              {stop.delivered ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold shrink-0">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                        canRate={Boolean(
                          evaluatorId && order.assignedCourierId
                        )}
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

      {/* Photo Proof Lightbox Modal */}
      {photoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Comprovante de entrega"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="max-w-xl w-full rounded-xl border border-zinc-200 bg-white overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <p className="text-xs font-semibold text-zinc-900">
                {photoModal.caption}
              </p>
              <button
                type="button"
                onClick={() => setPhotoModal(null)}
                aria-label="Fechar foto"
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="bg-zinc-100 p-3 flex justify-center">
              <img
                src={photoModal.src}
                alt={photoModal.caption}
                className="max-h-[70vh] rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Printable Delivery Label / Comanda Modal */}
      {printingLabelOrder && (
        <DeliveryLabelPrintModal
          order={printingLabelOrder}
          merchantProfile={
            lockedMerchant?.id === printingLabelOrder.merchantId
              ? lockedMerchant
              : merchants.find((m) => m.id === printingLabelOrder.merchantId) ||
                activeMerchant
          }
          onClose={() => setPrintingLabelOrder(null)}
        />
      )}
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Eye,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthScreen, AuthTab, RegProfileChoice } from './components/AuthScreen';
import { CourierBoard } from './components/CourierBoard';
import { CustomerDeliveryRatingSubmitPayload } from './components/CustomerDeliveryRatingModal';
import {
  EcommerceCatalogPage,
  EcommerceCatalogSelection,
} from './components/EcommerceCatalogPage';
import {
  AdminSupervisionView,
  Header,
  MerchantWorkspaceTab,
} from './components/Header';
import { LandingPage } from './components/LandingPage';
import { LegalDocTab, LegalModal } from './components/LegalModal';
import { MerchantPanel } from './components/MerchantPanel';
import { MyAccountModal } from './components/MyAccountModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PublicStorefrontPage } from './components/PublicStorefrontPage';
import { PublicThirdPartyTrackingPage } from './components/PublicThirdPartyTrackingPage';
import { PublicTrackingPage } from './components/PublicTrackingPage';
import { RotaJustaLogo } from './components/RotaJustaLogo';
import { VipInviteCompletionModal } from './components/VipInviteCompletionModal';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  acceptDeliveryInSupabase,
  adminDeleteProfileInSupabase,
  AdminProfileUpdateInput,
  adminUpdateProfileInSupabase,
  checkIfDatabaseIsEmpty,
  completeDeliveryInSupabase,
  confirmDeliveryStopInSupabase,
  confirmOrderCollectedInSupabase,
  createDeliveryInSupabase,
  deleteStoreProductInSupabase,
  dispatchStorefrontOrderToCouriersInSupabase,
  fetchAllDeliveries,
  fetchAllProfiles,
  fetchAllRatingsInSupabase,
  fetchApprovedCouriers,
  fetchCustomerDeliveryRatingsInSupabase,
  fetchDeliveriesForCourier,
  fetchDeliveriesForMerchant,
  fetchDeliveryByIdWithStops,
  fetchOnlineCouriersCountInSupabase,
  fetchPlatformPixKey,
  fetchProfileByIdInSupabase,
  fetchProfilesPhonesByIds,
  fetchPublicProfilesDirectory,
  fetchWaitingDeliveries,
  mapDbStatusToApproval,
  markArrivedAtDeliveryInSupabase,
  phonesMatch,
  releaseVipAccessInSupabase,
  revalidateSessionProfileInSupabase,
  saveMerchantFleetVehiclesInSupabase,
  saveMerchantStorefrontInSupabase,
  seedInitialSupabaseData,
  simulatePixCustodyPaymentInSupabase,
  submitCustomerDeliveryRatingInSupabase,
  submitRatingInSupabase,
  toggleStoreProductActiveInSupabase,
  updateBikeMaxRadiusInSupabase,
  updateCourierOnlineStatusInSupabase,
  updateDeliveryPaymentStatusInSupabase,
  updateDeliveryQuickNoticeInSupabase,
  updatePixKeyInSupabase,
  updateProfileStatusInSupabase,
  upgradeWaitingOrderVehicleInSupabase,
  upsertStoreProductInSupabase,
} from './lib/supabaseService';
import {
  ApprovalStatus,
  CourierQuickNotice,
  CourierQuickNoticeType,
  CustomerDeliveryRating,
  MerchantStorefrontConfig,
  Order,
  PjFleetVehicle,
  Profile,
  Rating,
  StoreProduct,
  VehicleType,
} from './types';
import { formatVehicleModelAndColor } from './utils/courierIdentity';
import { onlyDigits } from './utils/documentValidation';
import { normalizeEmail } from './utils/emailValidation';
import {
  formatBRL,
  formatDateTimeBR,
  formatVehicleModalDisplayName,
  getCourierSettlementForOrder,
} from './utils/pricing';
import {
  buildMerchantShareWhatsAppMessage,
  buildTrackingUrl,
  buildWhatsAppUrl,
  extractBrPhoneDigits,
  getQuickNoticeMessage,
  isOrderAssignedActive,
  isOrderFinished,
  QUICK_NOTICE_META,
} from './utils/quickNotice';
import {
  playDiscreteQuickNoticeChime,
  playRadarActivatedChime,
  playRotaJustaAlert,
  releaseScreenWakeLock,
  requestBrowserNotificationPermission,
  requestScreenWakeLock,
  showBrowserDeliveryNotification,
  startContinuousOfferAlarm,
  stopContinuousOfferAlarm,
  triggerOfferVibration,
  unlockAudioEngine,
} from './utils/soundAlert';
import {
  isOrderCompatibleWithVehicle,
  isOrderReadyForCourierOffer,
  normalizeCourierVehicleCategory,
} from './utils/vehicleCompatibility';
import { canAccessMerchantStorefront } from './utils/storefront';

function matchesBuyerOrMerchantScope(order: Order, user: Profile): boolean {
  if (
    order.merchantId === user.id ||
    order.buyerId === user.id ||
    order.storefrontOrder?.customerId === user.id
  ) {
    return true;
  }
  const userCpf = onlyDigits(user.documentNumber || user.document || '');
  if (
    userCpf &&
    order.buyerCpf &&
    onlyDigits(order.buyerCpf) === userCpf
  ) {
    return true;
  }
  const userEmail = normalizeEmail(user.email || '');
  const orderEmail = normalizeEmail(
    order.buyerEmail || order.storefrontOrder?.customerEmail || ''
  );
  if (userEmail && orderEmail && userEmail === orderEmail) {
    return true;
  }
  const orderPhone =
    order.buyerPhone || order.storefrontOrder?.customerPhone || '';
  return phonesMatch(orderPhone, user.phone);
}

function stripConfirmationCodeForCourier(order: Order): Order {
  if (!order.confirmationCode) return order;
  const { confirmationCode: _hiddenConfirmationCode, ...safeOrder } = order;
  return safeOrder;
}

function getInitialTrackingCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('rastreio') || params.get('pedido') || '').trim();
}

function getInitialThirdPartyTrackingRouteFromUrl(): {
  active: boolean;
  code: string;
} {
  if (typeof window === 'undefined') return { active: false, code: '' };
  const pathMatch = window.location.pathname.match(
    /^\/acompanhar(?:\/([^/?#]*))?\/?$/i
  );
  if (pathMatch) {
    const raw = pathMatch[1] || '';
    try {
      return { active: true, code: decodeURIComponent(raw).trim() };
    } catch {
      return { active: true, code: raw.trim() };
    }
  }
  const params = new URLSearchParams(window.location.search);
  if (params.has('acompanhar')) {
    return {
      active: true,
      code: (params.get('acompanhar') || '').trim(),
    };
  }
  return { active: false, code: '' };
}

function getInitialStorefrontIdFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('loja') || params.get('vitrine') || '').trim();
}

function getInitialEcommerceCatalogFlagFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.has('catalogo') || params.has('ofertas');
}

function getInitialInviteTokenFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('convite') || '').trim();
}

const SESSION_STORAGE_KEY = 'rota_justa_session';
const LEGACY_SESSION_STORAGE_KEY = 'rotajusta_auth_session_v1';

function clearCheckoutSessionCache(merchantId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem('rotajusta_catalog_checkout_v1');
    if (merchantId) {
      window.sessionStorage.removeItem(
        `rotajusta_storefront_checkout_v1:${merchantId}`
      );
    } else {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const key = window.sessionStorage.key(i);
        if (key && key.startsWith('rotajusta_storefront_checkout_v1:')) {
          window.sessionStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignora erro de sessionStorage
  }
}

interface StoredSessionPayload extends Profile {
  status?: ApprovalStatus;
}

function readPersistedSession(): Profile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(SESSION_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSessionPayload | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.id !== 'string' ||
      !parsed.id.trim() ||
      typeof parsed.role !== 'string'
    ) {
      return null;
    }
    const normalizedApproval =
      parsed.approvalStatus || parsed.status || 'Aprovado';
    if (normalizedApproval === 'Bloqueado') {
      return null;
    }
    const hydrated: Profile = {
      ...parsed,
      approvalStatus: normalizedApproval,
    };
    if (!window.localStorage.getItem(SESSION_STORAGE_KEY)) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(hydrated));
    }
    return hydrated;
  } catch {
    return null;
  }
}

function writePersistedSession(profile: Profile): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredSessionPayload = {
      ...profile,
      id: profile.id,
      name: profile.name,
      phone: profile.phone,
      role: profile.role,
      status: profile.approvalStatus,
    };
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignora falhas de quota/storage privado
  }
}

function clearPersistedSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Ignora falhas de storage privado
  }
}

export default function App() {
  const initialTrackingCode = useMemo(() => getInitialTrackingCodeFromUrl(), []);
  const initialThirdPartyTracking = useMemo(
    () => getInitialThirdPartyTrackingRouteFromUrl(),
    []
  );
  const initialStorefrontId = useMemo(() => getInitialStorefrontIdFromUrl(), []);
  const initialEcommerceFlag = useMemo(
    () => getInitialEcommerceCatalogFlagFromUrl(),
    []
  );
  const initialInviteToken = useMemo(() => getInitialInviteTokenFromUrl(), []);
  const initialRestoredUser = useMemo(() => readPersistedSession(), []);
  const [isThirdPartyTrackingRoute, setIsThirdPartyTrackingRoute] =
    useState<boolean>(initialThirdPartyTracking.active);
  const [thirdPartyTrackingCode, setThirdPartyTrackingCode] = useState<string>(
    initialThirdPartyTracking.code
  );
  const [vipInviteToken, setVipInviteToken] = useState<string>(initialInviteToken);
  const [currentUser, setCurrentUser] = useState<Profile | null>(
    () => initialRestoredUser
  );
  const [unauthView, setUnauthView] = useState<
    'landing' | 'auth' | 'tracking' | 'storefront' | 'ecommerce'
  >(() =>
    initialStorefrontId
      ? 'storefront'
      : initialTrackingCode
      ? 'tracking'
      : initialEcommerceFlag
      ? 'ecommerce'
      : 'landing'
  );
  const [trackingCodeQuery, setTrackingCodeQuery] =
    useState<string>(initialTrackingCode);
  const [storefrontMerchantId, setStorefrontMerchantId] =
    useState<string>(initialStorefrontId);
  const [storefrontInitialProductId, setStorefrontInitialProductId] =
    useState<string | null>(null);
  const [ecommerceInitialSelection, setEcommerceInitialSelection] =
    useState<EcommerceCatalogSelection | null>(null);
  const [previewStorefrontMerchantId, setPreviewStorefrontMerchantId] =
    useState<string | null>(() =>
      initialRestoredUser && initialStorefrontId ? initialStorefrontId : null
    );
  const [previewEcommerceCatalog, setPreviewEcommerceCatalog] =
    useState<boolean>(() =>
      Boolean(initialRestoredUser && initialEcommerceFlag && !initialStorefrontId)
    );
  const [previewTrackingCode, setPreviewTrackingCode] = useState<string | null>(
    () =>
      initialRestoredUser &&
      initialTrackingCode &&
      !initialStorefrontId &&
      !initialEcommerceFlag
        ? initialTrackingCode
        : null
  );
  const [authInitialTab, setAuthInitialTab] = useState<AuthTab>('entrar');
  const [authInitialRegChoice, setAuthInitialRegChoice] =
    useState<RegProfileChoice>('pf_solicitante');
  const [landingOnlineCouriersCount, setLandingOnlineCouriersCount] =
    useState<number>(0);
  const [isLoadingOnlineCount, setIsLoadingOnlineCount] =
    useState<boolean>(true);
  const [adminView, setAdminView] = useState<AdminSupervisionView>('admin');
  const [merchantWorkspaceTab, setMerchantWorkspaceTab] =
    useState<MerchantWorkspaceTab>('entregas');

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [approvedCouriers, setApprovedCouriers] = useState<Profile[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [waitingOrders, setWaitingOrders] = useState<Order[]>([]);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [customerRatings, setCustomerRatings] = useState<
    CustomerDeliveryRating[]
  >([]);
  const [platformPixKey, setPlatformPixKey] = useState<string | null>(null);
  const [activeCourierId, setActiveCourierId] = useState<string>('');
  const [activeMerchantId, setActiveMerchantId] = useState<string>('');

  const [isDatabaseEmpty, setIsDatabaseEmpty] = useState<boolean>(false);
  const [isCheckingEmpty, setIsCheckingEmpty] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSeeding, setIsSeeding] = useState<boolean>(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [newOfferBanner, setNewOfferBanner] = useState<Order | null>(null);
  const [merchantQuickNoticeAlert, setMerchantQuickNoticeAlert] = useState<{
    order: Order;
    notice: CourierQuickNotice;
  } | null>(null);

  const [isAcceptingOfferBanner, setIsAcceptingOfferBanner] =
    useState<boolean>(false);

  const merchantFormRef = useRef<HTMLFormElement | null>(null);
  const currentUserRef = useRef<Profile | null>(null);
  const profilesRef = useRef<Profile[]>([]);
  const approvedCouriersRef = useRef<Profile[]>([]);
  const ordersRef = useRef<Order[]>([]);
  const activeCourierIdRef = useRef<string>('');
  const adminViewRef = useRef<AdminSupervisionView>('admin');
  const previousOfferIdsRef = useRef<Set<string>>(new Set());
  const offerWatcherInitializedKeyRef = useRef<string>('');
  const didBootstrapRestoredSessionRef = useRef<boolean>(false);
  const recentCheckoutOrdersRef = useRef<
    Map<string, { order: Order; savedAt: number }>
  >(new Map());
  const workspaceLoadSeqRef = useRef<number>(0);

  useEffect(() => {
    currentUserRef.current = currentUser;
    if (currentUser) {
      writePersistedSession(currentUser);
    }
  }, [currentUser]);

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  useEffect(() => {
    approvedCouriersRef.current = approvedCouriers;
  }, [approvedCouriers]);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  useEffect(() => {
    activeCourierIdRef.current = activeCourierId;
  }, [activeCourierId]);

  useEffect(() => {
    adminViewRef.current = adminView;
  }, [adminView]);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!newOfferBanner) return;
    const timer = window.setTimeout(() => setNewOfferBanner(null), 45000);
    return () => window.clearTimeout(timer);
  }, [newOfferBanner]);

  useEffect(() => {
    if (!merchantQuickNoticeAlert) return;
    const timer = window.setTimeout(
      () => setMerchantQuickNoticeAlert(null),
      25000
    );
    return () => window.clearTimeout(timer);
  }, [merchantQuickNoticeAlert]);

  useEffect(() => {
    const isMerchantView =
      currentUser?.role === 'lojista' ||
      (currentUser?.role === 'admin' && adminView === 'lojista');
    const isCourierView =
      currentUser?.role === 'entregador' ||
      currentUser?.role === 'motorista' ||
      (currentUser?.role === 'admin' && adminView === 'entregador');

    if (isMerchantView || isCourierView) {
      const unlock = () => {
        void unlockAudioEngine();
      };
      window.addEventListener('pointerdown', unlock, { once: true });
      return () => {
        window.removeEventListener('pointerdown', unlock);
      };
    }
  }, [currentUser?.id, currentUser?.role, adminView]);

  const activeSupervisedOrLoggedCourier = useMemo(() => {
    if (!currentUser) return undefined;
    if (
      (currentUser.role === 'entregador' || currentUser.role === 'motorista') &&
      currentUser.approvalStatus === 'Aprovado'
    ) {
      return currentUser;
    }
    if (currentUser.role === 'admin' && adminView === 'entregador') {
      return (
        approvedCouriers.find((c) => c.id === activeCourierId) ??
        approvedCouriers[0]
      );
    }
    return undefined;
  }, [currentUser, adminView, approvedCouriers, activeCourierId]);

  const hasActiveCourierDelivery = useMemo(() => {
    if (!activeSupervisedOrLoggedCourier) return false;
    return orders.some((o) => {
      if (o.assignedCourierId !== activeSupervisedOrLoggedCourier.id) {
        return false;
      }
      if (!isOrderAssignedActive(o.status)) return false;
      const allStopsDone =
        o.stops.length > 0 && o.stops.every((s) => s.delivered);
      if (allStopsDone && o.status === 'Entregue') return false;
      return true;
    });
  }, [orders, activeSupervisedOrLoggedCourier]);

  const courierSafeOrders = useMemo(
    () => orders.map(stripConfirmationCodeForCourier),
    [orders]
  );

  const courierSafeWaitingOrders = useMemo(
    () =>
      waitingOrders
        .filter(isOrderReadyForCourierOffer)
        .map(stripConfirmationCodeForCourier),
    [waitingOrders]
  );

  const compatibleWaitingOrdersForActiveCourier = useMemo(() => {
    if (!activeSupervisedOrLoggedCourier) return [];
    return courierSafeWaitingOrders.filter(
      (order) =>
        isOrderReadyForCourierOffer(order) &&
        isOrderCompatibleWithVehicle(
          order.type,
          activeSupervisedOrLoggedCourier.vehicleType,
          order.distanceKm,
          activeSupervisedOrLoggedCourier.bikeMaxRadiusKm,
          order.requestedVehicle
        )
    );
  }, [courierSafeWaitingOrders, activeSupervisedOrLoggedCourier]);

  useEffect(() => {
    if (!activeSupervisedOrLoggedCourier?.isOnline) {
      offerWatcherInitializedKeyRef.current = '';
      previousOfferIdsRef.current = new Set();
      return;
    }
    if (isLoading) return;

    const watcherKey = `${activeSupervisedOrLoggedCourier.id}:${activeSupervisedOrLoggedCourier.vehicleType || ''}`;
    const currentIds = new Set(
      compatibleWaitingOrdersForActiveCourier.map((o) => o.id)
    );

    if (offerWatcherInitializedKeyRef.current !== watcherKey) {
      offerWatcherInitializedKeyRef.current = watcherKey;
      previousOfferIdsRef.current = currentIds;
      return;
    }

    const newlyAddedOffers = compatibleWaitingOrdersForActiveCourier.filter(
      (o) => !previousOfferIdsRef.current.has(o.id)
    );
    previousOfferIdsRef.current = currentIds;

    if (!hasActiveCourierDelivery && newlyAddedOffers.length > 0) {
      const newestOffer = newlyAddedOffers[0];
      setNewOfferBanner(newestOffer);
      triggerOfferVibration();
      void playRotaJustaAlert();
      showBrowserDeliveryNotification(newestOffer);
    }
  }, [
    activeSupervisedOrLoggedCourier?.id,
    activeSupervisedOrLoggedCourier?.isOnline,
    activeSupervisedOrLoggedCourier?.vehicleType,
    compatibleWaitingOrdersForActiveCourier,
    hasActiveCourierDelivery,
    isLoading,
  ]);

  useEffect(() => {
    if (
      !activeSupervisedOrLoggedCourier?.isOnline ||
      hasActiveCourierDelivery ||
      (newOfferBanner &&
        !compatibleWaitingOrdersForActiveCourier.some(
          (o) => o.id === newOfferBanner.id
        ))
    ) {
      setNewOfferBanner(null);
    }
  }, [
    activeSupervisedOrLoggedCourier?.id,
    activeSupervisedOrLoggedCourier?.isOnline,
    hasActiveCourierDelivery,
    newOfferBanner,
    compatibleWaitingOrdersForActiveCourier,
  ]);

  // Wake Lock API & AudioContext warmup whenever courier is Online
  useEffect(() => {
    const isCourierOnline = Boolean(activeSupervisedOrLoggedCourier?.isOnline);
    if (!isCourierOnline) {
      void releaseScreenWakeLock();
      stopContinuousOfferAlarm();
      return;
    }

    void requestScreenWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestScreenWakeLock();
      }
    };
    const handleUnlockOnGesture = () => {
      void unlockAudioEngine();
      void requestScreenWakeLock();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerdown', handleUnlockOnGesture, { once: true });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleUnlockOnGesture);
    };
  }, [activeSupervisedOrLoggedCourier?.id, activeSupervisedOrLoggedCourier?.isOnline]);

  // Continuous audio alarm (gain = 1.0) + strong vibration loop until accepted or dismissed
  useEffect(() => {
    if (
      newOfferBanner &&
      activeSupervisedOrLoggedCourier?.isOnline &&
      !hasActiveCourierDelivery
    ) {
      startContinuousOfferAlarm();
      return () => {
        stopContinuousOfferAlarm();
      };
    }

    stopContinuousOfferAlarm();
    return undefined;
  }, [
    newOfferBanner?.id,
    activeSupervisedOrLoggedCourier?.isOnline,
    hasActiveCourierDelivery,
  ]);

  useEffect(() => {
    if (
      currentUser?.role === 'lojista' &&
      !canAccessMerchantStorefront(currentUser) &&
      merchantWorkspaceTab !== 'entregas'
    ) {
      setMerchantWorkspaceTab('entregas');
    }
  }, [currentUser, merchantWorkspaceTab]);

  const checkEmptyState = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setDbError(
        'Credenciais do Supabase não configuradas (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).'
      );
      setIsCheckingEmpty(false);
      return;
    }

    setIsCheckingEmpty(true);
    setDbError(null);
    try {
      const empty = await checkIfDatabaseIsEmpty();
      setIsDatabaseEmpty(empty);
    } catch (err) {
      setDbError(
        err instanceof Error
          ? err.message
          : 'Erro ao conectar com o Supabase.'
      );
    } finally {
      setIsCheckingEmpty(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) {
      void checkEmptyState();
    }
  }, [currentUser, checkEmptyState]);

  const loadLandingOnlineCouriersCount = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setIsLoadingOnlineCount(false);
      return;
    }
    try {
      const count = await fetchOnlineCouriersCountInSupabase();
      setLandingOnlineCouriersCount(count);
    } catch {
      // Silencioso na landing pública
    } finally {
      setIsLoadingOnlineCount(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser || !isSupabaseConfigured) return;

    setIsLoadingOnlineCount(true);
    void loadLandingOnlineCouriersCount();

    const channel = supabase
      .channel('rotajusta-landing-online-count')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          void loadLandingOnlineCouriersCount();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUser, loadLandingOnlineCouriersCount]);

  // Supabase Realtime: monitora novas entregas ('disponivel'/'aguardando'), atualizações de pedidos (INSERT + UPDATE) e status is_online
  useEffect(() => {
    if (!currentUser?.id || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`rotajusta-realtime-${currentUser.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'deliveries' },
        (payload) => {
          const row = payload.new as {
            id?: string;
            status?: string;
            driver_id?: string | null;
          } | null;
          if (!row?.id) return;
          const deliveryId = row.id;
          const rowStatus = (row.status || '').toLowerCase().trim();
          const isAvailableRow =
            (!rowStatus ||
              rowStatus === 'disponivel' ||
              rowStatus === 'disponível' ||
              rowStatus === 'aguardando' ||
              rowStatus === 'pendente') &&
            !row.driver_id;

          // Aguarda brevemente as paradas (delivery_stops) serem gravadas logo após deliveries
          window.setTimeout(async () => {
            try {
              const knownProfiles =
                profilesRef.current.length > 0
                  ? profilesRef.current
                  : approvedCouriersRef.current;
              let freshOrder = await fetchDeliveryByIdWithStops(
                deliveryId,
                knownProfiles
              );
              if (freshOrder && freshOrder.stops.length === 0) {
                await new Promise((resolve) => window.setTimeout(resolve, 420));
                const retried = await fetchDeliveryByIdWithStops(
                  deliveryId,
                  knownProfiles
                );
                if (retried) {
                  freshOrder = retried;
                }
              }
              if (!freshOrder) return;

              const activeUser = currentUserRef.current;
              if (
                activeUser?.role === 'lojista' &&
                !matchesBuyerOrMerchantScope(freshOrder, activeUser)
              ) {
                return;
              }

              const isCourierUser =
                activeUser?.role === 'entregador' ||
                activeUser?.role === 'motorista';
              const scopedFreshOrder = isCourierUser
                ? stripConfirmationCodeForCourier(freshOrder)
                : freshOrder;

              if (
                !isCourierUser ||
                scopedFreshOrder.assignedCourierId === activeUser.id
              ) {
                setOrders((prev) =>
                  prev.some((o) => o.id === scopedFreshOrder.id)
                    ? prev.map((o) =>
                        o.id === scopedFreshOrder.id ? scopedFreshOrder : o
                      )
                    : [scopedFreshOrder, ...prev]
                );
              }

              if (isAvailableRow && isOrderReadyForCourierOffer(freshOrder)) {
                setWaitingOrders((prev) =>
                  prev.some((o) => o.id === scopedFreshOrder.id)
                    ? prev.map((o) =>
                        o.id === scopedFreshOrder.id ? scopedFreshOrder : o
                      )
                    : [scopedFreshOrder, ...prev]
                );
              }
            } catch {
              // Ignora erros transitórios de fetch em segundo plano
            }
          }, 420);
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'deliveries' },
        (payload) => {
          const row = payload.new as {
            id?: string;
            status?: string;
            driver_id?: string | null;
          } | null;
          if (!row?.id) return;
          const deliveryId = row.id;
          const rowStatus = (row.status || '').toLowerCase().trim();
          const isAvailableRow =
            (!rowStatus ||
              rowStatus === 'disponivel' ||
              rowStatus === 'disponível' ||
              rowStatus === 'aguardando' ||
              rowStatus === 'pendente') &&
            !row.driver_id;

          window.setTimeout(async () => {
            try {
              const knownProfiles =
                profilesRef.current.length > 0
                  ? profilesRef.current
                  : approvedCouriersRef.current;
              const rawUpdated = await fetchDeliveryByIdWithStops(
                deliveryId,
                knownProfiles
              );
              if (!rawUpdated) return;

              const previousOrder = ordersRef.current.find(
                (o) => o.id === rawUpdated.id
              );
              let updatedOrder: Order = previousOrder
                ? {
                    ...rawUpdated,
                    merchantId:
                      rawUpdated.merchantId || previousOrder.merchantId,
                    merchantName:
                      rawUpdated.merchantName &&
                      rawUpdated.merchantName !== 'Lojista Porto Alegre'
                        ? rawUpdated.merchantName
                        : previousOrder.merchantName,
                    merchantPhone:
                      rawUpdated.merchantPhone || previousOrder.merchantPhone,
                    buyerId: rawUpdated.buyerId || previousOrder.buyerId,
                    buyerCpf: rawUpdated.buyerCpf || previousOrder.buyerCpf,
                    buyerPhone:
                      rawUpdated.buyerPhone || previousOrder.buyerPhone,
                    buyerEmail:
                      rawUpdated.buyerEmail || previousOrder.buyerEmail,
                    confirmationCode:
                      rawUpdated.confirmationCode ||
                      previousOrder.confirmationCode,
                    storefrontOrder:
                      rawUpdated.storefrontOrder ||
                      previousOrder.storefrontOrder,
                    storePayout:
                      rawUpdated.storePayout || previousOrder.storePayout,
                    readyForPickupAt:
                      rawUpdated.readyForPickupAt ||
                      previousOrder.readyForPickupAt,
                  }
                : rawUpdated;

              const activeUser = currentUserRef.current;
              if (
                activeUser?.role === 'lojista' &&
                !previousOrder &&
                !matchesBuyerOrMerchantScope(updatedOrder, activeUser)
              ) {
                return;
              }

              if (
                isOrderAssignedActive(updatedOrder.status) &&
                !updatedOrder.merchantPhone &&
                updatedOrder.merchantId
              ) {
                const phoneMap = await fetchProfilesPhonesByIds([
                  updatedOrder.merchantId,
                ]);
                const fetchedPhone = phoneMap.get(updatedOrder.merchantId);
                if (fetchedPhone) {
                  updatedOrder = {
                    ...updatedOrder,
                    merchantPhone: fetchedPhone,
                  };
                }
              }

              const prevNotice = previousOrder?.courierQuickNotice;
              const nextNotice = updatedOrder.courierQuickNotice;
              const isNewQuickNotice = Boolean(
                nextNotice &&
                  (!prevNotice ||
                    prevNotice.updatedAt !== nextNotice.updatedAt ||
                    prevNotice.type !== nextNotice.type)
              );

              const isCourierUser =
                activeUser?.role === 'entregador' ||
                activeUser?.role === 'motorista';
              const orderForState = isCourierUser
                ? stripConfirmationCodeForCourier(updatedOrder)
                : updatedOrder;

              if (
                !isCourierUser ||
                orderForState.assignedCourierId === activeUser.id
              ) {
                setOrders((prev) =>
                  prev.some((o) => o.id === orderForState.id)
                    ? prev.map((o) =>
                        o.id === orderForState.id ? orderForState : o
                      )
                    : [orderForState, ...prev]
                );
              } else {
                setOrders((prev) =>
                  prev.filter((o) => o.id !== orderForState.id)
                );
              }

              if (isAvailableRow && isOrderReadyForCourierOffer(updatedOrder)) {
                setWaitingOrders((prev) =>
                  prev.some((o) => o.id === orderForState.id)
                    ? prev.map((o) =>
                        o.id === orderForState.id ? orderForState : o
                      )
                    : [orderForState, ...prev]
                );
              } else {
                setWaitingOrders((prev) =>
                  prev.filter((o) => o.id !== orderForState.id)
                );
                setNewOfferBanner((prev) =>
                  prev?.id === orderForState.id ? null : prev
                );
              }

              if (isNewQuickNotice && nextNotice) {
                const isViewingMerchantWorkspace = Boolean(
                  activeUser &&
                    ((activeUser.role === 'lojista' &&
                      matchesBuyerOrMerchantScope(updatedOrder, activeUser)) ||
                      (activeUser.role === 'admin' &&
                        adminViewRef.current === 'lojista'))
                );
                if (isViewingMerchantWorkspace) {
                  setMerchantQuickNoticeAlert({
                    order: updatedOrder,
                    notice: nextNotice,
                  });
                  void playDiscreteQuickNoticeChime();
                }
              }
            } catch {
              // Silencioso em background
            }
          }, 250);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          const eventType = payload.eventType;
          const row = (payload.new || payload.old) as {
            id?: string;
            role?: string | null;
            is_online?: boolean | null;
            status?: string;
            vehicle_type?: string | null;
            max_radius_km?: number | null;
          } | null;
          if (!row?.id) return;

          if (eventType === 'INSERT' || eventType === 'DELETE') {
            const activeUser = currentUserRef.current;
            if (activeUser?.role === 'lojista') {
              void fetchPublicProfilesDirectory()
                .then((dir) => {
                  setProfiles(dir);
                  setApprovedCouriers(
                    dir.filter(
                      (p) =>
                        (p.role === 'entregador' || p.role === 'motorista') &&
                        p.approvalStatus === 'Aprovado'
                    )
                  );
                })
                .catch(() => {});
            } else if (activeUser?.role === 'admin') {
              void fetchAllProfiles()
                .then((all) => {
                  setProfiles(all);
                  setApprovedCouriers(
                    all.filter(
                      (p) =>
                        (p.role === 'entregador' || p.role === 'motorista') &&
                        p.approvalStatus === 'Aprovado'
                    )
                  );
                })
                .catch(() => {});
            }
            return;
          }

          const nextOnline = Boolean(row.is_online);
          const nextApproval = row.status
            ? mapDbStatusToApproval(row.status)
            : undefined;
          const nextVehicleType =
            row.vehicle_type !== undefined
              ? normalizeCourierVehicleCategory(row.vehicle_type, row.role)
              : undefined;

          const existsInProfiles = profilesRef.current.some(
            (p) => p.id === row.id
          );
          if (!existsInProfiles && currentUserRef.current?.role === 'lojista') {
            void fetchPublicProfilesDirectory()
              .then((dir) => {
                setProfiles(dir);
                setApprovedCouriers(
                  dir.filter(
                    (p) =>
                      (p.role === 'entregador' || p.role === 'motorista') &&
                      p.approvalStatus === 'Aprovado'
                  )
                );
              })
              .catch(() => {});
          }

          setProfiles((prev) =>
            prev.map((p) =>
              p.id === row.id
                ? {
                    ...p,
                    isOnline: nextOnline,
                    ...(nextApproval ? { approvalStatus: nextApproval } : {}),
                    ...(nextVehicleType ? { vehicleType: nextVehicleType } : {}),
                    ...(row.max_radius_km !== undefined
                      ? { bikeMaxRadiusKm: row.max_radius_km }
                      : {}),
                  }
                : p
            )
          );

          setApprovedCouriers((prev) =>
            prev.map((c) =>
              c.id === row.id
                ? {
                    ...c,
                    isOnline: nextOnline,
                    ...(nextApproval ? { approvalStatus: nextApproval } : {}),
                    ...(nextVehicleType ? { vehicleType: nextVehicleType } : {}),
                    ...(row.max_radius_km !== undefined
                      ? { bikeMaxRadiusKm: row.max_radius_km }
                      : {}),
                  }
                : c
            )
          );

          if (currentUserRef.current?.id === row.id) {
            setCurrentUser((prev) =>
              prev
                ? {
                    ...prev,
                    isOnline: nextOnline,
                    ...(nextApproval ? { approvalStatus: nextApproval } : {}),
                    ...(nextVehicleType ? { vehicleType: nextVehicleType } : {}),
                  }
                : prev
            );
          }

          if (
            !nextOnline &&
            (currentUserRef.current?.id === row.id ||
              (adminViewRef.current === 'entregador' &&
                activeCourierIdRef.current === row.id))
          ) {
            setNewOfferBanner(null);
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUser?.id]);

  const loadRoleWorkspaceData = useCallback(
    async (user: Profile, silent = false) => {
      if (!isSupabaseConfigured) {
        setDbError(
          'Credenciais do Supabase não configuradas (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).'
        );
        return;
      }

      const reqSeq = ++workspaceLoadSeqRef.current;
      if (!silent) {
        setIsLoading(true);
      }
      setDbError(null);

      try {
        if (user.role === 'admin') {
          const [allProfiles, couriers, allRatings, allCustomerRatings] =
            await Promise.all([
              fetchAllProfiles(),
              fetchApprovedCouriers(),
              fetchAllRatingsInSupabase().catch(() => [] as Rating[]),
              fetchCustomerDeliveryRatingsInSupabase().catch(
                () => [] as CustomerDeliveryRating[]
              ),
            ]);

          const [allDeliveries, waitingDeliveries] = await Promise.all([
            fetchAllDeliveries(allProfiles),
            fetchWaitingDeliveries(allProfiles),
          ]);

          if (workspaceLoadSeqRef.current !== reqSeq) return;

          setProfiles(allProfiles);
          setApprovedCouriers(couriers);
          setOrders(allDeliveries);
          setWaitingOrders(
            waitingDeliveries.filter(isOrderReadyForCourierOffer)
          );
          setRatings(allRatings);
          setCustomerRatings(allCustomerRatings);
          const adminProf = allProfiles.find((p) => p.id === 'admin' || p.role === 'admin');
          setPlatformPixKey(adminProf?.pixKey || user.pixKey || null);
          setIsDatabaseEmpty(
            allProfiles.length === 0 && allDeliveries.length === 0
          );

          setActiveCourierId((prev) =>
            couriers.some((c) => c.id === prev) ? prev : couriers[0]?.id || ''
          );
          const approvedMerchants = allProfiles.filter((p) =>
            canAccessMerchantStorefront(p)
          );
          setActiveMerchantId((prev) =>
            approvedMerchants.some((m) => m.id === prev)
              ? prev
              : approvedMerchants[0]?.id || ''
          );
        } else if (user.role === 'lojista') {
          const userCpf = onlyDigits(
            user.documentNumber || user.document || ''
          );
          const [directory, officialPix, allRatings, merchantOrders] =
            await Promise.all([
              fetchPublicProfilesDirectory(),
              fetchPlatformPixKey(),
              fetchAllRatingsInSupabase().catch(() => [] as Rating[]),
              fetchDeliveriesForMerchant(
                user.id,
                undefined,
                userCpf || undefined,
                normalizeEmail(user.email || '') || undefined,
                user.phone || undefined
              ),
            ]);

          if (workspaceLoadSeqRef.current !== reqSeq) return;

          const couriers = directory.filter(
            (p) =>
              (p.role === 'entregador' || p.role === 'motorista') &&
              p.approvalStatus === 'Aprovado'
          );
          const profileMap = new Map(directory.map((p) => [p.id, p] as const));
          const nowTs = Date.now();
          for (const [key, entry] of recentCheckoutOrdersRef.current.entries()) {
            if (nowTs - entry.savedAt > 120000) {
              recentCheckoutOrdersRef.current.delete(key);
            }
          }

          const existingOrdersById = new Map(
            ordersRef.current.map((o) => [o.id, o] as const)
          );
          const enrichedById = new Map<string, Order>();
          for (const ord of merchantOrders) {
            const driver = ord.assignedCourierId
              ? profileMap.get(ord.assignedCourierId)
              : undefined;
            const prevEntry = existingOrdersById.get(ord.id);
            const recentEntry =
              recentCheckoutOrdersRef.current.get(ord.id)?.order || prevEntry;
            const withDriver = driver
              ? {
                  ...ord,
                  assignedCourierAvatarUrl:
                    ord.assignedCourierAvatarUrl || driver.avatarUrl,
                  assignedCourierVehicleType:
                    ord.assignedCourierVehicleType || driver.vehicleType,
                  assignedCourierVehicleModel:
                    ord.assignedCourierVehicleModel || driver.vehicleModel,
                  assignedCourierVehicleColor:
                    ord.assignedCourierVehicleColor || driver.vehicleColor,
                  assignedCourierPlate:
                    ord.assignedCourierPlate || driver.plate,
                  assignedCourierPixKey:
                    ord.assignedCourierPixKey || driver.pixKey,
                  assignedCourierPropulsion:
                    ord.assignedCourierPropulsion || driver.propulsion,
                  assignedCourierRatingAvg:
                    ord.assignedCourierRatingAvg ?? driver.ratingAvg,
                  assignedCourierRatingCount:
                    ord.assignedCourierRatingCount ?? driver.ratingCount,
                }
              : ord;

            enrichedById.set(
              ord.id,
              recentEntry
                ? {
                    ...withDriver,
                    buyerId: withDriver.buyerId || recentEntry.buyerId,
                    buyerCpf: withDriver.buyerCpf || recentEntry.buyerCpf,
                    buyerPhone: withDriver.buyerPhone || recentEntry.buyerPhone,
                    buyerEmail: withDriver.buyerEmail || recentEntry.buyerEmail,
                    confirmationCode:
                      withDriver.confirmationCode ||
                      recentEntry.confirmationCode,
                    storefrontOrder:
                      withDriver.storefrontOrder || recentEntry.storefrontOrder,
                    storePayout:
                      withDriver.storePayout || recentEntry.storePayout,
                    readyForPickupAt:
                      withDriver.readyForPickupAt ||
                      recentEntry.readyForPickupAt,
                    paymentStatus:
                      withDriver.paymentStatus === 'pendente_pagamento' &&
                      recentEntry.paymentStatus &&
                      recentEntry.paymentStatus !== 'pendente_pagamento'
                        ? recentEntry.paymentStatus
                        : withDriver.paymentStatus,
                    financialStatus:
                      (!withDriver.financialStatus ||
                        withDriver.financialStatus === 'aguardando_pagamento') &&
                      recentEntry.financialStatus &&
                      recentEntry.financialStatus !== 'aguardando_pagamento'
                        ? recentEntry.financialStatus
                        : withDriver.financialStatus,
                  }
                : withDriver
            );
          }

          for (const { order: recentOrder } of recentCheckoutOrdersRef.current.values()) {
            if (
              !enrichedById.has(recentOrder.id) &&
              matchesBuyerOrMerchantScope(recentOrder, user)
            ) {
              enrichedById.set(recentOrder.id, recentOrder);
            }
          }

          // Preserva compras/pedidos concluídos já carregados na sessão caso uma consulta parcial omita registros antigos
          for (const prevOrder of existingOrdersById.values()) {
            if (
              !enrichedById.has(prevOrder.id) &&
              isOrderFinished(prevOrder.status) &&
              matchesBuyerOrMerchantScope(prevOrder, user)
            ) {
              enrichedById.set(prevOrder.id, prevOrder);
            }
          }

          const enriched = Array.from(enrichedById.values()).sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );

          setProfiles(directory);
          setApprovedCouriers(couriers);
          setOrders(enriched);
          setRatings(allRatings);
          setPlatformPixKey(officialPix);
          setActiveMerchantId(user.id);
        } else if (user.approvalStatus !== 'Aprovado') {
          // Entregador aguardando análise/aprovação não carrega entregas disponíveis
          setProfiles([user]);
          setApprovedCouriers([]);
          setOrders([]);
          setWaitingOrders([]);
          setRatings([]);
          setCustomerRatings([]);
          setActiveCourierId('');
        } else {
          // Entregador / Motorista aprovado
          const [directory, allRatings, allCustomerRatings] = await Promise.all([
            fetchPublicProfilesDirectory(),
            fetchAllRatingsInSupabase().catch(() => [] as Rating[]),
            fetchCustomerDeliveryRatingsInSupabase().catch(
              () => [] as CustomerDeliveryRating[]
            ),
          ]);
          const mergedDirectory = [
            user,
            ...directory.filter((p) => p.id !== user.id),
          ];
          const [allDeliveries, waitingDeliveries] = await Promise.all([
            fetchDeliveriesForCourier(user.id, mergedDirectory),
            fetchWaitingDeliveries(mergedDirectory),
          ]);
          const activeMerchantIds = allDeliveries
            .filter((o) => isOrderAssignedActive(o.status) && o.merchantId)
            .map((o) => o.merchantId);
          const phoneMap = await fetchProfilesPhonesByIds(activeMerchantIds);
          const enrichedDeliveries =
            phoneMap.size > 0
              ? allDeliveries.map((o) =>
                  o.merchantId && phoneMap.has(o.merchantId)
                    ? { ...o, merchantPhone: phoneMap.get(o.merchantId) }
                    : o
                )
              : allDeliveries;

          setProfiles(mergedDirectory);
          setApprovedCouriers([user]);
          setOrders(enrichedDeliveries.map(stripConfirmationCodeForCourier));
          setWaitingOrders(
            waitingDeliveries
              .filter(isOrderReadyForCourierOffer)
              .map(stripConfirmationCodeForCourier)
          );
          setRatings(allRatings);
          setCustomerRatings(allCustomerRatings);
          setActiveCourierId(user.id);
        }
      } catch (err) {
        if (!silent) {
          setDbError(
            err instanceof Error
              ? err.message
              : 'Erro ao carregar dados do Supabase.'
          );
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  // Restaura sessão salva no localStorage ao carregar/atualizar (F5) e revalida no Supabase em segundo plano
  useEffect(() => {
    if (didBootstrapRestoredSessionRef.current) return;
    didBootstrapRestoredSessionRef.current = true;
    if (!initialRestoredUser) return;

    let cancelled = false;
    void loadRoleWorkspaceData(initialRestoredUser, false);

    if (isSupabaseConfigured) {
      void revalidateSessionProfileInSupabase({
        id: initialRestoredUser.id,
        phone: initialRestoredUser.phone,
      })
        .then((res) => {
          if (cancelled) return;
          // Só encerra a sessão se o usuário não existir mais no banco ou estiver explicitamente bloqueado
          if (
            res.status === 'not_found' ||
            res.profile.approvalStatus === 'Bloqueado'
          ) {
            if (currentUserRef.current?.id === initialRestoredUser.id) {
              clearPersistedSession();
              setCurrentUser(null);
              setUnauthView('landing');
              showToast(
                res.status === 'not_found'
                  ? 'Sessão encerrada: usuário não encontrado no cadastro.'
                  : 'Sessão encerrada: seu acesso está bloqueado.'
              );
            }
            return;
          }

          if (currentUserRef.current?.id === initialRestoredUser.id) {
            setCurrentUser(res.profile);
            writePersistedSession(res.profile);
            void loadRoleWorkspaceData(res.profile, true);
          }
        })
        .catch(() => {
          // Em caso de falha transitória de rede, mantém a sessão local ativa
        });
    }

    return () => {
      cancelled = true;
    };
  }, [initialRestoredUser, loadRoleWorkspaceData, showToast]);

  // Atualização automática silenciosa a cada 5 segundos sem recarregar a página
  useEffect(() => {
    if (!currentUser || !isSupabaseConfigured) return;

    const silentSync = () => {
      void loadRoleWorkspaceData(currentUser, true);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        silentSync();
      }
    };

    const intervalId = window.setInterval(silentSync, 5000);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [currentUser, loadRoleWorkspaceData]);

  const handleOpenAuthenticatedTracking = useCallback((orderCode: string) => {
    const cleanCode = orderCode.trim();
    if (!cleanCode) return;
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('rastreio', cleanCode.replace(/^#/, ''));
      window.history.replaceState({}, '', url.toString());
    }
    setPreviewTrackingCode(cleanCode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCloseAuthenticatedTracking = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('rastreio');
      url.searchParams.delete('pedido');
      window.history.replaceState({}, '', url.toString());
    }
    setPreviewTrackingCode(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleLoginSuccess = async (profile: Profile) => {
    writePersistedSession(profile);
    setCurrentUser(profile);
    if (profile.role === 'admin') {
      setAdminView('admin');
    }
    showToast(`Bem-vindo(a), ${profile.name}!`);
    await loadRoleWorkspaceData(profile, false);
  };

  const upsertOrderFromCheckout = useCallback((targetOrder: Order) => {
    const nowTs = Date.now();
    for (const [key, entry] of recentCheckoutOrdersRef.current.entries()) {
      if (nowTs - entry.savedAt > 120000) {
        recentCheckoutOrdersRef.current.delete(key);
      }
    }
    recentCheckoutOrdersRef.current.set(targetOrder.id, {
      order: targetOrder,
      savedAt: nowTs,
    });

    const activeUser = currentUserRef.current;
    const shouldTrackInOrders =
      !activeUser ||
      activeUser.role === 'admin' ||
      matchesBuyerOrMerchantScope(targetOrder, activeUser);

    if (shouldTrackInOrders) {
      setOrders((prev) =>
        prev.some((o) => o.id === targetOrder.id)
          ? prev.map((o) => (o.id === targetOrder.id ? targetOrder : o))
          : [targetOrder, ...prev]
      );
    }

    if (isOrderReadyForCourierOffer(targetOrder)) {
      setWaitingOrders((prev) =>
        prev.some((o) => o.id === targetOrder.id)
          ? prev.map((o) => (o.id === targetOrder.id ? targetOrder : o))
          : [targetOrder, ...prev]
      );
    } else {
      setWaitingOrders((prev) =>
        prev.filter((o) => o.id !== targetOrder.id)
      );
    }
  }, []);

  const handleLogout = () => {
    stopContinuousOfferAlarm();
    void releaseScreenWakeLock();
    clearPersistedSession();
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('rastreio');
      url.searchParams.delete('pedido');
      url.searchParams.delete('acompanhar');
      url.searchParams.delete('compra');
      url.searchParams.delete('loja');
      url.searchParams.delete('vitrine');
      url.searchParams.delete('catalogo');
      url.searchParams.delete('ofertas');
      if (url.pathname.toLowerCase().startsWith('/acompanhar')) {
        url.pathname = '/';
      }
      window.history.replaceState({}, '', url.toString());
    }
    setThirdPartyTrackingCode('');
    setCurrentUser(null);
    setUnauthView('landing');
    setAdminView('admin');
    setMerchantWorkspaceTab('entregas');
    setPreviewStorefrontMerchantId(null);
    setPreviewEcommerceCatalog(false);
    setPreviewTrackingCode(null);
    setIsAccountModalOpen(false);
    setProfiles([]);
    setApprovedCouriers([]);
    setOrders([]);
    setWaitingOrders([]);
    setRatings([]);
    setPlatformPixKey(null);
    setDbError(null);
  };

  const handleOpenLogin = () => {
    setAuthInitialTab('entrar');
    setUnauthView('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenRegister = (presetChoice: RegProfileChoice) => {
    setAuthInitialTab('cadastrar');
    setAuthInitialRegChoice(presetChoice);
    setUnauthView('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenTracking = (code?: string) => {
    setTrackingCodeQuery(code || '');
    setUnauthView('tracking');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToLandingFromTracking = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('rastreio');
      url.searchParams.delete('pedido');
      window.history.replaceState({}, '', url.toString());
    }
    setTrackingCodeQuery('');
    setUnauthView('landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToLandingFromStorefront = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('loja');
      url.searchParams.delete('vitrine');
      url.searchParams.delete('compra');
      window.history.replaceState({}, '', url.toString());
    }
    setStorefrontMerchantId('');
    setStorefrontInitialProductId(null);
    setUnauthView('landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenStorefront = (merchantId: string, productId?: string) => {
    clearCheckoutSessionCache(merchantId);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('catalogo');
      url.searchParams.delete('ofertas');
      url.searchParams.delete('compra');
      url.searchParams.set('loja', merchantId);
      window.history.replaceState({}, '', url.toString());
    }
    setStorefrontMerchantId(merchantId);
    setStorefrontInitialProductId(productId || null);
    setUnauthView('storefront');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenEcommerceCatalog = useCallback(
    (initialSelection?: EcommerceCatalogSelection | null) => {
      clearCheckoutSessionCache();
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('loja');
        url.searchParams.delete('vitrine');
        url.searchParams.delete('rastreio');
        url.searchParams.delete('pedido');
        url.searchParams.delete('compra');
        url.searchParams.set('catalogo', '1');
        window.history.replaceState({}, '', url.toString());
      }
      setEcommerceInitialSelection(initialSelection || null);
      setUnauthView('ecommerce');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleClearEcommerceInitialSelection = useCallback(() => {
    setEcommerceInitialSelection(null);
  }, []);

  const handleBackToLandingFromEcommerce = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('catalogo');
      url.searchParams.delete('ofertas');
      url.searchParams.delete('compra');
      window.history.replaceState({}, '', url.toString());
    }
    setEcommerceInitialSelection(null);
    setUnauthView('landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const assertCanManageStorefrontProfile = (profileId: string) => {
    const ownerProfile =
      profiles.find((p) => p.id === profileId) ||
      (currentUser?.id === profileId ? currentUser : undefined);
    if (!canAccessMerchantStorefront(ownerProfile)) {
      const msg =
        'Acesso restrito: apenas contas Pessoa Jurídica (PJ) com CNPJ aprovado podem gerenciar vitrine ou produtos.';
      showToast(msg);
      throw new Error(msg);
    }
  };

  const handleSaveStorefront = async (params: {
    profileId: string;
    storefront: MerchantStorefrontConfig;
    storePixKey?: string;
  }): Promise<Profile> => {
    assertCanManageStorefrontProfile(params.profileId);
    const updated = await saveMerchantStorefrontInSupabase(params);
    setProfiles((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    if (currentUser?.id === updated.id) {
      setCurrentUser(updated);
    }
    showToast('Vitrine e produtos salvos no Supabase!');
    return updated;
  };

  const handleSaveFleetVehicles = async (params: {
    profileId: string;
    fleetVehicles: PjFleetVehicle[];
  }): Promise<Profile> => {
    assertCanManageStorefrontProfile(params.profileId);
    const updated = await saveMerchantFleetVehiclesInSupabase(params);
    setProfiles((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    if (currentUser?.id === updated.id) {
      setCurrentUser(updated);
    }
    showToast('Veículos e tarifas por km salvos no Supabase!');
    return updated;
  };

  const applyStoreProductsState = (
    profileId: string,
    updater: (prevProducts: StoreProduct[]) => StoreProduct[],
    updatedMeta?: MerchantStorefrontConfig,
    updatedPixKey?: string
  ) => {
    const patchProfile = (p: Profile): Profile => {
      if (p.id !== profileId) return p;
      const baseSf = updatedMeta || p.storefront || { products: [] };
      const nextProducts = updater(p.storefront?.products || []);
      return {
        ...p,
        ...(updatedPixKey !== undefined
          ? { pixKey: updatedPixKey || undefined }
          : {}),
        storefront: {
          ...baseSf,
          products: nextProducts,
        },
      };
    };
    setProfiles((prev) => prev.map(patchProfile));
    setCurrentUser((prev) => (prev ? patchProfile(prev) : prev));
  };

  const handleUpsertStoreProduct = async (params: {
    profileId: string;
    product: StoreProduct;
    storefrontMeta?: MerchantStorefrontConfig;
    storePixKey?: string;
  }): Promise<StoreProduct> => {
    assertCanManageStorefrontProfile(params.profileId);
    if (params.storefrontMeta) {
      await saveMerchantStorefrontInSupabase({
        profileId: params.profileId,
        storefront: { ...params.storefrontMeta, products: [] },
        storePixKey: params.storePixKey,
      });
    }
    const saved = await upsertStoreProductInSupabase({
      profileId: params.profileId,
      product: params.product,
    });
    applyStoreProductsState(
      params.profileId,
      (prev) =>
        prev.some((p) => p.id === saved.id)
          ? prev.map((p) => (p.id === saved.id ? saved : p))
          : [saved, ...prev],
      params.storefrontMeta,
      params.storePixKey
    );
    showToast(`Produto "${saved.name}" salvo na tabela products do Supabase!`);
    return saved;
  };

  const handleToggleStoreProductActive = async (params: {
    profileId: string;
    productId: string;
    isActive: boolean;
  }): Promise<StoreProduct> => {
    assertCanManageStorefrontProfile(params.profileId);
    const updated = await toggleStoreProductActiveInSupabase(params);
    applyStoreProductsState(params.profileId, (prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    showToast(
      updated.active
        ? `Produto "${updated.name}" ativado na vitrine!`
        : `Produto "${updated.name}" pausado na vitrine.`
    );
    return updated;
  };

  const handleDeleteStoreProduct = async (params: {
    profileId: string;
    productId: string;
  }): Promise<void> => {
    assertCanManageStorefrontProfile(params.profileId);
    await deleteStoreProductInSupabase(params);
    applyStoreProductsState(params.profileId, (prev) =>
      prev.filter((p) => p.id !== params.productId)
    );
    showToast('Produto removido da tabela products.');
  };

  const handleAccountUpdated = (updated: Profile, message: string) => {
    setCurrentUser(updated);
    if (updated.role === 'admin') {
      setPlatformPixKey(updated.pixKey || null);
    }
    setProfiles((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    setApprovedCouriers((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c))
    );
    setOrders((prev) =>
      prev.map((o) =>
        o.assignedCourierId === updated.id
          ? {
              ...o,
              assignedCourierName: updated.name,
              assignedCourierAvatarUrl: updated.avatarUrl,
              assignedCourierVehicleType: updated.vehicleType,
              assignedCourierVehicleModel: updated.vehicleModel,
              assignedCourierVehicleColor: updated.vehicleColor,
              assignedCourierPlate: updated.plate,
              assignedCourierPropulsion: updated.propulsion,
              assignedCourierPixKey: updated.pixKey,
            }
          : o
      )
    );
    showToast(message);
  };

  const handleSelectAdminView = (view: AdminSupervisionView) => {
    setAdminView(view);
    if (currentUser && !isLoading) {
      void loadRoleWorkspaceData(currentUser, true);
    }
  };

  const merchants = useMemo(
    () => profiles.filter((p) => canAccessMerchantStorefront(p)),
    [profiles]
  );

  const onlineCouriers = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role === 'entregador' || p.role === 'motorista') &&
          p.approvalStatus === 'Aprovado' &&
          Boolean(p.isOnline)
      ),
    [profiles]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      profiles.filter(
        (p) =>
          p.approvalStatus === 'Aguardando Aprovação' ||
          p.approvalStatus === 'Em Análise de Documentos'
      ).length,
    [profiles]
  );

  const pendingCouriersCount = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role === 'entregador' || p.role === 'motorista') &&
          (p.approvalStatus === 'Aguardando Aprovação' ||
            p.approvalStatus === 'Em Análise de Documentos')
      ).length,
    [profiles]
  );

  const handleRefreshWaitingOffers = useCallback(
    async (silent = false) => {
      if (!isSupabaseConfigured) return;
      try {
        const knownProfiles =
          profilesRef.current.length > 0
            ? profilesRef.current
            : approvedCouriersRef.current;
        const freshWaiting = (
          await fetchWaitingDeliveries(knownProfiles)
        ).filter(isOrderReadyForCourierOffer);
        const isCourierSession =
          currentUserRef.current?.role === 'entregador' ||
          currentUserRef.current?.role === 'motorista';
        setWaitingOrders(
          isCourierSession
            ? freshWaiting.map(stripConfirmationCodeForCourier)
            : freshWaiting
        );
        if (freshWaiting.length > 0 && currentUserRef.current?.role === 'admin') {
          setOrders((prev) => {
            const existingMap = new Map(prev.map((o) => [o.id, o]));
            for (const w of freshWaiting) {
              existingMap.set(w.id, w);
            }
            return Array.from(existingMap.values()).sort(
              (a, b) =>
                new Date(b.createdAt).getTime() -
                new Date(a.createdAt).getTime()
            );
          });
        }
        if (!silent) {
          showToast(
            `${freshWaiting.length} oferta(s) disponível(is) atualizada(s) do Supabase.`
          );
        }
      } catch (err) {
        if (!silent) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Erro ao atualizar ofertas disponíveis.';
          showToast(`Erro Supabase: ${msg}`);
        }
      }
    },
    [showToast]
  );

  // Polling de segurança a cada 5s enquanto o entregador estiver Online e sem corrida ativa
  useEffect(() => {
    if (
      !isSupabaseConfigured ||
      !activeSupervisedOrLoggedCourier?.isOnline ||
      hasActiveCourierDelivery
    ) {
      return;
    }

    let inFlight = false;
    const pollWaitingOffers = () => {
      if (inFlight) return;
      inFlight = true;
      void handleRefreshWaitingOffers(true).finally(() => {
        inFlight = false;
      });
    };

    const intervalId = window.setInterval(pollWaitingOffers, 5000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    activeSupervisedOrLoggedCourier?.id,
    activeSupervisedOrLoggedCourier?.isOnline,
    hasActiveCourierDelivery,
    handleRefreshWaitingOffers,
  ]);

  const handleToggleOnlineStatus = async (
    courierId: string,
    nextOnline: boolean
  ) => {
    if (
      !currentUser ||
      (currentUser.role !== 'admin' && currentUser.id !== courierId)
    ) {
      return;
    }

    if (!nextOnline) {
      setNewOfferBanner(null);
      stopContinuousOfferAlarm();
      void releaseScreenWakeLock();
    }

    if (nextOnline) {
      // Desbloqueia o AudioContext e ativa Screen Wake Lock no gesto do usuário
      void unlockAudioEngine();
      void playRadarActivatedChime();
      void requestBrowserNotificationPermission();
      void requestScreenWakeLock();
    }

    try {
      const updated = await updateCourierOnlineStatusInSupabase(
        courierId,
        nextOnline
      );
      setProfiles((prev) =>
        prev.map((p) => (p.id === courierId ? updated : p))
      );
      setApprovedCouriers((prev) =>
        prev.map((c) => (c.id === courierId ? updated : c))
      );
      if (currentUser.id === courierId) {
        setCurrentUser(updated);
      }
      if (nextOnline) {
        await handleRefreshWaitingOffers(true);
      }
      showToast(
        nextOnline
          ? '🟢 Radar ativado! Tela mantida ativa (Wake Lock) e alertas sonoros no volume máximo liberados.'
          : '🔴 Você está OFFLINE. Mural oculto e alertas de novas entregas bloqueados.'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar status Online/Offline no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleTestSoundAlert = async () => {
    if (!activeSupervisedOrLoggedCourier?.isOnline) {
      showToast(
        'Alertas bloqueados enquanto você está OFFLINE. Mude manualmente para ONLINE primeiro.'
      );
      return;
    }
    await unlockAudioEngine();
    await requestScreenWakeLock();
    await requestBrowserNotificationPermission();
    triggerOfferVibration();
    await playRotaJustaAlert();
    showToast(
      'Alarme máximo (gain 1.0), vibração forte e tela ativa testados com sucesso!'
    );
  };

  const handleCreateOrder = async (
    newOrder: Order
  ): Promise<{ order: Order | null; errorMessage?: string }> => {
    try {
      const enforcedMerchantId =
        currentUser?.role === 'lojista'
          ? currentUser.id
          : newOrder.merchantId || activeMerchantId || currentUser?.id || '';
      const orderWithOwner: Order = {
        ...newOrder,
        merchantId: enforcedMerchantId,
      };
      const savedOrder = await createDeliveryInSupabase(orderWithOwner);
      const authorProfile =
        profiles.find((p) => p.id === savedOrder.merchantId) || currentUser;
      const enrichedOrder: Order = {
        ...savedOrder,
        merchantId: savedOrder.merchantId || enforcedMerchantId,
        merchantRatingAvg:
          savedOrder.merchantRatingAvg ?? authorProfile?.ratingAvg ?? 0,
        merchantRatingCount:
          savedOrder.merchantRatingCount ?? authorProfile?.ratingCount ?? 0,
      };
      setOrders((prev) =>
        prev.some((o) => o.id === enrichedOrder.id)
          ? prev
          : [enrichedOrder, ...prev]
      );
      if (isOrderReadyForCourierOffer(enrichedOrder)) {
        setWaitingOrders((prev) =>
          prev.some((o) => o.id === enrichedOrder.id)
            ? prev
            : [enrichedOrder, ...prev]
        );
      }
      showToast(
        `Pedido ${enrichedOrder.code} gravado no Supabase para ${enrichedOrder.destinationNeighborhood}.`
      );
      return { order: enrichedOrder };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao publicar pedido no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
      return { order: null, errorMessage: msg };
    }
  };

  const handleUpgradeWaitingOrderVehicle = async (
    orderId: string,
    nextVehicle: VehicleType
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder || targetOrder.status !== 'Aguardando') return;
    if (
      currentUser?.role === 'lojista' &&
      targetOrder.merchantId !== currentUser.id
    ) {
      return;
    }
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;
    try {
      const updatedOrder = await upgradeWaitingOrderVehicleInSupabase({
        order: targetOrder,
        nextVehicle,
        profilesList: knownProfiles,
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      setWaitingOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      showToast(
        `Pedido ${updatedOrder.code} ampliado para ${formatVehicleModalDisplayName(
          nextVehicle
        )} (${formatBRL(updatedOrder.grossTotal)}) sem cancelar a corrida!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao ampliar categoria do pedido no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleAcceptOrder = async (orderId: string, courier: Profile) => {
    if (!courier.isOnline) {
      showToast(
        'Você está OFFLINE. Mude manualmente para ONLINE antes de aceitar corridas.'
      );
      return;
    }

    const targetOrder =
      waitingOrders.find((o) => o.id === orderId) ||
      orders.find((o) => o.id === orderId);
    if (!targetOrder || targetOrder.status !== 'Aguardando') return;
    if (
      !isOrderCompatibleWithVehicle(
        targetOrder.type,
        courier.vehicleType,
        targetOrder.distanceKm,
        courier.bikeMaxRadiusKm,
        targetOrder.requestedVehicle
      )
    ) {
      showToast(
        `Corrida bloqueada pela trava de veículo: requer outro modal diferente de ${
          courier.vehicleType || 'seu veículo'
        }.`
      );
      return;
    }

    const propulsion = courier.propulsion || 'Combustão';
    const settlement = getCourierSettlementForOrder(
      targetOrder,
      propulsion,
      courier.vehicleType
    );

    try {
      const updatedOrder = await acceptDeliveryInSupabase(targetOrder, courier, {
        platformFee: settlement.platformFee,
        evBonus: settlement.evBonus,
        netPayout: settlement.netPayout,
        propulsion,
      });

      let enrichedOrder: Order = {
        ...updatedOrder,
        merchantId: updatedOrder.merchantId || targetOrder.merchantId,
        buyerId: updatedOrder.buyerId || targetOrder.buyerId,
        buyerCpf: updatedOrder.buyerCpf || targetOrder.buyerCpf,
        buyerPhone: updatedOrder.buyerPhone || targetOrder.buyerPhone,
        buyerEmail: updatedOrder.buyerEmail || targetOrder.buyerEmail,
        confirmationCode:
          updatedOrder.confirmationCode || targetOrder.confirmationCode,
        storefrontOrder:
          updatedOrder.storefrontOrder || targetOrder.storefrontOrder,
        assignedCourierAvatarUrl:
          updatedOrder.assignedCourierAvatarUrl || courier.avatarUrl,
        assignedCourierVehicleType:
          updatedOrder.assignedCourierVehicleType || courier.vehicleType,
        assignedCourierVehicleModel:
          updatedOrder.assignedCourierVehicleModel || courier.vehicleModel,
        assignedCourierVehicleColor:
          updatedOrder.assignedCourierVehicleColor || courier.vehicleColor,
        assignedCourierPlate: updatedOrder.assignedCourierPlate || courier.plate,
        readyForPickupAt:
          updatedOrder.readyForPickupAt || targetOrder.readyForPickupAt,
      };
      if (!enrichedOrder.merchantPhone && targetOrder.merchantPhone) {
        enrichedOrder = {
          ...enrichedOrder,
          merchantPhone: targetOrder.merchantPhone,
        };
      } else if (!enrichedOrder.merchantPhone && enrichedOrder.merchantId) {
        const phoneMap = await fetchProfilesPhonesByIds([
          enrichedOrder.merchantId,
        ]);
        const foundPhone = phoneMap.get(enrichedOrder.merchantId);
        if (foundPhone) {
          enrichedOrder = { ...enrichedOrder, merchantPhone: foundPhone };
        }
      }

      const isCourierSession =
        currentUser?.role === 'entregador' ||
        currentUser?.role === 'motorista';
      const orderForCourierOrAdminState = isCourierSession
        ? stripConfirmationCodeForCourier(enrichedOrder)
        : enrichedOrder;

      setOrders((prev) =>
        prev.some((o) => o.id === orderId)
          ? prev.map((o) =>
              o.id === orderId ? orderForCourierOrAdminState : o
            )
          : [orderForCourierOrAdminState, ...prev]
      );
      setWaitingOrders((prev) => prev.filter((o) => o.id !== orderId));
      setNewOfferBanner((prev) => (prev?.id === orderId ? null : prev));
      stopContinuousOfferAlarm();
      showToast(
        `Corrida ${targetOrder.code} aceita por ${courier.name}! Vá até a loja para retirar o pedido.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao aceitar trabalho no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleSendCourierQuickNotice = async (
    orderId: string,
    noticeType: CourierQuickNoticeType,
    stopSequence?: number
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    try {
      const updatedOrder = await updateDeliveryQuickNoticeInSupabase({
        orderId,
        noticeType,
        stopSequence,
        profilesList:
          profilesRef.current.length > 0
            ? profilesRef.current
            : approvedCouriersRef.current,
        fallbackOrder: targetOrder,
      });

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...updatedOrder,
                merchantPhone: updatedOrder.merchantPhone || o.merchantPhone,
              }
            : o
        )
      );

      showToast(
        `Aviso enviado ao cliente (${targetOrder.code}): ${getQuickNoticeMessage(
          noticeType
        )}`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao enviar aviso rápido no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleConfirmOrderCollected = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;
    if (
      currentUser?.role === 'lojista' &&
      targetOrder.merchantId !== currentUser.id
    ) {
      return;
    }

    try {
      const updatedOrder = await confirmOrderCollectedInSupabase({
        orderId,
        profilesList:
          profilesRef.current.length > 0
            ? profilesRef.current
            : approvedCouriersRef.current,
        fallbackOrder: targetOrder,
      });

      const isCourierSession =
        currentUser?.role === 'entregador' ||
        currentUser?.role === 'motorista';
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const mergedOrder: Order = {
            ...updatedOrder,
            merchantId: updatedOrder.merchantId || o.merchantId,
            merchantPhone: updatedOrder.merchantPhone || o.merchantPhone,
            buyerId: updatedOrder.buyerId || o.buyerId,
            buyerCpf: updatedOrder.buyerCpf || o.buyerCpf,
            buyerPhone: updatedOrder.buyerPhone || o.buyerPhone,
            buyerEmail: updatedOrder.buyerEmail || o.buyerEmail,
            confirmationCode:
              updatedOrder.confirmationCode || o.confirmationCode,
            storefrontOrder:
              updatedOrder.storefrontOrder || o.storefrontOrder,
            readyForPickupAt:
              updatedOrder.readyForPickupAt || o.readyForPickupAt,
          };
          return isCourierSession
            ? stripConfirmationCodeForCourier(mergedOrder)
            : mergedOrder;
        })
      );

      showToast(
        `Pedido ${targetOrder.code} confirmado como Coletado / Retirado!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao confirmar coleta no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleConfirmStop = async (
    orderId: string,
    stopId: string,
    receiverName: string,
    proofPhotoDataUrl?: string
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const assignedCourier =
      (currentUser?.id === targetOrder.assignedCourierId
        ? currentUser
        : undefined) ||
      profiles.find((p) => p.id === targetOrder.assignedCourierId);

    try {
      const { updatedOrder, autoCompleted } = await confirmDeliveryStopInSupabase({
        order: targetOrder,
        stopId,
        receiverName,
        proofPhotoDataUrl,
        courier: assignedCourier,
      });

      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );

      const allStopsDone =
        autoCompleted ||
        (updatedOrder.stops.length > 0 &&
          updatedOrder.stops.every((s) => s.delivered));

      if (allStopsDone) {
        showToast(
          `Entrega ${updatedOrder.code} concluída! Pedido atualizado para Entregue e split liberado no Supabase.`
        );
      } else {
        showToast(`Parada confirmada no Supabase para ${receiverName}.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar parada no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleMarkArrivedAtDelivery = async (
    orderId: string,
    stopSequence?: number
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    try {
      const updatedOrder = await markArrivedAtDeliveryInSupabase({
        orderId,
        stopSequence,
        profilesList:
          profilesRef.current.length > 0
            ? profilesRef.current
            : approvedCouriersRef.current,
        fallbackOrder: targetOrder,
      });

      const isCourierSession =
        currentUser?.role === 'entregador' ||
        currentUser?.role === 'motorista';
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const mergedOrder: Order = {
            ...updatedOrder,
            merchantId: updatedOrder.merchantId || o.merchantId,
            merchantPhone: updatedOrder.merchantPhone || o.merchantPhone,
            buyerId: updatedOrder.buyerId || o.buyerId,
            buyerCpf: updatedOrder.buyerCpf || o.buyerCpf,
            buyerPhone: updatedOrder.buyerPhone || o.buyerPhone,
            buyerEmail: updatedOrder.buyerEmail || o.buyerEmail,
            confirmationCode:
              updatedOrder.confirmationCode || o.confirmationCode,
            storefrontOrder:
              updatedOrder.storefrontOrder || o.storefrontOrder,
            readyForPickupAt:
              updatedOrder.readyForPickupAt || o.readyForPickupAt,
          };
          return isCourierSession
            ? stripConfirmationCodeForCourier(mergedOrder)
            : mergedOrder;
        })
      );

      showToast(
        `Chegada no local informada (${targetOrder.code})! Peça o código de 4 dígitos ao comprador para finalizar.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao informar chegada no local de entrega.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleCompleteOrder = async (
    orderId: string,
    confirmationCode: string
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) {
      throw new Error('Pedido não encontrado para finalização.');
    }

    const assignedCourier =
      (currentUser?.id === targetOrder.assignedCourierId
        ? currentUser
        : undefined) ||
      profiles.find((p) => p.id === targetOrder.assignedCourierId);
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;

    try {
      const updatedOrder = await completeDeliveryInSupabase(
        orderId,
        assignedCourier,
        knownProfiles,
        confirmationCode
      );
      const isCourierSession =
        currentUser?.role === 'entregador' ||
        currentUser?.role === 'motorista';
      const completedOrderForState = isCourierSession
        ? stripConfirmationCodeForCourier(updatedOrder)
        : updatedOrder;
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? completedOrderForState : o))
      );
      setWaitingOrders((prev) => prev.filter((o) => o.id !== orderId));
      setNewOfferBanner((prev) => (prev?.id === orderId ? null : prev));
      const bonusMsg =
        (updatedOrder.evBonusApplied ?? 0) > 0 ? ' (com -50% Taxa Bike/EV)' : '';
      showToast(
        `Código validado! Entrega ${updatedOrder.code} finalizada e split liberado${bonusMsg} no Supabase!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao finalizar entrega no Supabase.';
      showToast(`Erro: ${msg}`);
      throw err instanceof Error ? err : new Error(msg);
    }
  };

  const handleSimulatePixCustody = async (orderId: string) => {
    if (currentUser?.role !== 'admin') {
      showToast('Ação restrita ao perfil Administrador.');
      return;
    }

    try {
      const updatedOrder = await simulatePixCustodyPaymentInSupabase(
        orderId,
        currentUser.role,
        profiles
      );
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      setWaitingOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      showToast(
        `Pagamento PIX simulado para ${updatedOrder.code}: valor retido em custódia até confirmação da entrega!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao simular pagamento PIX em custódia.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleUpdateApproval = async (
    profileId: string,
    status: ApprovalStatus
  ) => {
    try {
      const updated = await updateProfileStatusInSupabase(profileId, status);
      setProfiles((prev) =>
        prev.map((p) => (p.id === profileId ? updated : p))
      );

      const couriers = await fetchApprovedCouriers();
      setApprovedCouriers(couriers);

      if (
        status === 'Aprovado' &&
        (updated.role === 'entregador' || updated.role === 'motorista')
      ) {
        setActiveCourierId(updated.id);
      }
      if (status === 'Aprovado' && updated.role === 'lojista') {
        setActiveMerchantId(updated.id);
      }

      const displayName = updated.businessName || updated.name;
      showToast(
        status === 'Aprovado'
          ? `${displayName} aprovado(a) no Supabase.`
          : `${displayName} bloqueado(a) no Supabase.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar status no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleReleaseVipAccess = async (profileId: string) => {
    try {
      const updated = await releaseVipAccessInSupabase(profileId);
      setProfiles((prev) =>
        prev.map((p) => (p.id === profileId ? updated : p))
      );
      showToast(
        `Acesso VIP de ${updated.name} liberado! Agora você pode enviar o convite pelo WhatsApp.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao liberar acesso VIP no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleCloseVipInviteModal = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('convite');
      window.history.replaceState({}, '', url.toString());
    }
    setVipInviteToken('');
  }, []);

  const handleVipActivationSuccess = async (activatedProfile: Profile) => {
    handleCloseVipInviteModal();
    await handleLoginSuccess(activatedProfile);
    if (activatedProfile.approvalStatus === 'Em Análise de Documentos') {
      showToast(
        'Documentação enviada para análise! Assim que validada pelo Admin, seu acesso e selo Verificado serão liberados.'
      );
      return;
    }
    showToast(
      `Conta VIP ativada com sucesso! Bem-vindo(a), ${activatedProfile.name}!`
    );
  };

  const handleRecheckPendingCourierApproval = useCallback(async () => {
    if (!currentUser) return;
    setIsLoading(true);
    try {
      const revalidated = await revalidateSessionProfileInSupabase({
        id: currentUser.id,
        phone: currentUser.phone,
      });
      if (revalidated.status === 'found') {
        setCurrentUser(revalidated.profile);
        await loadRoleWorkspaceData(revalidated.profile, true);
        if (revalidated.profile.approvalStatus === 'Aprovado') {
          showToast(
            'Cadastro aprovado e Verificado! Mural de entregas liberado.'
          );
        } else {
          showToast(
            'Sua documentação continua em análise interna pelo Rota Justa.'
          );
        }
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Não foi possível verificar seu status no Supabase.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [currentUser, loadRoleWorkspaceData, showToast]);

  const handleUpdateBikeRadius = async (
    courierId: string,
    radiusKm: number | null
  ) => {
    try {
      const updated = await updateBikeMaxRadiusInSupabase(courierId, radiusKm);
      setProfiles((prev) =>
        prev.map((p) => (p.id === courierId ? updated : p))
      );
      setApprovedCouriers((prev) =>
        prev.map((p) => (p.id === courierId ? updated : p))
      );
      if (currentUser?.id === courierId) {
        setCurrentUser(updated);
      }
      showToast(
        radiusKm === null
          ? 'Raio máximo de Bike atualizado para Sem limite no Supabase.'
          : `Raio máximo de Bike atualizado para até ${radiusKm} km no Supabase.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar raio máximo da Bike.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleConfirmMerchantPixPayment = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (
      currentUser?.role === 'lojista' &&
      targetOrder &&
      targetOrder.merchantId !== currentUser.id
    ) {
      return;
    }
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;
    try {
      const updatedOrder = await updateDeliveryPaymentStatusInSupabase(
        orderId,
        'pago_lojista',
        knownProfiles,
        targetOrder
      );
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      showToast(
        `Pagamento Pix do pedido ${updatedOrder.code} confirmado no Supabase!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao confirmar pagamento Pix no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleDispatchStorefrontOrderToCouriers = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (
      currentUser?.role === 'lojista' &&
      targetOrder &&
      targetOrder.merchantId !== currentUser.id
    ) {
      return;
    }
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;
    try {
      const updatedOrder = await dispatchStorefrontOrderToCouriersInSupabase({
        orderId,
        profilesList: knownProfiles,
        fallbackOrder: targetOrder,
      });

      const mergedOrder: Order = targetOrder
        ? {
            ...updatedOrder,
            merchantId: updatedOrder.merchantId || targetOrder.merchantId,
            merchantPhone:
              updatedOrder.merchantPhone || targetOrder.merchantPhone,
            buyerId: updatedOrder.buyerId || targetOrder.buyerId,
            buyerCpf: updatedOrder.buyerCpf || targetOrder.buyerCpf,
            buyerPhone: updatedOrder.buyerPhone || targetOrder.buyerPhone,
            buyerEmail: updatedOrder.buyerEmail || targetOrder.buyerEmail,
            confirmationCode:
              updatedOrder.confirmationCode || targetOrder.confirmationCode,
            storefrontOrder:
              updatedOrder.storefrontOrder || targetOrder.storefrontOrder,
            storePayout: updatedOrder.storePayout || targetOrder.storePayout,
          }
        : updatedOrder;

      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? mergedOrder : o))
      );

      if (isOrderReadyForCourierOffer(mergedOrder)) {
        setWaitingOrders((prev) =>
          prev.some((o) => o.id === mergedOrder.id)
            ? prev.map((o) => (o.id === mergedOrder.id ? mergedOrder : o))
            : [mergedOrder, ...prev]
        );
      }

      showToast(
        `Pedido ${mergedOrder.code} marcado como embalado e enviado para a fila dos entregadores!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao chamar entregador para o pedido no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleMarkAdminRepasseDone = async (orderId: string) => {
    if (currentUser?.role !== 'admin') return;
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;
    const targetOrder = orders.find((o) => o.id === orderId);
    try {
      const updatedOrder = await updateDeliveryPaymentStatusInSupabase(
        orderId,
        'repassado',
        knownProfiles,
        targetOrder
      );
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      showToast(
        `Repasse do pedido ${updatedOrder.code} marcado como concluído no Supabase!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar repasse no Supabase.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleUpdatePlatformPixKey = async (pixKey: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    try {
      const updated = await updatePixKeyInSupabase(currentUser.id, pixKey);
      setCurrentUser(updated);
      setProfiles((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p))
      );
      setPlatformPixKey(updated.pixKey || null);
      showToast('Chave Pix oficial do RotaJusta atualizada no Supabase.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao salvar Chave Pix oficial.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleUpdateCourierPixKey = async (
    courierId: string,
    pixKey: string
  ) => {
    if (
      !currentUser ||
      (currentUser.role !== 'admin' && currentUser.id !== courierId)
    ) {
      return;
    }
    try {
      const updated = await updatePixKeyInSupabase(courierId, pixKey);
      setProfiles((prev) =>
        prev.map((p) => (p.id === courierId ? updated : p))
      );
      setApprovedCouriers((prev) =>
        prev.map((c) => (c.id === courierId ? updated : c))
      );
      if (currentUser.id === courierId) {
        setCurrentUser(updated);
      }
      showToast('Sua Chave Pix foi atualizada no Supabase!');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao atualizar Chave Pix.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleConfirmCourierPixReceipt = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (
      !currentUser ||
      !targetOrder ||
      (currentUser.role !== 'admin' &&
        targetOrder.assignedCourierId !== currentUser.id)
    ) {
      return;
    }
    const knownProfiles = profiles.length > 0 ? profiles : approvedCouriers;
    try {
      const updatedOrder = await updateDeliveryPaymentStatusInSupabase(
        orderId,
        'repassado',
        knownProfiles,
        targetOrder
      );
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? updatedOrder : o))
      );
      showToast(
        `Recebimento Pix da corrida ${updatedOrder.code} confirmado no Supabase!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao confirmar recebimento do Pix.';
      showToast(`Erro Supabase: ${msg}`);
    }
  };

  const handleEditProfile = async (input: AdminProfileUpdateInput) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    const updated = await adminUpdateProfileInSupabase(input);
    setProfiles((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
    const couriers = await fetchApprovedCouriers();
    setApprovedCouriers(couriers);
    if (updated.id === currentUser.id) {
      setCurrentUser(updated);
      if (updated.role === 'admin') {
        setPlatformPixKey(updated.pixKey || null);
      }
    }
    showToast(`Cadastro de ${updated.name} atualizado no Supabase.`);
  };

  const handleDeleteProfile = async (profileId: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    await adminDeleteProfileInSupabase({
      profileId,
      currentAdminId: currentUser.id,
    });
    setProfiles((prev) => prev.filter((p) => p.id !== profileId));
    setApprovedCouriers((prev) => prev.filter((c) => c.id !== profileId));
    setActiveCourierId((prev) => (prev === profileId ? '' : prev));
    setActiveMerchantId((prev) => (prev === profileId ? '' : prev));
    showToast('Usuário removido permanentemente do Supabase.');
  };

  const handleSubmitRating = async (params: {
    deliveryId: string;
    fromProfileId: string;
    toProfileId: string;
    stars: number;
    comment?: string;
  }) => {
    const result = await submitRatingInSupabase(params);
    setRatings((prev) => [result.rating, ...prev]);

    setProfiles((prev) =>
      prev.map((p) =>
        p.id === result.targetProfileId
          ? {
              ...p,
              ratingAvg: result.ratingAvg,
              ratingCount: result.ratingCount,
            }
          : p
      )
    );
    setApprovedCouriers((prev) =>
      prev.map((c) =>
        c.id === result.targetProfileId
          ? {
              ...c,
              ratingAvg: result.ratingAvg,
              ratingCount: result.ratingCount,
            }
          : c
      )
    );
    if (currentUser?.id === result.targetProfileId) {
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              ratingAvg: result.ratingAvg,
              ratingCount: result.ratingCount,
            }
          : prev
      );
    }

    const patchOrderRatings = (ord: Order): Order => ({
      ...ord,
      merchantRatingAvg:
        ord.merchantId === result.targetProfileId
          ? result.ratingAvg
          : ord.merchantRatingAvg,
      merchantRatingCount:
        ord.merchantId === result.targetProfileId
          ? result.ratingCount
          : ord.merchantRatingCount,
      assignedCourierRatingAvg:
        ord.assignedCourierId === result.targetProfileId
          ? result.ratingAvg
          : ord.assignedCourierRatingAvg,
      assignedCourierRatingCount:
        ord.assignedCourierId === result.targetProfileId
          ? result.ratingCount
          : ord.assignedCourierRatingCount,
    });

    setOrders((prev) => prev.map(patchOrderRatings));
    setWaitingOrders((prev) => prev.map(patchOrderRatings));

    showToast(
      `Avaliação de ${result.rating.stars} estrela(s) salva no Supabase!`
    );
  };

  const handleSubmitCustomerDeliveryRating = async (
    params: CustomerDeliveryRatingSubmitPayload
  ) => {
    const result = await submitCustomerDeliveryRatingInSupabase(params);
    setCustomerRatings((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            item.deliveryId === result.rating.deliveryId &&
            item.courierId === result.rating.courierId
          )
      );
      return [result.rating, ...filtered];
    });

    if (
      result.customerId &&
      result.ratingAvg !== undefined &&
      result.ratingCount !== undefined
    ) {
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === result.customerId
            ? {
                ...p,
                ratingAvg: result.ratingAvg,
                ratingCount: result.ratingCount,
              }
            : p
        )
      );
    }

    showToast(
      `Avaliação de ${result.rating.stars} estrela(s) para ${result.rating.customerName} registrada!`
    );
  };

  const handleSeedTestData = async () => {
    setIsSeeding(true);
    try {
      await seedInitialSupabaseData();
      setIsDatabaseEmpty(false);
      if (currentUser) {
        await loadRoleWorkspaceData(currentUser, true);
      }
      showToast(
        'Dados iniciais carregados! Admin (usuário "admin", PIN 1234) + 2 condutores (PIN 1234) e 2 pedidos em POA.'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao popular dados iniciais no Supabase.';
      setDbError(msg);
      showToast(`Erro Supabase: ${msg}`);
    } finally {
      setIsSeeding(false);
    }
  };

  const activeStorefrontMerchantId = currentUser
    ? previewStorefrontMerchantId
    : unauthView === 'storefront'
    ? storefrontMerchantId
    : null;
  const isShowingEcommerce = currentUser
    ? previewEcommerceCatalog
    : unauthView === 'ecommerce';
  const isShowingTracking = currentUser
    ? Boolean(previewTrackingCode)
    : unauthView === 'tracking';
  const activeTrackingCode = currentUser
    ? previewTrackingCode || ''
    : trackingCodeQuery;

  const floatingToastNode = toast ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-emerald-200 bg-zinc-900 px-4 py-3 text-xs font-medium text-white shadow-lg"
    >
      <CheckCircle2
        className="h-4 w-4 text-emerald-400 shrink-0"
        aria-hidden="true"
      />
      <span className="flex-1">{toast}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Fechar aviso"
        className="rounded p-0.5 text-zinc-400 hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  if (isThirdPartyTrackingRoute) {
    return (
      <>
        <PublicThirdPartyTrackingPage
          key={`third-party-track-${thirdPartyTrackingCode || 'lookup'}`}
          initialCode={thirdPartyTrackingCode}
          onBackToHome={() => {
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('acompanhar');
              if (url.pathname.toLowerCase().startsWith('/acompanhar')) {
                url.pathname = '/';
              }
              window.history.replaceState({}, '', url.toString());
            }
            setIsThirdPartyTrackingRoute(false);
            setThirdPartyTrackingCode('');
          }}
        />
        <OfflineIndicator />
        {floatingToastNode}
      </>
    );
  }

  if (isShowingTracking) {
    return (
      <>
        <PublicTrackingPage
          key={`tracking-${activeTrackingCode || 'search'}`}
          initialCode={activeTrackingCode}
          isAuthenticatedView={Boolean(currentUser)}
          backButtonLabel={
            currentUser ? 'Voltar ao Painel' : 'Voltar ao Início'
          }
          onBackToLanding={
            currentUser
              ? handleCloseAuthenticatedTracking
              : handleBackToLandingFromTracking
          }
          onOpenLogin={
            currentUser ? handleCloseAuthenticatedTracking : handleOpenLogin
          }
        />
        <OfflineIndicator />
        {floatingToastNode}
      </>
    );
  }

  if (activeStorefrontMerchantId) {
    return (
      <>
        <PublicStorefrontPage
          key={`storefront-${activeStorefrontMerchantId}`}
          merchantId={activeStorefrontMerchantId}
          initialProductId={storefrontInitialProductId}
          currentUser={currentUser}
          onCustomerAuthenticated={(profile) => {
            writePersistedSession(profile);
            setPreviewStorefrontMerchantId(activeStorefrontMerchantId);
            setCurrentUser(profile);
            void loadRoleWorkspaceData(profile, true);
            showToast(`Cadastro vinculado! Bem-vindo(a), ${profile.name}.`);
          }}
          onOpenMyPurchases={() => {
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('loja');
              url.searchParams.delete('vitrine');
              url.searchParams.delete('compra');
              window.history.replaceState({}, '', url.toString());
            }
            setPreviewStorefrontMerchantId(null);
            setPreviewEcommerceCatalog(false);
            setMerchantWorkspaceTab('entregas');
            if (currentUserRef.current) {
              void loadRoleWorkspaceData(currentUserRef.current, true);
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          backButtonLabel={
            currentUser
              ? currentUser.personType === 'PF'
                ? 'Ir para Minhas Compras'
                : 'Voltar ao Painel do Lojista'
              : 'Voltar ao RotaJusta'
          }
          onBackToRotaJusta={() => {
            if (currentUser) {
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('loja');
                url.searchParams.delete('vitrine');
                url.searchParams.delete('compra');
                window.history.replaceState({}, '', url.toString());
              }
              setPreviewStorefrontMerchantId(null);
            } else {
              handleBackToLandingFromStorefront();
            }
          }}
          onOpenTracking={(code) => {
            if (currentUser) {
              setPreviewStorefrontMerchantId(null);
              handleOpenAuthenticatedTracking(code);
            } else {
              handleOpenTracking(code);
            }
          }}
          onOrderCreated={upsertOrderFromCheckout}
          onOrderUpdated={upsertOrderFromCheckout}
        />
        <OfflineIndicator />
        {floatingToastNode}
      </>
    );
  }

  if (isShowingEcommerce) {
    return (
      <>
        <EcommerceCatalogPage
          key="ecommerce-catalog"
          initialSelection={ecommerceInitialSelection}
          onClearInitialSelection={handleClearEcommerceInitialSelection}
          currentUser={currentUser}
          onCustomerAuthenticated={(profile) => {
            writePersistedSession(profile);
            setPreviewEcommerceCatalog(true);
            setCurrentUser(profile);
            void loadRoleWorkspaceData(profile, true);
            showToast(`Cadastro vinculado! Bem-vindo(a), ${profile.name}.`);
          }}
          onOpenMyPurchases={() => {
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('catalogo');
              url.searchParams.delete('ofertas');
              url.searchParams.delete('compra');
              window.history.replaceState({}, '', url.toString());
            }
            setPreviewStorefrontMerchantId(null);
            setPreviewEcommerceCatalog(false);
            setMerchantWorkspaceTab('entregas');
            if (currentUserRef.current) {
              void loadRoleWorkspaceData(currentUserRef.current, true);
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOrderCreated={upsertOrderFromCheckout}
          onOrderUpdated={upsertOrderFromCheckout}
          onBackToLanding={() => {
            if (currentUser) {
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('catalogo');
                url.searchParams.delete('ofertas');
                url.searchParams.delete('compra');
                window.history.replaceState({}, '', url.toString());
              }
              setPreviewEcommerceCatalog(false);
            } else {
              handleBackToLandingFromEcommerce();
            }
          }}
          onOpenLogin={() => {
            if (currentUser) {
              setPreviewEcommerceCatalog(false);
            } else {
              handleOpenLogin();
            }
          }}
          onOpenRegister={(choice) => {
            if (currentUser) {
              setPreviewEcommerceCatalog(false);
            } else {
              handleOpenRegister(choice);
            }
          }}
          onOpenTracking={(code) => {
            if (currentUser) {
              setPreviewEcommerceCatalog(false);
              if (code) handleOpenAuthenticatedTracking(code);
            } else {
              handleOpenTracking(code);
            }
          }}
          onOpenStorefront={(merchantId, productId) => {
            clearCheckoutSessionCache(merchantId);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('catalogo');
              url.searchParams.delete('ofertas');
              url.searchParams.delete('compra');
              url.searchParams.set('loja', merchantId);
              window.history.replaceState({}, '', url.toString());
            }
            if (currentUser) {
              setPreviewEcommerceCatalog(false);
              setStorefrontInitialProductId(productId || null);
              setPreviewStorefrontMerchantId(merchantId);
            } else {
              handleOpenStorefront(merchantId, productId);
            }
          }}
        />
        <OfflineIndicator />
        {floatingToastNode}
      </>
    );
  }

  // Show Landing Page or Login / Signup gate when no user is logged into the session
  if (!currentUser) {
    return (
      <>
        {unauthView === 'landing' ? (
          <LandingPage
            onlineCouriersCount={landingOnlineCouriersCount}
            isLoadingOnlineCount={isLoadingOnlineCount}
            isDatabaseEmpty={isDatabaseEmpty}
            isCheckingEmpty={isCheckingEmpty}
            isSeeding={isSeeding}
            dbError={dbError}
            onOpenLogin={handleOpenLogin}
            onOpenRegister={handleOpenRegister}
            onOpenTracking={handleOpenTracking}
            onOpenStorefront={handleOpenStorefront}
            onOpenEcommerceCatalog={handleOpenEcommerceCatalog}
            onSeedTestData={handleSeedTestData}
          />
        ) : (
          <AuthScreen
            onLoginSuccess={handleLoginSuccess}
            isDatabaseEmpty={isDatabaseEmpty}
            isCheckingEmpty={isCheckingEmpty}
            isSeeding={isSeeding}
            dbError={dbError}
            onSeedTestData={handleSeedTestData}
            onRetryConnection={checkEmptyState}
            initialTab={authInitialTab}
            initialRegChoice={authInitialRegChoice}
            onBackToLanding={() => {
              setUnauthView('landing');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
        <OfflineIndicator />
        {vipInviteToken && (
          <VipInviteCompletionModal
            token={vipInviteToken}
            onClose={handleCloseVipInviteModal}
            onGoToLogin={() => {
              handleCloseVipInviteModal();
              handleOpenLogin();
            }}
            onActivationSuccess={handleVipActivationSuccess}
          />
        )}
        {floatingToastNode}
      </>
    );
  }

  const isAdmin = currentUser.role === 'admin';
  const isMerchant = currentUser.role === 'lojista';
  const isCourierRole =
    currentUser.role === 'entregador' || currentUser.role === 'motorista';
  const isApprovedCourier =
    isCourierRole && currentUser.approvalStatus === 'Aprovado';
  const isPendingOrBlockedCourier = isCourierRole && !isApprovedCourier;
  const isCourierViewport =
    isApprovedCourier || (isAdmin && adminView === 'entregador');

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      <Header
        currentUser={currentUser}
        adminView={adminView}
        onSelectAdminView={handleSelectAdminView}
        pendingApprovalsCount={pendingApprovalsCount}
        onOpenAccount={() => setIsAccountModalOpen(true)}
        onLogout={handleLogout}
      />

      <main
        className={`mx-auto w-full flex-1 px-4 py-5 sm:px-6 sm:py-8 space-y-6 ${
          isCourierViewport ? 'max-w-5xl' : 'max-w-[1440px]'
        }`}
      >
        {merchantQuickNoticeAlert &&
          (isMerchant || (isAdmin && adminView === 'lojista')) && (() => {
            const { order: alertOrder, notice } = merchantQuickNoticeAlert;
            const meta = QUICK_NOTICE_META[notice.type];
            const trackUrl = buildTrackingUrl(alertOrder.code);
            const nextStop =
              alertOrder.stops.find((s) => !s.delivered) ||
              alertOrder.stops[0];
            const recipientPhone =
              (nextStop && extractBrPhoneDigits(nextStop.recipientNote)) ||
              (nextStop && extractBrPhoneDigits(nextStop.expectedRecipient)) ||
              undefined;
            const shareHref = buildWhatsAppUrl({
              phone: recipientPhone,
              message: buildMerchantShareWhatsAppMessage({
                orderCode: alertOrder.code,
                statusLabel: alertOrder.status,
                activeNotice: notice,
                courierName: alertOrder.assignedCourierName,
                vehicleSummary: formatVehicleModelAndColor(
                  alertOrder.assignedCourierVehicleModel,
                  alertOrder.assignedCourierVehicleColor
                ),
                plate:
                  alertOrder.assignedCourierVehicleType === 'Bike'
                    ? undefined
                    : alertOrder.assignedCourierPlate,
                trackingUrl: trackUrl,
              }),
            });

            return (
              <div
                role="alert"
                aria-live="assertive"
                className="rounded-xl border-2 border-emerald-500 bg-emerald-600 px-4 py-3.5 text-white shadow-lg flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <BellRing
                    className="h-5 w-5 text-white shrink-0 mt-0.5 animate-bounce"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-zinc-950 px-2 py-0.5 font-mono text-xs font-black text-white">
                        {alertOrder.code}
                      </span>
                      <span className="font-mono text-[11px] text-emerald-100">
                        {formatDateTimeBR(notice.updatedAt)}
                      </span>
                    </div>
                    <p className="text-sm font-bold tracking-tight">
                      {meta.clientHeadline}
                      {notice.stopSequence && alertOrder.stops.length > 1
                        ? ` (Parada #${notice.stopSequence})`
                        : ''}
                    </p>
                    <p className="text-emerald-50">
                      {alertOrder.assignedCourierName
                        ? `Entregador: ${alertOrder.assignedCourierName} · `
                        : ''}
                      {meta.clientSubtext}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={shareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Enviar no WhatsApp</span>
                  </a>
                  <a
                    href={trackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/40 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Rastreio</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setMerchantQuickNoticeAlert(null)}
                    className="rounded-lg border border-white/40 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    Ciente
                  </button>
                </div>
              </div>
            );
          })()}

        {newOfferBanner &&
          activeSupervisedOrLoggedCourier?.isOnline &&
          !hasActiveCourierDelivery &&
          (() => {
            const settlement = getCourierSettlementForOrder(
              newOfferBanner,
              activeSupervisedOrLoggedCourier.propulsion || 'Combustão',
              activeSupervisedOrLoggedCourier.vehicleType
            );
            const offerTypeLabel =
              newOfferBanner.type === 'frete'
                ? 'Pequeno Frete'
                : newOfferBanner.type === 'rota'
                ? `Rota Consolidada (${newOfferBanner.packageCount} pacotes)`
                : 'Entrega Rápida';

            return (
              <div
                role="alert"
                aria-live="assertive"
                className="sticky top-16 z-30 rounded-2xl border-2 border-emerald-400 bg-zinc-950 p-4 sm:p-5 text-white shadow-2xl ring-4 ring-emerald-500/25 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-zinc-950 shadow-md animate-bounce">
                    <BellRing className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-emerald-500 px-2 py-0.5 text-[11px] font-black tracking-wide text-zinc-950 uppercase">
                        NOVA OFERTA DE CORRIDA DISPONÍVEL!
                      </span>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300">
                        {newOfferBanner.code}
                      </span>
                    </div>
                    <p className="text-sm sm:text-base font-bold text-white leading-snug">
                      {newOfferBanner.pickupNeighborhood} →{' '}
                      {newOfferBanner.destinationNeighborhood}
                    </p>
                    <p className="text-xs text-zinc-300">
                      {offerTypeLabel}
                      {newOfferBanner.distanceKm !== undefined
                        ? ` · ${newOfferBanner.distanceKm} km`
                        : ''}{' '}
                      · Ganho líquido estimado:{' '}
                      <strong className="font-mono text-sm text-emerald-400">
                        {formatBRL(settlement.netPayout)}
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={isAcceptingOfferBanner}
                    onClick={async () => {
                      stopContinuousOfferAlarm();
                      setIsAcceptingOfferBanner(true);
                      try {
                        await handleAcceptOrder(
                          newOfferBanner.id,
                          activeSupervisedOrLoggedCourier
                        );
                      } finally {
                        setIsAcceptingOfferBanner(false);
                      }
                    }}
                    className="min-h-[48px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black tracking-wide text-zinc-950 shadow-lg transition-colors hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isAcceptingOfferBanner ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>ACEITANDO...</span>
                      </>
                    ) : (
                      <span>ACEITAR CORRIDA</span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isAcceptingOfferBanner}
                    onClick={() => {
                      stopContinuousOfferAlarm();
                      setNewOfferBanner(null);
                    }}
                    className="min-h-[48px] rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    Dispensar
                  </button>
                </div>
              </div>
            );
          })()}

        {dbError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-xs text-red-900 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="h-4 w-4 text-red-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="font-semibold">Erro de conexão com o Supabase</p>
                <p className="text-red-800">{dbError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadRoleWorkspaceData(currentUser, false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tentar novamente</span>
            </button>
          </div>
        )}

        {isAdmin && adminView !== 'admin' && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>
                <strong>Modo Supervisão (Admin):</strong> você está inspecionando a
                visão de{' '}
                {adminView === 'lojista' ? 'Painel do Lojista' : 'Mural do Entregador'}.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSelectAdminView('admin')}
              className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 shrink-0"
            >
              Voltar ao Admin
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-12 flex flex-col items-center justify-center gap-3 text-sm text-zinc-600">
            <Loader2
              className="h-6 w-6 animate-spin text-emerald-600"
              aria-hidden="true"
            />
            <span>Carregando dados do Supabase...</span>
          </div>
        ) : (
          <>
            {/* Role 1: Lojista -> exclusively Painel do Lojista */}
            {isMerchant && (
              <MerchantPanel
                lockedMerchant={currentUser}
                currentEvaluatorId={currentUser.id}
                orders={orders}
                merchants={merchants}
                onlineCouriers={onlineCouriers}
                ratings={ratings}
                activeMerchantId={currentUser.id}
                platformPixKey={platformPixKey}
                onSelectMerchant={setActiveMerchantId}
                onCreateOrder={handleCreateOrder}
                onConfirmPixPayment={handleConfirmMerchantPixPayment}
                onDispatchToCouriers={handleDispatchStorefrontOrderToCouriers}
                onConfirmOrderCollected={handleConfirmOrderCollected}
                onUpgradeOrderVehicle={handleUpgradeWaitingOrderVehicle}
                onSubmitRating={handleSubmitRating}
                onSaveStorefront={handleSaveStorefront}
                onSaveFleetVehicles={handleSaveFleetVehicles}
                onUpsertStoreProduct={handleUpsertStoreProduct}
                onToggleStoreProductActive={handleToggleStoreProductActive}
                onDeleteStoreProduct={handleDeleteStoreProduct}
                onPreviewStorefront={(id) => {
                  if (!canAccessMerchantStorefront(currentUser)) {
                    showToast(
                      'Vitrine pública exclusiva para contas PJ com CNPJ aprovado.'
                    );
                    return;
                  }
                  clearCheckoutSessionCache(id);
                  if (typeof window !== 'undefined') {
                    const url = new URL(window.location.href);
                    url.searchParams.delete('compra');
                    window.history.replaceState({}, '', url.toString());
                  }
                  setStorefrontInitialProductId(null);
                  setPreviewStorefrontMerchantId(id);
                }}
                onOpenOrderTracking={handleOpenAuthenticatedTracking}
                activeTab={
                  canAccessMerchantStorefront(currentUser)
                    ? merchantWorkspaceTab
                    : 'entregas'
                }
                onTabChange={(next) => {
                  if (
                    (next === 'vitrine' || next === 'veiculos') &&
                    !canAccessMerchantStorefront(currentUser)
                  ) {
                    setMerchantWorkspaceTab('entregas');
                    return;
                  }
                  setMerchantWorkspaceTab(next);
                }}
                formRef={merchantFormRef}
              />
            )}

            {/* Role 2: Approved Entregador/Motorista -> exclusively Mural bound to their own profile */}
            {isApprovedCourier && (
              <CourierBoard
                lockedCourier={currentUser}
                approvedCouriers={[currentUser]}
                pendingCouriersCount={0}
                waitingOrders={courierSafeWaitingOrders}
                orders={courierSafeOrders}
                ratings={ratings}
                customerRatings={customerRatings}
                activeCourierId={currentUser.id}
                platformPixKey={platformPixKey}
                onSelectCourier={setActiveCourierId}
                onAcceptOrder={handleAcceptOrder}
                onSendQuickNotice={handleSendCourierQuickNotice}
                onConfirmOrderCollected={handleConfirmOrderCollected}
                onMarkArrivedAtDelivery={handleMarkArrivedAtDelivery}
                onConfirmStop={handleConfirmStop}
                onCompleteOrder={handleCompleteOrder}
                onUpdateBikeRadius={handleUpdateBikeRadius}
                onToggleOnlineStatus={handleToggleOnlineStatus}
                onTestSoundAlert={handleTestSoundAlert}
                onRefreshOffers={() => handleRefreshWaitingOffers(false)}
                onUpdateCourierPixKey={handleUpdateCourierPixKey}
                onConfirmCourierPixReceipt={handleConfirmCourierPixReceipt}
                onCourierProfileUpdated={(updated) =>
                  handleAccountUpdated(
                    updated,
                    'Foto e dados do veículo atualizados no Supabase!'
                  )
                }
                onSubmitRating={handleSubmitRating}
                onSubmitCustomerDeliveryRating={
                  handleSubmitCustomerDeliveryRating
                }
              />
            )}

            {/* Role 2b: Courier awaiting document review / approval */}
            {isPendingOrBlockedCourier && (
              <section className="mx-auto max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-xs text-center space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-emerald-700">
                    {currentUser.approvalStatus === 'Em Análise de Documentos'
                      ? 'Validação Interna em Andamento (LGPD)'
                      : 'Status Cadastral'}
                  </p>
                  <h1 className="font-display text-xl font-bold text-zinc-900">
                    {currentUser.approvalStatus === 'Em Análise de Documentos'
                      ? 'Documentação em Análise'
                      : currentUser.approvalStatus === 'Bloqueado'
                      ? 'Acesso Temporariamente Bloqueado'
                      : 'Cadastro em Análise'}
                  </h1>
                  <p className="text-sm text-zinc-600 leading-relaxed">
                    {currentUser.approvalStatus === 'Em Análise de Documentos'
                      ? 'Recebemos os dados do seu veículo e seus documentos no armazenamento privado. Assim que um administrador aprovar sua conta, o mural de corridas e o selo Verificado serão liberados automaticamente.'
                      : currentUser.approvalStatus === 'Bloqueado'
                      ? 'Sua conta está bloqueada no momento. Entre em contato com a equipe Rota Justa para mais informações.'
                      : 'Seu cadastro está aguardando aprovação da equipe Rota Justa para liberar o mural de entregas.'}
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-left text-xs text-zinc-700 space-y-1.5">
                  <p>
                    <span className="text-zinc-400">Condutor:</span>{' '}
                    <strong className="text-zinc-900">{currentUser.name}</strong>
                  </p>
                  <p>
                    <span className="text-zinc-400">Status da conta:</span>{' '}
                    <span className="font-mono font-semibold text-sky-900">
                      {currentUser.accountStatusRaw ||
                        currentUser.approvalStatus}
                    </span>
                  </p>
                  {currentUser.vehicleType && (
                    <p>
                      <span className="text-zinc-400">Veículo:</span>{' '}
                      <span className="text-zinc-900">
                        {currentUser.vehicleType}
                        {currentUser.plate ? ` · Placa ${currentUser.plate}` : ''}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleRecheckPendingCourierApproval()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Verificar Aprovação</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full sm:w-auto rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    Sair
                  </button>
                </div>
              </section>
            )}

            {/* Role 3: Admin -> AdminPanel + Supervision Switch */}
            {isAdmin && adminView === 'admin' && (
              <AdminPanel
                currentAdminId={currentUser.id}
                profiles={profiles}
                orders={orders}
                ratings={ratings}
                customerRatings={customerRatings}
                platformPixKey={platformPixKey}
                isDatabaseEmpty={isDatabaseEmpty}
                isSeeding={isSeeding}
                onUpdateApproval={handleUpdateApproval}
                onReleaseVipAccess={handleReleaseVipAccess}
                onEditProfile={handleEditProfile}
                onDeleteProfile={handleDeleteProfile}
                onRefreshData={() => loadRoleWorkspaceData(currentUser, false)}
                onSeedTestData={handleSeedTestData}
                onUpdatePlatformPixKey={handleUpdatePlatformPixKey}
                onMarkRepasseDone={handleMarkAdminRepasseDone}
                onConfirmOrderCollected={handleConfirmOrderCollected}
                onSimulatePixCustody={handleSimulatePixCustody}
              />
            )}

            {isAdmin && adminView === 'lojista' && (
              <MerchantPanel
                currentEvaluatorId={activeMerchantId || currentUser.id}
                orders={orders}
                merchants={merchants}
                onlineCouriers={onlineCouriers}
                ratings={ratings}
                activeMerchantId={activeMerchantId}
                platformPixKey={platformPixKey}
                onSelectMerchant={setActiveMerchantId}
                onCreateOrder={handleCreateOrder}
                onConfirmPixPayment={handleConfirmMerchantPixPayment}
                onDispatchToCouriers={handleDispatchStorefrontOrderToCouriers}
                onConfirmOrderCollected={handleConfirmOrderCollected}
                onUpgradeOrderVehicle={handleUpgradeWaitingOrderVehicle}
                onSubmitRating={handleSubmitRating}
                onSaveStorefront={handleSaveStorefront}
                onSaveFleetVehicles={handleSaveFleetVehicles}
                onUpsertStoreProduct={handleUpsertStoreProduct}
                onToggleStoreProductActive={handleToggleStoreProductActive}
                onDeleteStoreProduct={handleDeleteStoreProduct}
                onPreviewStorefront={(id) => {
                  const target = profiles.find((p) => p.id === id);
                  if (!canAccessMerchantStorefront(target)) {
                    showToast(
                      'Vitrine pública exclusiva para contas PJ com CNPJ aprovado.'
                    );
                    return;
                  }
                  clearCheckoutSessionCache(id);
                  if (typeof window !== 'undefined') {
                    const url = new URL(window.location.href);
                    url.searchParams.delete('compra');
                    window.history.replaceState({}, '', url.toString());
                  }
                  setStorefrontInitialProductId(null);
                  setPreviewStorefrontMerchantId(id);
                }}
                onOpenOrderTracking={handleOpenAuthenticatedTracking}
                activeTab={merchantWorkspaceTab}
                onTabChange={setMerchantWorkspaceTab}
                formRef={merchantFormRef}
              />
            )}

            {isAdmin && adminView === 'entregador' && (
              <CourierBoard
                approvedCouriers={approvedCouriers}
                pendingCouriersCount={pendingCouriersCount}
                waitingOrders={courierSafeWaitingOrders}
                orders={courierSafeOrders}
                ratings={ratings}
                customerRatings={customerRatings}
                activeCourierId={activeCourierId}
                platformPixKey={platformPixKey}
                onSelectCourier={setActiveCourierId}
                onAcceptOrder={handleAcceptOrder}
                onSendQuickNotice={handleSendCourierQuickNotice}
                onConfirmOrderCollected={handleConfirmOrderCollected}
                onMarkArrivedAtDelivery={handleMarkArrivedAtDelivery}
                onConfirmStop={handleConfirmStop}
                onCompleteOrder={handleCompleteOrder}
                onUpdateBikeRadius={handleUpdateBikeRadius}
                onToggleOnlineStatus={handleToggleOnlineStatus}
                onTestSoundAlert={handleTestSoundAlert}
                onRefreshOffers={() => handleRefreshWaitingOffers(false)}
                onUpdateCourierPixKey={handleUpdateCourierPixKey}
                onConfirmCourierPixReceipt={handleConfirmCourierPixReceipt}
                onCourierProfileUpdated={(updated) =>
                  handleAccountUpdated(
                    updated,
                    'Foto e dados do veículo atualizados no Supabase!'
                  )
                }
                onSubmitRating={handleSubmitRating}
                onSubmitCustomerDeliveryRating={
                  handleSubmitCustomerDeliveryRating
                }
              />
            )}
          </>
        )}
      </main>

      <footer
        className={`border-t border-zinc-200 bg-white ${
          isCourierViewport ? 'hidden md:block' : ''
        }`}
      >
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-5 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <RotaJustaLogo variant="navbar" />
            <span aria-hidden="true">·</span>
            <span>Soluções Logísticas Inteligentes em Porto Alegre (RS)</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => setLegalModalTab('termos')}
              className="font-semibold text-zinc-600 hover:text-emerald-700"
            >
              Termos de Uso
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('privacidade')}
              className="font-semibold text-zinc-600 hover:text-emerald-700"
            >
              Política de Privacidade
            </button>
            <span className="hidden sm:inline text-zinc-400">·</span>
            <span>
              Taxa transparente por modal · 50% de desconto na taxa para bicicletas e
              veículos elétricos
            </span>
          </div>
        </div>
      </footer>

      {legalModalTab && (
        <LegalModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}

      {isAccountModalOpen && (
        <MyAccountModal
          currentUser={currentUser}
          onClose={() => setIsAccountModalOpen(false)}
          onProfileUpdated={handleAccountUpdated}
        />
      )}

      {vipInviteToken && (
        <VipInviteCompletionModal
          token={vipInviteToken}
          onClose={handleCloseVipInviteModal}
          onGoToLogin={handleCloseVipInviteModal}
          onActivationSuccess={handleVipActivationSuccess}
        />
      )}

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-emerald-200 bg-zinc-900 px-4 py-3 text-xs font-medium text-white shadow-lg ${
            isCourierViewport ? 'bottom-20 md:bottom-4' : 'bottom-4'
          }`}
        >
          <CheckCircle2
            className="h-4 w-4 text-emerald-400 shrink-0"
            aria-hidden="true"
          />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Fechar aviso"
            className="rounded p-0.5 text-zinc-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

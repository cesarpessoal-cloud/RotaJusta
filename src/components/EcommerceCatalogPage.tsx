import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { resolvePortoAlegreCoordinates } from '../constants/portoAlegre';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  authenticateOrRegisterStorefrontCustomerInSupabase,
  createDeliveryInSupabase,
  fetchDeliveryByIdWithStops,
  fetchOnlineCourierCountsByVehicleInSupabase,
  fetchPublicLandingCatalogInSupabase,
  generateConfirmationCode4Digits,
  PublicActiveStorefrontListing,
  updateDeliveryPaymentStatusInSupabase,
} from '../lib/supabaseService';
import {
  Order,
  PixPaymentMethod,
  Profile,
  StorefrontOrderSummary,
  StoreProduct,
  VehicleType,
} from '../types';
import {
  buildStructuredAddressFromProfile,
  calculateUrbanDistanceKm,
  formatFullAddressLine,
  splitCityUf,
  StructuredAddressValue,
  validateRequiredStructuredAddress,
} from '../utils/addressLookup';
import { BUSINESS_SEGMENT_PRESETS } from '../utils/businessSegments';
import { formatCpfMask, isValidCpf, onlyDigits } from '../utils/documentValidation';
import { isValidEmail, normalizeEmail } from '../utils/emailValidation';
import { formatPickupCode } from '../utils/pickupCode';
import { calculatePricing, formatBRL } from '../utils/pricing';
import { getTomorrowDateInputValue } from '../utils/schedule';
import {
  formatShortVehicleLabel,
  resolveRecommendedVehicleForCart,
} from '../utils/storefront';
import {
  createEmptyOnlineCountsByVehicle,
  OnlineCourierCountsByVehicle,
  resolveVehicleWithOnlineFallback,
  VEHICLE_CATEGORIES,
} from '../utils/vehicleCompatibility';
import { AddressAutocompleteFields } from './AddressAutocompleteFields';
import { RegProfileChoice } from './AuthScreen';
import { CourierAvatar } from './CourierAvatar';
import { PixQrCodeSettlement } from './PixQrCodeSettlement';
import { ProductImageGallery } from './ProductImageGallery';
import { RatingBadge } from './RatingWidgets';
import { RotaJustaLogo } from './RotaJustaLogo';
import {
  extractPhoneDigits,
  formatPhoneMask,
  isValidBrPhone,
} from '../utils/phoneValidation';

export interface EcommerceCatalogSelection {
  store: PublicActiveStorefrontListing;
  product: StoreProduct;
}

interface EcommerceCatalogPageProps {
  initialSelection?: EcommerceCatalogSelection | null;
  onClearInitialSelection?: () => void;
  currentUser?: Profile | null;
  onCustomerAuthenticated?: (profile: Profile) => void;
  onOpenMyPurchases?: () => void;
  onOrderCreated?: (order: Order) => void;
  onOrderUpdated?: (order: Order) => void;
  onBackToLanding: () => void;
  onOpenLogin: () => void;
  onOpenRegister: (presetChoice: RegProfileChoice) => void;
  onOpenTracking: (code?: string) => void;
  onOpenStorefront: (merchantId: string, productId?: string) => void;
}

export function EcommerceCatalogPage({
  initialSelection,
  onClearInitialSelection,
  currentUser = null,
  onCustomerAuthenticated,
  onOpenMyPurchases,
  onOrderCreated,
  onOrderUpdated,
  onBackToLanding,
  onOpenLogin,
  onOpenRegister,
  onOpenTracking,
  onOpenStorefront,
}: EcommerceCatalogPageProps) {
  const CATALOG_CHECKOUT_STORAGE_KEY = 'rotajusta_catalog_checkout_v1';
  const CATALOG_CART_STORAGE_KEY = 'rotajusta_catalog_cart_v1';

  const [storefronts, setStorefronts] = useState<
    PublicActiveStorefrontListing[]
  >([]);
  const [platformPixKey, setPlatformPixKey] = useState<string | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSegmentFilter, setSelectedSegmentFilter] =
    useState<string>('Todos');
  const [selectedStoreFilter, setSelectedStoreFilter] =
    useState<string>('Todos');
  const [vehicleFilter, setVehicleFilter] = useState<'Todos' | VehicleType>(
    'Todos'
  );

  // Live courier availability
  const [onlineCountsByVehicle, setOnlineCountsByVehicle] =
    useState<OnlineCourierCountsByVehicle>(() =>
      createEmptyOnlineCountsByVehicle()
    );
  const [isLoadingAvailability, setIsLoadingAvailability] = useState(true);

  const initialCartSnapshot = useMemo(() => {
    if (typeof window === 'undefined' || initialSelection) return null;
    try {
      const raw = window.sessionStorage.getItem('rotajusta_catalog_cart_v1');
      if (!raw) return null;
      return JSON.parse(raw) as {
        merchantId?: string | null;
        seedStore?: PublicActiveStorefrontListing | null;
        cart?: Record<string, { product: StoreProduct; quantity: number }>;
      };
    } catch {
      return null;
    }
  }, [initialSelection]);

  // Integrated Cart & Checkout
  const [cartMerchantId, setCartMerchantId] = useState<string | null>(
    () => initialCartSnapshot?.merchantId || null
  );
  const [cartSeedStore, setCartSeedStore] =
    useState<PublicActiveStorefrontListing | null>(
      () => initialCartSnapshot?.seedStore || null
    );
  const [cart, setCart] = useState<
    Record<string, { product: StoreProduct; quantity: number }>
  >(() =>
    initialCartSnapshot?.cart && typeof initialCartSnapshot.cart === 'object'
      ? initialCartSnapshot.cart
      : {}
  );
  const [pendingStoreSwitch, setPendingStoreSwitch] = useState<{
    store: PublicActiveStorefrontListing;
    product: StoreProduct;
  } | null>(null);

  const [authCustomer, setAuthCustomer] = useState<Profile | null>(
    () => currentUser
  );
  const [checkoutAuthMode, setCheckoutAuthMode] = useState<'register' | 'login'>(
    'register'
  );
  const [customerName, setCustomerName] = useState(
    () => currentUser?.name || ''
  );
  const [customerCpf, setCustomerCpf] = useState(() => {
    const d = onlyDigits(
      currentUser?.documentNumber || currentUser?.document || ''
    );
    return d.length === 11 ? formatCpfMask(d) : '';
  });
  const [customerPhone, setCustomerPhone] = useState(() =>
    currentUser?.phone ? formatPhoneMask(currentUser.phone) : ''
  );
  const [customerEmail, setCustomerEmail] = useState(
    () => currentUser?.email || ''
  );
  const [customerPin, setCustomerPin] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [isAuthenticatingCustomer, setIsAuthenticatingCustomer] =
    useState(false);
  const [customerAuthError, setCustomerAuthError] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const paymentMethod: PixPaymentMethod = 'pix_plataforma';
  const [isUsingCustomAddress, setIsUsingCustomAddress] = useState(false);
  const lastProfileAddrSigRef = useRef<string>('');
  const [destAddr, setDestAddr] = useState<StructuredAddressValue>(() =>
    buildStructuredAddressFromProfile(currentUser)
  );
  const [manualVehicle, setManualVehicle] = useState<VehicleType | null>(null);
  const [deliveryArrangement, setDeliveryArrangement] = useState<
    'imediata' | 'agendada_loja'
  >('imediata');
  const [checkoutError, setCheckoutError] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [createdOrderStore, setCreatedOrderStore] =
    useState<PublicActiveStorefrontListing | null>(null);
  const [isConfirmingPix, setIsConfirmingPix] = useState(false);
  const [pixActionError, setPixActionError] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (Object.keys(cart).length > 0 && cartMerchantId) {
        window.sessionStorage.setItem(
          CATALOG_CART_STORAGE_KEY,
          JSON.stringify({
            merchantId: cartMerchantId,
            seedStore: cartSeedStore,
            cart,
          })
        );
      } else {
        window.sessionStorage.removeItem(CATALOG_CART_STORAGE_KEY);
      }
    } catch {
      // Ignora erro de quota do sessionStorage
    }
  }, [cart, cartMerchantId, cartSeedStore]);

  const syncCatalogOrderUrlAndStorage = useCallback((orderId: string | null) => {
    if (typeof window === 'undefined') return;
    try {
      if (orderId) {
        window.sessionStorage.setItem(
          CATALOG_CHECKOUT_STORAGE_KEY,
          JSON.stringify({ orderId })
        );
      } else {
        window.sessionStorage.removeItem(CATALOG_CHECKOUT_STORAGE_KEY);
      }
    } catch {
      // Ignora erro de sessionStorage
    }
    const url = new URL(window.location.href);
    if (orderId) {
      url.searchParams.set('compra', orderId);
    } else {
      url.searchParams.delete('compra');
    }
    window.history.replaceState({}, '', url.toString());
  }, []);

  const onOrderUpdatedRef = useRef(onOrderUpdated);
  useEffect(() => {
    onOrderUpdatedRef.current = onOrderUpdated;
  }, [onOrderUpdated]);

  useEffect(() => {
    let active = true;
    const urlOrderId =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('compra')?.trim() || ''
        : '';

    if (initialSelection || !urlOrderId) {
      setCreatedOrder(null);
      setCreatedOrderStore(null);
      setPixActionError('');
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(CATALOG_CHECKOUT_STORAGE_KEY);
        }
      } catch {
        // Ignora erro de sessionStorage
      }
      if (initialSelection && urlOrderId) {
        syncCatalogOrderUrlAndStorage(null);
      }
      return;
    }

    if (!isSupabaseConfigured) return;

    void fetchDeliveryByIdWithStops(urlOrderId)
      .then((fresh) => {
        if (!active || !fresh) return;
        setCreatedOrder(fresh);
        syncCatalogOrderUrlAndStorage(fresh.id);
        onOrderUpdatedRef.current?.(fresh);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [initialSelection, syncCatalogOrderUrlAndStorage]);

  useEffect(() => {
    if (!createdOrder?.id || createdOrderStore || storefronts.length === 0) {
      return;
    }
    const matched = storefronts.find(
      (s) => s.merchantId === createdOrder.merchantId
    );
    if (matched) {
      setCreatedOrderStore(matched);
    }
  }, [createdOrder?.id, createdOrder?.merchantId, createdOrderStore, storefronts]);

  useEffect(() => {
    if (!createdOrder?.id || !isSupabaseConfigured) return;
    const orderId = createdOrder.id;
    const channel = supabase
      .channel(`rotajusta-catalog-order-${orderId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'deliveries',
          filter: `id=eq.${orderId}`,
        },
        () => {
          void fetchDeliveryByIdWithStops(orderId)
            .then((fresh) => {
              if (!fresh) return;
              setCreatedOrder((prev) => {
                const merged: Order = prev
                  ? {
                      ...fresh,
                      storefrontOrder: fresh.storefrontOrder || prev.storefrontOrder,
                      buyerEmail: fresh.buyerEmail || prev.buyerEmail,
                    }
                  : fresh;
                onOrderUpdated?.(merged);
                return merged;
              });
            })
            .catch(() => {});
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [createdOrder?.id, onOrderUpdated]);

  useEffect(() => {
    if (!currentUser) return;
    setAuthCustomer(currentUser);
    setCustomerName((prev) => prev || currentUser.name || '');
    setCustomerPhone((prev) =>
      prev || (currentUser.phone ? formatPhoneMask(currentUser.phone) : '')
    );
    setCustomerEmail((prev) => prev || currentUser.email || '');
    setCustomerCpf((prev) => {
      if (prev) return prev;
      const digits = onlyDigits(
        currentUser.documentNumber || currentUser.document || ''
      );
      return digits.length === 11 ? formatCpfMask(digits) : prev;
    });
    const addrSig = [
      currentUser.id,
      currentUser.cep || '',
      currentUser.address || '',
      currentUser.street || '',
      currentUser.addressNumber || '',
      currentUser.addressComplement || '',
      currentUser.neighborhood || '',
      currentUser.city || '',
      currentUser.uf || '',
    ].join('|');
    const hasSavedAddr = Boolean(
      currentUser.address?.trim() || currentUser.street?.trim()
    );
    if (!isUsingCustomAddress && hasSavedAddr) {
      setDestAddr((prev) => {
        if (!prev.street.trim() || lastProfileAddrSigRef.current !== addrSig) {
          lastProfileAddrSigRef.current = addrSig;
          return buildStructuredAddressFromProfile(currentUser);
        }
        return prev;
      });
    }
  }, [currentUser, isUsingCustomAddress]);

  const loadCatalog = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setIsLoadingCatalog(false);
      setIsLoadingAvailability(false);
      return;
    }
    setCatalogLoadError(null);
    try {
      const [catalogData, countsMap] = await Promise.all([
        fetchPublicLandingCatalogInSupabase(),
        fetchOnlineCourierCountsByVehicleInSupabase().catch(() =>
          createEmptyOnlineCountsByVehicle()
        ),
      ]);
      setStorefronts(catalogData.listings);
      setPlatformPixKey(catalogData.platformPixKey);
      setOnlineCountsByVehicle(countsMap);
    } catch (err) {
      setCatalogLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o catálogo completo agora.'
      );
    } finally {
      setIsLoadingCatalog(false);
      setIsLoadingAvailability(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel('rotajusta-ecommerce-catalog')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          void loadCatalog();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          void loadCatalog();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadCatalog]);

  // Apply initial item selected from "Melhores Ofertas" on Home
  useEffect(() => {
    if (!initialSelection) return;
    const { store, product } = initialSelection;
    setCreatedOrder(null);
    setCreatedOrderStore(null);
    setPixActionError('');
    setDeliveryNote('');
    syncCatalogOrderUrlAndStorage(null);
    setPendingStoreSwitch(null);
    setCheckoutError('');
    setCartMerchantId(store.merchantId);
    setCartSeedStore(store);
    setCart({
      [product.id]: {
        product,
        quantity: 1,
      },
    });
    onClearInitialSelection?.();
  }, [initialSelection, onClearInitialSelection, syncCatalogOrderUrlAndStorage]);

  // Dynamic segment/category chips: standard presets + any custom segment found in active stores or products
  const segmentFilterOptions = useMemo(() => {
    const seenLower = new Map<string, string>();
    const countsByLower = new Map<string, number>();

    for (const store of storefronts) {
      for (const product of store.activeProducts) {
        const rawSeg = (
          product.category ||
          store.businessSegment ||
          ''
        ).trim();
        if (!rawSeg) continue;
        const lower = rawSeg.toLowerCase();
        if (!seenLower.has(lower)) {
          seenLower.set(lower, rawSeg);
        }
        countsByLower.set(lower, (countsByLower.get(lower) || 0) + 1);
      }
    }

    const ordered: Array<{ label: string; count: number; isCustom: boolean }> =
      [];
    const addedLower = new Set<string>();

    for (const preset of BUSINESS_SEGMENT_PRESETS) {
      const lower = preset.toLowerCase();
      addedLower.add(lower);
      ordered.push({
        label: preset,
        count: countsByLower.get(lower) || 0,
        isCustom: false,
      });
    }

    for (const [lower, originalLabel] of seenLower.entries()) {
      if (!addedLower.has(lower)) {
        addedLower.add(lower);
        ordered.push({
          label: originalLabel,
          count: countsByLower.get(lower) || 0,
          isCustom: true,
        });
      }
    }

    return ordered;
  }, [storefronts]);

  const totalActiveProductsCount = useMemo(
    () =>
      storefronts.reduce(
        (sum, store) => sum + store.activeProducts.length,
        0
      ),
    [storefronts]
  );

  const filteredCatalogItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const segFilterLower = selectedSegmentFilter.trim().toLowerCase();
    const items: Array<{
      store: PublicActiveStorefrontListing;
      product: StoreProduct;
      resolvedSegment: string;
    }> = [];

    for (const store of storefronts) {
      if (
        selectedStoreFilter !== 'Todos' &&
        store.merchantId !== selectedStoreFilter
      ) {
        continue;
      }

      for (const product of store.activeProducts) {
        const resolvedSegment = (
          product.category ||
          store.businessSegment ||
          ''
        ).trim();

        if (
          selectedSegmentFilter !== 'Todos' &&
          resolvedSegment.toLowerCase() !== segFilterLower
        ) {
          continue;
        }

        if (
          vehicleFilter !== 'Todos' &&
          product.recommendedVehicle !== vehicleFilter
        ) {
          continue;
        }

        if (q) {
          const matchesQuery =
            product.name.toLowerCase().includes(q) ||
            product.description.toLowerCase().includes(q) ||
            store.storeName.toLowerCase().includes(q) ||
            store.neighborhood.toLowerCase().includes(q) ||
            resolvedSegment.toLowerCase().includes(q);
          if (!matchesQuery) continue;
        }

        items.push({ store, product, resolvedSegment });
      }
    }

    return items;
  }, [
    storefronts,
    selectedStoreFilter,
    selectedSegmentFilter,
    vehicleFilter,
    searchQuery,
  ]);

  const activeCartStore = useMemo(
    () =>
      storefronts.find((s) => s.merchantId === cartMerchantId) ||
      (cartSeedStore && cartSeedStore.merchantId === cartMerchantId
        ? cartSeedStore
        : null),
    [storefronts, cartMerchantId, cartSeedStore]
  );

  const cartItems = useMemo(() => Object.values(cart), [cart]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.quantity, 0),
    [cartItems]
  );

  const cartProductsSubtotal = useMemo(
    () =>
      Number(
        cartItems
          .reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0)
          .toFixed(2)
      ),
    [cartItems]
  );

  const cartRecommendedVehicle = useMemo(
    () => resolveRecommendedVehicleForCart(cartItems),
    [cartItems]
  );

  const cartAllowedVehicles = useMemo(() => {
    const startIdx = VEHICLE_CATEGORIES.indexOf(cartRecommendedVehicle);
    return startIdx >= 0
      ? VEHICLE_CATEGORIES.slice(startIdx)
      : VEHICLE_CATEGORIES;
  }, [cartRecommendedVehicle]);

  useEffect(() => {
    setManualVehicle((prev) => {
      if (!prev) return null;
      if (!cartAllowedVehicles.includes(prev)) return null;
      if (!isLoadingAvailability && (onlineCountsByVehicle[prev] || 0) === 0) {
        return null;
      }
      return prev;
    });
  }, [cartAllowedVehicles, onlineCountsByVehicle, isLoadingAvailability]);

  const cartVehicleAvailability = useMemo(
    () =>
      resolveVehicleWithOnlineFallback({
        preferredVehicle: manualVehicle || cartRecommendedVehicle,
        onlineCounts: onlineCountsByVehicle,
        allowedVehicles: cartAllowedVehicles,
      }),
    [
      manualVehicle,
      cartRecommendedVehicle,
      onlineCountsByVehicle,
      cartAllowedVehicles,
    ]
  );

  const cartEffectiveVehicle = isLoadingAvailability
    ? manualVehicle || cartRecommendedVehicle
    : cartVehicleAvailability.selectedVehicle;

  const isAnyOnlineAvailable = cartVehicleAvailability.totalOnlineAll > 0;
  const mustOfferScheduledFallback =
    !isLoadingAvailability &&
    (cartVehicleAvailability.totalOnlineAll === 0 ||
      !cartVehicleAvailability.hasAnyAvailableInAllowed);

  useEffect(() => {
    if (mustOfferScheduledFallback) {
      setDeliveryArrangement('agendada_loja');
    } else {
      setDeliveryArrangement('imediata');
    }
  }, [mustOfferScheduledFallback]);

  const hasDestFilled = Boolean(
    destAddr.street.trim() || destAddr.neighborhood.trim()
  );

  const cartDistanceKm = useMemo(() => {
    if (!activeCartStore || !hasDestFilled) return 3.0;
    const destLine = formatFullAddressLine(destAddr);
    const destNb = destAddr.neighborhood.trim() || 'Centro Histórico';
    const destCoords =
      destAddr.lat !== undefined && destAddr.lng !== undefined
        ? { lat: destAddr.lat, lng: destAddr.lng }
        : resolvePortoAlegreCoordinates(destLine, destNb, 1);

    return calculateUrbanDistanceKm(
      activeCartStore.storeLat,
      activeCartStore.storeLng,
      destCoords.lat,
      destCoords.lng
    );
  }, [activeCartStore, hasDestFilled, destAddr]);

  const cartFreightPricing = useMemo(
    () =>
      calculatePricing(
        'rapida',
        cartDistanceKm,
        1,
        undefined,
        cartEffectiveVehicle
      ),
    [cartDistanceKm, cartEffectiveVehicle]
  );

  const cartGrandTotal = useMemo(
    () =>
      Number((cartProductsSubtotal + cartFreightPricing.grossTotal).toFixed(2)),
    [cartProductsSubtotal, cartFreightPricing.grossTotal]
  );

  const handleAddProductToCart = (
    store: PublicActiveStorefrontListing,
    product: StoreProduct
  ) => {
    const wasShowingReceipt = Boolean(createdOrder);
    setCheckoutError('');
    setPixActionError('');
    if (wasShowingReceipt) {
      setDeliveryNote('');
    }
    setCreatedOrder(null);
    setCreatedOrderStore(null);
    syncCatalogOrderUrlAndStorage(null);

    if (
      cartMerchantId &&
      cartMerchantId !== store.merchantId &&
      Object.keys(cart).length > 0
    ) {
      setPendingStoreSwitch({ store, product });
      document
        .getElementById('catalogo-checkout-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    setPendingStoreSwitch(null);
    setCartMerchantId(store.merchantId);
    setCartSeedStore(store);
    setCart((prev) => {
      const existing = prev[product.id];
      return {
        ...prev,
        [product.id]: {
          product,
          quantity: existing ? existing.quantity + 1 : 1,
        },
      };
    });
  };

  const handleConfirmStoreSwitch = () => {
    if (!pendingStoreSwitch) return;
    const { store, product } = pendingStoreSwitch;
    setCartMerchantId(store.merchantId);
    setCartSeedStore(store);
    setCart({
      [product.id]: {
        product,
        quantity: 1,
      },
    });
    setPendingStoreSwitch(null);
    setCheckoutError('');
  };

  const handleUpdateCartQuantity = (productId: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[productId];
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        if (Object.keys(copy).length === 0) {
          setCartMerchantId(null);
          setCartSeedStore(null);
        }
        return copy;
      }
      return {
        ...prev,
        [productId]: {
          ...existing,
          quantity: nextQty,
        },
      };
    });
  };

  const handleQuickCustomerLogin = async () => {
    setCustomerAuthError('');
    setCheckoutError('');
    if (!isValidBrPhone(loginPhone)) {
      setCustomerAuthError(
        'Informe seu WhatsApp cadastrado com DDD (10 ou 11 dígitos).'
      );
      return;
    }
    if (!/^\d{4}$/.test(loginPin.trim())) {
      setCustomerAuthError('Digite seu PIN de 4 dígitos para entrar.');
      return;
    }

    setIsAuthenticatingCustomer(true);
    try {
      const profile = await authenticateOrRegisterStorefrontCustomerInSupabase({
        mode: 'login',
        phone: loginPhone,
        accessPin: loginPin,
      });
      setAuthCustomer(profile);
      setCustomerName(profile.name || '');
      setCustomerPhone(profile.phone ? formatPhoneMask(profile.phone) : '');
      setCustomerEmail(profile.email || '');
      const docDigits = onlyDigits(
        profile.documentNumber || profile.document || ''
      );
      if (docDigits.length === 11) {
        setCustomerCpf(formatCpfMask(docDigits));
      }
      if (profile.address?.trim() || profile.street?.trim()) {
        setIsUsingCustomAddress(false);
        setDestAddr(buildStructuredAddressFromProfile(profile));
      }
      setLoginPin('');
      onCustomerAuthenticated?.(profile);
    } catch (err) {
      setCustomerAuthError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar seu acesso.'
      );
    } finally {
      setIsAuthenticatingCustomer(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    setCustomerAuthError('');

    if (!activeCartStore || cartItems.length === 0) {
      setCheckoutError(
        'Adicione pelo menos 1 produto ao carrinho antes de fechar o pedido.'
      );
      return;
    }

    let verifiedCustomer: Profile | null = authCustomer;
    let effectiveDestAddr: StructuredAddressValue = destAddr;

    if (!verifiedCustomer) {
      if (checkoutAuthMode === 'login') {
        if (!isValidBrPhone(loginPhone) || !/^\d{4}$/.test(loginPin.trim())) {
          setCheckoutError(
            'Entre com seu WhatsApp e PIN de 4 dígitos ou preencha o Cadastro Expresso antes de gerar o PIX.'
          );
          return;
        }
        setIsSubmittingOrder(true);
        try {
          verifiedCustomer =
            await authenticateOrRegisterStorefrontCustomerInSupabase({
              mode: 'login',
              phone: loginPhone,
              accessPin: loginPin,
            });
          setAuthCustomer(verifiedCustomer);
          setCustomerName(verifiedCustomer.name || '');
          setCustomerPhone(
            verifiedCustomer.phone ? formatPhoneMask(verifiedCustomer.phone) : ''
          );
          setCustomerEmail(verifiedCustomer.email || '');
          const docDigits = onlyDigits(
            verifiedCustomer.documentNumber || verifiedCustomer.document || ''
          );
          if (docDigits.length === 11) {
            setCustomerCpf(formatCpfMask(docDigits));
          }
          if (
            !isUsingCustomAddress &&
            !destAddr.street.trim() &&
            (verifiedCustomer.address?.trim() || verifiedCustomer.street?.trim())
          ) {
            effectiveDestAddr =
              buildStructuredAddressFromProfile(verifiedCustomer);
            setDestAddr(effectiveDestAddr);
          }
          onCustomerAuthenticated?.(verifiedCustomer);
        } catch (err) {
          setCheckoutError(
            err instanceof Error
              ? err.message
              : 'Não foi possível entrar na sua conta.'
          );
          setIsSubmittingOrder(false);
          return;
        }

        const loginAddrErr =
          validateRequiredStructuredAddress(effectiveDestAddr);
        if (loginAddrErr) {
          setCheckoutError(`Endereço de entrega incompleto: ${loginAddrErr}`);
          setIsSubmittingOrder(false);
          return;
        }
      } else {
        const cleanName = customerName.trim();
        if (cleanName.length < 3 || !/\s+/.test(cleanName)) {
          setCheckoutError(
            'Cadastro obrigatório: informe seu Nome Completo (nome e sobrenome) antes de gerar o PIX.'
          );
          return;
        }
        if (!isValidCpf(customerCpf)) {
          setCheckoutError(
            'Cadastro obrigatório: informe um CPF válido com 11 dígitos antes de gerar o PIX.'
          );
          return;
        }
        if (!isValidBrPhone(customerPhone)) {
          setCheckoutError(
            'Cadastro obrigatório: informe seu WhatsApp com DDD (10 ou 11 dígitos).'
          );
          return;
        }
        if (!isValidEmail(customerEmail)) {
          setCheckoutError(
            'Cadastro obrigatório: informe um endereço de E-mail válido.'
          );
          return;
        }
        if (!/^\d{4}$/.test(customerPin.trim())) {
          setCheckoutError(
            'Cadastro obrigatório: crie um PIN de 4 dígitos para acessar "Minhas Compras".'
          );
          return;
        }
        const regAddrErr = validateRequiredStructuredAddress(effectiveDestAddr);
        if (regAddrErr) {
          setCheckoutError(`Cadastro obrigatório: ${regAddrErr}`);
          return;
        }

        const formattedRegAddress = formatFullAddressLine(effectiveDestAddr);
        const regNb = effectiveDestAddr.neighborhood.trim() || 'Porto Alegre';
        const regCityUf = splitCityUf(effectiveDestAddr.cityUf);

        setIsSubmittingOrder(true);
        try {
          verifiedCustomer =
            await authenticateOrRegisterStorefrontCustomerInSupabase({
              mode: 'register',
              fullName: cleanName,
              cpf: customerCpf,
              phone: customerPhone,
              email: customerEmail,
              address: formattedRegAddress,
              neighborhood: regNb,
              cep: effectiveDestAddr.cep.trim(),
              street: effectiveDestAddr.street.trim(),
              addressNumber: effectiveDestAddr.number.trim(),
              addressComplement:
                effectiveDestAddr.complement.trim() || undefined,
              city: regCityUf.city,
              uf: regCityUf.uf,
              accessPin: customerPin.trim(),
            });
          setAuthCustomer(verifiedCustomer);
          onCustomerAuthenticated?.(verifiedCustomer);
        } catch (err) {
          setCheckoutError(
            err instanceof Error
              ? err.message
              : 'Não foi possível concluir seu cadastro expresso.'
          );
          setIsSubmittingOrder(false);
          return;
        }
      }
    } else {
      const activeName = (customerName || verifiedCustomer.name).trim();
      const activePhone = (customerPhone || verifiedCustomer.phone).trim();
      if (!activeName) {
        setCheckoutError('Informe seu nome completo para a entrega.');
        return;
      }
      if (!isValidBrPhone(activePhone) && activePhone.toLowerCase() !== 'admin') {
        setCheckoutError(
          'Informe um WhatsApp válido com DDD (10 ou 11 dígitos).'
        );
        return;
      }
      const loggedAddrErr =
        validateRequiredStructuredAddress(effectiveDestAddr);
      if (loggedAddrErr) {
        setCheckoutError(`Endereço de entrega obrigatório: ${loggedAddrErr}`);
        return;
      }
    }

    const formattedDestAddress = formatFullAddressLine(effectiveDestAddr);
    const destNb = effectiveDestAddr.neighborhood.trim() || 'Porto Alegre';

    const buyerName = (customerName || verifiedCustomer.name).trim();
    const buyerPhone = (customerPhone || verifiedCustomer.phone).trim();
    const buyerEmail = normalizeEmail(
      customerEmail || verifiedCustomer.email || ''
    );

    const destCoords =
      effectiveDestAddr.lat !== undefined && effectiveDestAddr.lng !== undefined
        ? { lat: effectiveDestAddr.lat, lng: effectiveDestAddr.lng }
        : resolvePortoAlegreCoordinates(formattedDestAddress, destNb, 1);

    const storefrontOrder: StorefrontOrderSummary = {
      items: cartItems.map((entry) => ({
        productId: entry.product.id,
        name: entry.product.name,
        quantity: entry.quantity,
        unitPrice: entry.product.price,
        lineTotal: Number((entry.product.price * entry.quantity).toFixed(2)),
      })),
      productsSubtotal: cartProductsSubtotal,
      freightTotal: cartFreightPricing.grossTotal,
      grandTotal: cartGrandTotal,
      customerId: verifiedCustomer.id,
      customerName: buyerName,
      customerPhone: buyerPhone || undefined,
      customerEmail: buyerEmail || undefined,
    };

    const isScheduledWithStore =
      mustOfferScheduledFallback && deliveryArrangement === 'agendada_loja';
    const noteCombined = [
      effectiveDestAddr.complement.trim(),
      isScheduledWithStore ? 'Entrega agendada / Combinar com a loja' : '',
      deliveryNote.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

    const newOrderId = crypto.randomUUID();
    const stopId = crypto.randomUUID();
    const tomorrowDate = getTomorrowDateInputValue();
    const cleanBuyerCpf = onlyDigits(
      customerCpf || verifiedCustomer.documentNumber || verifiedCustomer.document || ''
    );

    const newOrder: Order = {
      id: newOrderId,
      code: formatPickupCode(newOrderId),
      type: 'rapida',
      requestedVehicle: cartEffectiveVehicle,
      flowDirection: 'enviar',
      pickupSchedule: isScheduledWithStore
        ? {
            mode: 'agendada',
            readyAt: `${tomorrowDate}T09:00`,
            deadlineAt: `${tomorrowDate}T18:00`,
          }
        : { mode: 'imediata' },
      merchantId: activeCartStore.merchantId,
      merchantName: activeCartStore.storeName,
      buyerId: verifiedCustomer.id,
      buyerCpf: cleanBuyerCpf || undefined,
      buyerPhone: buyerPhone || undefined,
      buyerEmail: buyerEmail || undefined,
      pickupAddress: activeCartStore.storeAddress,
      pickupNeighborhood: activeCartStore.neighborhood,
      pickupLat: activeCartStore.storeLat,
      pickupLng: activeCartStore.storeLng,
      destinationNeighborhood: destNb,
      distanceKm: cartDistanceKm,
      packageCount: 1,
      storefrontOrder,
      stops: [
        {
          id: stopId,
          pickupCode: formatPickupCode(stopId),
          sequence: 1,
          address: formattedDestAddress,
          neighborhood: destNb,
          expectedRecipient: buyerName,
          recipientNote: noteCombined,
          lat: destCoords.lat,
          lng: destCoords.lng,
          delivered: false,
        },
      ],
      grossTotal: cartFreightPricing.grossTotal,
      standardPlatformFee: cartFreightPricing.standardPlatformFee,
      basePayout: cartFreightPricing.basePayout,
      status: 'Aguardando',
      paymentMethod,
      paymentStatus: 'pendente_pagamento',
      financialStatus: 'aguardando_pagamento',
      confirmationCode: generateConfirmationCode4Digits(),
      storePayout: storefrontOrder.productsSubtotal,
      courierSplitPayout: cartFreightPricing.basePayout,
      platformCommission: cartFreightPricing.standardPlatformFee,
      createdAt: new Date().toISOString(),
    };

    setIsSubmittingOrder(true);
    try {
      const savedOrder = await createDeliveryInSupabase(newOrder);
      const enrichedOrder: Order = {
        ...savedOrder,
        buyerId: savedOrder.buyerId || verifiedCustomer.id,
        buyerCpf: savedOrder.buyerCpf || cleanBuyerCpf || undefined,
        buyerPhone: savedOrder.buyerPhone || buyerPhone || undefined,
        buyerEmail: savedOrder.buyerEmail || buyerEmail || undefined,
        confirmationCode: savedOrder.confirmationCode || newOrder.confirmationCode,
        storefrontOrder: savedOrder.storefrontOrder || storefrontOrder,
      };
      setCreatedOrder(enrichedOrder);
      setCreatedOrderStore(activeCartStore);
      syncCatalogOrderUrlAndStorage(enrichedOrder.id);
      setCart({});
      setCartMerchantId(null);
      setCartSeedStore(null);
      onOrderCreated?.(enrichedOrder);
      onOrderUpdated?.(enrichedOrder);
      setPendingStoreSwitch(null);
      document
        .getElementById('catalogo-checkout-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'Não foi possível finalizar o pedido agora.'
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleConfirmPixSent = async () => {
    if (!createdOrder) return;
    setIsConfirmingPix(true);
    setPixActionError('');
    try {
      const updated = await updateDeliveryPaymentStatusInSupabase(
        createdOrder.id,
        'pago_lojista',
        undefined,
        createdOrder
      );
      const merged: Order = {
        ...updated,
        buyerId: updated.buyerId || createdOrder.buyerId,
        buyerCpf: updated.buyerCpf || createdOrder.buyerCpf,
        buyerPhone: updated.buyerPhone || createdOrder.buyerPhone,
        buyerEmail: updated.buyerEmail || createdOrder.buyerEmail,
        confirmationCode:
          updated.confirmationCode || createdOrder.confirmationCode,
        storefrontOrder: updated.storefrontOrder || createdOrder.storefrontOrder,
      };
      setCreatedOrder(merged);
      syncCatalogOrderUrlAndStorage(merged.id);
      onOrderCreated?.(merged);
      onOrderUpdated?.(merged);
    } catch (err) {
      setPixActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar o pagamento PIX no Supabase.'
      );
    } finally {
      setIsConfirmingPix(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      {/* Cabeçalho do Catálogo Completo / E-Commerce */}
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Voltar ao Início</span>
              <span className="sm:hidden">Início</span>
            </button>

            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center shrink-0"
            >
              <RotaJustaLogo variant="navbar" />
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenTracking()}
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 whitespace-nowrap shrink-0"
            >
              <MapPin className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Rastrear Pedido</span>
            </button>

            {authCustomer && onOpenMyPurchases ? (
              <button
                type="button"
                onClick={onOpenMyPurchases}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Minhas Compras</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-400 bg-white px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-900 shadow-2xs transition-colors hover:border-zinc-500 hover:bg-zinc-100 whitespace-nowrap shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5 text-zinc-700 shrink-0" aria-hidden="true" />
                  <span>Entrar</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenRegister('pf_solicitante')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cadastre-se</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 space-y-6">
        {/* Hero compacto do Catálogo Completo + Barra de Busca + Filtros por Segmento */}
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex justify-center">
            <RotaJustaLogo variant="hero" />
          </div>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1.5 max-w-2xl">
              <p className="text-xs font-semibold text-emerald-700">
                E-Commerce Local · Porto Alegre (RS)
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
                Catálogo Completo e Melhores Ofertas
              </h1>
              <p className="text-sm text-zinc-600">
                Compre direto de lojas parceiras do seu bairro com cálculo
                automático de entrega RotaJusta pelo CEP, pagamento via Pix e
                código de rastreamento{' '}
                <span className="font-mono font-semibold text-zinc-900">
                  #RS-XXXX
                </span>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600 shrink-0">
              <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                {totalActiveProductsCount} produto(s) ativo(s)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                {storefronts.length} loja(s) parceira(s)
              </span>
            </div>
          </div>

          {/* Barra de busca + Filtro de loja + Filtro rápido de veículo */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-center">
            <div className="relative md:col-span-6">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar produto, loja, bairro ou segmento..."
                aria-label="Buscar produtos no catálogo completo"
                className="w-full rounded-xl border border-zinc-300 bg-zinc-50 pl-10 pr-9 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filtrar por loja parceira"
                value={selectedStoreFilter}
                onChange={(e) => setSelectedStoreFilter(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs sm:text-sm font-medium text-zinc-800 focus:border-emerald-600 focus:outline-none"
              >
                <option value="Todos">
                  Todas as lojas ({storefronts.length})
                </option>
                {storefronts.map((s) => (
                  <option key={s.merchantId} value={s.merchantId}>
                    {s.storeName} ({s.neighborhood})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filtrar por veículo recomendado"
                value={vehicleFilter}
                onChange={(e) =>
                  setVehicleFilter(e.target.value as 'Todos' | VehicleType)
                }
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs sm:text-sm font-medium text-zinc-800 focus:border-emerald-600 focus:outline-none"
              >
                <option value="Todos">Todos os modais de entrega</option>
                {VEHICLE_CATEGORIES.map((v) => (
                  <option key={v} value={v}>
                    Entrega: {formatShortVehicleLabel(v)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filtro horizontal por Segmento / Categoria */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Filtrar por Segmento / Categoria
            </span>
            <div
              role="group"
              aria-label="Filtro rápido por segmento de negócio"
              className="flex items-center gap-2 overflow-x-auto pb-1"
            >
              <button
                type="button"
                onClick={() => setSelectedSegmentFilter('Todos')}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  selectedSegmentFilter === 'Todos'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                Todos ({totalActiveProductsCount})
              </button>

              {segmentFilterOptions.map((seg) => {
                const isSelected =
                  selectedSegmentFilter.toLowerCase() ===
                  seg.label.toLowerCase();
                return (
                  <button
                    key={seg.label}
                    type="button"
                    onClick={() => setSelectedSegmentFilter(seg.label)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : seg.count > 0
                        ? 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-500 hover:bg-zinc-100'
                    }`}
                  >
                    {seg.label}
                    {seg.count > 0 ? ` (${seg.count})` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {isLoadingCatalog ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-14 flex flex-col items-center justify-center gap-3 text-sm text-zinc-600">
            <Loader2
              className="h-6 w-6 animate-spin text-emerald-600"
              aria-hidden="true"
            />
            <span>Carregando catálogo completo e lojas parceiras...</span>
          </div>
        ) : catalogLoadError ? (
          <div className="rounded-2xl border border-amber-200 bg-white p-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle
                className="h-4 w-4 text-amber-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{catalogLoadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap shrink-0"
            >
              Tentar novamente
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
            {/* Coluna Esquerda: Grade de Produtos Ativos */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-600">
                <span>
                  Exibindo{' '}
                  <strong className="font-mono text-zinc-900 tabular-nums">
                    {filteredCatalogItems.length}
                  </strong>{' '}
                  produto(s)
                  {selectedSegmentFilter !== 'Todos'
                    ? ` em "${selectedSegmentFilter}"`
                    : ''}
                </span>
                {(searchQuery ||
                  selectedSegmentFilter !== 'Todos' ||
                  selectedStoreFilter !== 'Todos' ||
                  vehicleFilter !== 'Todos') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedSegmentFilter('Todos');
                      setSelectedStoreFilter('Todos');
                      setVehicleFilter('Todos');
                    }}
                    className="font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>

              {filteredCatalogItems.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center space-y-4">
                  <Store
                    className="mx-auto h-9 w-9 text-zinc-300"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="font-display text-lg font-bold text-zinc-900">
                      {storefronts.length === 0
                        ? 'As lojas parceiras ainda estão publicando seus primeiros produtos'
                        : 'Nenhum produto encontrado com esses filtros'}
                    </p>
                    <p className="text-xs sm:text-sm text-zinc-600 max-w-md mx-auto">
                      {storefronts.length === 0
                        ? 'Tem um comércio em Porto Alegre? Cadastre sua loja gratuitamente para publicar seus produtos aqui.'
                        : 'Limpe a busca ou selecione outro segmento para visualizar mais ofertas disponíveis.'}
                    </p>
                  </div>
                  {storefronts.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedSegmentFilter('Todos');
                        setSelectedStoreFilter('Todos');
                        setVehicleFilter('Todos');
                      }}
                      className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
                    >
                      Ver todos os produtos ({totalActiveProductsCount})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenRegister('pj_lojista')}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700"
                    >
                      <Store className="h-4 w-4" aria-hidden="true" />
                      <span>Cadastrar Minha Loja / Vitrine</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {filteredCatalogItems.map(
                    ({ store, product, resolvedSegment }) => {
                      const inCart =
                        cartMerchantId === store.merchantId
                          ? cart[product.id]
                          : undefined;

                      return (
                        <article
                          key={`${store.merchantId}-${product.id}`}
                          className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white overflow-hidden transition-transform duration-150 hover:-translate-y-0.5"
                        >
                          <div>
                            <ProductImageGallery
                              productName={product.name}
                              imageUrl={product.imageUrl}
                              images={product.images}
                            />

                            <div className="p-4 space-y-2">
                              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenStorefront(
                                      store.merchantId,
                                      product.id
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 hover:underline truncate text-left"
                                  title={`Abrir vitrine completa de ${store.storeName}`}
                                >
                                  <CourierAvatar
                                    name={store.storeName}
                                    avatarUrl={store.storeLogoUrl}
                                    variant="store"
                                    size="xs"
                                  />
                                  <span className="truncate">
                                    {store.storeName}
                                  </span>
                                </button>
                                <span className="text-zinc-400 shrink-0">
                                  {store.neighborhood}
                                </span>
                              </div>

                              <h2 className="font-display text-base font-bold text-zinc-950 leading-snug line-clamp-1">
                                {product.name}
                              </h2>

                              {product.description && (
                                <p className="text-xs text-zinc-600 line-clamp-2 leading-relaxed">
                                  {product.description}
                                </p>
                              )}

                              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-zinc-500">
                                <span className="truncate">
                                  {resolvedSegment
                                    ? `${resolvedSegment} · `
                                    : ''}
                                  {formatShortVehicleLabel(
                                    product.recommendedVehicle
                                  )}
                                </span>
                                {store.ratingCount ? (
                                  <RatingBadge
                                    avg={store.ratingAvg}
                                    count={store.ratingCount}
                                    compact
                                  />
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-zinc-100 bg-zinc-50/50 px-4 py-3">
                            <span className="font-mono text-base font-bold text-zinc-950 tabular-nums">
                              {formatBRL(product.price)}
                            </span>

                            {inCart ? (
                              <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 p-1">
                                <button
                                  type="button"
                                  aria-label={`Diminuir quantidade de ${product.name}`}
                                  onClick={() =>
                                    handleUpdateCartQuantity(product.id, -1)
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-zinc-800 hover:bg-zinc-100"
                                >
                                  <Minus
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </button>
                                <span className="w-6 text-center font-mono text-xs font-bold text-emerald-900 tabular-nums">
                                  {inCart.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Aumentar quantidade de ${product.name}`}
                                  onClick={() =>
                                    handleUpdateCartQuantity(product.id, 1)
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                                >
                                  <Plus
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddProductToCart(store, product)
                                }
                                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                              >
                                <Plus
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Adicionar</span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    }
                  )}
                </div>
              )}
            </div>

            {/* Coluna Direita: Carrinho + Cálculo de Frete + Checkout Pix */}
            <aside
              id="catalogo-checkout-panel"
              className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 lg:sticky lg:top-20 scroll-mt-24 shadow-xs"
            >
              {createdOrder ? (
                (() => {
                  const summary = createdOrder.storefrontOrder;
                  const isPlatformPix =
                    createdOrder.paymentMethod === 'pix_plataforma';
                  const pixKeyToUse = isPlatformPix
                    ? platformPixKey
                    : createdOrderStore?.storePixKey || platformPixKey;
                  const pixRecipient =
                    isPlatformPix || !createdOrderStore?.storePixKey
                      ? 'RotaJusta Porto Alegre'
                      : createdOrder.merchantName;
                  const isScheduledOrder =
                    createdOrder.pickupSchedule?.mode === 'agendada';

                  const isPaymentConfirmed =
                    createdOrder.financialStatus === 'retido_em_custodia' ||
                    createdOrder.financialStatus === 'liberado_split' ||
                    createdOrder.paymentStatus === 'pago_lojista' ||
                    createdOrder.paymentStatus === 'repassado';

                  return (
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2 border-b border-zinc-100 pb-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <CourierAvatar
                            name={createdOrder.merchantName}
                            avatarUrl={createdOrderStore?.storeLogoUrl}
                            variant="store"
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold ${
                                isPaymentConfirmed
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {isPaymentConfirmed
                                ? 'Pedido Confirmado — Pagamento em Custódia'
                                : `Aguardando Pagamento PIX (${createdOrder.code})`}
                            </p>
                            <h2 className="font-display text-lg font-bold text-zinc-950 truncate">
                              {createdOrder.merchantName}
                            </h2>
                            <p className="text-xs text-zinc-600">
                              Entrega para {createdOrder.stops[0]?.address} (
                              {createdOrder.stops[0]?.neighborhood})
                            </p>
                          {isScheduledOrder && (
                            <p className="mt-1 inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              <CalendarClock
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                Entrega agendada / Combinar com a loja
                              </span>
                            </p>
                          )}
                          </div>
                        </div>
                        <span className="rounded-lg bg-zinc-950 px-2.5 py-1 font-mono text-xs font-black text-white shrink-0">
                          {createdOrder.code}
                        </span>
                      </div>

                      {summary && (
                        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2 text-xs">
                          <ul className="divide-y divide-zinc-200/70">
                            {summary.items.map((item) => (
                              <li
                                key={item.productId}
                                className="flex items-center justify-between py-1"
                              >
                                <span className="text-zinc-800">
                                  <strong className="font-mono">
                                    {item.quantity}x
                                  </strong>{' '}
                                  {item.name}
                                </span>
                                <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                                  {formatBRL(item.lineTotal)}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <div className="border-t border-zinc-200 pt-2 space-y-1">
                            <div className="flex justify-between text-zinc-600">
                              <span>Subtotal produtos</span>
                              <span className="font-mono tabular-nums">
                                {formatBRL(summary.productsSubtotal)}
                              </span>
                            </div>
                            <div className="flex justify-between text-zinc-600">
                              <span>
                                Frete ({createdOrder.distanceKm ?? 3} km ·{' '}
                                {formatShortVehicleLabel(
                                  createdOrder.requestedVehicle || 'Moto'
                                )}
                                )
                              </span>
                              <span className="font-mono tabular-nums">
                                {formatBRL(summary.freightTotal)}
                              </span>
                            </div>
                            <div className="flex justify-between text-sm font-bold text-zinc-950 pt-1">
                              <span>Total</span>
                              <span className="font-mono text-emerald-700 tabular-nums">
                                {formatBRL(summary.grandTotal)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {pixActionError && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                          <AlertTriangle
                            className="h-4 w-4 text-red-600 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{pixActionError}</span>
                        </div>
                      )}

                      <PixQrCodeSettlement
                        orderCode={createdOrder.code}
                        amount={summary?.grandTotal ?? createdOrder.grossTotal}
                        recipientName={pixRecipient}
                        pixKey={pixKeyToUse}
                        paymentStatus={createdOrder.paymentStatus}
                        viewerRole="merchant"
                        isConfirming={isConfirmingPix}
                        onConfirmAction={handleConfirmPixSent}
                        confirmButtonLabel="Confirmar Pagamento Pix Enviado"
                      />

                      {createdOrder.confirmationCode && (
                        <div
                          className={`print:hidden rounded-lg border-2 p-3 space-y-1 text-xs ${
                            isPaymentConfirmed
                              ? 'border-emerald-400 bg-emerald-50'
                              : 'border-amber-300 bg-amber-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-extrabold uppercase ${
                                isPaymentConfirmed
                                  ? 'text-emerald-950'
                                  : 'text-amber-950'
                              }`}
                            >
                              CÓDIGO DE CONFIRMAÇÃO DE ENTREGA:
                            </span>
                            <span
                              className={`rounded-md border bg-white px-2.5 py-1 font-mono text-base font-black tracking-[0.22em] ${
                                isPaymentConfirmed
                                  ? 'border-emerald-500 text-emerald-800'
                                  : 'border-amber-500 text-amber-900'
                              }`}
                            >
                              {createdOrder.confirmationCode}
                            </span>
                          </div>
                          <p
                            className={`text-[11px] ${
                              isPaymentConfirmed
                                ? 'text-emerald-900'
                                : 'text-amber-900'
                            }`}
                          >
                            {isPaymentConfirmed
                              ? 'Informe ao entregador somente no ato do recebimento para liberar o pagamento.'
                              : 'Código gerado e salvo! Confirme o PIX para enviar para preparo na loja e informe este código somente ao receber.'}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenTracking(createdOrder.code)}
                          className="min-h-[42px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <MapPin className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Acompanhar Entrega ({createdOrder.code})
                          </span>
                        </button>
                        {onOpenMyPurchases && authCustomer && (
                          <button
                            type="button"
                            onClick={onOpenMyPurchases}
                            className="min-h-[38px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ir para Minhas Compras</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCreatedOrder(null);
                            setCreatedOrderStore(null);
                            setPixActionError('');
                            setCheckoutError('');
                            setDeliveryNote('');
                            setPendingStoreSwitch(null);
                            setCart({});
                            setCartMerchantId(null);
                            setCartSeedStore(null);
                            syncCatalogOrderUrlAndStorage(null);
                          }}
                          className="min-h-[38px] w-full rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                        >
                          Fazer Novo Pedido no Catálogo
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                    <div className="flex items-center gap-2">
                      <ShoppingBag
                        className="h-4 w-4 text-emerald-600"
                        aria-hidden="true"
                      />
                      <h2 className="font-display text-base font-bold text-zinc-950">
                        Carrinho &amp; Entrega RotaJusta
                      </h2>
                    </div>
                    <span className="font-mono text-xs font-semibold text-zinc-500 tabular-nums">
                      {cartCount} item(ns)
                    </span>
                  </div>

                  {pendingStoreSwitch && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-950">
                      <p className="font-semibold">
                        Seu carrinho atual é de{' '}
                        <strong>{activeCartStore?.storeName}</strong>. Deseja
                        limpar e iniciar pedido em{' '}
                        <strong>{pendingStoreSwitch.store.storeName}</strong>?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleConfirmStoreSwitch}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                        >
                          Sim, trocar para {pendingStoreSwitch.store.storeName}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingStoreSwitch(null)}
                          className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          Manter atual
                        </button>
                      </div>
                    </div>
                  )}

                  {cartItems.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-5 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-zinc-800">
                        Seu carrinho está vazio
                      </p>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        Clique em <strong>+ Adicionar</strong> em qualquer
                        produto ao lado para calcular o frete pelo seu CEP e
                        fechar o pedido via Pix.
                      </p>
                    </div>
                  ) : (
                    <>
                      {activeCartStore && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-950 truncate">
                            <CourierAvatar
                              name={activeCartStore.storeName}
                              avatarUrl={activeCartStore.storeLogoUrl}
                              variant="store"
                              size="xs"
                            />
                            <span className="truncate">
                              Loja: {activeCartStore.storeName} (
                              {activeCartStore.neighborhood})
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenStorefront(activeCartStore.merchantId)
                            }
                            className="text-[11px] font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0"
                          >
                            Ver vitrine →
                          </button>
                        </div>
                      )}

                      <ul className="divide-y divide-zinc-100 text-xs">
                        {cartItems.map(({ product, quantity }) => (
                          <li
                            key={product.id}
                            className="flex items-center justify-between gap-2 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-zinc-900 truncate">
                                {product.name}
                              </p>
                              <p className="text-[11px] text-zinc-500 font-mono tabular-nums">
                                {quantity}x {formatBRL(product.price)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
                                <button
                                  type="button"
                                  aria-label={`Remover 1 ${product.name}`}
                                  onClick={() =>
                                    handleUpdateCartQuantity(product.id, -1)
                                  }
                                  className="flex h-6 w-6 items-center justify-center rounded text-zinc-700 hover:bg-white"
                                >
                                  <Minus
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                </button>
                                <span className="w-5 text-center font-mono text-xs font-bold tabular-nums">
                                  {quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Adicionar 1 ${product.name}`}
                                  onClick={() =>
                                    handleUpdateCartQuantity(product.id, 1)
                                  }
                                  className="flex h-6 w-6 items-center justify-center rounded text-zinc-700 hover:bg-white"
                                >
                                  <Plus
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                </button>
                              </div>

                              <span className="w-16 text-right font-mono font-bold text-zinc-900 tabular-nums">
                                {formatBRL(product.price * quantity)}
                              </span>

                              <button
                                type="button"
                                aria-label={`Excluir ${product.name} do carrinho`}
                                onClick={() =>
                                  handleUpdateCartQuantity(
                                    product.id,
                                    -quantity
                                  )
                                }
                                className="p-1 text-zinc-400 hover:text-red-600"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  <form
                    onSubmit={(e) => void handleCheckoutSubmit(e)}
                    className="space-y-3.5 border-t border-zinc-100 pt-4"
                  >
                    {authCustomer ? (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-950">
                            <UserCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Comprador Identificado</span>
                          </span>
                          {onOpenMyPurchases && (
                            <button
                              type="button"
                              onClick={onOpenMyPurchases}
                              className="text-[11px] font-bold text-emerald-800 hover:underline"
                            >
                              Minhas Compras →
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-emerald-900">
                          <strong>{authCustomer.name}</strong> · {authCustomer.phone}
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            id="catalog-checkout-name"
                            type="text"
                            aria-label="Quem vai receber"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Nome Completo *"
                            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                          />
                          <input
                            id="catalog-checkout-phone"
                            type="tel"
                            inputMode="numeric"
                            aria-label="WhatsApp para avisos"
                            maxLength={15}
                            value={customerPhone}
                            onChange={(e) =>
                              setCustomerPhone(formatPhoneMask(e.target.value))
                            }
                            placeholder="WhatsApp *"
                            className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border-2 border-amber-300 bg-amber-50/60 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-950">
                            <Lock className="h-3.5 w-3.5 text-amber-800" aria-hidden="true" />
                            <span>Cadastro Obrigatório p/ PIX</span>
                          </span>
                          <div className="inline-flex rounded-md border border-amber-300 bg-white p-0.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => {
                                setCheckoutAuthMode('register');
                                setCustomerAuthError('');
                              }}
                              className={`rounded px-2 py-0.5 font-semibold ${
                                checkoutAuthMode === 'register'
                                  ? 'bg-amber-600 text-white'
                                  : 'text-zinc-700'
                              }`}
                            >
                              Cadastro Expresso
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCheckoutAuthMode('login');
                                setCustomerAuthError('');
                              }}
                              className={`rounded px-2 py-0.5 font-semibold ${
                                checkoutAuthMode === 'login'
                                  ? 'bg-zinc-900 text-white'
                                  : 'text-zinc-700'
                              }`}
                            >
                              Já tenho conta
                            </button>
                          </div>
                        </div>

                        {checkoutAuthMode === 'login' ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="tel"
                                inputMode="numeric"
                                maxLength={15}
                                aria-label="WhatsApp cadastrado"
                                value={loginPhone}
                                onChange={(e) =>
                                  setLoginPhone(formatPhoneMask(e.target.value))
                                }
                                placeholder="WhatsApp *"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={4}
                                aria-label="PIN de 4 dígitos"
                                value={loginPin}
                                onChange={(e) =>
                                  setLoginPin(
                                    e.target.value.replace(/\D/g, '').slice(0, 4)
                                  )
                                }
                                placeholder="PIN 4 dígitos *"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={isAuthenticatingCustomer}
                              onClick={() => void handleQuickCustomerLogin()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-zinc-800 disabled:opacity-60"
                            >
                              <LogIn className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {isAuthenticatingCustomer
                                  ? 'Entrando...'
                                  : 'Entrar e preencher dados'}
                              </span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="catalog-checkout-name"
                                  className="block text-[10px] font-semibold text-zinc-800 mb-0.5"
                                >
                                  Nome Completo *
                                </label>
                                <input
                                  id="catalog-checkout-name"
                                  type="text"
                                  required
                                  value={customerName}
                                  onChange={(e) =>
                                    setCustomerName(e.target.value)
                                  }
                                  placeholder="Ex: Juliana Martins"
                                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="catalog-checkout-cpf"
                                  className="block text-[10px] font-semibold text-zinc-800 mb-0.5"
                                >
                                  CPF *
                                </label>
                                <input
                                  id="catalog-checkout-cpf"
                                  type="text"
                                  inputMode="numeric"
                                  required
                                  maxLength={14}
                                  value={customerCpf}
                                  onChange={(e) =>
                                    setCustomerCpf(formatCpfMask(e.target.value))
                                  }
                                  placeholder="000.000.000-00"
                                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                                />
                                {onlyDigits(customerCpf).length > 0 &&
                                  !isValidCpf(customerCpf) && (
                                    <p className="mt-0.5 text-[10px] font-medium text-red-700">
                                      CPF inválido.
                                    </p>
                                  )}
                              </div>
                              <div>
                                <label
                                  htmlFor="catalog-checkout-phone"
                                  className="block text-[10px] font-semibold text-zinc-800 mb-0.5"
                                >
                                  WhatsApp *
                                </label>
                                <input
                                  id="catalog-checkout-phone"
                                  type="tel"
                                  inputMode="numeric"
                                  required
                                  maxLength={15}
                                  value={customerPhone}
                                  onChange={(e) =>
                                    setCustomerPhone(
                                      formatPhoneMask(e.target.value)
                                    )
                                  }
                                  placeholder="(51) 99999-0000"
                                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                                />
                                {extractPhoneDigits(customerPhone).length > 0 &&
                                  !isValidBrPhone(customerPhone) && (
                                    <p className="mt-0.5 text-[10px] font-medium text-red-700">
                                      DDD + número (10 ou 11 dígitos).
                                    </p>
                                  )}
                              </div>
                              <div>
                                <label
                                  htmlFor="catalog-checkout-email"
                                  className="block text-[10px] font-semibold text-zinc-800 mb-0.5"
                                >
                                  E-mail *
                                </label>
                                <input
                                  id="catalog-checkout-email"
                                  type="email"
                                  required
                                  value={customerEmail}
                                  onChange={(e) =>
                                    setCustomerEmail(e.target.value)
                                  }
                                  placeholder="nome@dominio.com"
                                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                                />
                              </div>
                            </div>
                            <div>
                              <label
                                htmlFor="catalog-checkout-pin"
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-800 mb-0.5"
                              >
                                <KeyRound className="h-3 w-3 text-amber-800" aria-hidden="true" />
                                <span>PIN de 4 dígitos (Minhas Compras) *</span>
                              </label>
                              <input
                                id="catalog-checkout-pin"
                                type="password"
                                inputMode="numeric"
                                required
                                maxLength={4}
                                value={customerPin}
                                onChange={(e) =>
                                  setCustomerPin(
                                    e.target.value.replace(/\D/g, '').slice(0, 4)
                                  )
                                }
                                placeholder="4 números (ex: 1234)"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                          </div>
                        )}

                        {customerAuthError && (
                          <p className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700">
                            {customerAuthError}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 space-y-2.5">
                      {authCustomer && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-[11px]">
                          <span className="font-semibold text-zinc-700">
                            {isUsingCustomAddress
                              ? 'Outro endereço (apenas este pedido — seu cadastro não muda)'
                              : authCustomer.address?.trim() || authCustomer.street?.trim()
                              ? 'Usando seu endereço cadastrado'
                              : 'Informe o endereço de entrega'}
                          </span>
                          {!isUsingCustomAddress ? (
                            <button
                              type="button"
                              onClick={() => {
                                setIsUsingCustomAddress(true);
                                setDestAddr({
                                  cep: '',
                                  street: '',
                                  number: '',
                                  complement: '',
                                  neighborhood: '',
                                  cityUf: 'Porto Alegre / RS',
                                });
                              }}
                              className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                            >
                              Entregar em outro endereço
                            </button>
                          ) : authCustomer.address?.trim() || authCustomer.street?.trim() ? (
                            <button
                              type="button"
                              onClick={() => {
                                setIsUsingCustomAddress(false);
                                setDestAddr(
                                  buildStructuredAddressFromProfile(authCustomer)
                                );
                              }}
                              className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                            >
                              Usar meu endereço cadastrado
                            </button>
                          ) : null}
                        </div>
                      )}
                      <AddressAutocompleteFields
                        idPrefix="catalog-cart-dest"
                        sectionLabel="CEP / Endereço Completo de Entrega *"
                        separateCityAndUf
                        requiredFields
                        value={destAddr}
                        onChange={(next) => setDestAddr(next)}
                        compact
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="catalog-checkout-note"
                        className="block text-[11px] font-semibold text-zinc-700 mb-1"
                      >
                        Observação (opcional)
                      </label>
                      <input
                        id="catalog-checkout-note"
                        type="text"
                        value={deliveryNote}
                        onChange={(e) => setDeliveryNote(e.target.value)}
                        placeholder="Ex: Interfone 302, chamar na portaria"
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>

                    <div className="rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                      <p className="font-bold">Pix Plataforma RotaJusta</p>
                      <p className="text-[11px] text-emerald-800">
                        Pagamento seguro em custódia com Split após a entrega.
                      </p>
                    </div>

                    {cartItems.length > 0 && (
                      <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-zinc-800">
                            Modal de Entrega
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                            {isLoadingAvailability
                              ? 'Verificando...'
                              : `${cartVehicleAvailability.totalOnlineAll} online em POA`}
                          </span>
                        </div>

                        {!isLoadingAvailability &&
                          cartVehicleAvailability.wasPreferredUnavailable &&
                          cartVehicleAvailability.hasAnyAvailableInAllowed && (
                            <p className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
                              Sem entregadores de{' '}
                              <strong>
                                {formatShortVehicleLabel(
                                  cartRecommendedVehicle
                                )}
                              </strong>{' '}
                              online agora. Ajustado automaticamente para{' '}
                              <strong>
                                {formatShortVehicleLabel(cartEffectiveVehicle)}
                              </strong>
                              .
                            </p>
                          )}

                        <div className="grid grid-cols-2 gap-1.5">
                          {VEHICLE_CATEGORIES.map((category) => {
                            const onlineCount =
                              onlineCountsByVehicle[category] || 0;
                            const isLighterThanRecommended =
                              VEHICLE_CATEGORIES.indexOf(category) <
                              VEHICLE_CATEGORIES.indexOf(
                                cartRecommendedVehicle
                              );
                            const isUnavailableOnline =
                              !isLoadingAvailability && onlineCount === 0;
                            const isDisabled =
                              isLighterThanRecommended ||
                              (isAnyOnlineAvailable && isUnavailableOnline);
                            const isSelected =
                              cartEffectiveVehicle === category;
                            const previewFreight = calculatePricing(
                              'rapida',
                              cartDistanceKm,
                              1,
                              undefined,
                              category
                            );

                            return (
                              <button
                                key={category}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => setManualVehicle(category)}
                                className={`rounded-lg border p-2 text-left transition-colors ${
                                  isSelected
                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                                    : isDisabled
                                    ? 'border-zinc-200 bg-zinc-100 text-zinc-400 cursor-not-allowed opacity-75'
                                    : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                  <span className="font-bold truncate">
                                    {formatShortVehicleLabel(category)}
                                  </span>
                                  <span className="font-mono font-semibold tabular-nums shrink-0">
                                    {formatBRL(previewFreight.grossTotal)}
                                  </span>
                                </div>
                                <p
                                  className={`mt-0.5 text-[10px] font-medium ${
                                    isLighterThanRecommended
                                      ? 'text-zinc-400'
                                      : isUnavailableOnline
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {isLighterThanRecommended
                                    ? 'Exige maior'
                                    : isUnavailableOnline
                                    ? 'Sem entregadores online agora'
                                    : `${onlineCount} online`}
                                </p>
                              </button>
                            );
                          })}
                        </div>

                        {mustOfferScheduledFallback && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeliveryArrangement('agendada_loja')
                            }
                            className="w-full rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-left text-[11px] font-bold text-amber-950"
                          >
                            ✓ Entrega agendada / Combinar com a loja (sem
                            entregadores online agora)
                          </button>
                        )}
                      </div>
                    )}

                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-zinc-700">
                        <span>Subtotal dos produtos</span>
                        <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                          {formatBRL(cartProductsSubtotal)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-zinc-700">
                        <span>
                          Frete automático (
                          {hasDestFilled ? `${cartDistanceKm} km` : 'est. 3 km'}{' '}
                          · {formatShortVehicleLabel(cartEffectiveVehicle)})
                        </span>
                        <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                          {cartItems.length > 0
                            ? formatBRL(cartFreightPricing.grossTotal)
                            : formatBRL(0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-emerald-200 pt-2">
                        <span className="font-display text-sm font-bold text-zinc-950">
                          Total do Pedido
                        </span>
                        <span className="font-mono text-lg font-extrabold text-emerald-700 tabular-nums">
                          {cartItems.length > 0
                            ? formatBRL(cartGrandTotal)
                            : formatBRL(0)}
                        </span>
                      </div>
                    </div>

                    {checkoutError && (
                      <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                        {checkoutError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmittingOrder || cartItems.length === 0}
                      className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {isSubmittingOrder
                          ? 'Gerando pedido #RS-XXXX...'
                          : cartItems.length > 0
                          ? `Fechar Pedido com Entrega (${formatBRL(
                              cartGrandTotal
                            )})`
                          : 'Adicione produtos para fechar o pedido'}
                      </span>
                    </button>
                  </form>
                </>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Route,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { resolvePortoAlegreCoordinates } from '../constants/portoAlegre';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  authenticateOrRegisterStorefrontCustomerInSupabase,
  createDeliveryInSupabase,
  fetchDeliveryByIdWithStops,
  fetchOnlineCourierCountsByVehicleInSupabase,
  fetchPublicMerchantStorefrontInSupabase,
  generateConfirmationCode4Digits,
  PublicStorefrontData,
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
  geocodePortoAlegreWithNominatim,
  splitCityUf,
  StructuredAddressValue,
  validateRequiredStructuredAddress,
} from '../utils/addressLookup';
import { formatCpfMask, isValidCpf, onlyDigits } from '../utils/documentValidation';
import { isValidEmail, normalizeEmail } from '../utils/emailValidation';
import { calculateOsrmDistanceKmWithFallback } from '../utils/osrmRouting';
import { formatPickupCode } from '../utils/pickupCode';
import {
  calculatePricing,
  formatBRL,
  formatVehicleModalDisplayName,
} from '../utils/pricing';
import {
  buildTrackingUrl,
  buildWhatsAppUrl,
  extractBrPhoneDigits,
} from '../utils/quickNotice';
import {
  formatShortVehicleLabel,
  resolveRecommendedVehicleForCart,
} from '../utils/storefront';
import { getTomorrowDateInputValue } from '../utils/schedule';
import {
  createEmptyOnlineCountsByVehicle,
  OnlineCourierCountsByVehicle,
  resolveVehicleWithOnlineFallback,
  VEHICLE_CATEGORIES,
} from '../utils/vehicleCompatibility';
import { AddressAutocompleteFields } from './AddressAutocompleteFields';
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

interface PublicStorefrontPageProps {
  merchantId: string;
  initialProductId?: string | null;
  currentUser?: Profile | null;
  onCustomerAuthenticated?: (profile: Profile) => void;
  onOpenMyPurchases?: () => void;
  onBackToRotaJusta: () => void;
  backButtonLabel?: string;
  onOpenTracking: (orderCode: string) => void;
  onOrderCreated?: (order: Order) => void;
  onOrderUpdated?: (order: Order) => void;
}

interface CartEntry {
  product: StoreProduct;
  quantity: number;
}

export function PublicStorefrontPage({
  merchantId,
  initialProductId,
  currentUser = null,
  onCustomerAuthenticated,
  onOpenMyPurchases,
  onBackToRotaJusta,
  backButtonLabel = 'Voltar ao RotaJusta',
  onOpenTracking,
  onOrderCreated,
  onOrderUpdated,
}: PublicStorefrontPageProps) {
  const [storeData, setStoreData] = useState<PublicStorefrontData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const checkoutStorageKey = `rotajusta_storefront_checkout_v1:${merchantId}`;
  const cartStorageKey = `rotajusta_storefront_cart_v1:${merchantId}`;

  const [searchQuery, setSearchQuery] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState<'Todos' | VehicleType>('Todos');
  const [cart, setCart] = useState<Record<string, CartEntry>>(() => {
    if (typeof window === 'undefined') return {};
    if (initialProductId) return {};
    try {
      const raw = window.sessionStorage.getItem(
        `rotajusta_storefront_cart_v1:${merchantId}`
      );
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, CartEntry>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  // Authenticated buyer & Express Registration / Quick Login state
  const [authCustomer, setAuthCustomer] = useState<Profile | null>(
    () => currentUser
  );
  const [checkoutAuthMode, setCheckoutAuthMode] = useState<'register' | 'login'>(
    'register'
  );
  const [customerName, setCustomerName] = useState(
    () => currentUser?.name || ''
  );
  const [customerCpf, setCustomerCpf] = useState(() =>
    currentUser?.documentNumber
      ? formatCpfMask(currentUser.documentNumber)
      : currentUser?.document
      ? formatCpfMask(currentUser.document)
      : ''
  );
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

  const [checkoutError, setCheckoutError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  // Completed Storefront Order state (Pix QR Code + Tracking)
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [isConfirmingPixSent, setIsConfirmingPixSent] = useState(false);
  const [pixActionError, setPixActionError] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (Object.keys(cart).length > 0) {
        window.sessionStorage.setItem(cartStorageKey, JSON.stringify(cart));
      } else {
        window.sessionStorage.removeItem(cartStorageKey);
      }
    } catch {
      // Ignora erro de quota do sessionStorage
    }
  }, [cart, cartStorageKey]);

  const syncCreatedOrderUrlAndStorage = useCallback(
    (orderId: string | null) => {
      if (typeof window === 'undefined') return;
      try {
        if (orderId) {
          window.sessionStorage.setItem(
            checkoutStorageKey,
            JSON.stringify({ orderId })
          );
        } else {
          window.sessionStorage.removeItem(checkoutStorageKey);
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
    },
    [checkoutStorageKey]
  );

  const lastAppliedInitialSelectionRef = useRef<string | null>(null);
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

    if (initialProductId || !urlOrderId) {
      setCreatedOrder(null);
      setPixActionError('');
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(checkoutStorageKey);
        }
      } catch {
        // Ignora erro de sessionStorage
      }
      if (initialProductId && urlOrderId) {
        syncCreatedOrderUrlAndStorage(null);
      }
      return;
    }

    if (!isSupabaseConfigured) return;

    void fetchDeliveryByIdWithStops(urlOrderId)
      .then((fresh) => {
        if (!active || !fresh) return;
        if (fresh.merchantId && fresh.merchantId !== merchantId) return;
        setCreatedOrder(fresh);
        syncCreatedOrderUrlAndStorage(fresh.id);
        onOrderUpdatedRef.current?.(fresh);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [
    merchantId,
    initialProductId,
    checkoutStorageKey,
    syncCreatedOrderUrlAndStorage,
  ]);

  useEffect(() => {
    if (!createdOrder?.id || !isSupabaseConfigured) return;
    const orderId = createdOrder.id;
    const channel = supabase
      .channel(`rotajusta-vitrine-order-${orderId}`)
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
                      merchantPhone: fresh.merchantPhone || prev.merchantPhone,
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

  // Real-time online couriers availability by vehicle category
  const [onlineCounts, setOnlineCounts] = useState<OnlineCourierCountsByVehicle>(
    () => createEmptyOnlineCountsByVehicle()
  );
  const [isLoadingAvailability, setIsLoadingAvailability] = useState(true);
  const [manualVehicleChoice, setManualVehicleChoice] =
    useState<VehicleType | null>(null);
  const [deliveryArrangement, setDeliveryArrangement] = useState<
    'imediata' | 'agendada_loja'
  >('imediata');
  const [osrmDistanceKm, setOsrmDistanceKm] = useState<number | null>(null);

  const refreshOnlineAvailability = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setIsLoadingAvailability(false);
      return;
    }
    try {
      const counts = await fetchOnlineCourierCountsByVehicleInSupabase();
      setOnlineCounts(counts);
    } catch {
      // Silencioso em background na vitrine pública
    } finally {
      setIsLoadingAvailability(false);
    }
  }, []);

  useEffect(() => {
    void refreshOnlineAvailability();
    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel(`rotajusta-vitrine-availability-${merchantId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          void refreshOnlineAvailability();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'products',
          filter: `profile_id=eq.${merchantId}`,
        },
        () => {
          void fetchPublicMerchantStorefrontInSupabase(merchantId)
            .then((res) => {
              if (res) setStoreData(res);
            })
            .catch(() => {});
        }
      )
      .subscribe();

    const intervalId = window.setInterval(() => {
      void refreshOnlineAvailability();
    }, 20000);

    return () => {
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, [merchantId, refreshOnlineAvailability]);

  useEffect(() => {
    let active = true;
    const loadStore = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await fetchPublicMerchantStorefrontInSupabase(merchantId);
        if (!active) return;
        if (!res) {
          setLoadError('Loja não encontrada ou link inválido.');
          setStoreData(null);
        } else {
          setStoreData(res);
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar vitrine da loja.'
        );
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadStore();
    return () => {
      active = false;
    };
  }, [merchantId]);

  useEffect(() => {
    if (!initialProductId) {
      lastAppliedInitialSelectionRef.current = null;
      return;
    }
    if (!storeData) return;

    const selectionKey = `${merchantId}:${initialProductId}`;
    if (lastAppliedInitialSelectionRef.current === selectionKey) return;

    const matchedProduct = storeData.storefront.products.find(
      (p) => p.active && p.id === initialProductId
    );
    if (!matchedProduct) return;

    lastAppliedInitialSelectionRef.current = selectionKey;
    setCreatedOrder(null);
    setPixActionError('');
    setCheckoutError('');
    setDeliveryNote('');
    syncCreatedOrderUrlAndStorage(null);
    setCart({
      [matchedProduct.id]: {
        product: matchedProduct,
        quantity: 1,
      },
    });
    window.setTimeout(() => {
      document
        .getElementById('vitrine-checkout')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 220);
  }, [merchantId, initialProductId, storeData, syncCreatedOrderUrlAndStorage]);

  const activeProducts = useMemo(() => {
    if (!storeData) return [];
    return storeData.storefront.products.filter((p) => p.active);
  }, [storeData]);

  const filteredProducts = useMemo(() => {
    return activeProducts.filter((p) => {
      if (vehicleFilter !== 'Todos' && p.recommendedVehicle !== vehicleFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeProducts, vehicleFilter, searchQuery]);

  const cartItems = useMemo(() => Object.values(cart), [cart]);

  const totalCartItemsCount = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.quantity, 0),
    [cartItems]
  );

  const productsSubtotal = useMemo(
    () =>
      Number(
        cartItems
          .reduce(
            (sum, entry) => sum + entry.product.price * entry.quantity,
            0
          )
          .toFixed(2)
      ),
    [cartItems]
  );

  const recommendedVehicle = useMemo(
    () => resolveRecommendedVehicleForCart(cartItems),
    [cartItems]
  );

  const allowedCartVehicles = useMemo(() => {
    const startIdx = VEHICLE_CATEGORIES.indexOf(recommendedVehicle);
    return startIdx >= 0
      ? VEHICLE_CATEGORIES.slice(startIdx)
      : VEHICLE_CATEGORIES;
  }, [recommendedVehicle]);

  useEffect(() => {
    setManualVehicleChoice((prev) => {
      if (!prev) return null;
      if (!allowedCartVehicles.includes(prev)) return null;
      if (!isLoadingAvailability && (onlineCounts[prev] || 0) === 0) {
        return null;
      }
      return prev;
    });
  }, [allowedCartVehicles, onlineCounts, isLoadingAvailability]);

  const vehicleAvailability = useMemo(
    () =>
      resolveVehicleWithOnlineFallback({
        preferredVehicle: manualVehicleChoice || recommendedVehicle,
        onlineCounts,
        allowedVehicles: allowedCartVehicles,
      }),
    [manualVehicleChoice, recommendedVehicle, onlineCounts, allowedCartVehicles]
  );

  const effectiveVehicle = isLoadingAvailability
    ? manualVehicleChoice || recommendedVehicle
    : vehicleAvailability.selectedVehicle;

  const isAnyOnlineCourierAvailable = vehicleAvailability.totalOnlineAll > 0;
  const mustOfferScheduledFallback =
    !isLoadingAvailability &&
    (vehicleAvailability.totalOnlineAll === 0 ||
      !vehicleAvailability.hasAnyAvailableInAllowed);

  useEffect(() => {
    if (mustOfferScheduledFallback) {
      setDeliveryArrangement('agendada_loja');
    } else {
      setDeliveryArrangement('imediata');
    }
  }, [mustOfferScheduledFallback]);

  const pickupLocation = useMemo(() => {
    const sf = storeData?.storefront;
    const address = sf?.storeAddress || 'Rua dos Andradas, 1234';
    const neighborhood = sf?.storeNeighborhood || 'Centro Histórico';
    const coords =
      sf?.storeLat !== undefined && sf?.storeLng !== undefined
        ? { lat: sf.storeLat, lng: sf.storeLng }
        : resolvePortoAlegreCoordinates(address, neighborhood, 0);
    return {
      address,
      neighborhood,
      lat: coords.lat,
      lng: coords.lng,
    };
  }, [storeData]);

  const hasDestinationFilled = Boolean(
    destAddr.street.trim() || destAddr.neighborhood.trim()
  );

  useEffect(() => {
    if (!hasDestinationFilled) {
      setOsrmDistanceKm(null);
      return;
    }

    const controller = new AbortController();
    const destLine = formatFullAddressLine(destAddr);
    const destNb = destAddr.neighborhood.trim() || 'Centro Histórico';

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const destCoords =
            destAddr.lat !== undefined && destAddr.lng !== undefined
              ? { lat: destAddr.lat, lng: destAddr.lng }
              : await geocodePortoAlegreWithNominatim(
                  destLine,
                  destNb,
                  'Porto Alegre',
                  controller.signal
                );
          if (controller.signal.aborted) return;

          const route = await calculateOsrmDistanceKmWithFallback(
            { lat: pickupLocation.lat, lng: pickupLocation.lng },
            { lat: destCoords.lat, lng: destCoords.lng },
            controller.signal
          );
          if (!controller.signal.aborted) {
            setOsrmDistanceKm(route.distanceKm);
          }
        } catch {
          if (!controller.signal.aborted) {
            setOsrmDistanceKm(null);
          }
        }
      })();
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [hasDestinationFilled, destAddr, pickupLocation]);

  const calculatedDistanceKm = useMemo(() => {
    if (!hasDestinationFilled) return 3.0;
    if (osrmDistanceKm !== null) return osrmDistanceKm;
    const destLine = formatFullAddressLine(destAddr);
    const destNb = destAddr.neighborhood.trim() || 'Centro Histórico';
    const destCoords =
      destAddr.lat !== undefined && destAddr.lng !== undefined
        ? { lat: destAddr.lat, lng: destAddr.lng }
        : resolvePortoAlegreCoordinates(destLine, destNb, 1);

    return calculateUrbanDistanceKm(
      pickupLocation.lat,
      pickupLocation.lng,
      destCoords.lat,
      destCoords.lng
    );
  }, [hasDestinationFilled, osrmDistanceKm, destAddr, pickupLocation]);

  const freightPricing = useMemo(
    () =>
      calculatePricing(
        'rapida',
        calculatedDistanceKm,
        1,
        undefined,
        effectiveVehicle
      ),
    [calculatedDistanceKm, effectiveVehicle]
  );

  const grandTotal = useMemo(
    () => Number((productsSubtotal + freightPricing.grossTotal).toFixed(2)),
    [productsSubtotal, freightPricing.grossTotal]
  );

  const handleAddToCart = (product: StoreProduct) => {
    setCheckoutError('');
    setPixActionError('');
    setCreatedOrder(null);
    syncCreatedOrderUrlAndStorage(null);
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

  const handleUpdateCartQuantity = (productId: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[productId];
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[productId];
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
    if (!storeData) return;
    setCheckoutError('');
    setCustomerAuthError('');

    if (cartItems.length === 0) {
      setCheckoutError('Adicione pelo menos 1 produto ao carrinho antes de finalizar.');
      return;
    }

    let verifiedCustomer: Profile | null = authCustomer;
    let effectiveDestAddr: StructuredAddressValue = destAddr;

    if (!verifiedCustomer) {
      if (checkoutAuthMode === 'login') {
        if (!isValidBrPhone(loginPhone) || !/^\d{4}$/.test(loginPin.trim())) {
          setCheckoutError(
            'Entre com seu WhatsApp e PIN de 4 dígitos ou preencha o Cadastro Expresso antes de gerar o pagamento PIX.'
          );
          return;
        }
        setIsSubmitting(true);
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
          setIsSubmitting(false);
          return;
        }

        const loginAddrErr =
          validateRequiredStructuredAddress(effectiveDestAddr);
        if (loginAddrErr) {
          setCheckoutError(`Endereço de entrega incompleto: ${loginAddrErr}`);
          setIsSubmitting(false);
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
            'Cadastro obrigatório: crie um PIN de 4 dígitos para acessar a área "Minhas Compras".'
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

        setIsSubmitting(true);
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
              addressComplement: effectiveDestAddr.complement.trim() || undefined,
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
          setIsSubmitting(false);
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

    setIsSubmitting(true);
    try {
      const destCoords =
        effectiveDestAddr.lat !== undefined && effectiveDestAddr.lng !== undefined
          ? { lat: effectiveDestAddr.lat, lng: effectiveDestAddr.lng }
          : await geocodePortoAlegreWithNominatim(
              formattedDestAddress,
              destNb,
              'Porto Alegre'
            );

      const routeCheck = await calculateOsrmDistanceKmWithFallback(
        { lat: pickupLocation.lat, lng: pickupLocation.lng },
        { lat: destCoords.lat, lng: destCoords.lng }
      );
      const finalDistanceKm = routeCheck.distanceKm || calculatedDistanceKm;
      const finalFreightPricing = calculatePricing(
        'rapida',
        finalDistanceKm,
        1,
        undefined,
        effectiveVehicle
      );
      const finalGrandTotal = Number(
        (productsSubtotal + finalFreightPricing.grossTotal).toFixed(2)
      );

      const storefrontOrder: StorefrontOrderSummary = {
        items: cartItems.map((entry) => ({
          productId: entry.product.id,
          name: entry.product.name,
          quantity: entry.quantity,
          unitPrice: entry.product.price,
          lineTotal: Number((entry.product.price * entry.quantity).toFixed(2)),
        })),
        productsSubtotal,
        freightTotal: finalFreightPricing.grossTotal,
        grandTotal: finalGrandTotal,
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
      const displayStoreName =
        storeData.storefront.storeName ||
        storeData.merchant.businessName ||
        storeData.merchant.name;

      const tomorrowDate = getTomorrowDateInputValue();
      const cleanBuyerCpf = onlyDigits(
        customerCpf || verifiedCustomer.documentNumber || verifiedCustomer.document || ''
      );

      const newOrder: Order = {
        id: newOrderId,
        code: formatPickupCode(newOrderId),
        type: 'rapida',
        requestedVehicle: effectiveVehicle,
        flowDirection: 'enviar',
        pickupSchedule: isScheduledWithStore
          ? {
              mode: 'agendada',
              readyAt: `${tomorrowDate}T09:00`,
              deadlineAt: `${tomorrowDate}T18:00`,
            }
          : { mode: 'imediata' },
        merchantId: storeData.merchant.id,
        merchantName: displayStoreName,
        merchantPhone: storeData.merchant.phone,
        buyerId: verifiedCustomer.id,
        buyerCpf: cleanBuyerCpf || undefined,
        buyerPhone: buyerPhone || undefined,
        buyerEmail: buyerEmail || undefined,
        pickupAddress: pickupLocation.address,
        pickupNeighborhood: pickupLocation.neighborhood,
        pickupLat: pickupLocation.lat,
        pickupLng: pickupLocation.lng,
        destinationNeighborhood: destNb,
        distanceKm: finalDistanceKm,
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
        grossTotal: finalFreightPricing.grossTotal,
        standardPlatformFee: finalFreightPricing.standardPlatformFee,
        basePayout: finalFreightPricing.basePayout,
        status: 'Aguardando',
        paymentMethod,
        paymentStatus: 'pendente_pagamento',
        financialStatus: 'aguardando_pagamento',
        confirmationCode: generateConfirmationCode4Digits(),
        storePayout: storefrontOrder.productsSubtotal,
        courierSplitPayout: finalFreightPricing.basePayout,
        platformCommission: finalFreightPricing.standardPlatformFee,
        createdAt: new Date().toISOString(),
      };

      const savedOrder = await createDeliveryInSupabase(newOrder);
      const enrichedOrder: Order = {
        ...savedOrder,
        buyerId: savedOrder.buyerId || verifiedCustomer.id,
        buyerCpf: savedOrder.buyerCpf || cleanBuyerCpf || undefined,
        buyerPhone: savedOrder.buyerPhone || buyerPhone || undefined,
        buyerEmail: savedOrder.buyerEmail || buyerEmail || undefined,
        confirmationCode: savedOrder.confirmationCode || newOrder.confirmationCode,
        storefrontOrder: savedOrder.storefrontOrder || storefrontOrder,
        merchantPhone: storeData.merchant.phone,
      };
      setCreatedOrder(enrichedOrder);
      syncCreatedOrderUrlAndStorage(enrichedOrder.id);
      setCart({});
      onOrderCreated?.(enrichedOrder);
      onOrderUpdated?.(enrichedOrder);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'Não foi possível finalizar o pedido na vitrine agora.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPixSent = async () => {
    if (!createdOrder) return;
    setIsConfirmingPixSent(true);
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
        merchantPhone: updated.merchantPhone || createdOrder.merchantPhone,
      };
      setCreatedOrder(merged);
      syncCreatedOrderUrlAndStorage(merged.id);
      onOrderCreated?.(merged);
      onOrderUpdated?.(merged);
    } catch (err) {
      setPixActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar o pagamento PIX no Supabase.'
      );
    } finally {
      setIsConfirmingPixSent(false);
    }
  };

  const storeDisplayName =
    storeData?.storefront.storeName ||
    storeData?.merchant.businessName ||
    storeData?.merchant.name ||
    'Loja Local RotaJusta';

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      {/* Top Bar Contract: 3 zones separated cleanly */}
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <a
            href="#vitrine-catalogo"
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0"
          >
            <CourierAvatar
              name={storeDisplayName}
              avatarUrl={storeData?.merchant.avatarUrl}
              variant="store"
              size="sm"
            />
            <span>{storeDisplayName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            <a
              href="#vitrine-catalogo"
              className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
            >
              Catálogo
            </a>
            <a
              href="#vitrine-checkout"
              className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              Carrinho ({totalCartItemsCount})
            </a>
            <button
              type="button"
              onClick={() => onOpenTracking(createdOrder?.code || '')}
              className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
            >
              Rastrear Pedido
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToRotaJusta}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{backButtonLabel}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-8">
        {isLoading ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-14 flex flex-col items-center justify-center gap-3 text-sm text-zinc-600">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-600" aria-hidden="true" />
            <span>Carregando vitrine da loja...</span>
          </div>
        ) : loadError || !storeData ? (
          <div className="rounded-xl border border-red-200 bg-white p-10 text-center space-y-4">
            <p className="font-display text-lg font-bold text-zinc-900">
              {loadError || 'Vitrine indisponível'}
            </p>
            <button
              type="button"
              onClick={onBackToRotaJusta}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{backButtonLabel}</span>
            </button>
          </div>
        ) : createdOrder ? (
          /* ================================================================= */
          /* TELA DE PEDIDO CRIADO: #RS-XXXX + ITENS + QR CODE PIX + RASTREIO  */
          /* ================================================================= */
          (() => {
            const summary = createdOrder.storefrontOrder;
            const isPlatformPix =
              createdOrder.paymentMethod === 'pix_plataforma';
            const pixKeyToUse = isPlatformPix
              ? storeData.platformPixKey
              : storeData.merchant.pixKey || storeData.platformPixKey;
            const pixRecipient =
              isPlatformPix || !storeData.merchant.pixKey
                ? 'RotaJusta Porto Alegre'
                : storeDisplayName;
            const trackingUrl = buildTrackingUrl(createdOrder.code);
            const storePhone = extractBrPhoneDigits(storeData.merchant.phone);
            const isScheduledOrder = createdOrder.pickupSchedule?.mode === 'agendada';
            const whatsappMsg = `Olá *${storeDisplayName}*! Acabei de fazer o pedido *${createdOrder.code}* na sua vitrine do RotaJusta:${
              isScheduledOrder
                ? '\nModalidade: *Entrega agendada / Combinar com a loja*'
                : ''
            }\n${
              summary
                ? summary.items
                    .map(
                      (i) =>
                        `• ${i.quantity}x ${i.name} (${formatBRL(i.lineTotal)})`
                    )
                    .join('\n')
                : ''
            }\nTotal (produtos + frete): *${formatBRL(
              summary?.grandTotal ?? createdOrder.grossTotal
            )}*\nAcompanhe a entrega: ${trackingUrl}`;
            const whatsappHref = buildWhatsAppUrl({
              phone: storePhone,
              message: whatsappMsg,
            });

            const isPaymentConfirmed =
              createdOrder.financialStatus === 'retido_em_custodia' ||
              createdOrder.financialStatus === 'liberado_split' ||
              createdOrder.paymentStatus === 'pago_lojista' ||
              createdOrder.paymentStatus === 'repassado';

            return (
              <section className="mx-auto max-w-3xl space-y-6">
                <div
                  className={`rounded-xl border-2 bg-white p-6 space-y-4 ${
                    isPaymentConfirmed
                      ? 'border-emerald-300'
                      : 'border-amber-300'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                    <div className="space-y-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                          isPaymentConfirmed
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {isPaymentConfirmed
                          ? createdOrder.readyForPickupAt
                            ? 'Custódia Confirmada · Pronto para Retirada (Chamando Entregador)'
                            : 'Custódia Confirmada · Em Preparo / Embalagem na Loja'
                          : 'Pagamento PIX Pendente'}
                      </span>
                      <h1
                        className={`font-display text-xl sm:text-2xl font-bold ${
                          isPaymentConfirmed
                            ? 'text-emerald-950'
                            : 'text-amber-900'
                        }`}
                      >
                        {isPaymentConfirmed
                          ? 'Pedido Confirmado — Pagamento em Custódia'
                          : `Aguardando Pagamento PIX (${createdOrder.code})`}
                      </h1>
                      <p className="text-xs text-zinc-600">
                        {storeDisplayName} · Entrega para{' '}
                        {createdOrder.stops[0]?.address} (
                        {createdOrder.stops[0]?.neighborhood})
                      </p>
                      {!isPaymentConfirmed && (
                        <p className="text-xs font-medium text-amber-800">
                          Efetue o PIX abaixo para confirmar seu pedido em custódia e enviá-lo para preparo na loja.
                        </p>
                      )}
                      {isScheduledOrder && (
                        <p className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 mt-1">
                          <CalendarClock className="h-3.5 w-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                          <span>Entrega agendada / Combinar com a loja</span>
                        </p>
                      )}
                    </div>
                    <span className="rounded-lg bg-zinc-950 px-3 py-1.5 font-mono text-sm font-black text-white">
                      {createdOrder.code}
                    </span>
                  </div>

                  {summary && (
                    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-2.5 text-xs">
                      <p className="font-semibold text-zinc-900">
                        Resumo dos Itens ({createdOrder.code})
                      </p>
                      <ul className="divide-y divide-zinc-200/80">
                        {summary.items.map((item) => (
                          <li
                            key={item.productId}
                            className="flex items-center justify-between py-1.5"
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
                          <span>Subtotal dos produtos</span>
                          <span className="font-mono tabular-nums">
                            {formatBRL(summary.productsSubtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-zinc-600">
                          <span>
                            Frete RotaJusta ({createdOrder.distanceKm ?? 3} km ·{' '}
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
                          <span>Total do Pedido</span>
                          <span className="font-mono tabular-nums text-emerald-700">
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
                    isConfirming={isConfirmingPixSent}
                    onConfirmAction={handleConfirmPixSent}
                    confirmButtonLabel="Confirmar Pagamento Pix Enviado"
                  />

                  {createdOrder.confirmationCode && (
                    <div
                      className={`print:hidden rounded-xl border-2 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                        isPaymentConfirmed
                          ? 'border-emerald-400 bg-emerald-50'
                          : 'border-amber-300 bg-amber-50/70'
                      }`}
                    >
                      <div className="space-y-1">
                        <p
                          className={`text-xs font-extrabold uppercase tracking-wider ${
                            isPaymentConfirmed
                              ? 'text-emerald-950'
                              : 'text-amber-950'
                          }`}
                        >
                          CÓDIGO DE CONFIRMAÇÃO DE ENTREGA: {createdOrder.confirmationCode}
                        </p>
                        <p
                          className={`text-xs ${
                            isPaymentConfirmed
                              ? 'text-emerald-900'
                              : 'text-amber-900'
                          }`}
                        >
                          {isPaymentConfirmed
                            ? 'Informe este código ao entregador somente no ato do recebimento para liberar o pagamento.'
                            : 'Código já gerado e salvo! Após confirmar o PIX, a loja embala seu pedido e chama o entregador. Você informará este código somente ao receber.'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-xl border-2 bg-white px-4 py-2 font-mono text-2xl font-black tracking-[0.28em] tabular-nums ${
                          isPaymentConfirmed
                            ? 'border-emerald-600 text-emerald-800'
                            : 'border-amber-500 text-amber-900'
                        }`}
                      >
                        {createdOrder.confirmationCode}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => onOpenTracking(createdOrder.code)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Acompanhar Entrega em Tempo Real ({createdOrder.code})
                      </span>
                    </button>

                    {onOpenMyPurchases && authCustomer && (
                      <button
                        type="button"
                        onClick={onOpenMyPurchases}
                        className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                        <span>Ir para Minhas Compras</span>
                      </button>
                    )}

                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-green-700 whitespace-nowrap"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Enviar no WhatsApp da Loja</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setCreatedOrder(null);
                        setPixActionError('');
                        setCheckoutError('');
                        setDeliveryNote('');
                        setCart({});
                        syncCreatedOrderUrlAndStorage(null);
                      }}
                      className="min-h-[44px] rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
                    >
                      Fazer Novo Pedido
                    </button>
                  </div>
                </div>
              </section>
            );
          })()
        ) : (
          <>
            {/* Storefront Hero / Info Strip */}
            <section className="rounded-xl border border-zinc-200 bg-white p-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-4 max-w-2xl">
                <CourierAvatar
                  name={storeDisplayName}
                  avatarUrl={storeData.merchant.avatarUrl}
                  variant="store"
                  size="lg"
                />
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span>Vitrine Local RotaJusta</span>
                    <span aria-hidden="true">·</span>
                    <span>{pickupLocation.neighborhood}, Porto Alegre/RS</span>
                    {storeData.merchant.ratingCount ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <RatingBadge
                          avg={storeData.merchant.ratingAvg}
                          count={storeData.merchant.ratingCount}
                          compact
                        />
                      </>
                    ) : null}
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
                    {storeDisplayName}
                  </h1>
                  <p className="text-sm text-zinc-600 leading-relaxed">
                    {storeData.storefront.storeDescription ||
                      `Retirada em ${pickupLocation.address} (${pickupLocation.neighborhood}) com entrega urbana rápida e frete justo calculado em tempo real.`}
                  </p>
                </div>
              </div>

              <a
                href="#vitrine-checkout"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-950 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span className="tabular-nums">
                  Carrinho ({totalCartItemsCount}) · {formatBRL(productsSubtotal)}
                </span>
              </a>
            </section>

            {/* Catálogo + Carrinho / Checkout em Split */}
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
              {/* Catálogo de Produtos */}
              <section
                id="vitrine-catalogo"
                className="lg:col-span-7 space-y-5 scroll-mt-24"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar produto na loja..."
                      className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
                    {(['Todos', 'Bike', 'Moto', 'Carro Pequeno (Passeio)', 'Utilitário / Picape / Van'] as const).map(
                      (v) => {
                        const label =
                          v === 'Todos' ? 'Todos' : formatShortVehicleLabel(v);
                        return (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setVehicleFilter(v)}
                            className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              vehicleFilter === v
                                ? 'bg-white text-zinc-900 shadow-2xs font-semibold'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center space-y-2">
                    <Store
                      className="mx-auto h-8 w-8 text-zinc-300"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-zinc-900">
                      Nenhum produto disponível no momento
                    </p>
                    <p className="text-xs text-zinc-500">
                      {activeProducts.length === 0
                        ? 'O lojista ainda está montando o catálogo desta vitrine.'
                        : 'Ajuste o filtro ou a busca para ver outros itens.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                    {filteredProducts.map((product) => {
                      const inCart = cart[product.id];
                      return (
                        <article
                          key={product.id}
                          className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white overflow-hidden transition-transform duration-150 hover:-translate-y-0.5"
                        >
                          <div>
                            <ProductImageGallery
                              productName={product.name}
                              imageUrl={product.imageUrl}
                              images={product.images}
                            />

                            <div className="p-4 space-y-1.5">
                              <p className="text-xs text-zinc-500">
                                Entrega recomendada:{' '}
                                {formatShortVehicleLabel(
                                  product.recommendedVehicle
                                )}
                              </p>
                              <h2 className="font-display text-base font-semibold text-zinc-900 leading-snug">
                                {product.name}
                              </h2>
                              {product.description && (
                                <p className="text-xs text-zinc-600 line-clamp-2 leading-relaxed">
                                  {product.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3">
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
                                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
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
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleAddToCart(product)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Adicionar</span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Carrinho + CEP / Endereço + Cálculo Automático de Frete + Checkout */}
              <aside
                id="vitrine-checkout"
                className="lg:col-span-5 rounded-xl border border-zinc-200 bg-white p-5 space-y-5 lg:sticky lg:top-20 scroll-mt-24"
              >
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ShoppingBag
                      className="h-4 w-4 text-emerald-600"
                      aria-hidden="true"
                    />
                    <h2 className="font-display text-base font-bold text-zinc-900">
                      Seu Pedido &amp; Frete em Tempo Real
                    </h2>
                  </div>
                  <span className="font-mono text-xs font-semibold text-zinc-500 tabular-nums">
                    {totalCartItemsCount} item(ns)
                  </span>
                </div>

                {cartItems.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-4 text-center text-xs text-zinc-500">
                    Adicione produtos do catálogo ao lado para calcular o frete
                    pelo seu CEP e fechar o pedido via Pix.
                  </p>
                ) : (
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
                              <Minus className="h-3 w-3" aria-hidden="true" />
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
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>

                          <span className="w-16 text-right font-mono font-bold text-zinc-900 tabular-nums">
                            {formatBRL(product.price * quantity)}
                          </span>

                          <button
                            type="button"
                            aria-label={`Excluir ${product.name} do carrinho`}
                            onClick={() =>
                              handleUpdateCartQuantity(product.id, -quantity)
                            }
                            className="p-1 text-zinc-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <form
                  onSubmit={(e) => void handleCheckoutSubmit(e)}
                  className="space-y-4 border-t border-zinc-100 pt-4"
                >
                  {authCustomer ? (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                          <UserCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                          <span>Comprador Identificado</span>
                        </span>
                        {onOpenMyPurchases && (
                          <button
                            type="button"
                            onClick={onOpenMyPurchases}
                            className="text-[11px] font-bold text-emerald-800 hover:underline"
                          >
                            Ver Minhas Compras →
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-emerald-950 space-y-0.5">
                        <p className="font-semibold">{authCustomer.name}</p>
                        <p className="text-[11px] text-emerald-800">
                          {authCustomer.document ? `CPF/CNPJ: ${authCustomer.document} · ` : ''}
                          {authCustomer.phone}
                          {authCustomer.email ? ` · ${authCustomer.email}` : ''}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                        <div>
                          <label
                            htmlFor="checkout-name"
                            className="block text-[11px] font-semibold text-emerald-950 mb-1"
                          >
                            Quem vai receber *
                          </label>
                          <input
                            id="checkout-name"
                            type="text"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Nome Completo"
                            className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="checkout-phone"
                            className="block text-[11px] font-semibold text-emerald-950 mb-1"
                          >
                            WhatsApp para avisos *
                          </label>
                          <input
                            id="checkout-phone"
                            type="tel"
                            inputMode="numeric"
                            maxLength={15}
                            value={customerPhone}
                            onChange={(e) =>
                              setCustomerPhone(formatPhoneMask(e.target.value))
                            }
                            placeholder="(51) 99999-0000"
                            className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border-2 border-amber-300 bg-amber-50/60 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-bold text-amber-950">
                            Identificação Obrigatória antes do PIX
                          </span>
                        </div>
                        <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setCheckoutAuthMode('register');
                              setCustomerAuthError('');
                            }}
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                              checkoutAuthMode === 'register'
                                ? 'bg-amber-600 text-white'
                                : 'text-zinc-700 hover:bg-zinc-50'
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
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                              checkoutAuthMode === 'login'
                                ? 'bg-zinc-900 text-white'
                                : 'text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            Já tenho conta
                          </button>
                        </div>
                      </div>

                      {checkoutAuthMode === 'login' ? (
                        <div className="space-y-2.5">
                          <p className="text-[11px] text-amber-900">
                            Entre com seu WhatsApp e PIN de 4 dígitos para carregar seus dados e acessar <strong>Minhas Compras</strong>.
                          </p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor="checkout-login-phone"
                                className="block text-[11px] font-semibold text-zinc-700 mb-1"
                              >
                                WhatsApp cadastrado *
                              </label>
                              <input
                                id="checkout-login-phone"
                                type="tel"
                                inputMode="numeric"
                                maxLength={15}
                                value={loginPhone}
                                onChange={(e) =>
                                  setLoginPhone(formatPhoneMask(e.target.value))
                                }
                                placeholder="(51) 99999-0000"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-login-pin"
                                className="block text-[11px] font-semibold text-zinc-700 mb-1"
                              >
                                PIN de 4 dígitos *
                              </label>
                              <input
                                id="checkout-login-pin"
                                type="password"
                                inputMode="numeric"
                                maxLength={4}
                                value={loginPin}
                                onChange={(e) =>
                                  setLoginPin(
                                    e.target.value.replace(/\D/g, '').slice(0, 4)
                                  )
                                }
                                placeholder="0000"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs tracking-[0.3em] text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isAuthenticatingCustomer}
                            onClick={() => void handleQuickCustomerLogin()}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-60"
                          >
                            {isAuthenticatingCustomer ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {isAuthenticatingCustomer
                                ? 'Validando...'
                                : 'Entrar e preencher dados'}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-[11px] text-amber-900">
                            Preencha seu cadastro expresso obrigatório para gerar o PIX e acessar seus pedidos em <strong>Minhas Compras</strong>.
                          </p>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor="checkout-name"
                                className="block text-[11px] font-semibold text-zinc-800 mb-1"
                              >
                                Nome Completo *
                              </label>
                              <input
                                id="checkout-name"
                                type="text"
                                required
                                value={customerName}
                                onChange={(e) => setCustomerName(e.target.value)}
                                placeholder="Ex: Juliana Martins"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-cpf"
                                className="block text-[11px] font-semibold text-zinc-800 mb-1"
                              >
                                CPF *
                              </label>
                              <input
                                id="checkout-cpf"
                                type="text"
                                inputMode="numeric"
                                required
                                maxLength={14}
                                value={customerCpf}
                                onChange={(e) =>
                                  setCustomerCpf(formatCpfMask(e.target.value))
                                }
                                placeholder="000.000.000-00"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:font-sans focus:border-emerald-600 focus:outline-none"
                              />
                              {onlyDigits(customerCpf).length > 0 &&
                                !isValidCpf(customerCpf) && (
                                  <p className="mt-0.5 text-[10px] font-medium text-red-700">
                                    CPF inválido (11 dígitos válidos).
                                  </p>
                                )}
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-phone"
                                className="block text-[11px] font-semibold text-zinc-800 mb-1"
                              >
                                WhatsApp *
                              </label>
                              <input
                                id="checkout-phone"
                                type="tel"
                                inputMode="numeric"
                                required
                                maxLength={15}
                                value={customerPhone}
                                onChange={(e) =>
                                  setCustomerPhone(formatPhoneMask(e.target.value))
                                }
                                placeholder="(51) 99999-0000"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:font-sans focus:border-emerald-600 focus:outline-none"
                              />
                              {extractPhoneDigits(customerPhone).length > 0 &&
                                !isValidBrPhone(customerPhone) && (
                                  <p className="mt-0.5 text-[10px] font-medium text-red-700">
                                    Digite DDD + número (10 ou 11 dígitos).
                                  </p>
                                )}
                            </div>
                            <div>
                              <label
                                htmlFor="checkout-email"
                                className="block text-[11px] font-semibold text-zinc-800 mb-1"
                              >
                                E-mail *
                              </label>
                              <input
                                id="checkout-email"
                                type="email"
                                required
                                value={customerEmail}
                                onChange={(e) => setCustomerEmail(e.target.value)}
                                placeholder="seuemail@dominio.com"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                              />
                              {customerEmail.trim().length > 0 &&
                                !isValidEmail(customerEmail) && (
                                  <p className="mt-0.5 text-[10px] font-medium text-red-700">
                                    Informe um e-mail válido.
                                  </p>
                                )}
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="checkout-pin"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-800 mb-1"
                            >
                              <KeyRound className="h-3 w-3 text-amber-800" aria-hidden="true" />
                              <span>PIN de 4 dígitos (para acessar Minhas Compras) *</span>
                            </label>
                            <input
                              id="checkout-pin"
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
                              placeholder="Crie 4 números (ex: 1234)"
                              className="w-full sm:w-56 rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs tracking-[0.25em] text-zinc-900 placeholder:tracking-normal placeholder:font-sans focus:border-emerald-600 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}

                      {customerAuthError && (
                        <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                          {customerAuthError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* CEP + Endereço de Entrega com Busca Automática */}
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
                    {authCustomer && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px]">
                        <span className="font-semibold text-zinc-700">
                          {isUsingCustomAddress
                            ? 'Entregando em outro endereço (apenas para este pedido — seu cadastro não será alterado)'
                            : authCustomer.address?.trim() || authCustomer.street?.trim()
                            ? 'Endereço preenchido automaticamente do seu cadastro'
                            : 'Informe o endereço de entrega para este pedido'}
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
                      idPrefix="vitrine-dest"
                      sectionLabel="Endereço Completo de Entrega * (digite o CEP para buscar)"
                      separateCityAndUf
                      requiredFields
                      value={destAddr}
                      onChange={(next) => setDestAddr(next)}
                      compact
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-note"
                      className="block text-xs font-semibold text-zinc-700 mb-1"
                    >
                      Observação para a loja ou entregador (opcional)
                    </label>
                    <input
                      id="checkout-note"
                      type="text"
                      value={deliveryNote}
                      onChange={(e) => setDeliveryNote(e.target.value)}
                      placeholder="Ex: Interfone 302, chamar na portaria"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-zinc-700 mb-1.5">
                      Meio de Pagamento Exclusivo
                    </span>
                    <div className="rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950 space-y-0.5">
                      <p className="font-bold">Pix Plataforma RotaJusta</p>
                      <p className="text-[11px] text-emerald-800">
                        Pagamento protegido em custódia com Split automático após confirmação da entrega.
                      </p>
                    </div>
                  </div>

                  {/* Disponibilidade em Tempo Real por Categoria + Fallback Automático */}
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-800">
                        Modal de Entrega (Entregadores Online Agora)
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                        {isLoadingAvailability
                          ? 'Verificando...'
                          : `${vehicleAvailability.totalOnlineAll} online em POA`}
                      </span>
                    </div>

                    {!isLoadingAvailability &&
                      vehicleAvailability.wasPreferredUnavailable &&
                      vehicleAvailability.hasAnyAvailableInAllowed && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                          <AlertTriangle
                            className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            Sem entregadores de{' '}
                            <strong>
                              {formatShortVehicleLabel(recommendedVehicle)}
                            </strong>{' '}
                            online agora. Selecionamos automaticamente{' '}
                            <strong>
                              {formatShortVehicleLabel(effectiveVehicle)}
                            </strong>{' '}
                            e recalculamos o frete de forma transparente.
                          </span>
                        </div>
                      )}

                    <div className="grid grid-cols-2 gap-2">
                      {VEHICLE_CATEGORIES.map((category) => {
                        const onlineCount = onlineCounts[category] || 0;
                        const isLighterThanRecommended =
                          VEHICLE_CATEGORIES.indexOf(category) <
                          VEHICLE_CATEGORIES.indexOf(recommendedVehicle);
                        const isUnavailableOnline =
                          !isLoadingAvailability && onlineCount === 0;
                        const isDisabled =
                          isLighterThanRecommended ||
                          (isAnyOnlineCourierAvailable && isUnavailableOnline);
                        const isSelected = effectiveVehicle === category;
                        const previewFreight = calculatePricing(
                          'rapida',
                          calculatedDistanceKm,
                          1,
                          undefined,
                          category
                        );

                        return (
                          <button
                            key={category}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setManualVehicleChoice(category)}
                            className={`rounded-lg border p-2.5 text-left transition-colors ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-2xs'
                                : isDisabled
                                ? 'border-zinc-200 bg-zinc-100/80 text-zinc-400 cursor-not-allowed opacity-75'
                                : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-bold truncate">
                                {formatShortVehicleLabel(category)}
                              </span>
                              <span className="font-mono text-[11px] font-semibold tabular-nums shrink-0">
                                {formatBRL(previewFreight.grossTotal)}
                              </span>
                            </div>
                            <p
                              className={`mt-1 text-[10px] font-medium ${
                                isLighterThanRecommended
                                  ? 'text-zinc-400'
                                  : isUnavailableOnline
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {isLighterThanRecommended
                                ? 'Item exige veículo maior'
                                : isLoadingAvailability
                                ? 'Consultando...'
                                : isUnavailableOnline
                                ? 'Sem entregadores online agora'
                                : `${onlineCount} entregador(es) online`}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {mustOfferScheduledFallback && (
                      <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3 space-y-2">
                        <div className="flex items-start gap-2 text-xs text-amber-950">
                          <CalendarClock
                            className="h-4 w-4 text-amber-700 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div className="space-y-0.5">
                            <p className="font-bold">
                              Entrega agendada / Combinar com a loja
                            </p>
                            <p className="text-[11px] text-amber-900 leading-relaxed">
                              Não há entregadores online em nenhuma categoria no
                              momento. Ativamos o envio agendado para você fechar seu
                              pedido agora e combinar o horário de entrega direto com
                              a loja.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDeliveryArrangement('agendada_loja')}
                          className={`w-full rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                            deliveryArrangement === 'agendada_loja'
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          ✓ Entrega agendada / Combinar com a loja selecionada
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Resumo em Tempo Real: Produtos + Frete RotaJusta */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-zinc-700">
                      <span>Subtotal dos produtos</span>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                        {formatBRL(productsSubtotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-zinc-700">
                      <span className="inline-flex items-center gap-1">
                        <Route className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>
                          Frete RotaJusta (
                          {hasDestinationFilled
                            ? `${calculatedDistanceKm} km`
                            : 'estimativa inicial 3 km'}{' '}
                          · {formatVehicleModalDisplayName(effectiveVehicle)})
                        </span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                        {formatBRL(freightPricing.grossTotal)}
                      </span>
                    </div>

                    {mustOfferScheduledFallback && (
                      <p className="inline-flex items-center gap-1.5 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                        <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Entrega agendada / Combinar com a loja</span>
                      </p>
                    )}

                    <p className="text-[11px] text-zinc-500">
                      Origem: {pickupLocation.neighborhood} → Destino:{' '}
                      {destAddr.neighborhood.trim() || 'Informe CEP/endereço'}
                    </p>

                    <div className="flex items-center justify-between border-t border-emerald-200 pt-2.5">
                      <span className="font-display text-sm font-bold text-zinc-950">
                        Total (Produtos + Frete)
                      </span>
                      <span className="font-mono text-lg font-extrabold text-emerald-700 tabular-nums">
                        {formatBRL(grandTotal)}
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
                    disabled={isSubmitting || cartItems.length === 0}
                    className="min-h-[46px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isSubmitting
                        ? 'Gerando pedido #RS-XXXX...'
                        : `Finalizar Pedido e Gerar Pix (${formatBRL(grandTotal)})`}
                    </span>
                  </button>
                </form>
              </aside>
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-zinc-200 bg-white mt-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <RotaJustaLogo variant="navbar" />
            <span>·</span>
            <span>Vitrine local com entrega integrada em Porto Alegre (RS)</span>
          </div>
          <button
            type="button"
            onClick={onBackToRotaJusta}
            className="self-start sm:self-auto font-semibold text-emerald-700 hover:underline"
          >
            {backButtonLabel} →
          </button>
        </div>
      </footer>
    </div>
  );
}

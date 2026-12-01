import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bike,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  LogIn,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingDown,
  Truck,
  User,
  Zap,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  fetchPublicLandingCatalogInSupabase,
  fetchVipWaitlistCountInSupabase,
  PublicActiveStorefrontListing,
  registerVipLeadInSupabase,
  VipLeadSubmissionResult,
  VipProfileChoice,
} from '../lib/supabaseService';
import { CargoSize, StoreProduct, VehicleType } from '../types';
import {
  formatSmartCpfOrCnpjMask,
  onlyDigits,
  validateCpfOrCnpj,
} from '../utils/documentValidation';
import {
  formatPhoneMask,
  isValidBrPhone,
} from '../utils/phoneValidation';
import { calculatePricing, formatBRL } from '../utils/pricing';
import { isSafeImageUrl } from '../utils/storefront';
import { RegProfileChoice } from './AuthScreen';
import { BrandLogo } from './BrandLogo';
import type { EcommerceCatalogSelection } from './EcommerceCatalogPage';
import { LegalDocTab, LegalModal } from './LegalModal';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  onlineCouriersCount: number;
  isLoadingOnlineCount: boolean;
  isDatabaseEmpty: boolean;
  isCheckingEmpty: boolean;
  isSeeding: boolean;
  dbError: string | null;
  onOpenLogin: () => void;
  onOpenRegister: (presetChoice: RegProfileChoice) => void;
  onOpenTracking: (code?: string) => void;
  onOpenStorefront: (merchantId: string, productId?: string) => void;
  onOpenEcommerceCatalog: (
    initialSelection?: EcommerceCatalogSelection | null
  ) => void;
  onSeedTestData: () => Promise<void>;
}

const VIP_PROFILE_OPTIONS: Array<{
  id: VipProfileChoice;
  label: string;
  description: string;
  icon: typeof Store;
}> = [
  {
    id: 'lojista',
    label: 'Lojista / Empresa',
    description: 'Vitrine local, entregas e frotas com tarifa própria por km',
    icon: Store,
  },
  {
    id: 'entregador',
    label: 'Motorista / Entregador',
    description: 'Entregas e pequenos fretes via Pix sem taxa abusiva',
    icon: Bike,
  },
  {
    id: 'cliente',
    label: 'Cliente / Mudança',
    description: 'Solicitar entregas, compras locais e pequenas mudanças',
    icon: User,
  },
];

function UrbanRouteMeshBackground() {
  const gridId = useId();
  const glowId = useId();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Subtle Radial Atmosphere */}
      <div
        className="absolute -top-32 left-1/4 h-[520px] w-[520px] rounded-full opacity-25 blur-[120px]"
        style={{ background: 'radial-gradient(circle, #00A86B 0%, transparent 70%)' }}
      />
      <div
        className="absolute bottom-0 right-1/5 h-[420px] w-[420px] rounded-full opacity-15 blur-[110px]"
        style={{ background: 'radial-gradient(circle, #10B981 0%, transparent 70%)' }}
      />

      {/* Animated SVG Urban Route Mesh */}
      <svg
        className="h-full w-full opacity-75"
        viewBox="0 0 1440 820"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id={gridId}
            width="64"
            height="64"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke="rgba(0, 168, 107, 0.08)"
              strokeWidth="1"
            />
            <circle cx="0" cy="0" r="1.2" fill="rgba(0, 168, 107, 0.16)" />
          </pattern>
          <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect width="1440" height="820" fill={`url(#${gridId})`} />

        {/* Architectural Diagonal Urban Arterials */}
        <path
          d="M -40 620 L 380 410 L 760 470 L 1160 220 L 1500 160"
          stroke="rgba(255,255,255,0.05)"
          strokeWidth="1.5"
        />
        <path
          d="M 80 120 L 420 280 L 820 190 L 1240 420 L 1480 540"
          stroke="rgba(255,255,255,0.04)"
          strokeWidth="1.5"
        />
        <path
          d="M 210 780 L 540 530 L 960 580 L 1360 320"
          stroke="rgba(255,255,255,0.04)"
          strokeWidth="1.5"
        />

        {/* Animated Primary Route 1 */}
        <path
          id="rj-route-1"
          d="M 90 610 C 260 520, 340 340, 560 350 C 780 360, 860 190, 1140 205 C 1270 212, 1340 160, 1410 125"
          stroke="#00A86B"
          strokeOpacity="0.48"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="animate-route-flow"
          filter={`url(#${glowId})`}
        />

        {/* Animated Secondary Route 2 */}
        <path
          id="rj-route-2"
          d="M 160 190 C 370 230, 490 460, 740 450 C 980 440, 1080 570, 1340 500"
          stroke="#34D399"
          strokeOpacity="0.34"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="animate-route-flow-slow"
        />

        {/* Animated Cross Route 3 */}
        <path
          id="rj-route-3"
          d="M 480 740 C 570 600, 680 490, 860 400 C 1010 325, 1100 280, 1260 110"
          stroke="#00A86B"
          strokeOpacity="0.28"
          strokeWidth="1.6"
          strokeLinecap="round"
          className="animate-route-flow"
        />

        {/* Hub Nodes with Real-Time Pulse Rings */}
        {[
          { x: 245, y: 515, delay: '0s' },
          { x: 560, y: 350, delay: '0.7s' },
          { x: 740, y: 450, delay: '1.3s' },
          { x: 1140, y: 205, delay: '0.4s' },
          { x: 1255, y: 515, delay: '1.8s' },
        ].map((node, idx) => (
          <g key={idx}>
            <circle
              cx={node.x}
              cy={node.y}
              r="11"
              stroke="#00A86B"
              strokeWidth="1.5"
              strokeOpacity="0.55"
              className="animate-node-ring"
              style={{ animationDelay: node.delay }}
            />
            <circle
              cx={node.x}
              cy={node.y}
              r="4.5"
              fill="#00A86B"
              stroke="#0A0F0D"
              strokeWidth="1.5"
            />
          </g>
        ))}

        {/* Moving Vehicle Marker 1 (Delivery Truck / Utility Icon) */}
        <g filter={`url(#${glowId})`}>
          <circle r="13" fill="#0A0F0D" stroke="#00A86B" strokeWidth="1.8" />
          <path
            d="M-5 -3 H2 V3 H-5 Z M2 -1 H5 L6 1 V3 H2 Z"
            fill="#34D399"
          />
          <circle cx="-3" cy="4" r="1.3" fill="#FFFFFF" />
          <circle cx="4" cy="4" r="1.3" fill="#FFFFFF" />
          <animateMotion
            dur="16s"
            repeatCount="indefinite"
            path="M 90 610 C 260 520, 340 340, 560 350 C 780 360, 860 190, 1140 205 C 1270 212, 1340 160, 1410 125"
          />
        </g>

        {/* Moving Vehicle Marker 2 (Courier Moto / Express Icon) */}
        <g filter={`url(#${glowId})`}>
          <circle r="11" fill="#0A0F0D" stroke="#34D399" strokeWidth="1.6" />
          <path
            d="M-4 1 L-1 -3 L3 -3 L4 1 M-4 2 H4"
            stroke="#34D399"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <animateMotion
            dur="13s"
            begin="2s"
            repeatCount="indefinite"
            path="M 160 190 C 370 230, 490 460, 740 450 C 980 440, 1080 570, 1340 500"
          />
        </g>

        {/* Moving Vehicle Marker 3 (Fast Express Pin) */}
        <g>
          <circle r="9" fill="#00A86B" fillOpacity="0.9" />
          <circle r="3.5" fill="#FFFFFF" />
          <animateMotion
            dur="11s"
            begin="4s"
            repeatCount="indefinite"
            path="M 480 740 C 570 600, 680 490, 860 400 C 1010 325, 1100 280, 1260 110"
          />
        </g>
      </svg>

      {/* Bottom Fade Scrim into Section Below */}
      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0A0F0D] to-transparent" />
    </div>
  );
}

export function LandingPage({
  onlineCouriersCount,
  isLoadingOnlineCount,
  isDatabaseEmpty,
  isCheckingEmpty,
  isSeeding,
  dbError,
  onOpenLogin,
  onOpenRegister,
  onOpenTracking,
  onOpenStorefront,
  onOpenEcommerceCatalog,
  onSeedTestData,
}: LandingPageProps) {
  // Interactive Hero Simulator State
  const [simModality, setSimModality] = useState<'rapida' | 'frete'>('rapida');
  const [simDistanceKm, setSimDistanceKm] = useState<number>(6);
  const [simUrbanVehicle, setSimUrbanVehicle] = useState<'Moto' | 'Bike'>(
    'Moto'
  );
  const [simCargoSize, setSimCargoSize] = useState<CargoSize>('medio');
  const [simIncludeHelper, setSimIncludeHelper] = useState<boolean>(false);

  // Public Storefronts Live Preview + VIP Waitlist Count
  const [storefronts, setStorefronts] = useState<
    PublicActiveStorefrontListing[]
  >([]);
  const [isLoadingStorefronts, setIsLoadingStorefronts] = useState<boolean>(true);
  const [vipWaitlistCount, setVipWaitlistCount] = useState<number>(0);
  const [failedProductImgIds, setFailedProductImgIds] = useState<
    Record<string, boolean>
  >({});

  // VIP Pre-registration Form State
  const [vipProfileChoice, setVipProfileChoice] =
    useState<VipProfileChoice>('lojista');
  const [vipName, setVipName] = useState<string>('');
  const [vipWhatsapp, setVipWhatsapp] = useState<string>('');
  const [vipDocument, setVipDocument] = useState<string>('');
  const [vipSubmitting, setVipSubmitting] = useState<boolean>(false);
  const [vipError, setVipError] = useState<string | null>(null);
  const [vipConfirmed, setVipConfirmed] =
    useState<VipLeadSubmissionResult | null>(null);

  // Tracking Quick Lookup & Legal Modal
  const [trackCodeDraft, setTrackCodeDraft] = useState<string>('');
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);

  const loadPublicData = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setIsLoadingStorefronts(false);
      return;
    }
    try {
      const [catalogData, vipCount] = await Promise.all([
        fetchPublicLandingCatalogInSupabase().catch(() => ({
          listings: [] as PublicActiveStorefrontListing[],
          platformPixKey: null,
        })),
        fetchVipWaitlistCountInSupabase().catch(() => 0),
      ]);
      setStorefronts(catalogData.listings);
      setVipWaitlistCount(vipCount);
    } finally {
      setIsLoadingStorefronts(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicData();
    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel('rotajusta-prelaunch-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          void loadPublicData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadPublicData]);

  // Real-time Simulator Calculations
  const simCalculation = useMemo(() => {
    const vehicleType: VehicleType =
      simModality === 'frete'
        ? 'Utilitário / Picape / Van'
        : simUrbanVehicle;

    const pricing = calculatePricing(
      simModality,
      simDistanceKm,
      1,
      simModality === 'frete'
        ? {
            cargoSize: simCargoSize,
            includeHelper: simIncludeHelper,
          }
        : undefined,
      vehicleType
    );

    const effectiveCostPerKm = pricing.grossTotal / Math.max(1, simDistanceKm);
    const avgSpeedKmh =
      simModality === 'frete'
        ? 22
        : simUrbanVehicle === 'Bike'
        ? 16
        : 28;
    const prepMinutes = simModality === 'frete' ? 12 : 6;
    const estimatedMinutes = Math.round(
      (simDistanceKm / avgSpeedKmh) * 60 + prepMinutes
    );

    // Traditional intermediary app markup (~32% higher due to platform commission + surge)
    const intermediaryTotal = Number((pricing.grossTotal * 1.32).toFixed(2));
    const savingsValue = Number(
      Math.max(0, intermediaryTotal - pricing.grossTotal).toFixed(2)
    );
    const savingsPercent = Math.round(
      (savingsValue / Math.max(1, intermediaryTotal)) * 100
    );

    const courierNetPayout =
      simUrbanVehicle === 'Bike' && simModality === 'rapida'
        ? pricing.evNetPayout
        : pricing.basePayout;

    return {
      pricing,
      effectiveCostPerKm,
      estimatedMinutes,
      intermediaryTotal,
      savingsValue,
      savingsPercent,
      courierNetPayout,
    };
  }, [
    simModality,
    simDistanceKm,
    simUrbanVehicle,
    simCargoSize,
    simIncludeHelper,
  ]);

  const featuredDemoItems = useMemo(() => {
    const list: Array<{
      store: PublicActiveStorefrontListing;
      product: StoreProduct;
    }> = [];
    for (const store of storefronts) {
      for (const product of store.activeProducts) {
        list.push({ store, product });
        if (list.length >= 3) return list;
      }
    }
    return list;
  }, [storefronts]);

  const scrollToSection = (sectionId: string) => {
    document
      .getElementById(sectionId)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const vipDocumentDigits = onlyDigits(vipDocument);
  const vipDocumentValidation = useMemo(
    () => validateCpfOrCnpj(vipDocument),
    [vipDocument]
  );

  const handleVipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVipError(null);

    const cleanName = vipName.trim();
    if (cleanName.length < 2) {
      setVipError('Por favor, informe seu nome completo ou nome da empresa.');
      return;
    }
    if (!isValidBrPhone(vipWhatsapp)) {
      setVipError(
        'Informe um WhatsApp válido com DDD (10 ou 11 dígitos, ex.: (51) 99999-0000).'
      );
      return;
    }
    if (!vipDocumentValidation.valid) {
      setVipError(
        vipDocumentValidation.error ||
          'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.'
      );
      return;
    }

    setVipSubmitting(true);
    try {
      const result = await registerVipLeadInSupabase({
        profileCategory: vipProfileChoice,
        name: cleanName,
        whatsapp: vipWhatsapp,
        document: vipDocument,
      });
      setVipConfirmed(result);
      if (!result.alreadyRegistered) {
        setVipWaitlistCount((c) => c + 1);
      }
    } catch (err) {
      setVipError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir seu pré-cadastro VIP agora.'
      );
    } finally {
      setVipSubmitting(false);
    }
  };

  const onlineStatusText = isLoadingOnlineCount
    ? 'Verificando rede em Porto Alegre'
    : onlineCouriersCount > 0
    ? `${onlineCouriersCount} condutor(es) em operação demo`
    : 'Operação piloto · Porto Alegre (RS)';

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0F0D] text-zinc-100 selection:bg-[#00A86B]/30 selection:text-white">
      {/* Top Bar: Clean 3-Zone Dark Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0A0F0D]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 lg:gap-8 px-4 py-3 sm:px-6">
          <a
            href="#inicio-rotajusta"
            className="inline-flex items-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00A86B]"
          >
            <BrandLogo variant="navbar" theme="dark" />
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-300"
          >
            <a
              href="#simulador-capa"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Simulador
            </a>
            <a
              href="#pilares"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Pilares
            </a>
            <a
              href="#vitrine-demo"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Vitrine ao Vivo
            </a>
            <a
              href="#lista-vip"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Lista VIP
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-100 transition-all hover:border-[#00A86B]/70 hover:bg-[#00A86B]/15 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A86B]"
            >
              <LogIn
                className="h-3.5 w-3.5 text-[#00A86B] shrink-0"
                aria-hidden="true"
              />
              <span>Entrar / Acesso ao Sistema</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 1. Animated Dark Hero + Live Interactive Simulator on the Cover */}
        <section
          id="inicio-rotajusta"
          className="relative overflow-hidden border-b border-white/10 bg-[#0A0F0D]"
        >
          <UrbanRouteMeshBackground />

          <div className="relative z-10 mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              {/* Hero Left Column: Brand Logo + Launch Pulse + Headline + Direct CTA */}
              <div className="lg:col-span-6 space-y-6">
                <div className="flex flex-col items-start gap-4">
                  <BrandLogo
                    variant="hero"
                    theme="dark"
                    layout="horizontal"
                    align="start"
                  />
                  <div className="inline-flex items-center gap-2.5 rounded-full border border-[#00A86B]/40 bg-[#00A86B]/12 px-3.5 py-1.5 text-xs font-semibold text-emerald-300">
                    <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00A86B] opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00A86B]" />
                    </span>
                    <span>Lançamento em breve • Porto Alegre</span>
                  </div>
                </div>

                <h1
                  className="font-display font-bold tracking-tight text-white leading-[1.09] text-balance max-w-2xl"
                  style={{ fontSize: 'clamp(2.05rem, 3.8vw, 3.35rem)' }}
                >
                  A nova inteligência logística para entregas urbanas, vitrine
                  local e pequenas mudanças.
                </h1>

                <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl">
                  Conectamos comércios de bairro, transportadores com tarifa
                  própria por km e entregadores urbanos em uma infraestrutura
                  transparente via Pix — sem comissões abusivas de
                  intermediários.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => scrollToSection('lista-vip')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#00A86B] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-[#00A86B]/20 transition-all hover:bg-[#00945E] hover:-translate-y-0.5 whitespace-nowrap shrink-0"
                  >
                    <span>Garantir Acesso VIP</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenEcommerceCatalog()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#111827]/80 px-4 py-3 text-sm font-semibold text-zinc-200 transition-colors hover:border-white/30 hover:bg-[#111827] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <Store
                      className="h-4 w-4 text-[#00A86B] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Ver Vitrine Demo</span>
                  </button>
                </div>

                {/* Quick Tracking & Install Bar */}
                <div className="pt-2 space-y-3 max-w-lg">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onOpenTracking(trackCodeDraft.trim() || undefined);
                    }}
                    className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#111827]/85 p-2.5 sm:flex-row sm:items-center backdrop-blur-sm"
                  >
                    <div className="relative flex-1">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={trackCodeDraft}
                        onChange={(e) => setTrackCodeDraft(e.target.value)}
                        placeholder="Acompanhar entrega demo (#RS-XXXX)"
                        aria-label="Código do pedido para rastreamento"
                        className="w-full rounded-lg border border-white/10 bg-[#0A0F0D] pl-8 pr-3 py-2 font-mono text-xs font-semibold uppercase text-white placeholder:normal-case placeholder:font-normal placeholder:text-zinc-500 focus:border-[#00A86B] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#00A86B]/50 bg-[#00A86B]/15 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition-colors hover:bg-[#00A86B]/25 whitespace-nowrap shrink-0"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Rastrear</span>
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
                    <span>{onlineStatusText}</span>
                    {vipWaitlistCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-emerald-300">
                          {vipWaitlistCount} cadastro(s) na lista prioritária
                        </span>
                      </>
                    )}
                    <PWAInstallButton />
                  </div>
                </div>
              </div>

              {/* Hero Right Column: Interactive Distance & Savings Simulator */}
              <div id="simulador-capa" className="lg:col-span-6">
                <div className="rounded-2xl border border-white/12 bg-[#111827]/95 p-5 sm:p-6 shadow-2xl backdrop-blur-md space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div>
                      <p className="text-xs font-semibold text-[#00A86B]">
                        Simulador em Tempo Real
                      </p>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                        Calcule Custo, Tempo e Economia
                      </h2>
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                      {simDistanceKm.toLocaleString('pt-BR', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}{' '}
                      km em POA
                    </span>
                  </div>

                  {/* Modality Selector */}
                  <div
                    role="group"
                    aria-label="Escolha a modalidade para simulação"
                    className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#0A0F0D] p-1 border border-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => setSimModality('rapida')}
                      className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                        simModality === 'rapida'
                          ? 'bg-[#00A86B] text-white shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Bike className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Entrega Urbana</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimModality('frete')}
                      className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                        simModality === 'frete'
                          ? 'bg-[#00A86B] text-white shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Pequena Mudança / Frete</span>
                    </button>
                  </div>

                  {/* Distance Slider (1 km to 40 km) */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="hero-distance-slider"
                        className="font-semibold text-zinc-200"
                      >
                        Distância estimada do trajeto
                      </label>
                      <span className="font-mono text-sm font-bold text-white tabular-nums">
                        {simDistanceKm} km
                      </span>
                    </div>
                    <input
                      id="hero-distance-slider"
                      type="range"
                      min={1}
                      max={40}
                      step={0.5}
                      value={simDistanceKm}
                      onChange={(e) =>
                        setSimDistanceKm(Number(e.target.value) || 1)
                      }
                      className="w-full h-2 rounded-lg bg-[#0A0F0D] accent-[#00A86B] cursor-pointer"
                    />
                    <div className="flex justify-between font-mono text-[11px] text-zinc-500 tabular-nums">
                      <span>1 km</span>
                      <span>10 km</span>
                      <span>20 km</span>
                      <span>30 km</span>
                      <span>40 km</span>
                    </div>
                  </div>

                  {/* Contextual Vehicle / Freight Options */}
                  {simModality === 'rapida' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSimUrbanVehicle('Moto')}
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          simUrbanVehicle === 'Moto'
                            ? 'border-[#00A86B] bg-[#00A86B]/15 text-white font-semibold'
                            : 'border-white/10 bg-[#0A0F0D]/70 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div>Moto Urbana</div>
                        <div className="font-mono text-[11px] text-zinc-400 mt-0.5">
                          Agilidade em média 28 km/h
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSimUrbanVehicle('Bike')}
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          simUrbanVehicle === 'Bike'
                            ? 'border-[#00A86B] bg-[#00A86B]/15 text-white font-semibold'
                            : 'border-white/10 bg-[#0A0F0D]/70 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div>Bike / E-Bike</div>
                        <div className="font-mono text-[11px] text-emerald-300 mt-0.5">
                          -50% na taxa operacional
                        </div>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSimCargoSize((prev) =>
                            prev === 'medio' ? 'grande' : 'medio'
                          )
                        }
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          simCargoSize === 'grande'
                            ? 'border-[#00A86B] bg-[#00A86B]/15 text-white font-semibold'
                            : 'border-white/10 bg-[#0A0F0D]/70 text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        <div>
                          Porte: {simCargoSize === 'grande' ? 'Grande' : 'Médio'}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-400 mt-0.5">
                          {simCargoSize === 'grande' ? '+R$ 25,00' : 'Padrão'}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSimIncludeHelper((prev) => !prev)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          simIncludeHelper
                            ? 'border-[#00A86B] bg-[#00A86B]/15 text-white font-semibold'
                            : 'border-white/10 bg-[#0A0F0D]/70 text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        <div>
                          Ajudante: {simIncludeHelper ? 'Incluído' : 'Opcional'}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-400 mt-0.5">
                          {simIncludeHelper ? '+R$ 40,00' : 'Sem ajudante'}
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Real-time Telemetry Grid */}
                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-white/10 bg-[#0A0F0D] p-3.5">
                    <div>
                      <p className="text-[11px] text-zinc-400">Estimativa Rota Justa</p>
                      <p className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums mt-0.5">
                        {formatBRL(simCalculation.pricing.grossTotal)}
                      </p>
                    </div>
                    <div className="border-l border-white/10 pl-3">
                      <p className="text-[11px] text-zinc-400">Média por Km</p>
                      <p className="font-mono text-base sm:text-lg font-bold text-[#00A86B] tabular-nums mt-0.5">
                        {formatBRL(simCalculation.effectiveCostPerKm)}
                        <span className="text-[11px] font-normal text-zinc-400">
                          /km
                        </span>
                      </p>
                    </div>
                    <div className="border-l border-white/10 pl-3">
                      <p className="text-[11px] text-zinc-400 flex items-center gap-1">
                        <Clock className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                        <span>Tempo Est.</span>
                      </p>
                      <p className="font-mono text-base sm:text-lg font-bold text-zinc-100 tabular-nums mt-0.5">
                        ~{simCalculation.estimatedMinutes} min
                      </p>
                    </div>
                  </div>

                  {/* Savings Comparison vs Abusive Intermediaries */}
                  <div className="rounded-xl border border-[#00A86B]/30 bg-[#00A86B]/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Economia sem taxas abusivas de intermediários</span>
                      </span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        -{simCalculation.savingsPercent}% ({formatBRL(simCalculation.savingsValue)})
                      </span>
                    </div>

                    <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span>Intermediários tradicionais</span>
                        <span className="line-through">
                          {formatBRL(simCalculation.intermediaryTotal)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#0A0F0D] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#00A86B] transition-all duration-300"
                          style={{
                            width: `${Math.max(
                              52,
                              100 - simCalculation.savingsPercent
                            )}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-zinc-200">
                        <span>
                          Repasse líquido ao condutor:{' '}
                          <strong className="text-emerald-300">
                            {formatBRL(simCalculation.courierNetPayout)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={onOpenLogin}
                          className="font-sans font-semibold text-emerald-300 hover:text-white underline underline-offset-4"
                        >
                          Simular na Demo →
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Dynamic 3-Pillar Bento Showcase */}
        <section
          id="pilares"
          className="border-b border-white/10 bg-[#0D1311] py-16 sm:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold text-[#00A86B]">
                Arquitetura da Plataforma
              </p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white text-balance">
                Três motores operando juntos com transparência total em cada km.
              </h2>
              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
                Cada perfil acessa ferramentas dedicadas para reduzir custos de
                operação, acelerar entregas urbanas e comparar pequenas mudanças
                sem intermediários ocultos.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Pillar 1 (Featured Wide Span) */}
              <article className="lg:col-span-5 group rounded-2xl border border-white/10 bg-[#111827]/90 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 hover:border-[#00A86B]/55 hover:shadow-[0_0_36px_-10px_rgba(0,168,107,0.35)]">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00A86B]/15 border border-[#00A86B]/30 text-[#00A86B] transition-transform duration-300 group-hover:scale-105">
                      <Store className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs text-zinc-500">01. Comércio</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-white">
                    Comércio Local &amp; Vitrine
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Publique sua loja online com galeria de fotos, cálculo
                    automático de frete pelo CEP do comprador e código de
                    rastreio ao vivo, mantendo 100% da margem da sua venda.
                  </p>
                </div>
                <div className="pt-6 mt-6 border-t border-white/10 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">
                    Link próprio · Sem mensalidade oculta
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenRegister('pj_lojista')}
                    className="font-semibold text-[#00A86B] hover:text-emerald-300 whitespace-nowrap"
                  >
                    Cadastrar PJ →
                  </button>
                </div>
              </article>

              {/* Pillar 2 */}
              <article className="lg:col-span-4 group rounded-2xl border border-white/10 bg-[#111827]/90 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 hover:border-[#00A86B]/55 hover:shadow-[0_0_36px_-10px_rgba(0,168,107,0.35)]">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00A86B]/15 border border-[#00A86B]/30 text-[#00A86B] transition-transform duration-300 group-hover:scale-105">
                      <Truck className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs text-zinc-500">02. Fretes</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-white">
                    Pequenas Mudanças &amp; Fretes (R$/km)
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Informe origem e destino para comparar veículos utilitários,
                    VUC e caminhões baú cadastrados em ranking automático pelo
                    menor valor total por quilômetro.
                  </p>
                </div>
                <div className="pt-6 mt-6 border-t border-white/10 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">
                    Comparativo instantâneo de frota
                  </span>
                  <button
                    type="button"
                    onClick={() => scrollToSection('simulador-capa')}
                    className="font-semibold text-[#00A86B] hover:text-emerald-300 whitespace-nowrap"
                  >
                    Simular km →
                  </button>
                </div>
              </article>

              {/* Pillar 3 */}
              <article className="lg:col-span-3 group rounded-2xl border border-white/10 bg-[#111827]/90 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 hover:border-[#00A86B]/55 hover:shadow-[0_0_36px_-10px_rgba(0,168,107,0.35)]">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00A86B]/15 border border-[#00A86B]/30 text-[#00A86B] transition-transform duration-300 group-hover:scale-105">
                      <Zap className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs text-zinc-500">03. Frota</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-white">
                    Entregadores &amp; Transportadores
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Recebimento ágil via Pix, tarifa própria por km para frotas
                    PJ e 50% de desconto na taxa operacional para bicicletas e
                    veículos elétricos.
                  </p>
                </div>
                <div className="pt-6 mt-6 border-t border-white/10 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Pix direto · Autonomia</span>
                  <button
                    type="button"
                    onClick={() => onOpenRegister('pf_entregador')}
                    className="font-semibold text-[#00A86B] hover:text-emerald-300 whitespace-nowrap"
                  >
                    Participar →
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* 3. Live Operational Preview & Commercial Field Demo Strip */}
        <section
          id="vitrine-demo"
          className="border-b border-white/10 bg-[#0A0F0D] py-14 sm:py-16"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1.5 max-w-2xl">
                <p className="text-xs font-semibold text-[#00A86B]">
                  Plataforma Operacional Ao Vivo
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Vitrine local, cotações e frota prontas para demonstração.
                </h2>
                <p className="text-sm text-zinc-400">
                  Acesse o ambiente completo com lojas parceiras ativas,
                  rastreamento em tempo real e cálculo por km para apresentações
                  comerciais em campo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenEcommerceCatalog()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#111827] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white transition-colors hover:border-[#00A86B]/60 whitespace-nowrap"
                >
                  <Store className="h-4 w-4 text-[#00A86B]" aria-hidden="true" />
                  <span>Abrir Vitrine Pública</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4 text-[#00A86B]" aria-hidden="true" />
                  <span>Entrar / Acesso ao Sistema</span>
                </button>
              </div>
            </div>

            {!isLoadingStorefronts && featuredDemoItems.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {featuredDemoItems.map(({ store, product }) => {
                  const rawImg =
                    product.imageUrl || (product.images && product.images[0]);
                  const showImg =
                    isSafeImageUrl(rawImg) && !failedProductImgIds[product.id];
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() =>
                        onOpenStorefront(store.merchantId, product.id)
                      }
                      className="group text-left rounded-2xl border border-white/10 bg-[#111827]/80 p-4 flex items-center gap-4 transition-all hover:border-[#00A86B]/50 hover:bg-[#111827]"
                    >
                      <div className="h-16 w-16 rounded-xl bg-[#0A0F0D] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                        {showImg ? (
                          <img
                            src={rawImg}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedProductImgIds((prev) => ({
                                ...prev,
                                [product.id]: true,
                              }))
                            }
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <Package
                            className="h-6 w-6 text-[#00A86B]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[11px] text-zinc-400 truncate">
                          {store.storeName} · {store.neighborhood}
                        </p>
                        <p className="text-sm font-bold text-white truncate">
                          {product.name}
                        </p>
                        <p className="font-mono text-sm font-bold text-[#00A86B] tabular-nums">
                          {formatBRL(product.price)}
                        </p>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 text-zinc-500 group-hover:text-[#00A86B] shrink-0 transition-colors"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 4. Interactive VIP Pre-Registration Section */}
        <section id="lista-vip" className="bg-[#0D1311] py-16 sm:py-24">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="rounded-3xl border border-white/12 bg-[#111827]/95 p-6 sm:p-10 shadow-2xl space-y-8">
              <div className="text-center space-y-2.5 max-w-xl mx-auto">
                <p className="text-xs font-semibold text-[#00A86B]">
                  Acesso Antecipado · Porto Alegre &amp; Região
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white text-balance">
                  Garanta seu lugar no Pré-Cadastro VIP
                </h2>
                <p className="text-sm text-zinc-400">
                  Escolha seu perfil, informe seu WhatsApp e receba prioridade na
                  ativação de lojas, frotas de frete e rotas de lançamento.
                </p>
              </div>

              {vipConfirmed ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="animate-vip-pop rounded-2xl border border-[#00A86B]/50 bg-[#00A86B]/12 p-7 text-center space-y-5"
                >
                  <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00A86B] text-white shadow-lg shadow-[#00A86B]/30">
                    <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
                      Você está na lista prioritária do Rota Justa!
                    </h3>
                    <p className="text-sm text-zinc-300 max-w-lg mx-auto leading-relaxed">
                      Recebemos o pré-cadastro de{' '}
                      <strong className="text-white">{vipConfirmed.name}</strong>{' '}
                      ({vipConfirmed.document ? (
                        <span className="font-mono text-white">
                          {vipConfirmed.document}
                        </span>
                      ) : null}
                      ) como{' '}
                      <strong className="text-emerald-300">
                        {vipConfirmed.profileLabel}
                      </strong>{' '}
                      pelo WhatsApp{' '}
                      <span className="font-mono text-white">
                        {vipConfirmed.whatsapp}
                      </span>
                      . Assim que seu acesso for liberado, enviaremos o link de ativação no seu WhatsApp.
                    </p>
                    <p className="text-[11px] font-mono text-emerald-300/90">
                      Status atual:{' '}
                      {vipConfirmed.vipStatus === 'liberado'
                        ? 'Liberado para ativação'
                        : 'Pendente de liberação VIP'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={onOpenLogin}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#00A86B] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#00945E] transition-colors"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Explorar Demo ao Vivo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVipConfirmed(null);
                        setVipName('');
                        setVipWhatsapp('');
                        setVipDocument('');
                        setVipError(null);
                      }}
                      className="rounded-xl border border-white/15 bg-[#0A0F0D] px-4 py-2.5 text-xs sm:text-sm font-semibold text-zinc-300 hover:text-white transition-colors"
                    >
                      Cadastrar outro perfil
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleVipSubmit} className="space-y-6">
                  <div className="space-y-2.5">
                    <span className="block text-xs font-semibold text-zinc-300">
                      1. Selecione seu perfil principal
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {VIP_PROFILE_OPTIONS.map((option) => {
                        const Icon = option.icon;
                        const active = vipProfileChoice === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setVipProfileChoice(option.id)}
                            className={`rounded-xl border p-3.5 text-left transition-all flex flex-col gap-2 ${
                              active
                                ? 'border-[#00A86B] bg-[#00A86B]/15 text-white shadow-[0_0_24px_-8px_rgba(0,168,107,0.45)]'
                                : 'border-white/10 bg-[#0A0F0D]/80 text-zinc-300 hover:border-white/25 hover:text-white'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <Icon
                                className={`h-5 w-5 ${
                                  active ? 'text-[#00A86B]' : 'text-zinc-400'
                                }`}
                                aria-hidden="true"
                              />
                              {active && (
                                <CheckCircle2
                                  className="h-4 w-4 text-[#00A86B]"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <div>
                              <p className="text-xs font-bold leading-snug">
                                {option.label}
                              </p>
                              <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                                {option.description}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="vip-name-input"
                        className="block text-xs font-semibold text-zinc-300 mb-1.5"
                      >
                        2. Seu Nome ou Empresa
                      </label>
                      <input
                        id="vip-name-input"
                        type="text"
                        required
                        value={vipName}
                        onChange={(e) => setVipName(e.target.value)}
                        placeholder="Ex: Ana Paula / Mercado Sul"
                        className="w-full rounded-xl border border-white/15 bg-[#0A0F0D] px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#00A86B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="vip-whatsapp-input"
                        className="block text-xs font-semibold text-zinc-300 mb-1.5"
                      >
                        3. Telefone / WhatsApp com DDD
                      </label>
                      <input
                        id="vip-whatsapp-input"
                        type="tel"
                        inputMode="numeric"
                        maxLength={15}
                        required
                        value={vipWhatsapp}
                        onChange={(e) =>
                          setVipWhatsapp(formatPhoneMask(e.target.value))
                        }
                        placeholder="(51) 99999-0000"
                        className="w-full rounded-xl border border-white/15 bg-[#0A0F0D] px-4 py-3 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-[#00A86B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="vip-document-input"
                        className="block text-xs font-semibold text-zinc-300 mb-1.5"
                      >
                        4. CPF ou CNPJ
                      </label>
                      <input
                        id="vip-document-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={18}
                        required
                        value={vipDocument}
                        onChange={(e) =>
                          setVipDocument(
                            formatSmartCpfOrCnpjMask(e.target.value)
                          )
                        }
                        placeholder="000.000.000-00 ou CNPJ"
                        className={`w-full rounded-xl border bg-[#0A0F0D] px-4 py-3 font-mono text-sm text-white placeholder:text-zinc-500 focus:outline-none ${
                          vipDocumentDigits.length === 11 ||
                          vipDocumentDigits.length === 14
                            ? vipDocumentValidation.valid
                              ? 'border-[#00A86B] focus:border-[#00A86B]'
                              : 'border-red-500/80 focus:border-red-400'
                            : 'border-white/15 focus:border-[#00A86B]'
                        }`}
                      />
                      {(vipDocumentDigits.length === 11 ||
                        vipDocumentDigits.length === 14) && (
                        <p
                          className={`mt-1 text-[11px] font-medium ${
                            vipDocumentValidation.valid
                              ? 'text-emerald-400'
                              : 'text-red-300'
                          }`}
                        >
                          {vipDocumentValidation.valid
                            ? `${vipDocumentValidation.kind} válido`
                            : vipDocumentValidation.error}
                        </p>
                      )}
                    </div>
                  </div>

                  {vipError && (
                    <p
                      role="alert"
                      className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-2.5 text-xs font-medium text-red-200"
                    >
                      {vipError}
                    </p>
                  )}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-1">
                    <p className="text-xs text-zinc-400">
                      Dados protegidos · Sem spam. Convite enviado diretamente no
                      lançamento.
                    </p>
                    <button
                      type="submit"
                      disabled={vipSubmitting}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#00A86B] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-[#00A86B]/20 transition-all hover:bg-[#00945E] disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {vipSubmitting ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Salvando na Lista VIP...</span>
                        </>
                      ) : (
                        <>
                          <span>Garantir Acesso Prioritário</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>

        {/* Discreet empty database helper for initial demo setup */}
        {!isCheckingEmpty && isDatabaseEmpty && !dbError && (
          <section className="mx-auto max-w-7xl px-4 pb-10 sm:px-6">
            <div className="rounded-xl border border-[#00A86B]/30 bg-[#111827] px-4 py-3.5 text-xs text-zinc-200 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck
                  className="h-4 w-4 text-[#00A86B] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Base Supabase vazia. Carregue perfis iniciais de demonstração
                  (Admin + Condutores + Pedidos em Porto Alegre).
                </span>
              </div>
              <button
                type="button"
                disabled={isSeeding}
                onClick={() => void onSeedTestData()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00A86B] px-3.5 py-2 font-semibold text-white hover:bg-[#00945E] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isSeeding
                    ? 'Carregando...'
                    : 'Carregar Dados de Demonstração'}
                </span>
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Quiet Dark Footer */}
      <footer className="border-t border-white/10 bg-[#0A0F0D]">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-7 text-xs text-zinc-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <BrandLogo variant="navbar" theme="dark" />
            <span aria-hidden="true">·</span>
            <span>
              Soluções Logísticas Inteligentes · Porto Alegre (RS)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => setLegalModalTab('termos')}
              className="font-medium text-zinc-400 hover:text-white transition-colors"
            >
              Termos de Uso
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('privacidade')}
              className="font-medium text-zinc-400 hover:text-white transition-colors"
            >
              Política de Privacidade
            </button>
            <button
              type="button"
              onClick={() => onOpenEcommerceCatalog()}
              className="font-medium text-zinc-400 hover:text-white transition-colors"
            >
              Vitrine Pública
            </button>
            <button
              type="button"
              onClick={onOpenLogin}
              className="font-semibold text-[#00A86B] hover:text-emerald-300 transition-colors"
            >
              Entrar / Acesso ao Sistema
            </button>
          </div>
        </div>
      </footer>

      {legalModalTab && (
        <LegalModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}
    </div>
  );
}

import { resolvePortoAlegreCoordinates } from '../constants/portoAlegre';
import {
  ApprovalStatus,
  CargoSize,
  CourierDocumentsBundle,
  CourierQuickNotice,
  CourierQuickNoticeType,
  CourierStage,
  CustomerDeliveryRating,
  DeliveryStop,
  FinancialCustodyStatus,
  MerchantStorefrontConfig,
  Order,
  OrderFlowDirection,
  OrderStatus,
  OrderType,
  PaymentStatus,
  PersonType,
  PickupSchedule,
  PickupScheduleMode,
  PixKeyType,
  PixPaymentMethod,
  PjFleetVehicle,
  Profile,
  PropulsionType,
  Rating,
  StorefrontOrderSummary,
  StoreProduct,
  UserRole,
  VehicleType,
  VipLeadStatus,
} from '../types';
import { formatFullAddressLine } from '../utils/addressLookup';
import {
  formatCpfOrCnpj,
  formatSmartCpfOrCnpjMask,
  isValidCnpj,
  isValidCpf,
  onlyDigits,
  validateCpfOrCnpj,
} from '../utils/documentValidation';
import { isValidEmail, normalizeEmail } from '../utils/emailValidation';
import {
  isValidBrPhone,
  normalizeBrPhoneForStorage,
} from '../utils/phoneValidation';
import { formatPickupCode } from '../utils/pickupCode';
import { calculatePricing } from '../utils/pricing';
import {
  buildCourierQuickNotice,
  isCourierQuickNoticeType,
} from '../utils/quickNotice';
import {
  canAccessMerchantStorefront,
  decodeStorefrontMetaFromCompanyName,
  decodeStorefrontOrderTag,
  encodeStorefrontMetaInCompanyName,
  encodeStorefrontOrderTag,
  formatStorefrontItemsSummaryText,
  isPessoaJuridicaProfile,
  normalizeProductImages,
  normalizeStorefrontVehicle,
} from '../utils/storefront';
import {
  isValidBrazilianPlate,
  normalizePlateForDisplay,
} from '../utils/courierIdentity';
import { verifyTotpCode } from '../utils/totp';
import {
  createEmptyOnlineCountsByVehicle,
  isOrderReadyForCourierOffer,
  normalizeCourierVehicleCategory,
  OnlineCourierCountsByVehicle,
} from '../utils/vehicleCompatibility';
import { supabase } from './supabase';

export type DbApprovalStatus =
  | 'pendente'
  | 'em_analise_documentos'
  | 'aprovado'
  | 'bloqueado';
export type DbDeliveryStatus =
  | 'disponivel'
  | 'aguardando'
  | 'em_rota'
  | 'entregue';
export type DbStopStatus = 'pendente' | 'entregue';

interface DbProfileRow {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  accepts_marketing?: boolean | null;
  pix_key_type?: string | null;
  pix_key?: string | null;
  asaas_wallet_id?: string | null;
  person_type?: string | null;
  document_number?: string | null;
  company_legal_name?: string | null;
  role: UserRole;
  avatar_url?: string | null;
  vehicle_type: string | null;
  propulsion: string | null;
  vehicle_model?: string | null;
  vehicle_color?: string | null;
  vehicle_plate?: string | null;
  max_radius_km: number | null;
  cnh_ear?: boolean | null;
  status: string;
  two_factor_enabled?: boolean | null;
  rating_avg?: number | null;
  rating_count?: number | null;
  is_online?: boolean | null;
  business_segment?: string | null;
  created_at?: string | null;
}

interface DbRatingRow {
  id: string;
  delivery_id: string;
  from_profile_id: string;
  to_profile_id: string;
  stars: number;
  comment: string | null;
  created_at?: string | null;
}

interface DbDeliveryRow {
  id: string;
  profile_id?: string | null;
  user_id?: string | null;
  merchant_id?: string | null;
  seller_id?: string | null;
  requester_id?: string | null;
  buyer_id?: string | null;
  cliente_id?: string | null;
  customer_id?: string | null;
  client_id?: string | null;
  buyer_cpf?: string | null;
  buyer_phone?: string | null;
  buyer_email?: string | null;
  type: OrderType;
  pickup_address: string;
  delivery_region: string;
  distance_km: number | null;
  package_count: number | null;
  cargo_description: string | null;
  cargo_size: string | null;
  has_helper: boolean | null;
  access_notes: string | null;
  driver_payout: number | null;
  platform_fee: number | null;
  total_price: number | null;
  status: string;
  payment_method?: string | null;
  payment_status?: string | null;
  request_direction?: string | null;
  pickup_scheduled_at?: string | null;
  pickup_deadline_at?: string | null;
  courier_notice?: string | null;
  courier_notice_at?: string | null;
  driver_id: string | null;
  driver_name: string | null;
  source_channel: string | null;
  delivery_code?: string | null;
  codigo_confirmacao?: string | null;
  valor_loja?: number | null;
  valor_entregador?: number | null;
  comissao_plataforma?: number | null;
  status_financeiro?: string | null;
  asaas_split_response?: string | null;
  ready_for_pickup_at?: string | null;
  arrived_at_delivery_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export function generateConfirmationCode4Digits(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(1000 + (arr[0] % 9000));
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function deriveFallbackConfirmationCode4Digits(deliveryId: string): string {
  const hex = deliveryId.replace(/[^a-fA-F0-9]/g, '');
  if (hex.length >= 4) {
    const parsed = parseInt(hex.slice(-4), 16);
    if (!Number.isNaN(parsed)) {
      return String(1000 + (parsed % 9000));
    }
  }
  let hash = 0;
  for (let i = 0; i < deliveryId.length; i += 1) {
    hash = (hash * 31 + deliveryId.charCodeAt(i)) % 9000;
  }
  return String(1000 + Math.abs(hash));
}

function resolvePersistedOrDerivedConfirmationCode(
  row: Pick<
    DbDeliveryRow,
    'id' | 'delivery_code' | 'codigo_confirmacao' | 'source_channel'
  >
): string {
  const fromDeliveryCode =
    row.delivery_code && /^\d{4}$/.test(row.delivery_code.trim())
      ? row.delivery_code.trim()
      : undefined;
  const fromCodigoConfirmacao =
    row.codigo_confirmacao && /^\d{4}$/.test(row.codigo_confirmacao.trim())
      ? row.codigo_confirmacao.trim()
      : undefined;
  const codeMatch = String(row.source_channel || '').match(/\[CODE:(\d{4})\]/);
  return (
    fromDeliveryCode ||
    fromCodigoConfirmacao ||
    codeMatch?.[1] ||
    deriveFallbackConfirmationCode4Digits(row.id)
  );
}

function normalizeFinancialCustodyStatus(
  rawStatus?: string | null,
  paymentStatus?: PaymentStatus,
  orderStatus?: OrderStatus
): FinancialCustodyStatus {
  const clean = (rawStatus || '').trim().toLowerCase();
  if (clean === 'liberado_split') return 'liberado_split';
  if (clean === 'retido_em_custodia') return 'retido_em_custodia';
  if (clean === 'aguardando_pagamento') return 'aguardando_pagamento';
  if (orderStatus === 'Entregue' && paymentStatus === 'repassado') {
    return 'liberado_split';
  }
  if (paymentStatus === 'pago_lojista') {
    return 'retido_em_custodia';
  }
  return 'aguardando_pagamento';
}

export function normalizePhoneDigitsForComparison(
  raw?: string | null
): string {
  const digits = onlyDigits(raw || '');
  if (!digits) return '';
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

export function phonesMatch(
  a?: string | null,
  b?: string | null
): boolean {
  const dA = normalizePhoneDigitsForComparison(a);
  const dB = normalizePhoneDigitsForComparison(b);
  if (!dA || !dB || dA.length < 8 || dB.length < 8) return false;
  return dA === dB;
}

function quotePostgrestOrValue(raw: string): string {
  const escaped = raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function replaceOrAppendSourceTag(
  rawSource: string,
  pattern: RegExp,
  nextTag: string
): string {
  const stripped = rawSource.replace(pattern, '').replace(/\s+/g, ' ').trim();
  return `${stripped} ${nextTag}`.trim();
}

function ensureEssentialSourceTags(
  rawSource: string,
  fallbackOrder?: Order
): string {
  const trimmedRaw = (rawSource || '').trim();
  const baseName =
    trimmedRaw || fallbackOrder?.merchantName?.trim() || 'Lojista Porto Alegre';
  if (!fallbackOrder) return baseName;

  let next = baseName;
  const cleanMerchantId = String(fallbackOrder.merchantId || '').trim();
  if (
    cleanMerchantId &&
    cleanMerchantId !== 'lojista-supabase' &&
    !/\[UID:[^\]]+\]/.test(next)
  ) {
    next = `${next} [UID:${cleanMerchantId}]`;
  }
  if (
    fallbackOrder.flowDirection &&
    !/\[DIR:(?:enviar|receber)\]/.test(next)
  ) {
    next = `${next} [DIR:${fallbackOrder.flowDirection}]`;
  }
  if (
    fallbackOrder.requestedVehicle &&
    !/\[VEH:(?:bike|moto|carro|utilitario)\]/i.test(next)
  ) {
    const vTag = encodeVehicleTag(fallbackOrder.requestedVehicle);
    if (vTag) next = `${next} [VEH:${vTag}]`;
  }
  if (fallbackOrder.storefrontOrder && !/\[VORD:[^\]]*\]/.test(next)) {
    next = `${next} ${encodeStorefrontOrderTag(fallbackOrder.storefrontOrder)}`;
  }
  const cleanCustId = String(
    fallbackOrder.storefrontOrder?.customerId || ''
  ).trim();
  if (cleanCustId && !/\[CUST:[^\]]+\]/.test(next)) {
    next = `${next} [CUST:${cleanCustId}]`;
  }
  const cleanBuyerId = String(
    fallbackOrder.buyerId || fallbackOrder.storefrontOrder?.customerId || ''
  ).trim();
  if (cleanBuyerId && !/\[BUYER:[^\]]+\]/.test(next)) {
    next = `${next} [BUYER:${cleanBuyerId}]`;
  }
  const cleanBuyerCpf = onlyDigits(fallbackOrder.buyerCpf || '');
  if (cleanBuyerCpf && !/\[BCPF:[^\]]+\]/.test(next)) {
    next = `${next} [BCPF:${cleanBuyerCpf}]`;
  }
  const cleanBuyerPhone = String(
    fallbackOrder.buyerPhone || fallbackOrder.storefrontOrder?.customerPhone || ''
  ).trim();
  if (cleanBuyerPhone && !/\[BPHONE:[^\]]+\]/.test(next)) {
    next = `${next} [BPHONE:${encodeURIComponent(cleanBuyerPhone)}]`;
  }
  const cleanBuyerEmail = normalizeEmail(
    fallbackOrder.buyerEmail || fallbackOrder.storefrontOrder?.customerEmail || ''
  );
  if (cleanBuyerEmail && !/\[BEMAIL:[^\]]+\]/.test(next)) {
    next = `${next} [BEMAIL:${encodeURIComponent(cleanBuyerEmail)}]`;
  }
  if (
    fallbackOrder.confirmationCode &&
    /^\d{4}$/.test(fallbackOrder.confirmationCode) &&
    !/\[CODE:\d{4}\]/.test(next)
  ) {
    next = `${next} [CODE:${fallbackOrder.confirmationCode}]`;
  }
  if (
    fallbackOrder.paymentMethod === 'pix_plataforma' &&
    !next.includes('[PIX:plataforma]')
  ) {
    next = `${next} [PIX:plataforma]`;
  }
  if (
    fallbackOrder.readyForPickupAt &&
    !/\[RDY:[^\]]+\]/.test(next)
  ) {
    next = `${next} [RDY:${fallbackOrder.readyForPickupAt}]`;
  }

  return next.replace(/\s+/g, ' ').trim();
}

function mergeOrderMetadataFallback(
  normalized: Order,
  fallbackOrder?: Order
): Order {
  if (!fallbackOrder) return normalized;
  return {
    ...normalized,
    merchantId: normalized.merchantId || fallbackOrder.merchantId,
    merchantName:
      normalized.merchantName &&
      normalized.merchantName !== 'Lojista Porto Alegre'
        ? normalized.merchantName
        : fallbackOrder.merchantName || normalized.merchantName,
    merchantPhone: normalized.merchantPhone || fallbackOrder.merchantPhone,
    buyerId: normalized.buyerId || fallbackOrder.buyerId,
    buyerCpf: normalized.buyerCpf || fallbackOrder.buyerCpf,
    buyerPhone: normalized.buyerPhone || fallbackOrder.buyerPhone,
    buyerEmail: normalized.buyerEmail || fallbackOrder.buyerEmail,
    confirmationCode:
      normalized.confirmationCode || fallbackOrder.confirmationCode,
    storefrontOrder:
      normalized.storefrontOrder || fallbackOrder.storefrontOrder,
    storePayout: normalized.storePayout || fallbackOrder.storePayout,
    readyForPickupAt:
      normalized.readyForPickupAt || fallbackOrder.readyForPickupAt,
  };
}

export async function triggerAsaasSplitPayout(params: {
  orderId: string;
  orderCode: string;
  storePayout: number;
  courierSplitPayout: number;
  platformCommission: number;
  courierPixKey?: string | null;
  merchantId?: string;
}): Promise<{ dispatched: boolean; statusLabel: string; releasedAt: string }> {
  const releasedAt = new Date().toISOString();
  const payload = {
    event: 'ROTAJUSTA_SPLIT_RELEASE',
    orderId: params.orderId,
    orderCode: params.orderCode,
    releasedAt,
    splits: {
      valor_loja: Number(params.storePayout.toFixed(2)),
      valor_entregador: Number(params.courierSplitPayout.toFixed(2)),
      comissao_plataforma: Number(params.platformCommission.toFixed(2)),
    },
    courierPixKey: params.courierPixKey || null,
    merchantId: params.merchantId || null,
  };

  try {
    const { error } = await supabase.functions.invoke('asaas-split-release', {
      body: payload,
    });
    if (!error) {
      return {
        dispatched: true,
        statusLabel: 'Asaas Split disparado via Edge Function',
        releasedAt,
      };
    }
  } catch {
    // Edge function opcional ainda não implantada
  }

  const webhookUrl = (
    import.meta.env.VITE_ASAAS_SPLIT_WEBHOOK_URL as string | undefined
  )?.trim();
  if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (res.ok) {
          return {
            dispatched: true,
            statusLabel: 'Asaas Split enviado ao webhook configurado',
            releasedAt,
          };
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      // Não bloqueia conclusão local se webhook externo estiver offline
    }
  }

  return {
    dispatched: false,
    statusLabel: 'Split liberado e pronto para liquidação Asaas',
    releasedAt,
  };
}

const DELIVERY_OWNERSHIP_CANDIDATES = [
  'profile_id',
  'merchant_id',
  'seller_id',
  'requester_id',
  'user_id',
] as const;

type DeliveryOwnershipColumn = (typeof DELIVERY_OWNERSHIP_CANDIDATES)[number];

let cachedDeliveryOwnershipColsPromise: Promise<DeliveryOwnershipColumn[]> | null =
  null;

async function getDeliveryOwnershipColumns(): Promise<DeliveryOwnershipColumn[]> {
  if (!cachedDeliveryOwnershipColsPromise) {
    cachedDeliveryOwnershipColsPromise = (async () => {
      const results = await Promise.all(
        DELIVERY_OWNERSHIP_CANDIDATES.map(async (col) => {
          const { error } = await supabase
            .from('deliveries')
            .select(col)
            .limit(0);
          return error ? null : col;
        })
      );
      return results.filter((c): c is DeliveryOwnershipColumn => c !== null);
    })();
  }
  return cachedDeliveryOwnershipColsPromise;
}

const DELIVERY_BUYER_CANDIDATES = [
  'buyer_id',
  'cliente_id',
  'customer_id',
  'client_id',
  'user_id',
  'buyer_cpf',
  'buyer_phone',
  'buyer_email',
] as const;
type DeliveryBuyerColumn = (typeof DELIVERY_BUYER_CANDIDATES)[number];
let cachedDeliveryBuyerColsPromise: Promise<DeliveryBuyerColumn[]> | null = null;

async function getDeliveryBuyerColumns(): Promise<DeliveryBuyerColumn[]> {
  if (!cachedDeliveryBuyerColsPromise) {
    cachedDeliveryBuyerColsPromise = (async () => {
      const results = await Promise.all(
        DELIVERY_BUYER_CANDIDATES.map(async (col) => {
          const { error } = await supabase
            .from('deliveries')
            .select(col)
            .limit(0);
          return error ? null : col;
        })
      );
      return results.filter((c): c is DeliveryBuyerColumn => c !== null);
    })();
  }
  return cachedDeliveryBuyerColsPromise;
}

const DELIVERY_OPTIONAL_WRITE_CANDIDATES = [
  'user_id',
  'payment_method',
  'request_direction',
  'pickup_scheduled_at',
  'pickup_deadline_at',
  'buyer_id',
  'cliente_id',
  'customer_id',
  'client_id',
  'buyer_cpf',
  'buyer_phone',
  'buyer_email',
  'delivery_code',
  'codigo_confirmacao',
  'valor_loja',
  'valor_entregador',
  'comissao_plataforma',
  'status_financeiro',
  'asaas_split_response',
  'arrived_at_delivery_at',
  'ready_for_pickup_at',
  'completed_at',
  'courier_notice',
  'courier_notice_at',
] as const;

type DeliveryOptionalWriteColumn =
  (typeof DELIVERY_OPTIONAL_WRITE_CANDIDATES)[number];

let cachedSupportedDeliveryOptionalCols: Set<string> | null = null;
let cachedDeliveryOptionalColsPromise: Promise<Set<string>> | null = null;

async function getSupportedDeliveryOptionalColumns(): Promise<Set<string>> {
  if (cachedSupportedDeliveryOptionalCols) {
    return cachedSupportedDeliveryOptionalCols;
  }
  if (!cachedDeliveryOptionalColsPromise) {
    cachedDeliveryOptionalColsPromise = (async () => {
      const results = await Promise.all(
        DELIVERY_OPTIONAL_WRITE_CANDIDATES.map(async (col) => {
          const { error } = await supabase
            .from('deliveries')
            .select(col)
            .limit(0);
          return error ? null : col;
        })
      );
      const supported = new Set<string>(
        results.filter((c): c is DeliveryOptionalWriteColumn => c !== null)
      );
      cachedSupportedDeliveryOptionalCols = supported;
      return supported;
    })();
  }
  return cachedDeliveryOptionalColsPromise;
}

function extractMissingDeliveryColumnName(
  error: { code?: string; message?: string } | null | undefined,
  candidateKeys: string[]
): string | null {
  if (!error) return null;
  const msg = error.message || '';
  const isMissingColCode =
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    /column .* does not exist|could not find the '.*' column/i.test(msg);
  if (!isMissingColCode) return null;

  const pgrstMatch = msg.match(/could not find the '([^']+)' column/i);
  if (pgrstMatch?.[1] && candidateKeys.includes(pgrstMatch[1])) {
    return pgrstMatch[1];
  }
  const pgMatch = msg.match(/column ["']?([a-zA-Z0-9_]+)["']? does not exist/i);
  if (pgMatch?.[1] && candidateKeys.includes(pgMatch[1])) {
    return pgMatch[1];
  }
  const lower = msg.toLowerCase();
  return (
    candidateKeys.find(
      (k) =>
        (DELIVERY_OPTIONAL_WRITE_CANDIDATES as readonly string[]).includes(k) &&
        lower.includes(k.toLowerCase())
    ) || null
  );
}

function buildFilteredDeliveryPayload(
  payload: Record<string, unknown>,
  supportedOptionalCols: Set<string>
): Record<string, unknown> {
  const filtered: Record<string, unknown> = {};
  const optionalSet = new Set<string>(DELIVERY_OPTIONAL_WRITE_CANDIDATES);
  for (const [key, value] of Object.entries(payload)) {
    if (!optionalSet.has(key) || supportedOptionalCols.has(key)) {
      filtered[key] = value;
    }
  }
  return filtered;
}

interface DbDeliveryStopRow {
  id: string;
  delivery_id: string;
  stop_order: number;
  address: string;
  neighborhood: string;
  recipient_name: string | null;
  notes: string | null;
  status: string;
  delivered_at: string | null;
  proof_recipient: string | null;
  proof_photo_base64: string | null;
}

interface DbProductRow {
  id: string;
  profile_id: string;
  name: string;
  description: string | null;
  price: number | string | null;
  image_url: string | null;
  images?: unknown;
  recommended_vehicle: string | null;
  is_active: boolean | null;
  category?: string | null;
}

const BASE_PRODUCT_COLUMNS =
  'id, profile_id, name, description, price, image_url, recommended_vehicle, is_active';

let supportsProductCategoryColumn: boolean | null = null;
let supportsProductImagesColumn: boolean | null = null;

function isMissingProductCategoryError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('category');
}

function isMissingProductImagesError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('images');
}

function buildProductColumns(
  includeCategory: boolean,
  includeImages: boolean
): string {
  const parts = [BASE_PRODUCT_COLUMNS];
  if (includeCategory) parts.push('category');
  if (includeImages) parts.push('images');
  return parts.join(', ');
}

async function runProductQuery<T>(
  runner: (
    cols: string,
    includeCategory: boolean,
    includeImages: boolean
  ) => PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>
): Promise<{
  data: T | null;
  error: { code?: string; message: string } | null;
}> {
  let includeCategory = supportsProductCategoryColumn !== false;
  let includeImages = supportsProductImagesColumn !== false;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const cols = buildProductColumns(includeCategory, includeImages);
    const res = await runner(cols, includeCategory, includeImages);
    if (!res.error) {
      if (includeCategory) supportsProductCategoryColumn = true;
      if (includeImages) supportsProductImagesColumn = true;
      return res as { data: T | null; error: null };
    }

    let retried = false;
    if (includeCategory && isMissingProductCategoryError(res.error)) {
      supportsProductCategoryColumn = false;
      includeCategory = false;
      retried = true;
    }
    if (includeImages && isMissingProductImagesError(res.error)) {
      supportsProductImagesColumn = false;
      includeImages = false;
      retried = true;
    }
    if (!retried) {
      return res as {
        data: T | null;
        error: { code?: string; message: string } | null;
      };
    }
  }

  const fallbackCols = buildProductColumns(false, false);
  const fallback = await runner(fallbackCols, false, false);
  return fallback as {
    data: T | null;
    error: { code?: string; message: string } | null;
  };
}

function normalizeProductFromDbRow(row: DbProductRow): StoreProduct {
  const resolvedImages = normalizeProductImages(row.images, row.image_url);
  return {
    id: row.id,
    profileId: row.profile_id,
    name: row.name,
    description: row.description || '',
    price: Math.max(0, Number(row.price) || 0),
    imageUrl: resolvedImages[0] || undefined,
    images: resolvedImages.length > 0 ? resolvedImages : undefined,
    category: row.category?.trim() || undefined,
    recommendedVehicle: normalizeStorefrontVehicle(row.recommended_vehicle),
    active: row.is_active !== false,
    createdAt: new Date().toISOString(),
  };
}

export function mapDbStatusToApproval(status?: string | null): ApprovalStatus {
  const normalized = (status || '').toLowerCase().trim();
  if (normalized === 'aprovado' || normalized === 'aprovada') return 'Aprovado';
  if (
    normalized === 'em_analise_documentos' ||
    normalized === 'em analise de documentos' ||
    normalized === 'em_analise'
  ) {
    return 'Em Análise de Documentos';
  }
  if (normalized === 'bloqueado' || normalized === 'bloqueada') return 'Bloqueado';
  return 'Aguardando Aprovação';
}

export function mapApprovalToDbStatus(status: ApprovalStatus): DbApprovalStatus {
  if (status === 'Aprovado') return 'aprovado';
  if (status === 'Em Análise de Documentos') return 'em_analise_documentos';
  if (status === 'Bloqueado') return 'bloqueado';
  return 'pendente';
}

function isStatusCheckConstraintError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '23514' ||
    msg.includes('check constraint') ||
    (msg.includes('status') && msg.includes('violates'))
  );
}

export function mapDbStatusToOrderStatus(status?: string | null): OrderStatus {
  const normalized = (status || '').toLowerCase().trim();
  if (
    normalized === 'disponivel' ||
    normalized === 'disponível' ||
    normalized === 'aguardando' ||
    normalized === 'pendente'
  ) {
    return 'Aguardando';
  }
  if (
    normalized === 'coletado' ||
    normalized === 'retirado' ||
    normalized === 'coletado_retirado' ||
    normalized === 'coletado / retirado'
  ) {
    return 'Coletado / Retirado';
  }
  if (
    normalized === 'aceito' ||
    normalized === 'aceita' ||
    normalized === 'em_coleta' ||
    normalized === 'em coleta' ||
    normalized === 'em_rota' ||
    normalized === 'em rota' ||
    normalized === 'em_curso' ||
    normalized === 'em curso' ||
    normalized === 'chegou_no_local' ||
    normalized === 'chegou no local' ||
    normalized === 'chegou'
  ) {
    return 'Em Rota';
  }
  if (
    normalized === 'entregue' ||
    normalized === 'finalizado' ||
    normalized === 'finalizada' ||
    normalized === 'concluido' ||
    normalized === 'concluído' ||
    normalized === 'concluida' ||
    normalized === 'concluída'
  ) {
    return 'Entregue';
  }
  if (
    normalized === 'cancelado' ||
    normalized === 'cancelada' ||
    normalized === 'cancelled'
  ) {
    return 'Cancelado';
  }
  return 'Aguardando';
}

function extractNeighborhoodFromAddress(rawAddress: string): {
  address: string;
  neighborhood: string;
} {
  const match = rawAddress.match(/^(.*)\(([^)]+)\)\s*$/);
  if (match) {
    const cleanAddr = match[1].trim();
    const nb = match[2].trim();
    const resolved = resolvePortoAlegreCoordinates(cleanAddr, nb, 0);
    return {
      address: cleanAddr || rawAddress,
      neighborhood: resolved.matchedNeighborhood,
    };
  }
  const resolved = resolvePortoAlegreCoordinates(
    rawAddress,
    'Centro Histórico',
    0
  );
  return {
    address: rawAddress,
    neighborhood: resolved.matchedNeighborhood,
  };
}

function formatDeliveryCode(id: string): string {
  return formatPickupCode(id);
}

const COURIER_ID_META_PREFIX = '__RJ_ID__:';
const CUSTOMER_ADDR_META_PREFIX = '__RJ_ADDR__:';
const PAY_META_REGEX = /\s*\[RJPAY:([^\]]*)\]/g;

interface FinancialPayoutMeta {
  t?: PixKeyType;
  w?: string;
}

function normalizePixKeyTypeValue(raw?: string | null): PixKeyType | undefined {
  if (!raw) return undefined;
  const clean = raw.trim();
  if (
    clean === 'CPF/CNPJ' ||
    clean === 'CPF' ||
    clean === 'E-mail' ||
    clean === 'Telefone' ||
    clean === 'Chave Aleatória'
  ) {
    return clean;
  }
  return undefined;
}

function extractPaymentMetaTag(raw?: string | null): {
  cleanedRaw: string;
  payMeta: FinancialPayoutMeta | null;
} {
  if (!raw) {
    return { cleanedRaw: '', payMeta: null };
  }
  const match = raw.match(/\[RJPAY:([^\]]*)\]/);
  let payMeta: FinancialPayoutMeta | null = null;
  if (match && match[1]) {
    try {
      payMeta = JSON.parse(decodeURIComponent(match[1])) as FinancialPayoutMeta;
    } catch {
      payMeta = null;
    }
  }
  const cleanedRaw = raw.replace(PAY_META_REGEX, '').trim();
  return { cleanedRaw, payMeta };
}

function mergePaymentMetaTag(
  cleanedRaw: string | null | undefined,
  payMeta: FinancialPayoutMeta | null
): string | null {
  const base = (cleanedRaw || '').replace(PAY_META_REGEX, '').trim();
  const compact: FinancialPayoutMeta = {};
  if (payMeta?.t) compact.t = payMeta.t;
  if (payMeta?.w?.trim()) compact.w = payMeta.w.trim();
  if (Object.keys(compact).length === 0) {
    return base || null;
  }
  const tag = `[RJPAY:${encodeURIComponent(JSON.stringify(compact))}]`;
  return base ? `${base}\n${tag}` : tag;
}

interface CustomerAddressMeta {
  addr?: string;
  nb?: string;
  cep?: string;
  st?: string;
  num?: string;
  comp?: string;
  city?: string;
  uf?: string;
}

function encodeCustomerAddressMeta(meta: CustomerAddressMeta): string | null {
  const compact: CustomerAddressMeta = {};
  if (meta.addr?.trim()) compact.addr = meta.addr.trim();
  if (meta.nb?.trim()) compact.nb = meta.nb.trim();
  if (meta.cep?.trim()) compact.cep = meta.cep.trim();
  if (meta.st?.trim()) compact.st = meta.st.trim();
  if (meta.num?.trim()) compact.num = meta.num.trim();
  if (meta.comp?.trim()) compact.comp = meta.comp.trim();
  if (meta.city?.trim()) compact.city = meta.city.trim();
  if (meta.uf?.trim()) compact.uf = meta.uf.trim().toUpperCase();
  if (Object.keys(compact).length === 0) return null;
  return `${CUSTOMER_ADDR_META_PREFIX}${JSON.stringify(compact)}`;
}

function decodeCustomerAddressMeta(
  raw?: string | null
): CustomerAddressMeta | null {
  if (!raw || !raw.startsWith(CUSTOMER_ADDR_META_PREFIX)) return null;
  try {
    return JSON.parse(
      raw.slice(CUSTOMER_ADDR_META_PREFIX.length)
    ) as CustomerAddressMeta;
  } catch {
    return null;
  }
}

interface CourierIdentityFallbackMeta {
  a?: string;
  m?: string;
  c?: string;
  p?: string;
  ds?: DbApprovalStatus;
  ver?: boolean;
  verAt?: string;
  docs?: CourierDocumentsBundle;
  addr?: string;
  cep?: string;
  nb?: string;
}

function encodeCourierIdentityMeta(
  meta: CourierIdentityFallbackMeta
): string | null {
  const compact: CourierIdentityFallbackMeta = {};
  if (meta.a) compact.a = meta.a;
  if (meta.m) compact.m = meta.m;
  if (meta.c) compact.c = meta.c;
  if (meta.p) compact.p = meta.p;
  if (meta.ds) compact.ds = meta.ds;
  if (meta.ver !== undefined) compact.ver = meta.ver;
  if (meta.verAt) compact.verAt = meta.verAt;
  if (meta.docs) compact.docs = meta.docs;
  if (meta.addr) compact.addr = meta.addr;
  if (meta.cep) compact.cep = meta.cep;
  if (meta.nb) compact.nb = meta.nb;
  if (Object.keys(compact).length === 0) return null;
  return `${COURIER_ID_META_PREFIX}${JSON.stringify(compact)}`;
}

function decodeCourierIdentityMeta(
  raw?: string | null
): CourierIdentityFallbackMeta | null {
  if (!raw || !raw.startsWith(COURIER_ID_META_PREFIX)) return null;
  try {
    return JSON.parse(
      raw.slice(COURIER_ID_META_PREFIX.length)
    ) as CourierIdentityFallbackMeta;
  } catch {
    return null;
  }
}

function normalizeProfileFromRow(row: DbProfileRow): Profile {
  let vehicleType = (row.vehicle_type || undefined) as VehicleType | undefined;
  let propulsion = (row.propulsion || undefined) as PropulsionType | undefined;

  if ((row.vehicle_type as string) === 'Carro/Utilitário') {
    vehicleType =
      row.role === 'motorista'
        ? 'Carro Pequeno (Passeio)'
        : 'Utilitário / Picape / Van';
  }

  let bikeMaxRadiusKm: number | null | undefined = undefined;
  if (vehicleType === 'Bike') {
    bikeMaxRadiusKm =
      row.max_radius_km === undefined ? 3 : row.max_radius_km;

    if (propulsion === 'Elétrico') {
      propulsion = 'Elétrica / Pedal Assistido (E-Bike)';
    } else if (propulsion === 'Combustão') {
      propulsion = 'Propulsão Humana (Convencional)';
    }
  }

  const resolvedPersonType: PersonType | undefined =
    row.person_type === 'PJ'
      ? 'PJ'
      : row.person_type === 'PF'
      ? 'PF'
      : undefined;
  const docDigits = row.document_number
    ? onlyDigits(row.document_number)
    : '';
  const formattedDoc = formatCpfOrCnpj(docDigits, resolvedPersonType);

  const { cleanedRaw: rawCompanyNoPay, payMeta } = extractPaymentMetaTag(
    row.company_legal_name
  );
  const companyFieldForMeta = rawCompanyNoPay || null;

  const isVipLeadRow = Boolean(
    companyFieldForMeta &&
      companyFieldForMeta.startsWith('__RJ_VIP_LEAD__:')
  );
  let vipLeadMeta: {
    cat?: string;
    pl?: string;
    wa?: string;
    doc?: string;
    tk?: string;
    vs?: VipLeadStatus;
    relAt?: string;
    ts?: string;
  } | null = null;
  if (isVipLeadRow && companyFieldForMeta) {
    try {
      vipLeadMeta = JSON.parse(
        companyFieldForMeta.slice('__RJ_VIP_LEAD__:'.length)
      ) as {
        cat?: string;
        pl?: string;
        wa?: string;
        doc?: string;
        tk?: string;
        vs?: VipLeadStatus;
        relAt?: string;
        ts?: string;
      };
    } catch {
      vipLeadMeta = null;
    }
  }

  const effectiveDocDigits =
    docDigits || (vipLeadMeta?.doc ? onlyDigits(vipLeadMeta.doc) : '');
  const effectivePersonType: PersonType | undefined =
    resolvedPersonType ||
    (effectiveDocDigits.length === 14
      ? 'PJ'
      : effectiveDocDigits.length === 11
      ? 'PF'
      : undefined);
  const formattedEffectiveDoc =
    formatSmartCpfOrCnpjMask(effectiveDocDigits) || formattedDoc;

  const customerAddrMeta = isVipLeadRow
    ? null
    : decodeCustomerAddressMeta(companyFieldForMeta);
  const fallbackMeta =
    isVipLeadRow || customerAddrMeta
      ? null
      : decodeCourierIdentityMeta(companyFieldForMeta);
  const { cleanLegalName, storefront } =
    fallbackMeta || isVipLeadRow || customerAddrMeta
      ? { cleanLegalName: undefined, storefront: undefined }
      : decodeStorefrontMetaFromCompanyName(companyFieldForMeta);

  const resolvedAvatar = row.avatar_url || fallbackMeta?.a || undefined;
  const resolvedModel = row.vehicle_model || fallbackMeta?.m || undefined;
  const resolvedColor = row.vehicle_color || fallbackMeta?.c || undefined;
  const resolvedPlate =
    normalizePlateForDisplay(row.vehicle_plate || fallbackMeta?.p) || undefined;

  const resolvedVipStatus: VipLeadStatus | undefined = isVipLeadRow
    ? vipLeadMeta?.vs ||
      ((row.status || '').toLowerCase() === 'liberado'
        ? 'liberado'
        : 'pendente')
    : undefined;
  const resolvedVipLabel = isVipLeadRow
    ? vipLeadMeta?.pl ||
      (vipLeadMeta?.cat
        ? VIP_PROFILE_LABELS[vipLeadMeta.cat as VipProfileChoice]
        : undefined) ||
      'Pré-Cadastro VIP'
    : undefined;

  const directApproval = mapDbStatusToApproval(row.status);
  const effectiveApproval: ApprovalStatus =
    directApproval === 'Aguardando Aprovação' &&
    fallbackMeta?.ds === 'em_analise_documentos'
      ? 'Em Análise de Documentos'
      : directApproval;
  const effectiveStatusRaw =
    effectiveApproval === 'Em Análise de Documentos'
      ? 'em_analise_documentos'
      : row.status || undefined;

  const isDriverRole = row.role === 'entregador' || row.role === 'motorista';
  const resolvedVerified =
    isDriverRole &&
    effectiveApproval === 'Aprovado' &&
    Boolean(fallbackMeta?.ver || fallbackMeta?.docs);

  const resolvedPixKeyType =
    normalizePixKeyTypeValue(row.pix_key_type) ||
    normalizePixKeyTypeValue(payMeta?.t) ||
    undefined;
  const resolvedAsaasWalletId =
    row.asaas_wallet_id?.trim() || payMeta?.w?.trim() || undefined;

  return {
    id: row.id,
    role: row.role || 'entregador',
    personType: effectivePersonType,
    name: row.name,
    companyLegalName: isVipLeadRow ? 'Lista Prioritária VIP' : cleanLegalName,
    businessName:
      storefront?.storeName ||
      (effectivePersonType === 'PJ' ? cleanLegalName || row.name : undefined),
    document: formattedEffectiveDoc,
    documentNumber: effectiveDocDigits || undefined,
    phone: vipLeadMeta?.wa || row.phone || '',
    email: row.email || undefined,
    acceptsMarketing: Boolean(row.accepts_marketing),
    pixKeyType: resolvedPixKeyType,
    pixKey: row.pix_key || undefined,
    asaasWalletId: resolvedAsaasWalletId,
    neighborhood:
      storefront?.storeNeighborhood ||
      fallbackMeta?.nb ||
      customerAddrMeta?.nb ||
      'Porto Alegre',
    address:
      storefront?.storeAddress ||
      fallbackMeta?.addr ||
      customerAddrMeta?.addr ||
      undefined,
    cep:
      storefront?.storeCep ||
      fallbackMeta?.cep ||
      customerAddrMeta?.cep ||
      undefined,
    street: customerAddrMeta?.st || undefined,
    addressNumber: customerAddrMeta?.num || undefined,
    addressComplement: customerAddrMeta?.comp || undefined,
    city: customerAddrMeta?.city || undefined,
    uf: customerAddrMeta?.uf || undefined,
    businessSegment: row.business_segment?.trim() || undefined,
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    avatarUrl: resolvedAvatar,
    vehicleType,
    propulsion,
    vehicleModel: resolvedModel,
    vehicleColor: resolvedColor,
    plate: resolvedPlate,
    hasEar: Boolean(row.cnh_ear),
    dailyPassInterest: row.role === 'motorista',
    bikeMaxRadiusKm,
    ratingAvg:
      row.rating_avg !== null && row.rating_avg !== undefined
        ? Number(row.rating_avg)
        : 0,
    ratingCount:
      row.rating_count !== null && row.rating_count !== undefined
        ? Number(row.rating_count)
        : 0,
    isOnline: Boolean(row.is_online),
    approvalStatus: effectiveApproval,
    accountStatusRaw: effectiveStatusRaw,
    isVerified: resolvedVerified,
    verifiedAt: fallbackMeta?.verAt || fallbackMeta?.docs?.verifiedAt,
    courierDocuments: fallbackMeta?.docs,
    storefront,
    isVipLead: isVipLeadRow,
    vipCategory: vipLeadMeta?.cat,
    vipProfileLabel: resolvedVipLabel,
    vipStatus: resolvedVipStatus,
    vipToken: vipLeadMeta?.tk,
    vipReleasedAt: vipLeadMeta?.relAt,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function normalizeStopFromRow(
  row: DbDeliveryStopRow,
  fallbackNeighborhood: string
): DeliveryStop {
  const coords = resolvePortoAlegreCoordinates(
    row.address,
    row.neighborhood || fallbackNeighborhood,
    row.stop_order
  );

  return {
    id: row.id,
    pickupCode: formatPickupCode(row.id),
    sequence: row.stop_order,
    address: row.address,
    neighborhood: row.neighborhood || fallbackNeighborhood,
    expectedRecipient: row.recipient_name || undefined,
    recipientNote: row.notes || undefined,
    lat: coords.lat,
    lng: coords.lng,
    delivered: (row.status || '').toLowerCase() === 'entregue',
    receiverName: row.proof_recipient || undefined,
    proofPhotoDataUrl: row.proof_photo_base64 || undefined,
    deliveredAt: row.delivered_at || undefined,
  };
}

function encodeVehicleTag(vehicleType?: VehicleType): string | null {
  switch (vehicleType) {
    case 'Bike':
      return 'bike';
    case 'Moto':
      return 'moto';
    case 'Carro Pequeno (Passeio)':
      return 'carro';
    case 'Utilitário / Picape / Van':
      return 'utilitario';
    default:
      return null;
  }
}

function decodeVehicleTag(tag?: string): VehicleType | undefined {
  switch ((tag || '').toLowerCase()) {
    case 'bike':
      return 'Bike';
    case 'moto':
      return 'Moto';
    case 'carro':
      return 'Carro Pequeno (Passeio)';
    case 'utilitario':
      return 'Utilitário / Picape / Van';
    default:
      return undefined;
  }
}

function normalizeOrderFromRows(
  row: DbDeliveryRow,
  stopRows: DbDeliveryStopRow[],
  profileById: Map<string, Profile>
): Order {
  const parsedPickup = extractNeighborhoodFromAddress(row.pickup_address);
  const pickupCoords = resolvePortoAlegreCoordinates(
    parsedPickup.address,
    parsedPickup.neighborhood,
    0
  );

  const stops = stopRows
    .slice()
    .sort((a, b) => a.stop_order - b.stop_order)
    .map((s) => normalizeStopFromRow(s, row.delivery_region));

  const packageCount = row.package_count ?? Math.max(1, stops.length);
  const cargoSize: CargoSize =
    row.cargo_size === 'grande' ? 'grande' : 'medio';
  const includeHelper = Boolean(row.has_helper);

  const rawSource = row.source_channel || 'Lojista Porto Alegre';
  const vehMatch = rawSource.match(/\[VEH:(bike|moto|carro|utilitario)\]/i);
  const extractedVehicle = decodeVehicleTag(vehMatch?.[1]);

  const computedPricing = calculatePricing(
    row.type,
    row.distance_km ?? 1,
    packageCount,
    {
      cargoSize,
      includeHelper,
    },
    extractedVehicle
  );

  const baseOrderStatus = mapDbStatusToOrderStatus(row.status);
  const assignedDriver = row.driver_id
    ? profileById.get(row.driver_id)
    : undefined;
  const appliedFee =
    row.platform_fee !== null && row.platform_fee !== undefined
      ? Number(row.platform_fee)
      : computedPricing.standardPlatformFee;
  const driverPayout =
    row.driver_payout !== null && row.driver_payout !== undefined
      ? Number(row.driver_payout)
      : computedPricing.basePayout;

  const evBonusApplied =
    baseOrderStatus !== 'Aguardando'
      ? Math.max(
          0,
          Number((computedPricing.standardPlatformFee - appliedFee).toFixed(2))
        )
      : undefined;

  const hasPlatformTag = rawSource.includes('[PIX:plataforma]');
  const uidMatch = rawSource.match(/\[UID:([a-zA-Z0-9-]+)\]/);
  const rowOwnerId =
    row.profile_id ||
    row.merchant_id ||
    row.seller_id ||
    row.requester_id ||
    '';
  const explicitBuyerFromColsOrTag =
    row.buyer_id ||
    row.cliente_id ||
    row.customer_id ||
    row.client_id ||
    rawSource.match(/\[BUYER:([a-zA-Z0-9-]+)\]/)?.[1] ||
    rawSource.match(/\[CUST:([a-zA-Z0-9-]+)\]/)?.[1] ||
    '';
  const baseMerchantId = rowOwnerId || uidMatch?.[1] || '';
  const extractedMerchantId =
    baseMerchantId ||
    (row.user_id && row.user_id !== explicitBuyerFromColsOrTag
      ? row.user_id
      : '') ||
    '';

  const dirMatch = rawSource.match(/\[DIR:(enviar|receber)\]/);
  const extractedFlowDirection: OrderFlowDirection | undefined =
    row.request_direction === 'receive'
      ? 'receber'
      : row.request_direction === 'send'
      ? 'enviar'
      : dirMatch?.[1] === 'receber'
      ? 'receber'
      : dirMatch?.[1] === 'enviar'
      ? 'enviar'
      : undefined;

  const agdMatch = rawSource.match(/\[AGD:([^|\]]*)\|([^|\]]*)\|([^\]]*)\]/);
  let extractedSchedule: PickupSchedule | undefined;
  if (row.pickup_scheduled_at || row.pickup_deadline_at) {
    extractedSchedule = {
      mode: row.pickup_scheduled_at ? 'agendada' : 'imediata',
      readyAt: row.pickup_scheduled_at || undefined,
      deadlineAt: row.pickup_deadline_at || undefined,
    };
  } else if (agdMatch) {
    const mode: PickupScheduleMode =
      agdMatch[1] === 'agendada' ? 'agendada' : 'imediata';
    extractedSchedule = {
      mode,
      readyAt: agdMatch[2] || undefined,
      deadlineAt: agdMatch[3] || undefined,
    };
  }

  const colMatch = rawSource.match(/\[COL:([^\]]+)\]/);

  const avisoMatch = rawSource.match(
    /\[AVISO:([^|\]]+)\|([^|\]]*)(?:\|([^\]]*))?\]/
  );
  const parsedAvisoStopSeq = avisoMatch?.[3]
    ? Number(avisoMatch[3])
    : undefined;
  const safeAvisoStopSeq =
    parsedAvisoStopSeq && !Number.isNaN(parsedAvisoStopSeq)
      ? parsedAvisoStopSeq
      : undefined;

  const historyEvents: CourierQuickNotice[] = [];
  const evtRegex = /\[EVT:([^|\]]+)\|([^|\]]*)(?:\|([^\]]*))?\]/g;
  let evtMatch: RegExpExecArray | null;
  while ((evtMatch = evtRegex.exec(rawSource)) !== null) {
    const evtType = evtMatch[1];
    const evtAt = evtMatch[2] || row.created_at || new Date().toISOString();
    const evtSeqRaw = evtMatch[3] ? Number(evtMatch[3]) : undefined;
    const evtSeq =
      evtSeqRaw && !Number.isNaN(evtSeqRaw) ? evtSeqRaw : undefined;
    if (isCourierQuickNoticeType(evtType)) {
      historyEvents.push(buildCourierQuickNotice(evtType, evtAt, evtSeq));
    }
  }

  let extractedQuickNotice: CourierQuickNotice | undefined;
  if (isCourierQuickNoticeType(row.courier_notice)) {
    extractedQuickNotice = buildCourierQuickNotice(
      row.courier_notice,
      row.courier_notice_at ||
        avisoMatch?.[2] ||
        row.created_at ||
        new Date().toISOString(),
      safeAvisoStopSeq
    );
  } else if (avisoMatch && isCourierQuickNoticeType(avisoMatch[1])) {
    extractedQuickNotice = buildCourierQuickNotice(
      avisoMatch[1],
      avisoMatch[2] || row.created_at || new Date().toISOString(),
      safeAvisoStopSeq
    );
  } else if (historyEvents.length > 0) {
    extractedQuickNotice = historyEvents[historyEvents.length - 1];
  }

  if (
    extractedQuickNotice &&
    !historyEvents.some(
      (e) =>
        e.type === extractedQuickNotice!.type &&
        e.updatedAt === extractedQuickNotice!.updatedAt
    )
  ) {
    historyEvents.push(extractedQuickNotice);
  }

  historyEvents.sort(
    (a, b) =>
      new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
  );

  const collectedEvent = historyEvents.find((e) => e.type === 'pedido_coletado');
  const extractedCollectedAt =
    colMatch?.[1] || collectedEvent?.updatedAt || undefined;

  const orderStatus: OrderStatus =
    baseOrderStatus === 'Em Rota' && extractedCollectedAt
      ? 'Coletado / Retirado'
      : baseOrderStatus;

  const rawExtractedStorefrontOrder = decodeStorefrontOrderTag(rawSource);
  const custMatch = rawSource.match(/\[CUST:([a-zA-Z0-9-]+)\]/);
  const extractedStorefrontOrder = rawExtractedStorefrontOrder
    ? {
        ...rawExtractedStorefrontOrder,
        customerId: rawExtractedStorefrontOrder.customerId || custMatch?.[1] || undefined,
      }
    : undefined;

  let extractedFleetMeta:
    | {
        vid?: string;
        cid?: string;
        cname?: string;
        vlabel?: string;
        cpk?: number;
        bfee?: number;
      }
    | undefined;
  const fltMatch = rawSource.match(/\[FLT:([^\]]+)\]/);
  if (fltMatch) {
    try {
      extractedFleetMeta = JSON.parse(decodeURIComponent(fltMatch[1])) as {
        vid?: string;
        cid?: string;
        cname?: string;
        vlabel?: string;
        cpk?: number;
        bfee?: number;
      };
    } catch {
      extractedFleetMeta = undefined;
    }
  }

  const finMatch = rawSource.match(
    /\[FIN:(aguardando_pagamento|retido_em_custodia|liberado_split)\]/i
  );
  const splMatch = rawSource.match(/\[SPL:([^|\]]*)\|([^|\]]*)\|([^\]]*)\]/);
  const asaasMatch = rawSource.match(/\[ASAAS:([^|\]]*)\|([^\]]*)\]/);
  const cmpMatch = rawSource.match(/\[CMP:([^\]]+)\]/);
  const buyerMatch = rawSource.match(/\[BUYER:([a-zA-Z0-9-]+)\]/);
  const bcpfMatch = rawSource.match(/\[BCPF:(\d{11,14})\]/);
  const bphoneMatch = rawSource.match(/\[BPHONE:([^\]]+)\]/);
  const bemailMatch = rawSource.match(/\[BEMAIL:([^\]]+)\]/);
  const stgMatch = rawSource.match(
    /\[STG:(aceito|em_coleta|em_rota|chegou_no_local|entregue)\]/i
  );
  const arrMatch = rawSource.match(/\[ARR:([^\]]+)\]/);
  const rdyMatch = rawSource.match(/\[RDY:([^\]]+)\]/);

  const cleanMerchantName =
    rawSource
      .replace(/\s*\[PIX:(?:plataforma|direto)\]/g, '')
      .replace(/\s*\[UID:[a-zA-Z0-9-]+\]/g, '')
      .replace(/\s*\[CUST:[a-zA-Z0-9-]+\]/g, '')
      .replace(/\s*\[BUYER:[a-zA-Z0-9-]+\]/g, '')
      .replace(/\s*\[BCPF:\d{11,14}\]/g, '')
      .replace(/\s*\[BPHONE:[^\]]*\]/g, '')
      .replace(/\s*\[BEMAIL:[^\]]*\]/g, '')
      .replace(/\s*\[STG:[^\]]*\]/g, '')
      .replace(/\s*\[ARR:[^\]]*\]/g, '')
      .replace(/\s*\[RDY:[^\]]*\]/g, '')
      .replace(/\s*\[DIR:(?:enviar|receber)\]/g, '')
      .replace(/\s*\[VEH:(?:bike|moto|carro|utilitario)\]/gi, '')
      .replace(/\s*\[AGD:[^\]]*\]/g, '')
      .replace(/\s*\[COL:[^\]]*\]/g, '')
      .replace(/\s*\[AVISO:[^\]]*\]/g, '')
      .replace(/\s*\[EVT:[^\]]*\]/g, '')
      .replace(/\s*\[VORD:[^\]]*\]/g, '')
      .replace(/\s*\[FLT:[^\]]*\]/g, '')
      .replace(/\s*\[CODE:[^\]]*\]/g, '')
      .replace(/\s*\[FIN:[^\]]*\]/g, '')
      .replace(/\s*\[SPL:[^\]]*\]/g, '')
      .replace(/\s*\[ASAAS:[^\]]*\]/g, '')
      .replace(/\s*\[CMP:[^\]]*\]/g, '')
      .trim() || 'Lojista Porto Alegre';

  const allStopsDelivered =
    stops.length > 0 && stops.every((s) => s.delivered);
  const latestStopDeliveredAt = stops
    .map((s) => s.deliveredAt)
    .filter((dt): dt is string => Boolean(dt))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];

  const resolvedOrderStatus: OrderStatus =
    baseOrderStatus !== 'Cancelado' && allStopsDelivered
      ? 'Entregue'
      : orderStatus;

  const merchantProfile = extractedMerchantId
    ? profileById.get(extractedMerchantId)
    : undefined;

  const resolvedPaymentMethod: PixPaymentMethod =
    row.payment_method === 'pix_plataforma' || hasPlatformTag
      ? 'pix_plataforma'
      : 'pix_direto';

  const rawPaymentStatus = (row.payment_status || '').toLowerCase();
  const resolvedPaymentStatus: PaymentStatus =
    rawPaymentStatus === 'repassado'
      ? 'repassado'
      : rawPaymentStatus === 'pago_lojista'
      ? 'pago_lojista'
      : 'pendente_pagamento';

  const extractedConfirmationCode = resolvePersistedOrDerivedConfirmationCode(row);

  const resolvedFinancialStatus = normalizeFinancialCustodyStatus(
    row.status_financeiro || finMatch?.[1],
    resolvedPaymentStatus,
    resolvedOrderStatus
  );

  const resolvedCompletedAt =
    row.completed_at ||
    cmpMatch?.[1] ||
    (resolvedOrderStatus === 'Entregue'
      ? latestStopDeliveredAt || asaasMatch?.[2] || row.created_at || undefined
      : undefined);

  const parsedStorePayout =
    row.valor_loja !== null && row.valor_loja !== undefined
      ? Number(row.valor_loja)
      : splMatch?.[1] !== undefined && splMatch[1] !== ''
      ? Number(splMatch[1])
      : extractedStorefrontOrder?.productsSubtotal ?? 0;

  const parsedCourierSplit =
    row.valor_entregador !== null && row.valor_entregador !== undefined
      ? Number(row.valor_entregador)
      : splMatch?.[2] !== undefined && splMatch[2] !== ''
      ? Number(splMatch[2])
      : driverPayout;

  const parsedPlatformCommission =
    row.comissao_plataforma !== null && row.comissao_plataforma !== undefined
      ? Number(row.comissao_plataforma)
      : splMatch?.[3] !== undefined && splMatch[3] !== ''
      ? Number(splMatch[3])
      : appliedFee;

  const extractedBuyerId =
    row.buyer_id ||
    row.cliente_id ||
    row.customer_id ||
    row.client_id ||
    buyerMatch?.[1] ||
    extractedStorefrontOrder?.customerId ||
    (row.user_id && row.user_id !== extractedMerchantId
      ? row.user_id
      : undefined) ||
    undefined;
  const extractedBuyerCpf =
    onlyDigits(row.buyer_cpf || bcpfMatch?.[1] || '') || undefined;
  let decodedBuyerPhone: string | undefined;
  if (bphoneMatch?.[1]) {
    try {
      decodedBuyerPhone = decodeURIComponent(bphoneMatch[1]);
    } catch {
      decodedBuyerPhone = bphoneMatch[1];
    }
  }
  const extractedBuyerPhone =
    row.buyer_phone ||
    decodedBuyerPhone ||
    extractedStorefrontOrder?.customerPhone ||
    undefined;

  let decodedBuyerEmail: string | undefined;
  if (bemailMatch?.[1]) {
    try {
      decodedBuyerEmail = decodeURIComponent(bemailMatch[1]);
    } catch {
      decodedBuyerEmail = bemailMatch[1];
    }
  }
  const extractedBuyerEmail =
    normalizeEmail(
      row.buyer_email ||
        decodedBuyerEmail ||
        extractedStorefrontOrder?.customerEmail ||
        ''
    ) || undefined;

  const arrivedEvent = historyEvents.find((e) => e.type === 'chegou_entrega');
  const extractedArrivedAt =
    row.arrived_at_delivery_at ||
    arrMatch?.[1] ||
    arrivedEvent?.updatedAt ||
    undefined;

  const rawStage = stgMatch?.[1]?.toLowerCase() as CourierStage | undefined;
  let resolvedCourierStage: CourierStage | undefined;
  if (resolvedOrderStatus === 'Entregue') {
    resolvedCourierStage = 'entregue';
  } else if (
    rawStage === 'chegou_no_local' ||
    extractedQuickNotice?.type === 'chegou_entrega' ||
    Boolean(extractedArrivedAt)
  ) {
    resolvedCourierStage = 'chegou_no_local';
  } else if (
    rawStage === 'em_rota' ||
    resolvedOrderStatus === 'Coletado / Retirado' ||
    Boolean(extractedCollectedAt)
  ) {
    resolvedCourierStage = 'em_rota';
  } else if (
    rawStage === 'em_coleta' ||
    rawStage === 'aceito' ||
    resolvedOrderStatus === 'Em Rota' ||
    Boolean(row.driver_id)
  ) {
    resolvedCourierStage = rawStage === 'em_coleta' ? 'em_coleta' : 'aceito';
  }

  return {
    id: row.id,
    code: formatDeliveryCode(row.id),
    type: row.type,
    requestedVehicle: extractedVehicle,
    flowDirection: extractedFlowDirection,
    pickupSchedule: extractedSchedule,
    merchantId: extractedMerchantId,
    merchantName: cleanMerchantName,
    merchantPhone: merchantProfile?.phone || undefined,
    buyerId: extractedBuyerId,
    buyerCpf: extractedBuyerCpf,
    buyerPhone: extractedBuyerPhone,
    buyerEmail: extractedBuyerEmail,
    merchantRatingAvg: merchantProfile?.ratingAvg,
    merchantRatingCount: merchantProfile?.ratingCount,
    pickupAddress: parsedPickup.address,
    pickupNeighborhood: parsedPickup.neighborhood,
    pickupLat: pickupCoords.lat,
    pickupLng: pickupCoords.lng,
    destinationNeighborhood: row.delivery_region,
    distanceKm:
      row.distance_km !== null && row.distance_km !== undefined
        ? Number(row.distance_km)
        : undefined,
    packageCount,
    freightDetails:
      row.type === 'frete'
        ? {
            cargoDescription: row.cargo_description || 'Frete utilitário POA',
            cargoSize,
            includeHelper,
            accessNote: row.access_notes || 'Térreo',
            ...(extractedFleetMeta?.vid
              ? {
                  selectedFleetVehicleId: extractedFleetMeta.vid,
                  selectedFleetCompanyId: extractedFleetMeta.cid,
                  selectedFleetCompanyName: extractedFleetMeta.cname,
                  selectedFleetVehicleLabel: extractedFleetMeta.vlabel,
                  selectedFleetCostPerKm: extractedFleetMeta.cpk,
                  selectedFleetBaseFee: extractedFleetMeta.bfee,
                }
              : {}),
          }
        : undefined,
    storefrontOrder: extractedStorefrontOrder
      ? {
          ...extractedStorefrontOrder,
          customerEmail:
            extractedStorefrontOrder.customerEmail || extractedBuyerEmail,
        }
      : undefined,
    stops,
    grossTotal:
      row.total_price !== null && row.total_price !== undefined
        ? Number(row.total_price)
        : computedPricing.grossTotal,
    standardPlatformFee: computedPricing.standardPlatformFee,
    basePayout: computedPricing.basePayout,
    status: resolvedOrderStatus,
    paymentMethod: resolvedPaymentMethod,
    paymentStatus: resolvedPaymentStatus,
    financialStatus: resolvedFinancialStatus,
    confirmationCode: extractedConfirmationCode,
    storePayout: Number.isFinite(parsedStorePayout)
      ? Number(parsedStorePayout.toFixed(2))
      : 0,
    courierSplitPayout: Number.isFinite(parsedCourierSplit)
      ? Number(parsedCourierSplit.toFixed(2))
      : driverPayout,
    platformCommission: Number.isFinite(parsedPlatformCommission)
      ? Number(parsedPlatformCommission.toFixed(2))
      : appliedFee,
    splitReleasedAt: asaasMatch?.[2] || undefined,
    asaasSplitStatus:
      row.asaas_split_response ||
      (asaasMatch?.[1] ? decodeURIComponent(asaasMatch[1]) : undefined),
    assignedCourierId: row.driver_id || undefined,
    assignedCourierName: row.driver_name || undefined,
    assignedCourierAvatarUrl: assignedDriver?.avatarUrl,
    assignedCourierVehicleType: assignedDriver?.vehicleType,
    assignedCourierVehicleModel: assignedDriver?.vehicleModel,
    assignedCourierVehicleColor: assignedDriver?.vehicleColor,
    assignedCourierPlate: assignedDriver?.plate,
    assignedCourierPixKey: assignedDriver?.pixKey || undefined,
    assignedCourierPropulsion: assignedDriver?.propulsion,
    assignedCourierRatingAvg: assignedDriver?.ratingAvg,
    assignedCourierRatingCount: assignedDriver?.ratingCount,
    appliedPlatformFee: resolvedOrderStatus !== 'Aguardando' ? appliedFee : undefined,
    evBonusApplied,
    netCourierPayout: resolvedOrderStatus !== 'Aguardando' ? driverPayout : undefined,
    courierStage: resolvedCourierStage,
    courierQuickNotice:
      resolvedOrderStatus === 'Em Rota' ||
      resolvedOrderStatus === 'Coletado / Retirado'
        ? extractedQuickNotice
        : undefined,
    courierNoticeHistory:
      historyEvents.length > 0 ? historyEvents : undefined,
    collectedAt: extractedCollectedAt,
    arrivedAtDeliveryAt: extractedArrivedAt,
    readyForPickupAt: row.ready_for_pickup_at || rdyMatch?.[1] || undefined,
    completedAt: resolvedCompletedAt,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

async function fetchStopsForDeliveries(
  deliveryIds: string[]
): Promise<Map<string, DbDeliveryStopRow[]>> {
  const stopsByDelivery = new Map<string, DbDeliveryStopRow[]>();
  if (deliveryIds.length === 0) return stopsByDelivery;

  const { data, error } = await supabase
    .from('delivery_stops')
    .select('*')
    .in('delivery_id', deliveryIds)
    .order('stop_order', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  for (const row of (data || []) as DbDeliveryStopRow[]) {
    const list = stopsByDelivery.get(row.delivery_id) || [];
    list.push(row);
    stopsByDelivery.set(row.delivery_id, list);
  }

  return stopsByDelivery;
}

const BASE_SAFE_PROFILE_COLUMNS =
  'id, name, phone, email, pix_key, person_type, document_number, company_legal_name, role, vehicle_type, propulsion, max_radius_km, cnh_ear, status, two_factor_enabled, rating_avg, rating_count, is_online, created_at';

const COURIER_VEHICLE_IDENTITY_COLUMNS =
  'vehicle_model, vehicle_color, vehicle_plate';

const COURIER_IDENTITY_COLUMNS =
  'avatar_url, vehicle_model, vehicle_color, vehicle_plate';

let supportsAcceptsMarketingColumn: boolean | null = null;
let supportsAvatarUrlColumn: boolean | null = null;
let supportsCourierIdentityColumns: boolean | null = null;
let supportsBusinessSegmentColumn: boolean | null = null;

function isMissingAcceptsMarketingError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('accepts_marketing');
}

function isMissingAvatarUrlError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('avatar_url');
}

function isMissingCourierVehicleIdentityColumnError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('vehicle_model') ||
    msg.includes('vehicle_color') ||
    msg.includes('vehicle_plate')
  );
}

function isMissingCourierIdentityColumnError(
  err: { code?: string; message?: string } | null
): boolean {
  return (
    isMissingAvatarUrlError(err) ||
    isMissingCourierVehicleIdentityColumnError(err)
  );
}

function isMissingBusinessSegmentError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('business_segment');
}

function buildProfileColumns(
  includeMarketing: boolean,
  includeIdentity: boolean,
  includeBusinessSegment: boolean,
  includeAvatar = true
): string {
  const parts = [BASE_SAFE_PROFILE_COLUMNS];
  if (includeMarketing) parts.push('accepts_marketing');
  if (includeAvatar) parts.push('avatar_url');
  if (includeIdentity) parts.push(COURIER_VEHICLE_IDENTITY_COLUMNS);
  if (includeBusinessSegment) parts.push('business_segment');
  return parts.join(', ');
}

async function runProfileQuery<T>(
  runner: (
    cols: string,
    includeMarketing: boolean,
    includeIdentity: boolean,
    includeBusinessSegment: boolean,
    includeAvatar: boolean
  ) => PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>
): Promise<{
  data: T | null;
  error: { code?: string; message: string } | null;
}> {
  let includeMarketing = supportsAcceptsMarketingColumn !== false;
  let includeAvatar = supportsAvatarUrlColumn !== false;
  let includeIdentity = supportsCourierIdentityColumns !== false;
  let includeBusinessSegment = supportsBusinessSegmentColumn !== false;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const cols = buildProfileColumns(
      includeMarketing,
      includeIdentity,
      includeBusinessSegment,
      includeAvatar
    );
    const res = await runner(
      cols,
      includeMarketing,
      includeIdentity,
      includeBusinessSegment,
      includeAvatar
    );
    if (!res.error) {
      if (includeMarketing) supportsAcceptsMarketingColumn = true;
      if (includeAvatar) supportsAvatarUrlColumn = true;
      if (includeIdentity) supportsCourierIdentityColumns = true;
      if (includeBusinessSegment) supportsBusinessSegmentColumn = true;
      return res as { data: T | null; error: null };
    }

    let retried = false;
    if (includeMarketing && isMissingAcceptsMarketingError(res.error)) {
      supportsAcceptsMarketingColumn = false;
      includeMarketing = false;
      retried = true;
    }
    if (includeAvatar && isMissingAvatarUrlError(res.error)) {
      supportsAvatarUrlColumn = false;
      includeAvatar = false;
      retried = true;
    }
    if (
      includeIdentity &&
      isMissingCourierVehicleIdentityColumnError(res.error)
    ) {
      supportsCourierIdentityColumns = false;
      includeIdentity = false;
      retried = true;
    }
    if (includeBusinessSegment && isMissingBusinessSegmentError(res.error)) {
      supportsBusinessSegmentColumn = false;
      includeBusinessSegment = false;
      retried = true;
    }

    if (!retried) {
      return res as {
        data: T | null;
        error: { code?: string; message: string } | null;
      };
    }
  }

  const finalCols = buildProfileColumns(false, false, false, false);
  const fallback = await runner(finalCols, false, false, false, false);
  return fallback as {
    data: T | null;
    error: { code?: string; message: string } | null;
  };
}

const PUBLIC_DIRECTORY_COLUMNS =
  'id, name, person_type, company_legal_name, role, vehicle_type, propulsion, max_radius_km, pix_key, status, rating_avg, rating_count, is_online, created_at';

function formatBrPhoneVariants(raw: string): string[] {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  const variants = new Set<string>();
  if (trimmed) variants.add(trimmed);
  if (digits) variants.add(digits);
  if (digits.length === 11) {
    variants.add(`(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`);
  } else if (digits.length === 10) {
    variants.add(`(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`);
  }
  return Array.from(variants);
}

export async function checkIfDatabaseIsEmpty(): Promise<boolean> {
  const [profRes, delRes] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('deliveries').select('id', { count: 'exact', head: true }),
  ]);

  if (profRes.error) {
    throw new Error(profRes.error.message);
  }
  if (delRes.error) {
    throw new Error(delRes.error.message);
  }

  return (profRes.count ?? 0) === 0 && (delRes.count ?? 0) === 0;
}

/**
 * Consulta agregada pública para a Landing Page: retorna apenas o total numérico
 * de entregadores/motoristas aprovados atualmente online, sem expor dados pessoais.
 */
export async function fetchOnlineCouriersCountInSupabase(): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'aprovado')
    .in('role', ['entregador', 'motorista'])
    .eq('is_online', true);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

/**
 * Consulta agregada pública por categoria de veículo: retorna apenas a contagem
 * de entregadores/motoristas aprovados e atualmente ONLINE por modal (Bike, Moto, Carro, Utilitário),
 * sem expor dados pessoais.
 */
export async function fetchOnlineCourierCountsByVehicleInSupabase(): Promise<OnlineCourierCountsByVehicle> {
  const { data, error } = await supabase
    .from('profiles')
    .select('role, vehicle_type')
    .eq('status', 'aprovado')
    .in('role', ['entregador', 'motorista'])
    .eq('is_online', true);

  if (error) {
    throw new Error(error.message);
  }

  const counts = createEmptyOnlineCountsByVehicle();
  for (const row of (data || []) as Array<{
    role?: string | null;
    vehicle_type?: string | null;
  }>) {
    const category = normalizeCourierVehicleCategory(
      row.vehicle_type,
      row.role
    );
    counts[category] += 1;
  }

  return counts;
}

export async function loginWithPhoneAndPin(
  identifier: string,
  pin: string
): Promise<Profile | null> {
  const trimmedId = identifier.trim();
  const trimmedPin = pin.trim();

  if (!trimmedId || !trimmedPin) {
    return null;
  }

  if (trimmedId.toLowerCase() === 'admin') {
    const { data: roleMatch, error: roleError } =
      await runProfileQuery<DbProfileRow[]>((cols) =>
        supabase
          .from('profiles')
          .select(cols)
          .eq('role', 'admin')
          .eq('access_pin', trimmedPin)
          .limit(1)
      );

    if (roleError) {
      throw new Error(roleError.message);
    }

    if (roleMatch && roleMatch.length > 0) {
      const normalized = normalizeProfileFromRow(roleMatch[0]);
      const [withProducts] = await attachProductsToProfiles([normalized]);
      return withProducts;
    }

    const { data: phoneMatch, error: phoneError } =
      await runProfileQuery<DbProfileRow[]>((cols) =>
        supabase
          .from('profiles')
          .select(cols)
          .in('phone', ['admin', 'Admin'])
          .eq('access_pin', trimmedPin)
          .limit(1)
      );

    if (phoneError) {
      throw new Error(phoneError.message);
    }

    if (phoneMatch && phoneMatch.length > 0) {
      const row = phoneMatch[0];
      const normalized = normalizeProfileFromRow({ ...row, role: 'admin' });
      const [withProducts] = await attachProductsToProfiles([normalized]);
      return withProducts;
    }

    return null;
  }

  const candidatePhones = formatBrPhoneVariants(trimmedId);
  if (candidatePhones.length === 0) return null;

  const { data, error } = await runProfileQuery<DbProfileRow[]>((cols) =>
    supabase
      .from('profiles')
      .select(cols)
      .in('phone', candidatePhones)
      .eq('access_pin', trimmedPin)
      .limit(1)
  );

  if (error) {
    throw new Error(error.message);
  }

  if (!data || data.length === 0) {
    return null;
  }

  const normalized = normalizeProfileFromRow(data[0]);
  const [withProducts] = await attachProductsToProfiles([normalized]);
  return withProducts;
}

export async function fetchProfileByIdInSupabase(
  profileId: string
): Promise<Profile | null> {
  const cleanId = profileId.trim();
  if (!cleanId) return null;

  const { data, error } = await runProfileQuery<DbProfileRow | null>((cols) =>
    supabase
      .from('profiles')
      .select(cols)
      .eq('id', cleanId)
      .maybeSingle()
  );

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    return null;
  }

  const normalized = normalizeProfileFromRow(data);
  const [withProducts] = await attachProductsToProfiles([normalized]);
  return withProducts;
}

export async function revalidateSessionProfileInSupabase(params: {
  id: string;
  phone?: string;
}): Promise<{ status: 'found'; profile: Profile } | { status: 'not_found' }> {
  const byId = await fetchProfileByIdInSupabase(params.id);
  if (byId) {
    return { status: 'found', profile: byId };
  }

  const rawPhone = (params.phone || '').trim();
  if (rawPhone && rawPhone.toLowerCase() !== 'admin') {
    const candidatePhones = formatBrPhoneVariants(rawPhone);
    if (candidatePhones.length > 0) {
      const { data, error } = await runProfileQuery<DbProfileRow[]>((cols) =>
        supabase
          .from('profiles')
          .select(cols)
          .in('phone', candidatePhones)
          .limit(1)
      );
      if (error) {
        throw new Error(error.message);
      }
      if (data && data.length > 0) {
        const normalized = normalizeProfileFromRow(data[0]);
        const [withProducts] = await attachProductsToProfiles([normalized]);
        return { status: 'found', profile: withProducts };
      }
    }
  }

  return { status: 'not_found' };
}

async function fetchProductsMapByProfileIds(
  profileIds?: string[],
  onlyActive = false
): Promise<Map<string, StoreProduct[]>> {
  const byProfile = new Map<string, StoreProduct[]>();
  const cleanIds = profileIds
    ? Array.from(new Set(profileIds.map((id) => id.trim()).filter(Boolean)))
    : undefined;
  if (cleanIds && cleanIds.length === 0) return byProfile;

  const { data, error } = await runProductQuery<DbProductRow[]>((cols) => {
    let query = supabase.from('products').select(cols);
    if (onlyActive) {
      query = query.eq('is_active', true);
    }
    if (cleanIds) {
      query = query.in('profile_id', cleanIds);
    }
    return query;
  });

  if (error) {
    throw new Error(error.message);
  }

  for (const row of data || []) {
    const product = normalizeProductFromDbRow(row);
    const list = byProfile.get(row.profile_id) || [];
    list.push(product);
    byProfile.set(row.profile_id, list);
  }

  return byProfile;
}

async function attachProductsToProfiles(
  profilesList: Profile[]
): Promise<Profile[]> {
  const merchantIds = profilesList
    .filter((p) => p.role === 'lojista' || p.role === 'admin')
    .map((p) => p.id);

  if (merchantIds.length === 0) return profilesList;

  try {
    const productsMap = await fetchProductsMapByProfileIds(merchantIds, false);
    return profilesList.map((profile) => {
      if (profile.role !== 'lojista' && profile.role !== 'admin') {
        return profile;
      }
      const dbProducts = productsMap.get(profile.id);
      if (!dbProducts || dbProducts.length === 0) {
        return profile;
      }
      return {
        ...profile,
        storefront: {
          ...(profile.storefront || {}),
          products: dbProducts,
        },
      };
    });
  } catch {
    return profilesList;
  }
}

export async function fetchAllProfiles(): Promise<Profile[]> {
  const { data, error } = await runProfileQuery<DbProfileRow[]>((cols) =>
    supabase
      .from('profiles')
      .select(cols)
      .order('created_at', { ascending: false })
  );

  if (error) {
    throw new Error(error.message);
  }

  const normalized = (data || []).map(normalizeProfileFromRow);
  return attachProductsToProfiles(normalized);
}

/**
 * Busca diretório público enxuto (sem CPF/CNPJ, e-mail, telefone ou PIN)
 * para exibir notas (estrelas) e identificar remetentes/condutores nas avaliações.
 */
export async function fetchPublicProfilesDirectory(): Promise<Profile[]> {
  let includeIdentity = supportsCourierIdentityColumns !== false;
  let includeAvatar = supportsAvatarUrlColumn !== false;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const extraCols: string[] = [];
    if (includeAvatar) extraCols.push('avatar_url');
    if (includeIdentity) extraCols.push(COURIER_VEHICLE_IDENTITY_COLUMNS);
    const selectCols =
      extraCols.length > 0
        ? `${PUBLIC_DIRECTORY_COLUMNS}, ${extraCols.join(', ')}`
        : PUBLIC_DIRECTORY_COLUMNS;

    const { data, error } = await supabase
      .from('profiles')
      .select(selectCols)
      .order('created_at', { ascending: false });

    if (!error) {
      if (includeAvatar) supportsAvatarUrlColumn = true;
      if (includeIdentity) supportsCourierIdentityColumns = true;
      const normalized = ((data || []) as unknown as DbProfileRow[]).map(
        normalizeProfileFromRow
      );
      return attachProductsToProfiles(normalized);
    }

    let retried = false;
    if (includeAvatar && isMissingAvatarUrlError(error)) {
      supportsAvatarUrlColumn = false;
      includeAvatar = false;
      retried = true;
    }
    if (
      includeIdentity &&
      isMissingCourierVehicleIdentityColumnError(error)
    ) {
      supportsCourierIdentityColumns = false;
      includeIdentity = false;
      retried = true;
    }
    if (!retried) {
      throw new Error(error.message);
    }
  }

  const { data, error } = await supabase
    .from('profiles')
    .select(PUBLIC_DIRECTORY_COLUMNS)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const normalized = ((data || []) as DbProfileRow[]).map(
    normalizeProfileFromRow
  );
  return attachProductsToProfiles(normalized);
}

export async function fetchApprovedCouriers(): Promise<Profile[]> {
  const { data, error } = await runProfileQuery<DbProfileRow[]>((cols) =>
    supabase
      .from('profiles')
      .select(cols)
      .eq('status', 'aprovado')
      .in('role', ['entregador', 'motorista'])
      .order('created_at', { ascending: false })
  );

  if (error) {
    throw new Error(error.message);
  }

  return (data || []).map(normalizeProfileFromRow).filter((p) => !p.isVipLead);
}

export async function fetchAllDeliveries(
  profilesList?: Profile[]
): Promise<Order[]> {
  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const deliveryRows = (data || []) as DbDeliveryRow[];
  const stopsMap = await fetchStopsForDeliveries(deliveryRows.map((d) => d.id));
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );

  return deliveryRows.map((d) =>
    normalizeOrderFromRows(d, stopsMap.get(d.id) || [], profileMap)
  );
}

export async function fetchDeliveriesForMerchant(
  merchantProfileId: string,
  profilesList?: Profile[],
  buyerCpf?: string,
  buyerEmail?: string,
  buyerPhone?: string
): Promise<Order[]> {
  const cleanId = String(merchantProfileId || '').trim();
  const cleanCpf = onlyDigits(buyerCpf || '');
  const cleanEmail = normalizeEmail(buyerEmail || '');
  const cleanPhone = String(buyerPhone || '').trim();
  const cleanPhoneDigits = normalizePhoneDigitsForComparison(cleanPhone);
  if (!cleanId && !cleanCpf && !cleanEmail && !cleanPhoneDigits) return [];

  const safeFilterId = cleanId.replace(/[^a-zA-Z0-9_-]/g, '');
  const [ownershipCols, buyerCols] = await Promise.all([
    getDeliveryOwnershipColumns(),
    getDeliveryBuyerColumns(),
  ]);

  const orFilters: string[] = [];
  const probedIdCols = new Set<string>([...ownershipCols, ...buyerCols]);
  if (safeFilterId) {
    for (const col of ['profile_id', 'merchant_id', 'seller_id', 'requester_id', 'user_id', 'buyer_id', 'cliente_id', 'customer_id', 'client_id']) {
      if (probedIdCols.has(col)) {
        orFilters.push(`${col}.eq.${quotePostgrestOrValue(safeFilterId)}`);
      }
    }
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[UID:${safeFilterId}]%`)}`
    );
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[CUST:${safeFilterId}]%`)}`
    );
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[BUYER:${safeFilterId}]%`)}`
    );
  }
  if (cleanCpf) {
    if (buyerCols.includes('buyer_cpf')) {
      orFilters.push(`buyer_cpf.eq.${quotePostgrestOrValue(cleanCpf)}`);
    }
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[BCPF:${cleanCpf}]%`)}`
    );
  }
  if (cleanEmail) {
    if (buyerCols.includes('buyer_email')) {
      orFilters.push(`buyer_email.ilike.${quotePostgrestOrValue(cleanEmail)}`);
    }
    const encodedEmail = encodeURIComponent(cleanEmail);
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[BEMAIL:${encodedEmail}]%`)}`
    );
    if (encodedEmail !== cleanEmail) {
      orFilters.push(
        `source_channel.ilike.${quotePostgrestOrValue(`%[BEMAIL:${cleanEmail}]%`)}`
      );
    }
  }
  if (cleanPhoneDigits.length >= 4) {
    const tail4 = cleanPhoneDigits.slice(-4);
    if (buyerCols.includes('buyer_phone')) {
      orFilters.push(
        `buyer_phone.ilike.${quotePostgrestOrValue(`%${tail4}%`)}`
      );
    }
    orFilters.push(
      `source_channel.ilike.${quotePostgrestOrValue(`%[BPHONE:%${tail4}%`)}`
    );
  }

  let deliveryRows: DbDeliveryRow[] = [];
  let shouldRunFallbackScan = false;

  if (orFilters.length > 0) {
    const { data, error } = await supabase
      .from('deliveries')
      .select('*')
      .or(orFilters.join(','))
      .order('created_at', { ascending: false });

    if (error) {
      shouldRunFallbackScan = true;
    } else {
      deliveryRows = (data || []) as DbDeliveryRow[];
      if (
        !buyerCols.includes('buyer_id') ||
        !buyerCols.includes('buyer_cpf') ||
        !buyerCols.includes('buyer_phone') ||
        !buyerCols.includes('buyer_email')
      ) {
        shouldRunFallbackScan = true;
      }
    }
  } else {
    shouldRunFallbackScan = true;
  }

  if (shouldRunFallbackScan) {
    const fallbackRes = await supabase
      .from('deliveries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (fallbackRes.error) {
      if (deliveryRows.length === 0) {
        throw new Error(fallbackRes.error.message);
      }
    } else if (fallbackRes.data) {
      const mergedById = new Map<string, DbDeliveryRow>();
      for (const row of deliveryRows) {
        mergedById.set(row.id, row);
      }
      for (const row of fallbackRes.data as DbDeliveryRow[]) {
        if (!mergedById.has(row.id)) {
          mergedById.set(row.id, row);
        }
      }
      deliveryRows = Array.from(mergedById.values()).sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
      );
    }
  }

  const stopsMap = await fetchStopsForDeliveries(deliveryRows.map((d) => d.id));
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );

  return deliveryRows
    .map((d) => normalizeOrderFromRows(d, stopsMap.get(d.id) || [], profileMap))
    .filter((order) => {
      if (cleanId) {
        if (
          order.merchantId === cleanId ||
          order.buyerId === cleanId ||
          order.storefrontOrder?.customerId === cleanId
        ) {
          return true;
        }
      }
      if (cleanCpf && order.buyerCpf && onlyDigits(order.buyerCpf) === cleanCpf) {
        return true;
      }
      if (cleanEmail) {
        const orderEmail = normalizeEmail(
          order.buyerEmail || order.storefrontOrder?.customerEmail || ''
        );
        if (orderEmail && orderEmail === cleanEmail) {
          return true;
        }
      }
      if (cleanPhone) {
        const orderPhone =
          order.buyerPhone || order.storefrontOrder?.customerPhone || '';
        if (phonesMatch(orderPhone, cleanPhone)) {
          return true;
        }
      }
      return false;
    });
}

export async function fetchDeliveriesForCourier(
  courierId: string,
  profilesList?: Profile[]
): Promise<Order[]> {
  const cleanId = String(courierId || '').trim();
  if (!cleanId) return [];

  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .eq('driver_id', cleanId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const deliveryRows = (data || []) as DbDeliveryRow[];
  const stopsMap = await fetchStopsForDeliveries(deliveryRows.map((d) => d.id));
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );

  return deliveryRows
    .map((d) => normalizeOrderFromRows(d, stopsMap.get(d.id) || [], profileMap))
    .filter((order) => order.assignedCourierId === cleanId);
}

export async function fetchWaitingDeliveries(
  profilesList?: Profile[]
): Promise<Order[]> {
  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .in('status', ['disponivel', 'aguardando', 'pendente'])
    .is('driver_id', null)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const deliveryRows = (data || []) as DbDeliveryRow[];
  const stopsMap = await fetchStopsForDeliveries(deliveryRows.map((d) => d.id));
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );

  return deliveryRows
    .map((d) =>
      normalizeOrderFromRows(d, stopsMap.get(d.id) || [], profileMap)
    )
    .filter((order) => isOrderReadyForCourierOffer(order));
}

async function assertEmailIsAvailable(
  email: string,
  excludeProfileId?: string
): Promise<void> {
  const normalized = normalizeEmail(email);
  if (!normalized) return;

  if (!isValidEmail(normalized)) {
    throw new Error(
      'Informe um endereço de e-mail válido (ex.: nome@dominio.com).'
    );
  }

  let query = supabase
    .from('profiles')
    .select('id')
    .ilike('email', normalized)
    .limit(1);

  if (excludeProfileId) {
    query = query.neq('id', excludeProfileId);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  if (data && data.length > 0) {
    throw new Error(
      'Este e-mail já está em uso no RotaJusta. Utilize outro e-mail ou faça login.'
    );
  }
}

export async function insertProfileInSupabase(
  profile: Omit<Profile, 'id' | 'approvalStatus' | 'createdAt'> & {
    accessPin: string;
    approvalStatus?: ApprovalStatus;
  }
): Promise<Profile> {
  const rawPhone = (profile.phone || '').trim();
  const isAdminIdentifier =
    profile.role === 'admin' && rawPhone.toLowerCase() === 'admin';
  if (!isAdminIdentifier && !isValidBrPhone(rawPhone)) {
    throw new Error(
      'Telefone inválido ou incompleto. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
    );
  }
  const normalizedPhone = normalizeBrPhoneForStorage(rawPhone);

  const isDriverOrCourier =
    profile.role === 'entregador' || profile.role === 'motorista';

  const docDigits = onlyDigits(
    profile.documentNumber || profile.document || ''
  );
  const resolvedPersonType: PersonType =
    profile.personType || (docDigits.length === 14 ? 'PJ' : 'PF');

  // Regra estrita: apenas PF cliente/solicitante e admin são aprovados automaticamente;
  // PJ (Lojista) e Entregador/Motorista iniciam obrigatoriamente como 'pendente'.
  const isPjAccount = resolvedPersonType === 'PJ';
  const defaultApproval: ApprovalStatus =
    isPjAccount || isDriverOrCourier
      ? 'Aguardando Aprovação'
      : profile.role === 'lojista' || profile.role === 'admin'
      ? 'Aprovado'
      : 'Aguardando Aprovação';

  const enforcedApprovalStatus: ApprovalStatus = isPjAccount
    ? 'Aguardando Aprovação'
    : profile.approvalStatus || defaultApproval;

  if (profile.role === 'lojista' && resolvedPersonType === 'PJ') {
    if (!isValidCnpj(docDigits)) {
      throw new Error(
        'É obrigatório informar um CNPJ válido para cadastrar uma conta PJ / Lojista.'
      );
    }
    if (!profile.companyLegalName?.trim() || !profile.name?.trim()) {
      throw new Error(
        'Razão Social e Nome da Loja são obrigatórios para criar uma conta comercial PJ.'
      );
    }
  }

  const cleanEmail = normalizeEmail(profile.email || '');
  if (cleanEmail) {
    await assertEmailIsAvailable(cleanEmail);
  }

  const cleanVehicleModel = isDriverOrCourier
    ? profile.vehicleModel?.trim() || null
    : null;
  const cleanVehicleColor = isDriverOrCourier
    ? profile.vehicleColor?.trim() || null
    : null;
  const cleanVehiclePlate =
    isDriverOrCourier && profile.vehicleType !== 'Bike'
      ? normalizePlateForDisplay(profile.plate) || null
      : isDriverOrCourier && profile.plate?.trim()
      ? normalizePlateForDisplay(profile.plate) || null
      : null;
  const cleanAvatarUrl = profile.avatarUrl?.trim() || null;

  const fallbackMetaEncoded =
    isDriverOrCourier && resolvedPersonType !== 'PJ'
      ? encodeCourierIdentityMeta({
          a: cleanAvatarUrl || undefined,
          m: cleanVehicleModel || undefined,
          c: cleanVehicleColor || undefined,
          p: cleanVehiclePlate || undefined,
        })
      : null;

  const customerAddrMetaEncoded =
    resolvedPersonType === 'PF' &&
    profile.role === 'lojista' &&
    (profile.address?.trim() || profile.street?.trim() || profile.cep?.trim())
      ? encodeCustomerAddressMeta({
          addr:
            profile.address?.trim() ||
            formatFullAddressLine({
              street: profile.street || '',
              number: profile.addressNumber || '',
              complement: profile.addressComplement,
            }),
          nb: profile.neighborhood?.trim() || 'Porto Alegre',
          cep: profile.cep?.trim() || undefined,
          st: profile.street?.trim() || undefined,
          num: profile.addressNumber?.trim() || undefined,
          comp: profile.addressComplement?.trim() || undefined,
          city: profile.city?.trim() || undefined,
          uf: profile.uf?.trim() || undefined,
        })
      : null;

  const basePayload: Record<string, unknown> = {
    name: profile.name,
    phone: normalizedPhone,
    email: cleanEmail || null,
    role: profile.role,
    person_type: resolvedPersonType,
    document_number: docDigits || null,
    company_legal_name:
      resolvedPersonType === 'PJ'
        ? profile.companyLegalName?.trim() || null
        : customerAddrMetaEncoded,
    vehicle_type: isDriverOrCourier ? profile.vehicleType ?? null : null,
    propulsion: isDriverOrCourier ? profile.propulsion ?? null : null,
    max_radius_km:
      isDriverOrCourier && profile.vehicleType === 'Bike'
        ? profile.bikeMaxRadiusKm === undefined
          ? 3
          : profile.bikeMaxRadiusKm
        : null,
    cnh_ear: Boolean(profile.hasEar),
    status: mapApprovalToDbStatus(enforcedApprovalStatus),
    access_pin: profile.accessPin,
    pix_key:
      isDriverOrCourier || profile.role === 'admin'
        ? profile.pixKey?.trim() || null
        : null,
  };

  const { data, error } = await runProfileQuery<DbProfileRow>(
    (
      cols,
      includeMarketing,
      includeIdentity,
      includeBusinessSegment,
      includeAvatar
    ) => {
      const insertPayload: Record<string, unknown> = {
        ...basePayload,
      };
      if (includeMarketing) {
        insertPayload.accepts_marketing = Boolean(profile.acceptsMarketing);
      }
      if (includeBusinessSegment) {
        insertPayload.business_segment =
          profile.role === 'lojista'
            ? profile.businessSegment?.trim() || null
            : null;
      }
      if (includeAvatar) {
        insertPayload.avatar_url = cleanAvatarUrl;
      }
      if (includeIdentity) {
        insertPayload.vehicle_model = cleanVehicleModel;
        insertPayload.vehicle_color = cleanVehicleColor;
        insertPayload.vehicle_plate = cleanVehiclePlate;
      } else if (fallbackMetaEncoded) {
        insertPayload.company_legal_name = fallbackMetaEncoded;
      }
      return supabase
        .from('profiles')
        .insert(insertPayload)
        .select(cols)
        .single();
    }
  );

  if (error) {
    const errLower = (error.message || '').toLowerCase();
    if (
      error.code === '23505' ||
      errLower.includes('23505') ||
      errLower.includes('duplicate key')
    ) {
      if (errLower.includes('email')) {
        throw new Error(
          'Este e-mail já está em uso no RotaJusta. Utilize outro e-mail ou faça login.'
        );
      }
      if (errLower.includes('phone')) {
        throw new Error('Este telefone já está cadastrado no RotaJusta.');
      }
      throw new Error('Este CPF/CNPJ já está cadastrado no RotaJusta.');
    }
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export interface StorefrontCustomerAuthInput {
  mode: 'login' | 'register';
  fullName?: string;
  cpf?: string;
  phone: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  cep?: string;
  street?: string;
  addressNumber?: string;
  addressComplement?: string;
  city?: string;
  uf?: string;
  accessPin: string;
}

export async function authenticateOrRegisterStorefrontCustomerInSupabase(
  input: StorefrontCustomerAuthInput
): Promise<Profile> {
  const rawPhone = (input.phone || '').trim();
  const cleanPin = (input.accessPin || '').trim();

  if (!isValidBrPhone(rawPhone)) {
    throw new Error(
      'Informe um WhatsApp válido com DDD (10 ou 11 dígitos, ex.: (51) 99999-0000).'
    );
  }
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error('Informe um PIN numérico de 4 dígitos para acesso a "Minhas Compras".');
  }

  if (input.mode === 'login') {
    const logged = await loginWithPhoneAndPin(rawPhone, cleanPin);
    if (!logged) {
      throw new Error('WhatsApp ou PIN de 4 dígitos incorretos. Confira seus dados e tente novamente.');
    }
    if (logged.approvalStatus === 'Bloqueado') {
      throw new Error('Esta conta está bloqueada no momento.');
    }
    return logged;
  }

  const cleanName = (input.fullName || '').trim();
  if (cleanName.length < 3 || !/\s+/.test(cleanName)) {
    throw new Error('Informe seu Nome Completo (nome e sobrenome).');
  }

  const cpfDigits = onlyDigits(input.cpf || '');
  if (!isValidCpf(cpfDigits)) {
    throw new Error(
      'Informe um CPF válido com 11 dígitos (não são aceitos números repetidos ou inválidos).'
    );
  }

  const cleanEmail = normalizeEmail(input.email || '');
  if (!isValidEmail(cleanEmail)) {
    throw new Error('Informe um endereço de e-mail válido (ex.: nome@dominio.com).');
  }

  const cleanAddress = (input.address || '').trim();
  if (cleanAddress.length < 4) {
    throw new Error('Informe seu endereço completo de entrega (CEP, rua e número).');
  }

  const normalizedPhone = normalizeBrPhoneForStorage(rawPhone);
  const candidatePhones = formatBrPhoneVariants(rawPhone);

  // Verifica se já existe conta com este WhatsApp, CPF ou E-mail.
  // Por segurança, nunca sobrescreve nem autentica sem conferir o PIN correspondente.
  const existingChecks = await Promise.all([
    candidatePhones.length > 0
      ? supabase
          .from('profiles')
          .select('id, access_pin')
          .in('phone', candidatePhones)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('profiles')
      .select('id, access_pin')
      .eq('document_number', cpfDigits)
      .limit(1),
    supabase
      .from('profiles')
      .select('id, access_pin')
      .ilike('email', cleanEmail)
      .limit(1),
  ]);

  for (const res of existingChecks) {
    if (res.error) {
      throw new Error(res.error.message);
    }
    const existingRow = (res.data?.[0] as { id?: string; access_pin?: string } | undefined);
    if (existingRow?.id) {
      if (String(existingRow.access_pin || '').trim() === cleanPin) {
        const verified = await fetchProfileByIdInSupabase(existingRow.id);
        if (verified) {
          if (verified.approvalStatus === 'Bloqueado') {
            throw new Error('Esta conta está bloqueada no momento.');
          }
          return verified;
        }
      }
      throw new Error(
        'Já existe uma conta cadastrada com este CPF, WhatsApp ou e-mail. Use a aba "Já tenho conta" e informe seu PIN de 4 dígitos.'
      );
    }
  }

  const addrMetaEncoded = encodeCustomerAddressMeta({
    addr: cleanAddress,
    nb: input.neighborhood?.trim() || 'Porto Alegre',
    cep: input.cep?.trim() || undefined,
    st: input.street?.trim() || undefined,
    num: input.addressNumber?.trim() || undefined,
    comp: input.addressComplement?.trim() || undefined,
    city: input.city?.trim() || undefined,
    uf: input.uf?.trim() || undefined,
  });

  const basePayload: Record<string, unknown> = {
    name: cleanName,
    phone: normalizedPhone,
    email: cleanEmail,
    role: 'lojista' as UserRole,
    person_type: 'PF' as PersonType,
    document_number: cpfDigits,
    company_legal_name: addrMetaEncoded,
    vehicle_type: null,
    propulsion: null,
    max_radius_km: null,
    cnh_ear: false,
    status: 'aprovado' as DbApprovalStatus,
    access_pin: cleanPin,
    pix_key: null,
  };

  const { data, error } = await runProfileQuery<DbProfileRow>(
    (cols, includeMarketing) => {
      const insertPayload: Record<string, unknown> = { ...basePayload };
      if (includeMarketing) {
        insertPayload.accepts_marketing = false;
      }
      return supabase
        .from('profiles')
        .insert(insertPayload)
        .select(cols)
        .single();
    }
  );

  if (error) {
    const errLower = (error.message || '').toLowerCase();
    if (
      error.code === '23505' ||
      errLower.includes('23505') ||
      errLower.includes('duplicate key')
    ) {
      throw new Error(
        'Já existe uma conta cadastrada com este CPF, WhatsApp ou e-mail. Use a aba "Já tenho conta" para entrar com seu PIN.'
      );
    }
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updatePixKeyInSupabase(
  profileId: string,
  pixKey: string
): Promise<Profile> {
  const cleanKey = pixKey.trim();
  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({ pix_key: cleanKey || null })
      .eq('id', profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updateFinancialPayoutInfoInSupabase(params: {
  profileId: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  asaasWalletId?: string;
}): Promise<Profile> {
  const cleanKey = params.pixKey.trim();
  const cleanWallet = (params.asaasWalletId || '').trim();

  const { data: existingRow } = await supabase
    .from('profiles')
    .select('company_legal_name')
    .eq('id', params.profileId)
    .maybeSingle();

  const existingLegalRaw = (
    existingRow as { company_legal_name?: string | null } | null
  )?.company_legal_name;
  const mergedCompanyLegal = mergePaymentMetaTag(existingLegalRaw, {
    t: params.pixKeyType,
    w: cleanWallet || undefined,
  });

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({
        pix_key: cleanKey || null,
        pix_key_type: params.pixKeyType,
        asaas_wallet_id: cleanWallet || null,
        company_legal_name: mergedCompanyLegal,
      })
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (
    error &&
    (error.code === 'PGRST204' ||
      error.code === '42703' ||
      error.message.includes('pix_key_type') ||
      error.message.includes('asaas_wallet_id'))
  ) {
    const retryRes = await runProfileQuery((cols) =>
      supabase
        .from('profiles')
        .update({
          pix_key: cleanKey || null,
          company_legal_name: mergedCompanyLegal,
        })
        .eq('id', params.profileId)
        .select(cols)
        .single()
    );

    if (retryRes.error) {
      throw new Error(retryRes.error.message);
    }

    const normalizedFallback = normalizeProfileFromRow(
      retryRes.data as unknown as DbProfileRow
    );
    return {
      ...normalizedFallback,
      pixKeyType: params.pixKeyType,
      pixKey: cleanKey || undefined,
      asaasWalletId: cleanWallet || undefined,
    };
  }

  if (error) {
    throw new Error(error.message);
  }

  const normalized = normalizeProfileFromRow(data as unknown as DbProfileRow);
  return {
    ...normalized,
    pixKeyType: normalized.pixKeyType || params.pixKeyType,
    pixKey: normalized.pixKey ?? (cleanKey || undefined),
    asaasWalletId: normalized.asaasWalletId ?? (cleanWallet || undefined),
  };
}

export async function fetchPlatformPixKey(): Promise<string | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('pix_key')
    .eq('role', 'admin')
    .limit(1);

  if (error) {
    throw new Error(error.message);
  }

  const row = (data?.[0] as { pix_key?: string | null } | undefined) || undefined;
  return row?.pix_key?.trim() || null;
}

export async function updateProfileStatusInSupabase(
  profileId: string,
  approvalStatus: ApprovalStatus
): Promise<Profile> {
  const { data: existingRow } = await supabase
    .from('profiles')
    .select('role, company_legal_name')
    .eq('id', profileId)
    .maybeSingle();

  const existingRole = (existingRow as { role?: string } | null)?.role;
  const existingLegalRaw = (
    existingRow as { company_legal_name?: string | null } | null
  )?.company_legal_name;
  const { cleanedRaw: existingCleanCompany, payMeta: statusPayMeta } =
    extractPaymentMetaTag(existingLegalRaw);
  const existingCourierMeta = decodeCourierIdentityMeta(existingCleanCompany);
  const isCourierProfile =
    existingRole === 'entregador' ||
    existingRole === 'motorista' ||
    Boolean(existingCourierMeta);

  const dbStatus = mapApprovalToDbStatus(approvalStatus);
  const nowIso = new Date().toISOString();

  let updatedCourierMetaEncoded: string | null | undefined = undefined;
  if (isCourierProfile) {
    const nextDocs = existingCourierMeta?.docs
      ? {
          ...existingCourierMeta.docs,
          verifiedAt:
            approvalStatus === 'Aprovado'
              ? existingCourierMeta.docs.verifiedAt || nowIso
              : existingCourierMeta.docs.verifiedAt,
        }
      : undefined;
    updatedCourierMetaEncoded = mergePaymentMetaTag(
      encodeCourierIdentityMeta({
        ...(existingCourierMeta || {}),
        ds: dbStatus,
        ver: approvalStatus === 'Aprovado',
        verAt:
          approvalStatus === 'Aprovado'
            ? existingCourierMeta?.verAt || nowIso
            : undefined,
        docs: nextDocs,
      }),
      statusPayMeta
    );
  }

  const runStatusUpdate = async (statusToWrite: DbApprovalStatus) =>
    runProfileQuery((cols) => {
      const payload: Record<string, unknown> = { status: statusToWrite };
      if (updatedCourierMetaEncoded !== undefined) {
        payload.company_legal_name = updatedCourierMetaEncoded;
      }
      return supabase
        .from('profiles')
        .update(payload)
        .eq('id', profileId)
        .select(cols)
        .single();
    });

  let { data, error } = await runStatusUpdate(dbStatus);
  if (
    error &&
    dbStatus === 'em_analise_documentos' &&
    isStatusCheckConstraintError(error)
  ) {
    ({ data, error } = await runStatusUpdate('pendente'));
  }

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export interface AdminProfileUpdateInput {
  profileId: string;
  name: string;
  phone: string;
  email?: string;
  acceptsMarketing?: boolean;
  role: UserRole;
  personType: PersonType;
  documentNumber?: string;
  companyLegalName?: string;
  businessSegment?: string | null;
  approvalStatus: ApprovalStatus;
  accessPin?: string;
  pixKey?: string;
  avatarUrl?: string | null;
  vehicleType?: VehicleType | null;
  propulsion?: PropulsionType | null;
  vehicleModel?: string | null;
  vehicleColor?: string | null;
  plate?: string | null;
  bikeMaxRadiusKm?: number | null;
  hasEar?: boolean;
}

export async function adminUpdateProfileInSupabase(
  input: AdminProfileUpdateInput
): Promise<Profile> {
  const cleanName = input.name.trim();
  const cleanPhoneRaw = input.phone.trim();
  if (!cleanName || !cleanPhoneRaw) {
    throw new Error('Nome e telefone/usuário de acesso são obrigatórios.');
  }

  const isAdminIdentifier =
    input.role === 'admin' && cleanPhoneRaw.toLowerCase() === 'admin';
  if (!isAdminIdentifier && !isValidBrPhone(cleanPhoneRaw)) {
    throw new Error(
      'Telefone inválido ou incompleto. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
    );
  }
  const cleanPhone = normalizeBrPhoneForStorage(cleanPhoneRaw);

  const cleanEmail = normalizeEmail(input.email || '');
  if (cleanEmail) {
    await assertEmailIsAvailable(cleanEmail, input.profileId);
  }

  const cleanPin = (input.accessPin || '').trim();
  if (cleanPin && !/^\d{4}$/.test(cleanPin)) {
    throw new Error('O PIN de acesso deve conter exatamente 4 dígitos numéricos.');
  }

  const isDriverOrCourier =
    input.role === 'entregador' || input.role === 'motorista';
  const docDigits = onlyDigits(input.documentNumber || '');

  const cleanVehicleModel = isDriverOrCourier
    ? input.vehicleModel?.trim() || null
    : null;
  const cleanVehicleColor = isDriverOrCourier
    ? input.vehicleColor?.trim() || null
    : null;
  const cleanVehiclePlate = isDriverOrCourier
    ? normalizePlateForDisplay(input.plate) || null
    : null;
  const cleanAvatarUrl = input.avatarUrl?.trim() || null;

  let preservedStorefront: MerchantStorefrontConfig | undefined;
  let existingCourierMeta: CourierIdentityFallbackMeta | null = null;
  let preservedPayMeta: FinancialPayoutMeta | null = null;
  {
    const { data: existingRow } = await supabase
      .from('profiles')
      .select('company_legal_name')
      .eq('id', input.profileId)
      .maybeSingle();
    const existingLegalRaw = (
      existingRow as { company_legal_name?: string | null } | null
    )?.company_legal_name;
    const { cleanedRaw: existingWithoutPay, payMeta } =
      extractPaymentMetaTag(existingLegalRaw);
    preservedPayMeta = payMeta;
    existingCourierMeta = decodeCourierIdentityMeta(existingWithoutPay);
    if (input.role === 'lojista' || input.role === 'admin') {
      preservedStorefront =
        decodeStorefrontMetaFromCompanyName(existingWithoutPay).storefront;
    }
  }

  const fallbackMetaEncoded =
    isDriverOrCourier && input.personType !== 'PJ'
      ? mergePaymentMetaTag(
          encodeCourierIdentityMeta({
            ...(existingCourierMeta || {}),
            a: cleanAvatarUrl || undefined,
            m: cleanVehicleModel || undefined,
            c: cleanVehicleColor || undefined,
            p: cleanVehiclePlate || undefined,
            ds: mapApprovalToDbStatus(input.approvalStatus),
            ver: input.approvalStatus === 'Aprovado',
            verAt:
              input.approvalStatus === 'Aprovado'
                ? existingCourierMeta?.verAt || new Date().toISOString()
                : undefined,
          }),
          preservedPayMeta
        )
      : null;

  const baseCompanyLegalName =
    input.personType === 'PJ'
      ? input.companyLegalName?.trim() || cleanName
      : undefined;

  const dbApprovalStatus = mapApprovalToDbStatus(input.approvalStatus);

  const basePayload: Record<string, unknown> = {
    name: cleanName,
    phone: cleanPhone,
    email: cleanEmail || null,
    role: input.role,
    person_type: input.personType,
    document_number: docDigits || null,
    company_legal_name:
      isDriverOrCourier && input.personType !== 'PJ'
        ? fallbackMetaEncoded
        : mergePaymentMetaTag(
            encodeStorefrontMetaInCompanyName(
              baseCompanyLegalName,
              preservedStorefront
            ),
            preservedPayMeta
          ),
    status: dbApprovalStatus,
    pix_key: input.pixKey?.trim() || null,
    vehicle_type: isDriverOrCourier ? input.vehicleType ?? null : null,
    propulsion: isDriverOrCourier ? input.propulsion ?? null : null,
    max_radius_km:
      isDriverOrCourier && input.vehicleType === 'Bike'
        ? input.bikeMaxRadiusKm === undefined
          ? 3
          : input.bikeMaxRadiusKm
        : null,
    cnh_ear: isDriverOrCourier ? Boolean(input.hasEar) : false,
  };

  if (cleanPin) {
    basePayload.access_pin = cleanPin;
  }

  const runAdminUpdate = (statusToWrite: DbApprovalStatus) =>
    runProfileQuery(
      (
        cols,
        includeMarketing,
        includeIdentity,
        includeBusinessSegment,
        includeAvatar
      ) => {
        const updatePayload: Record<string, unknown> = {
          ...basePayload,
          status: statusToWrite,
        };
        if (includeMarketing && input.acceptsMarketing !== undefined) {
          updatePayload.accepts_marketing = Boolean(input.acceptsMarketing);
        }
        if (includeBusinessSegment) {
          updatePayload.business_segment =
            input.role === 'lojista'
              ? input.businessSegment?.trim() || null
              : null;
        }
        if (includeAvatar && input.avatarUrl !== undefined) {
          updatePayload.avatar_url = cleanAvatarUrl;
        }
        if (includeIdentity) {
          updatePayload.vehicle_model = cleanVehicleModel;
          updatePayload.vehicle_color = cleanVehicleColor;
          updatePayload.vehicle_plate = cleanVehiclePlate;
        } else if (isDriverOrCourier && input.personType !== 'PJ') {
          updatePayload.company_legal_name = fallbackMetaEncoded;
        }
        return supabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', input.profileId)
          .select(cols)
          .single();
      }
    );

  let { data, error } = await runAdminUpdate(dbApprovalStatus);
  if (
    error &&
    dbApprovalStatus === 'em_analise_documentos' &&
    isStatusCheckConstraintError(error)
  ) {
    ({ data, error } = await runAdminUpdate('pendente'));
  }

  if (error) {
    const errLower = (error.message || '').toLowerCase();
    if (
      error.code === '23505' ||
      errLower.includes('23505') ||
      errLower.includes('duplicate key')
    ) {
      if (errLower.includes('email')) {
        throw new Error(
          'Este e-mail já está em uso por outro usuário no RotaJusta.'
        );
      }
      throw new Error(
        'Este CPF/CNPJ ou telefone já pertence a outro usuário cadastrado.'
      );
    }
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updateCourierIdentityInSupabase(params: {
  profileId: string;
  avatarUrl?: string | null;
  vehicleType: VehicleType;
  propulsion: PropulsionType;
  vehicleModel: string;
  vehicleColor: string;
  plate?: string;
  bikeMaxRadiusKm?: number | null;
}): Promise<Profile> {
  const cleanModel = params.vehicleModel.trim();
  const cleanColor = params.vehicleColor.trim();
  const cleanPlate = normalizePlateForDisplay(params.plate) || null;
  const cleanAvatar = params.avatarUrl?.trim() || null;

  const { data: existingRow } = await supabase
    .from('profiles')
    .select('company_legal_name')
    .eq('id', params.profileId)
    .maybeSingle();
  const rawLegalWithPay = (
    existingRow as { company_legal_name?: string | null } | null
  )?.company_legal_name;
  const { cleanedRaw: existingCleanCompany, payMeta } =
    extractPaymentMetaTag(rawLegalWithPay);
  const existingCourierMeta = decodeCourierIdentityMeta(existingCleanCompany);

  const fallbackMetaRaw = encodeCourierIdentityMeta({
    ...(existingCourierMeta || {}),
    a: cleanAvatar || undefined,
    m: cleanModel || undefined,
    c: cleanColor || undefined,
    p: cleanPlate || undefined,
  });
  const fallbackMetaEncoded = mergePaymentMetaTag(fallbackMetaRaw, payMeta);

  const basePayload: Record<string, unknown> = {
    vehicle_type: params.vehicleType,
    propulsion: params.propulsion,
    max_radius_km:
      params.vehicleType === 'Bike'
        ? params.bikeMaxRadiusKm === undefined
          ? 3
          : params.bikeMaxRadiusKm
        : null,
  };
  if (fallbackMetaEncoded) {
    basePayload.company_legal_name = fallbackMetaEncoded;
  }

  const { data, error } = await runProfileQuery(
    (
      cols,
      _includeMarketing,
      includeIdentity,
      _includeBusinessSegment,
      includeAvatar
    ) => {
      const updatePayload: Record<string, unknown> = { ...basePayload };
      if (includeAvatar) {
        updatePayload.avatar_url = cleanAvatar;
      }
      if (includeIdentity) {
        updatePayload.vehicle_model = cleanModel || null;
        updatePayload.vehicle_color = cleanColor || null;
        updatePayload.vehicle_plate = cleanPlate;
      } else {
        updatePayload.company_legal_name = fallbackMetaEncoded;
      }
      return supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', params.profileId)
        .select(cols)
        .single();
    }
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function adminDeleteProfileInSupabase(params: {
  profileId: string;
  currentAdminId: string;
}): Promise<void> {
  if (params.profileId === params.currentAdminId) {
    throw new Error(
      'Não é possível excluir o próprio usuário Administrador logado no momento.'
    );
  }

  const { error } = await supabase
    .from('profiles')
    .delete()
    .eq('id', params.profileId);

  if (error) {
    const errLower = (error.message || '').toLowerCase();
    if (
      error.code === '23503' ||
      errLower.includes('foreign key') ||
      errLower.includes('violates')
    ) {
      throw new Error(
        'Este usuário possui entregas ou avaliações vinculadas no histórico. Utilize a opção "Bloquear" para suspender o acesso sem perder o histórico.'
      );
    }
    throw new Error(error.message);
  }
}

function normalizeRatingFromRow(row: DbRatingRow): Rating {
  return {
    id: row.id,
    deliveryId: row.delivery_id,
    fromProfileId: row.from_profile_id,
    toProfileId: row.to_profile_id,
    stars: Number(row.stars),
    comment: row.comment || undefined,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function fetchAllRatingsInSupabase(): Promise<Rating[]> {
  const { data, error } = await supabase
    .from('ratings')
    .select('id, delivery_id, from_profile_id, to_profile_id, stars, comment, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return ((data || []) as DbRatingRow[]).map(normalizeRatingFromRow);
}

export async function submitRatingInSupabase(params: {
  deliveryId: string;
  fromProfileId: string;
  toProfileId: string;
  stars: number;
  comment?: string;
}): Promise<{
  rating: Rating;
  targetProfileId: string;
  ratingAvg: number;
  ratingCount: number;
}> {
  const safeStars = Math.round(params.stars);
  if (safeStars < 1 || safeStars > 5) {
    throw new Error('A avaliação deve ter entre 1 e 5 estrelas.');
  }
  if (!params.fromProfileId || !params.toProfileId) {
    throw new Error('Perfis inválidos para registrar avaliação.');
  }
  if (params.fromProfileId === params.toProfileId) {
    throw new Error('Não é possível avaliar o próprio perfil.');
  }

  // Bloqueia avaliar o mesmo pedido duas vezes pelo mesmo usuário
  const { data: existing, error: existingErr } = await supabase
    .from('ratings')
    .select('id')
    .eq('delivery_id', params.deliveryId)
    .eq('from_profile_id', params.fromProfileId)
    .maybeSingle();

  if (existingErr) {
    throw new Error(existingErr.message);
  }
  if (existing) {
    throw new Error('Você já avaliou este pedido.');
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('ratings')
    .insert({
      delivery_id: params.deliveryId,
      from_profile_id: params.fromProfileId,
      to_profile_id: params.toProfileId,
      stars: safeStars,
      comment: params.comment?.trim() || null,
    })
    .select('id, delivery_id, from_profile_id, to_profile_id, stars, comment, created_at')
    .single();

  if (insertErr) {
    const errLower = (insertErr.message || '').toLowerCase();
    if (
      insertErr.code === '23505' ||
      errLower.includes('duplicate key')
    ) {
      throw new Error('Você já avaliou este pedido.');
    }
    throw new Error(insertErr.message);
  }

  // Recalcula rating_avg e rating_count do usuário avaliado
  const { data: allTargetRatings, error: statsErr } = await supabase
    .from('ratings')
    .select('stars')
    .eq('to_profile_id', params.toProfileId);

  if (statsErr) {
    throw new Error(statsErr.message);
  }

  const rows = (allTargetRatings || []) as Array<{ stars: number }>;
  const ratingCount = rows.length;
  const totalStars = rows.reduce((acc, r) => acc + Number(r.stars || 0), 0);
  const ratingAvg =
    ratingCount > 0 ? Number((totalStars / ratingCount).toFixed(2)) : 0;

  const { error: updateProfErr } = await supabase
    .from('profiles')
    .update({
      rating_avg: ratingAvg,
      rating_count: ratingCount,
    })
    .eq('id', params.toProfileId);

  if (updateProfErr) {
    throw new Error(updateProfErr.message);
  }

  return {
    rating: normalizeRatingFromRow(inserted as DbRatingRow),
    targetProfileId: params.toProfileId,
    ratingAvg,
    ratingCount,
  };
}

export async function updateBikeMaxRadiusInSupabase(
  courierId: string,
  radiusKm: number | null
): Promise<Profile> {
  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({ max_radius_km: radiusKm })
      .eq('id', courierId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updateCourierOnlineStatusInSupabase(
  profileId: string,
  isOnline: boolean
): Promise<Profile> {
  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({ is_online: isOnline })
      .eq('id', profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function fetchDeliveryByIdWithStops(
  deliveryId: string,
  profilesList?: Profile[]
): Promise<Order | null> {
  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .eq('id', deliveryId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;

  const stopsMap = await fetchStopsForDeliveries([deliveryId]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  return normalizeOrderFromRows(
    data as DbDeliveryRow,
    stopsMap.get(deliveryId) || [],
    profileMap
  );
}

export async function fetchPublicOrderTrackingByCode(
  codeOrId: string
): Promise<Order | null> {
  const raw = String(codeOrId || '').trim();
  if (!raw) return null;

  const directory = await fetchPublicProfilesDirectory().catch(() => [] as Profile[]);
  const profileMap = new Map(directory.map((p) => [p.id, p] as const));

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(raw)) {
    return fetchDeliveryByIdWithStops(raw, directory);
  }

  const normalizedSuffix = raw
    .toUpperCase()
    .replace(/^#/, '')
    .replace(/^(RS|RJ)-?/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!normalizedSuffix) return null;

  const targetCode = `#RS-${normalizedSuffix.slice(0, 4).padEnd(4, '0')}`;

  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(250);

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data || []) as DbDeliveryRow[];
  const matched =
    rows.find((r) => formatDeliveryCode(r.id) === targetCode) ||
    rows.find((r) =>
      r.id
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .startsWith(normalizedSuffix)
    );

  if (!matched) return null;

  const stopsMap = await fetchStopsForDeliveries([matched.id]);
  return normalizeOrderFromRows(
    matched,
    stopsMap.get(matched.id) || [],
    profileMap
  );
}

export async function verifyLoginTwoFactor(
  profileId: string,
  totpCode: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('profiles')
    .select('two_factor_enabled, two_factor_secret')
    .eq('id', profileId)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  const row = data as {
    two_factor_enabled?: boolean | null;
    two_factor_secret?: string | null;
  };

  if (!row.two_factor_enabled) {
    return true;
  }

  if (!row.two_factor_secret) {
    throw new Error('Configuração de 2FA inválida neste perfil.');
  }

  return verifyTotpCode(row.two_factor_secret, totpCode);
}

async function verifyCurrentSecurityChallenge(
  profileId: string,
  currentPin: string,
  totpCode?: string
): Promise<void> {
  const trimmedPin = currentPin.trim();
  if (!/^\d{4}$/.test(trimmedPin)) {
    throw new Error('Informe seu PIN atual de 4 dígitos.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, two_factor_enabled, two_factor_secret')
    .eq('id', profileId)
    .eq('access_pin', trimmedPin)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error('PIN atual incorreto.');
  }

  const row = data as {
    id: string;
    two_factor_enabled?: boolean | null;
    two_factor_secret?: string | null;
  };

  if (row.two_factor_enabled) {
    const cleanCode = (totpCode || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error(
        'Digite o código de 6 dígitos do aplicativo autenticador.'
      );
    }
    const valid = await verifyTotpCode(row.two_factor_secret || '', cleanCode);
    if (!valid) {
      throw new Error('Código de 6 dígitos do autenticador inválido ou expirado.');
    }
  }
}

export async function updateBasicAccountInfoInSupabase(params: {
  profileId: string;
  name: string;
  email: string;
  acceptsMarketing?: boolean;
  businessSegment?: string;
  avatarUrl?: string | null;
  address?: string;
  neighborhood?: string;
  cep?: string;
  street?: string;
  addressNumber?: string;
  addressComplement?: string;
  city?: string;
  uf?: string;
}): Promise<Profile> {
  const cleanEmail = normalizeEmail(params.email || '');
  if (cleanEmail) {
    await assertEmailIsAvailable(cleanEmail, params.profileId);
  }

  const basePayload: Record<string, unknown> = {
    name: params.name.trim(),
    email: cleanEmail || null,
  };

  const hasAddressUpdate =
    params.address !== undefined ||
    params.street !== undefined ||
    params.cep !== undefined ||
    params.neighborhood !== undefined ||
    params.city !== undefined ||
    params.uf !== undefined;

  if (hasAddressUpdate) {
    const { data: existingRow } = await supabase
      .from('profiles')
      .select('person_type, role, company_legal_name')
      .eq('id', params.profileId)
      .maybeSingle();

    const existingTyped = existingRow as {
      person_type?: string | null;
      role?: string | null;
      company_legal_name?: string | null;
    } | null;

    const { cleanedRaw, payMeta } = extractPaymentMetaTag(
      existingTyped?.company_legal_name
    );
    const resolvedAddressLine =
      params.address?.trim() ||
      formatFullAddressLine({
        street: params.street || '',
        number: params.addressNumber || '',
        complement: params.addressComplement,
      });

    const isDriver =
      existingTyped?.role === 'entregador' ||
      existingTyped?.role === 'motorista';
    const isPj = existingTyped?.person_type === 'PJ';

    if (isPj) {
      const { cleanLegalName, storefront } =
        decodeStorefrontMetaFromCompanyName(cleanedRaw);
      const nextStorefront: MerchantStorefrontConfig = {
        ...(storefront || { products: [] }),
        storeCep: params.cep?.trim() || storefront?.storeCep,
        storeAddress: resolvedAddressLine || storefront?.storeAddress,
        storeNeighborhood:
          params.neighborhood?.trim() || storefront?.storeNeighborhood,
      };
      basePayload.company_legal_name = mergePaymentMetaTag(
        encodeStorefrontMetaInCompanyName(cleanLegalName, nextStorefront),
        payMeta
      );
    } else if (isDriver) {
      const existingCourierMeta = decodeCourierIdentityMeta(cleanedRaw) || {};
      const nextCourierMeta = encodeCourierIdentityMeta({
        ...existingCourierMeta,
        addr: resolvedAddressLine || existingCourierMeta.addr,
        cep: params.cep?.trim() || existingCourierMeta.cep,
        nb: params.neighborhood?.trim() || existingCourierMeta.nb,
      });
      basePayload.company_legal_name = mergePaymentMetaTag(
        nextCourierMeta,
        payMeta
      );
    } else {
      const addrEncoded = encodeCustomerAddressMeta({
        addr: resolvedAddressLine,
        nb: params.neighborhood?.trim() || 'Porto Alegre',
        cep: params.cep?.trim() || undefined,
        st: params.street?.trim() || undefined,
        num: params.addressNumber?.trim() || undefined,
        comp: params.addressComplement?.trim() || undefined,
        city: params.city?.trim() || undefined,
        uf: params.uf?.trim() || undefined,
      });
      basePayload.company_legal_name = mergePaymentMetaTag(
        addrEncoded,
        payMeta
      );
    }
  }

  const { data, error } = await runProfileQuery(
    (
      cols,
      includeMarketing,
      _includeIdentity,
      includeBusinessSegment,
      includeAvatar
    ) => {
      const updatePayload: Record<string, unknown> = { ...basePayload };
      if (includeMarketing && params.acceptsMarketing !== undefined) {
        updatePayload.accepts_marketing = Boolean(params.acceptsMarketing);
      }
      if (includeBusinessSegment && params.businessSegment !== undefined) {
        updatePayload.business_segment =
          params.businessSegment.trim() || null;
      }
      if (includeAvatar && params.avatarUrl !== undefined) {
        updatePayload.avatar_url = params.avatarUrl?.trim() || null;
      }
      return supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', params.profileId)
        .select(cols)
        .single();
    }
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updateLoginIdentifierInSupabase(params: {
  profileId: string;
  newPhone: string;
  currentPin: string;
  totpCode?: string;
}): Promise<Profile> {
  await verifyCurrentSecurityChallenge(
    params.profileId,
    params.currentPin,
    params.totpCode
  );

  const trimmedNewPhone = params.newPhone.trim();
  if (
    trimmedNewPhone.toLowerCase() !== 'admin' &&
    !isValidBrPhone(trimmedNewPhone)
  ) {
    throw new Error(
      'Telefone inválido ou incompleto. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
    );
  }
  const normalizedPhone = normalizeBrPhoneForStorage(trimmedNewPhone);

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({ phone: normalizedPhone })
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function updateAccessPinInSupabase(params: {
  profileId: string;
  currentPin: string;
  newPin: string;
  totpCode?: string;
}): Promise<void> {
  const cleanNewPin = params.newPin.trim();
  if (!/^\d{4}$/.test(cleanNewPin)) {
    throw new Error('O novo PIN deve ter exatamente 4 dígitos numéricos.');
  }

  await verifyCurrentSecurityChallenge(
    params.profileId,
    params.currentPin,
    params.totpCode
  );

  const { error } = await supabase
    .from('profiles')
    .update({ access_pin: cleanNewPin })
    .eq('id', params.profileId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function enableTwoFactorInSupabase(params: {
  profileId: string;
  secret: string;
  totpCode: string;
}): Promise<Profile> {
  const isValid = await verifyTotpCode(params.secret, params.totpCode);
  if (!isValid) {
    throw new Error(
      'Código de 6 dígitos incorreto. Confira o horário do celular e tente o código atual do autenticador.'
    );
  }

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({
        two_factor_enabled: true,
        two_factor_secret: params.secret,
      })
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

export async function disableTwoFactorInSupabase(params: {
  profileId: string;
  currentPin: string;
  totpCode: string;
}): Promise<Profile> {
  await verifyCurrentSecurityChallenge(
    params.profileId,
    params.currentPin,
    params.totpCode
  );

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({
        two_factor_enabled: false,
        two_factor_secret: null,
      })
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProfileFromRow(data as unknown as DbProfileRow);
}

/**
 * Inserts into `deliveries` and `delivery_stops` sending ONLY the exact
 * schema columns for each table.
 */
export async function createDeliveryInSupabase(order: Order): Promise<Order> {
  const pickupWithNeighborhood = order.pickupAddress.includes(
    order.pickupNeighborhood
  )
    ? order.pickupAddress
    : `${order.pickupAddress} (${order.pickupNeighborhood})`;

  const chosenMethod: PixPaymentMethod = order.paymentMethod || 'pix_direto';
  const baseName = order.merchantName || 'Painel do Lojista';
  const cleanMerchantId = String(order.merchantId || '').trim();
  const hasValidMerchantId =
    Boolean(cleanMerchantId) && cleanMerchantId !== 'lojista-supabase';

  const sourceTags: string[] = [];
  if (hasValidMerchantId) {
    sourceTags.push(`[UID:${cleanMerchantId}]`);
  }
  if (order.flowDirection === 'receber') {
    sourceTags.push('[DIR:receber]');
  } else if (order.flowDirection === 'enviar') {
    sourceTags.push('[DIR:enviar]');
  }
  const vehicleTag = encodeVehicleTag(order.requestedVehicle);
  if (vehicleTag) {
    sourceTags.push(`[VEH:${vehicleTag}]`);
  }
  if (
    order.pickupSchedule &&
    (order.pickupSchedule.mode === 'agendada' ||
      order.pickupSchedule.deadlineAt)
  ) {
    const modeTag = order.pickupSchedule.mode;
    const ready = order.pickupSchedule.readyAt || '';
    const deadline = order.pickupSchedule.deadlineAt || '';
    sourceTags.push(`[AGD:${modeTag}|${ready}|${deadline}]`);
  }
  const cleanBuyerEmail = normalizeEmail(
    order.buyerEmail || order.storefrontOrder?.customerEmail || ''
  );

  if (order.storefrontOrder) {
    const safeStorefrontSummary: StorefrontOrderSummary = {
      items: order.storefrontOrder.items,
      productsSubtotal: order.storefrontOrder.productsSubtotal,
      freightTotal: order.storefrontOrder.freightTotal,
      grandTotal: order.storefrontOrder.grandTotal,
      ...(order.storefrontOrder.customerId
        ? { customerId: order.storefrontOrder.customerId }
        : {}),
      customerName: order.storefrontOrder.customerName,
      ...(order.storefrontOrder.customerPhone
        ? { customerPhone: order.storefrontOrder.customerPhone }
        : {}),
      ...(cleanBuyerEmail ? { customerEmail: cleanBuyerEmail } : {}),
    };
    sourceTags.push(encodeStorefrontOrderTag(safeStorefrontSummary));
    const cleanCustomerId = String(order.storefrontOrder.customerId || '').trim();
    if (cleanCustomerId) {
      sourceTags.push(`[CUST:${cleanCustomerId}]`);
    }
  }
  const confirmationCode =
    order.confirmationCode && /^\d{4}$/.test(order.confirmationCode)
      ? order.confirmationCode
      : generateConfirmationCode4Digits();
  const initialFinancialStatus: FinancialCustodyStatus =
    order.financialStatus || 'aguardando_pagamento';
  const storePayout = Number(
    (
      order.storePayout ??
      order.storefrontOrder?.productsSubtotal ??
      0
    ).toFixed(2)
  );
  const courierSplitPayout = Number(
    (order.courierSplitPayout ?? order.basePayout).toFixed(2)
  );
  const platformCommission = Number(
    (order.platformCommission ?? order.standardPlatformFee).toFixed(2)
  );

  const cleanBuyerId = String(
    order.buyerId || order.storefrontOrder?.customerId || ''
  ).trim();
  const cleanBuyerCpf = onlyDigits(order.buyerCpf || '');
  const cleanBuyerPhone = String(
    order.buyerPhone || order.storefrontOrder?.customerPhone || ''
  ).trim();

  if (cleanBuyerId) {
    sourceTags.push(`[BUYER:${cleanBuyerId}]`);
  }
  if (cleanBuyerCpf) {
    sourceTags.push(`[BCPF:${cleanBuyerCpf}]`);
  }
  if (cleanBuyerPhone) {
    sourceTags.push(`[BPHONE:${encodeURIComponent(cleanBuyerPhone)}]`);
  }
  if (cleanBuyerEmail) {
    sourceTags.push(`[BEMAIL:${encodeURIComponent(cleanBuyerEmail)}]`);
  }

  if (order.freightDetails?.selectedFleetVehicleId) {
    const fltPayload = encodeURIComponent(
      JSON.stringify({
        vid: order.freightDetails.selectedFleetVehicleId,
        cid: order.freightDetails.selectedFleetCompanyId,
        cname: order.freightDetails.selectedFleetCompanyName,
        vlabel: order.freightDetails.selectedFleetVehicleLabel,
        cpk: order.freightDetails.selectedFleetCostPerKm,
        bfee: order.freightDetails.selectedFleetBaseFee,
      })
    );
    sourceTags.push(`[FLT:${fltPayload}]`);
  }
  sourceTags.push(`[CODE:${confirmationCode}]`);
  sourceTags.push(`[FIN:${initialFinancialStatus}]`);
  sourceTags.push(
    `[SPL:${storePayout.toFixed(2)}|${courierSplitPayout.toFixed(2)}|${platformCommission.toFixed(2)}]`
  );

  const sourceChannelWithTags =
    sourceTags.length > 0 ? `${baseName} ${sourceTags.join(' ')}` : baseName;

  const [ownershipCols, supportedOptionalCols] = await Promise.all([
    hasValidMerchantId ? getDeliveryOwnershipColumns() : Promise.resolve([]),
    getSupportedDeliveryOptionalColumns(),
  ]);
  const ownershipFields: Record<string, unknown> = {};
  for (const col of ownershipCols) {
    if (col !== 'user_id') {
      ownershipFields[col] = cleanMerchantId;
    }
  }

  const basePayload: Record<string, unknown> = {
    ...ownershipFields,
    type: order.type,
    pickup_address: pickupWithNeighborhood,
    delivery_region: order.destinationNeighborhood,
    distance_km: order.distanceKm ?? null,
    package_count: order.packageCount,
    cargo_description:
      order.freightDetails?.cargoDescription ??
      (order.storefrontOrder
        ? formatStorefrontItemsSummaryText(order.storefrontOrder)
        : null),
    cargo_size: order.freightDetails?.cargoSize ?? null,
    has_helper: Boolean(order.freightDetails?.includeHelper),
    access_notes: order.freightDetails?.accessNote ?? null,
    driver_payout: order.basePayout,
    platform_fee: order.standardPlatformFee,
    total_price: order.grossTotal,
    status: 'disponivel' as DbDeliveryStatus,
    payment_status: 'pendente_pagamento' as PaymentStatus,
    driver_id: null,
    driver_name: null,
    source_channel:
      !supportedOptionalCols.has('payment_method') &&
      chosenMethod === 'pix_plataforma'
        ? `${sourceChannelWithTags} [PIX:plataforma]`
        : sourceChannelWithTags,
  };

  const insertDeliveryWithColumnsFallback = async (
    statusToWrite: DbDeliveryStatus
  ) => {
    const rawCandidate: Record<string, unknown> = {
      ...basePayload,
      status: statusToWrite,
      user_id: cleanBuyerId || (hasValidMerchantId ? cleanMerchantId : null),
      payment_method: chosenMethod,
      request_direction: order.flowDirection === 'receber' ? 'receive' : 'send',
      pickup_scheduled_at: order.pickupSchedule?.readyAt
        ? new Date(order.pickupSchedule.readyAt).toISOString()
        : null,
      pickup_deadline_at: order.pickupSchedule?.deadlineAt
        ? new Date(order.pickupSchedule.deadlineAt).toISOString()
        : null,
      buyer_id: cleanBuyerId || null,
      cliente_id: cleanBuyerId || null,
      customer_id: cleanBuyerId || null,
      client_id: cleanBuyerId || null,
      buyer_cpf: cleanBuyerCpf || null,
      buyer_phone: cleanBuyerPhone || null,
      buyer_email: cleanBuyerEmail || null,
      delivery_code: confirmationCode,
      codigo_confirmacao: confirmationCode,
      valor_loja: storePayout,
      valor_entregador: courierSplitPayout,
      comissao_plataforma: platformCommission,
      status_financeiro: initialFinancialStatus,
    };

    const currentPayload = buildFilteredDeliveryPayload(
      rawCandidate,
      supportedOptionalCols
    );

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const res = await supabase
        .from('deliveries')
        .insert(currentPayload)
        .select('*')
        .single();

      if (!res.error) {
        return res;
      }

      const missingCol = extractMissingDeliveryColumnName(
        res.error,
        Object.keys(currentPayload)
      );
      if (!missingCol) {
        return res;
      }
      supportedOptionalCols.delete(missingCol);
      delete currentPayload[missingCol];
      if (
        missingCol === 'payment_method' &&
        chosenMethod === 'pix_plataforma' &&
        typeof currentPayload.source_channel === 'string' &&
        !currentPayload.source_channel.includes('[PIX:plataforma]')
      ) {
        currentPayload.source_channel = `${currentPayload.source_channel} [PIX:plataforma]`;
      }
    }

    return supabase
      .from('deliveries')
      .insert(currentPayload)
      .select('*')
      .single();
  };

  let { data: insertedDelivery, error: deliveryError } =
    await insertDeliveryWithColumnsFallback('disponivel');

  if (deliveryError && isStatusCheckConstraintError(deliveryError)) {
    ({ data: insertedDelivery, error: deliveryError } =
      await insertDeliveryWithColumnsFallback('aguardando'));
  }

  if (deliveryError || !insertedDelivery) {
    throw new Error(
      deliveryError?.message ||
        'Não foi possível gravar a corrida no banco de dados Supabase.'
    );
  }

  const stopPayloads = order.stops.map((stop) => ({
    delivery_id: (insertedDelivery as DbDeliveryRow).id,
    stop_order: stop.sequence,
    address: stop.address,
    neighborhood: stop.neighborhood,
    recipient_name: stop.expectedRecipient || null,
    notes: stop.recipientNote || null,
    status: 'pendente' as DbStopStatus,
    delivered_at: null,
    proof_recipient: null,
    proof_photo_base64: null,
  }));

  const { data: insertedStops, error: stopsError } = await supabase
    .from('delivery_stops')
    .insert(stopPayloads)
    .select('*');

  if (stopsError) {
    throw new Error(stopsError.message);
  }

  const normalized = normalizeOrderFromRows(
    insertedDelivery as DbDeliveryRow,
    (insertedStops || []) as DbDeliveryStopRow[],
    new Map()
  );
  return {
    ...normalized,
    merchantId: normalized.merchantId || cleanMerchantId,
    buyerId: normalized.buyerId || cleanBuyerId || undefined,
    buyerCpf: normalized.buyerCpf || cleanBuyerCpf || undefined,
    buyerPhone: normalized.buyerPhone || cleanBuyerPhone || undefined,
    buyerEmail: normalized.buyerEmail || cleanBuyerEmail || undefined,
    confirmationCode: normalized.confirmationCode || confirmationCode,
  };
}

export async function updateDeliveryPaymentStatusInSupabase(
  orderId: string,
  paymentStatus: PaymentStatus,
  profilesList?: Profile[],
  fallbackOrder?: Order
): Promise<Order> {
  const nextFinStatus: FinancialCustodyStatus =
    paymentStatus === 'repassado'
      ? 'liberado_split'
      : paymentStatus === 'pago_lojista'
      ? 'retido_em_custodia'
      : 'aguardando_pagamento';

  const [{ data: currentRow }, supportedOptionalCols] = await Promise.all([
    supabase
      .from('deliveries')
      .select('source_channel')
      .eq('id', orderId)
      .maybeSingle(),
    getSupportedDeliveryOptionalColumns(),
  ]);

  const rawSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    fallbackOrder
  );
  const nextSource = replaceOrAppendSourceTag(
    rawSource,
    /\s*\[FIN:[^\]]*\]/g,
    `[FIN:${nextFinStatus}]`
  );

  const updatePayload = buildFilteredDeliveryPayload(
    {
      payment_status: paymentStatus,
      status_financeiro: nextFinStatus,
      source_channel: nextSource,
    },
    supportedOptionalCols
  );

  let { data: updatedDelivery, error } = await supabase
    .from('deliveries')
    .update(updatePayload)
    .eq('id', orderId)
    .select('*')
    .single();

  const missingCol = extractMissingDeliveryColumnName(
    error,
    Object.keys(updatePayload)
  );
  if (missingCol) {
    supportedOptionalCols.delete(missingCol);
    delete updatePayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(updatePayload)
      .eq('id', orderId)
      .select('*')
      .single();
    updatedDelivery = retryRes.data;
    error = retryRes.error;
  }

  if (error || !updatedDelivery) {
    throw new Error(error?.message || 'Erro ao atualizar pagamento no Supabase.');
  }

  const stopsMap = await fetchStopsForDeliveries([
    (updatedDelivery as DbDeliveryRow).id,
  ]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  return mergeOrderMetadataFallback(
    normalizeOrderFromRows(
      updatedDelivery as DbDeliveryRow,
      stopsMap.get((updatedDelivery as DbDeliveryRow).id) || [],
      profileMap
    ),
    fallbackOrder
  );
}

export async function dispatchStorefrontOrderToCouriersInSupabase(params: {
  orderId: string;
  profilesList?: Profile[];
  fallbackOrder?: Order;
}): Promise<Order> {
  const { orderId, profilesList, fallbackOrder } = params;
  const nowIso = new Date().toISOString();

  const [{ data: currentRow }, supportedOptionalCols] = await Promise.all([
    supabase
      .from('deliveries')
      .select('source_channel')
      .eq('id', orderId)
      .maybeSingle(),
    getSupportedDeliveryOptionalColumns(),
  ]);

  const rawSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    fallbackOrder
  );
  const nextSource = replaceOrAppendSourceTag(
    rawSource,
    /\s*\[RDY:[^\]]*\]/g,
    `[RDY:${nowIso}]`
  );

  const dispatchPayload = buildFilteredDeliveryPayload(
    {
      ready_for_pickup_at: nowIso,
      source_channel: nextSource,
    },
    supportedOptionalCols
  );

  let { data: updatedRow, error } = await supabase
    .from('deliveries')
    .update(dispatchPayload)
    .eq('id', orderId)
    .select('*')
    .single();

  for (let attempt = 0; attempt < 3 && error; attempt += 1) {
    const missingCol = extractMissingDeliveryColumnName(
      error,
      Object.keys(dispatchPayload)
    );
    if (!missingCol) break;
    supportedOptionalCols.delete(missingCol);
    delete dispatchPayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(dispatchPayload)
      .eq('id', orderId)
      .select('*')
      .single();
    updatedRow = retryRes.data;
    error = retryRes.error;
  }

  if (error || !updatedRow) {
    throw new Error(
      error?.message ||
        'Erro ao liberar pedido embalado para os entregadores no Supabase.'
    );
  }

  const rowObj = updatedRow as DbDeliveryRow;
  const stopsMap = await fetchStopsForDeliveries([rowObj.id]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  const normalized = mergeOrderMetadataFallback(
    normalizeOrderFromRows(rowObj, stopsMap.get(rowObj.id) || [], profileMap),
    fallbackOrder
  );

  return {
    ...normalized,
    readyForPickupAt: normalized.readyForPickupAt || nowIso,
  };
}

export async function acceptDeliveryInSupabase(
  order: Order,
  courier: Profile,
  settlement: {
    platformFee: number;
    evBonus: number;
    netPayout: number;
    propulsion: PropulsionType;
  }
): Promise<Order> {
  const [{ data: currentRow }, supportedOptionalCols] = await Promise.all([
    supabase
      .from('deliveries')
      .select('source_channel, valor_loja')
      .eq('id', order.id)
      .maybeSingle(),
    getSupportedDeliveryOptionalColumns(),
  ]);

  const rawSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    order
  );
  const storePayout = Number(
    (
      (currentRow as { valor_loja?: number | null } | null)?.valor_loja ??
      order.storePayout ??
      order.storefrontOrder?.productsSubtotal ??
      0
    ).toFixed(2)
  );
  const updatedSourceWithSplit = replaceOrAppendSourceTag(
    rawSource,
    /\s*\[SPL:[^\]]*\]/g,
    `[SPL:${storePayout.toFixed(2)}|${settlement.netPayout.toFixed(2)}|${settlement.platformFee.toFixed(2)}]`
  );
  const updatedSourceWithStage = replaceOrAppendSourceTag(
    updatedSourceWithSplit,
    /\s*\[STG:[^\]]*\]/g,
    '[STG:aceito]'
  );

  const acceptPayload = buildFilteredDeliveryPayload(
    {
      status: 'em_rota' as DbDeliveryStatus,
      driver_id: courier.id,
      driver_name: courier.name,
      platform_fee: settlement.platformFee,
      driver_payout: settlement.netPayout,
      valor_entregador: settlement.netPayout,
      comissao_plataforma: settlement.platformFee,
      source_channel: updatedSourceWithStage,
    },
    supportedOptionalCols
  );

  let { data: updatedRow, error } = await supabase
    .from('deliveries')
    .update(acceptPayload)
    .eq('id', order.id)
    .in('status', ['disponivel', 'aguardando', 'pendente'])
    .is('driver_id', null)
    .select('*')
    .single();

  for (let attempt = 0; attempt < 3 && error; attempt += 1) {
    const missingCol = extractMissingDeliveryColumnName(
      error,
      Object.keys(acceptPayload)
    );
    if (!missingCol) break;
    supportedOptionalCols.delete(missingCol);
    delete acceptPayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(acceptPayload)
      .eq('id', order.id)
      .in('status', ['disponivel', 'aguardando', 'pendente'])
      .is('driver_id', null)
      .select('*')
      .single();
    updatedRow = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    throw new Error(error.message);
  }

  const stopsMap = await fetchStopsForDeliveries([(updatedRow as DbDeliveryRow).id]);
  const profileMap = new Map([[courier.id, courier]]);
  return mergeOrderMetadataFallback(
    normalizeOrderFromRows(
      updatedRow as DbDeliveryRow,
      stopsMap.get((updatedRow as DbDeliveryRow).id) || [],
      profileMap
    ),
    order
  );
}

/**
 * Amplia a categoria de veículo solicitada de um pedido em espera (#RS-XXXX)
 * para o próximo modal disponível sem cancelar nem recriar a corrida,
 * recalculando o valor total, taxa operacional e repasse base no Supabase.
 */
export async function upgradeWaitingOrderVehicleInSupabase(params: {
  order: Order;
  nextVehicle: VehicleType;
  profilesList?: Profile[];
}): Promise<Order> {
  const { order, nextVehicle, profilesList } = params;
  const recalculated = calculatePricing(
    order.type,
    order.distanceKm || 4.5,
    order.packageCount || Math.max(1, order.stops.length),
    order.freightDetails
      ? {
          cargoSize: order.freightDetails.cargoSize,
          includeHelper: order.freightDetails.includeHelper,
        }
      : undefined,
    nextVehicle
  );

  const { data: currentRow, error: fetchError } = await supabase
    .from('deliveries')
    .select('source_channel')
    .eq('id', order.id)
    .single();

  if (fetchError) {
    throw new Error(fetchError.message);
  }

  const rawSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    order
  );

  const nextTag = encodeVehicleTag(nextVehicle) || 'moto';
  let nextSource = /\[VEH:(?:bike|moto|carro|utilitario)\]/i.test(rawSource)
    ? rawSource.replace(
        /\[VEH:(?:bike|moto|carro|utilitario)\]/gi,
        `[VEH:${nextTag}]`
      )
    : `${rawSource} [VEH:${nextTag}]`;

  if (order.storefrontOrder) {
    const updatedStorefrontOrder = {
      ...order.storefrontOrder,
      freightTotal: recalculated.grossTotal,
      grandTotal: Number(
        (
          order.storefrontOrder.productsSubtotal + recalculated.grossTotal
        ).toFixed(2)
      ),
    };
    const encodedVord = encodeStorefrontOrderTag(updatedStorefrontOrder);
    if (/\[VORD:[^\]]*\]/.test(nextSource)) {
      nextSource = nextSource.replace(/\[VORD:[^\]]*\]/g, encodedVord);
    } else {
      nextSource = `${nextSource} ${encodedVord}`;
    }
  }

  const { data: updatedRow, error: updateError } = await supabase
    .from('deliveries')
    .update({
      total_price: recalculated.grossTotal,
      platform_fee: recalculated.standardPlatformFee,
      driver_payout: recalculated.basePayout,
      source_channel: nextSource.trim(),
    })
    .eq('id', order.id)
    .in('status', ['disponivel', 'aguardando', 'pendente'])
    .select('*')
    .single();

  if (updateError) {
    throw new Error(updateError.message);
  }

  const deliveryId = (updatedRow as DbDeliveryRow).id;
  const stopsMap = await fetchStopsForDeliveries([deliveryId]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );

  return mergeOrderMetadataFallback(
    normalizeOrderFromRows(
      updatedRow as DbDeliveryRow,
      stopsMap.get(deliveryId) || [],
      profileMap
    ),
    order
  );
}

export async function fetchProfilesPhonesByIds(
  profileIds: string[]
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)));
  const phoneMap = new Map<string, string>();
  if (uniqueIds.length === 0) return phoneMap;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, phone')
    .in('id', uniqueIds);

  if (error || !data) {
    return phoneMap;
  }

  for (const row of data as Array<{ id: string; phone?: string | null }>) {
    if (row.id && row.phone) {
      phoneMap.set(row.id, row.phone);
    }
  }
  return phoneMap;
}

export async function updateDeliveryQuickNoticeInSupabase(params: {
  orderId: string;
  noticeType: CourierQuickNoticeType;
  stopSequence?: number;
  profilesList?: Profile[];
  fallbackOrder?: Order;
}): Promise<Order> {
  const { orderId, noticeType, stopSequence, profilesList, fallbackOrder } =
    params;
  const nowIso = new Date().toISOString();

  const { data: currentRow } = await supabase
    .from('deliveries')
    .select('source_channel')
    .eq('id', orderId)
    .maybeSingle();

  const rawExistingSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    fallbackOrder
  );

  const existingEvents = rawExistingSource.match(/\[EVT:[^\]]*\]/g) || [];
  const nextEvtTag = stopSequence
    ? `[EVT:${noticeType}|${nowIso}|${stopSequence}]`
    : `[EVT:${noticeType}|${nowIso}]`;
  const trimmedHistory = [...existingEvents, nextEvtTag].slice(-8).join(' ');

  const baseSource = rawExistingSource
    .replace(/\s*\[AVISO:[^\]]*\]/g, '')
    .replace(/\s*\[EVT:[^\]]*\]/g, '')
    .trim();

  const noticeTag = stopSequence
    ? `[AVISO:${noticeType}|${nowIso}|${stopSequence}]`
    : `[AVISO:${noticeType}|${nowIso}]`;

  const nextSourceChannel = `${baseSource} ${noticeTag} ${trimmedHistory}`
    .replace(/\s+/g, ' ')
    .trim();

  let { data: updatedRow, error } = await supabase
    .from('deliveries')
    .update({
      courier_notice: noticeType,
      courier_notice_at: nowIso,
      source_channel: nextSourceChannel,
    })
    .eq('id', orderId)
    .select('*')
    .single();

  if (
    error &&
    (error.code === 'PGRST204' ||
      error.code === '42703' ||
      error.message.includes('courier_notice'))
  ) {
    const retryRes = await supabase
      .from('deliveries')
      .update({
        source_channel: nextSourceChannel,
      })
      .eq('id', orderId)
      .select('*')
      .single();

    updatedRow = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    throw new Error(error.message);
  }

  const rowObj = updatedRow as DbDeliveryRow;
  const stopsMap = await fetchStopsForDeliveries([rowObj.id]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  const normalized = mergeOrderMetadataFallback(
    normalizeOrderFromRows(rowObj, stopsMap.get(rowObj.id) || [], profileMap),
    fallbackOrder
  );

  const fallbackNotice = buildCourierQuickNotice(
    noticeType,
    nowIso,
    stopSequence
  );
  return {
    ...normalized,
    courierQuickNotice: normalized.courierQuickNotice || fallbackNotice,
    courierNoticeHistory:
      normalized.courierNoticeHistory &&
      normalized.courierNoticeHistory.length > 0
        ? normalized.courierNoticeHistory
        : [fallbackNotice],
  };
}

export async function confirmOrderCollectedInSupabase(params: {
  orderId: string;
  profilesList?: Profile[];
  fallbackOrder?: Order;
}): Promise<Order> {
  const { orderId, profilesList, fallbackOrder } = params;
  const nowIso = new Date().toISOString();

  const { data: currentRow } = await supabase
    .from('deliveries')
    .select('source_channel')
    .eq('id', orderId)
    .maybeSingle();

  const rawExistingSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    fallbackOrder
  );

  const existingEvents = rawExistingSource.match(/\[EVT:[^\]]*\]/g) || [];
  const collectedEvtTag = `[EVT:pedido_coletado|${nowIso}]`;
  const trimmedHistory = [...existingEvents, collectedEvtTag]
    .slice(-8)
    .join(' ');

  const baseSource = rawExistingSource
    .replace(/\s*\[COL:[^\]]*\]/g, '')
    .replace(/\s*\[STG:[^\]]*\]/g, '')
    .replace(/\s*\[AVISO:[^\]]*\]/g, '')
    .replace(/\s*\[EVT:[^\]]*\]/g, '')
    .trim();

  const colTag = `[COL:${nowIso}]`;
  const stgTag = '[STG:em_rota]';
  const noticeTag = `[AVISO:pedido_coletado|${nowIso}]`;
  const nextSourceChannel = `${baseSource} ${colTag} ${stgTag} ${noticeTag} ${trimmedHistory}`
    .replace(/\s+/g, ' ')
    .trim();

  let { data: updatedRow, error } = await supabase
    .from('deliveries')
    .update({
      courier_notice: 'pedido_coletado',
      courier_notice_at: nowIso,
      source_channel: nextSourceChannel,
    })
    .eq('id', orderId)
    .select('*')
    .single();

  if (
    error &&
    (error.code === 'PGRST204' ||
      error.code === '42703' ||
      error.message.includes('courier_notice'))
  ) {
    const retryRes = await supabase
      .from('deliveries')
      .update({
        source_channel: nextSourceChannel,
      })
      .eq('id', orderId)
      .select('*')
      .single();

    updatedRow = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    throw new Error(error.message);
  }

  const rowObj = updatedRow as DbDeliveryRow;
  const stopsMap = await fetchStopsForDeliveries([rowObj.id]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  const normalized = mergeOrderMetadataFallback(
    normalizeOrderFromRows(rowObj, stopsMap.get(rowObj.id) || [], profileMap),
    fallbackOrder
  );

  const fallbackNotice = buildCourierQuickNotice('pedido_coletado', nowIso);
  return {
    ...normalized,
    status:
      normalized.status === 'Em Rota'
        ? 'Coletado / Retirado'
        : normalized.status,
    courierStage: 'em_rota',
    collectedAt: normalized.collectedAt || nowIso,
    courierQuickNotice: normalized.courierQuickNotice || fallbackNotice,
    courierNoticeHistory:
      normalized.courierNoticeHistory &&
      normalized.courierNoticeHistory.length > 0
        ? normalized.courierNoticeHistory
        : [fallbackNotice],
  };
}

export async function markArrivedAtDeliveryInSupabase(params: {
  orderId: string;
  stopSequence?: number;
  profilesList?: Profile[];
  fallbackOrder?: Order;
}): Promise<Order> {
  const { orderId, stopSequence, profilesList, fallbackOrder } = params;
  const nowIso = new Date().toISOString();

  const [{ data: currentRow }, supportedOptionalCols] = await Promise.all([
    supabase
      .from('deliveries')
      .select('source_channel')
      .eq('id', orderId)
      .maybeSingle(),
    getSupportedDeliveryOptionalColumns(),
  ]);

  const rawExistingSource = ensureEssentialSourceTags(
    String(
      (currentRow as { source_channel?: string | null } | null)
        ?.source_channel || ''
    ),
    fallbackOrder
  );

  const existingEvents = rawExistingSource.match(/\[EVT:[^\]]*\]/g) || [];
  const arrivedEvtTag = stopSequence
    ? `[EVT:chegou_entrega|${nowIso}|${stopSequence}]`
    : `[EVT:chegou_entrega|${nowIso}]`;
  const trimmedHistory = [...existingEvents, arrivedEvtTag]
    .slice(-8)
    .join(' ');

  const hasColTag = /\[COL:[^\]]+\]/.test(rawExistingSource);
  const sourceWithCollection = hasColTag
    ? rawExistingSource
    : `${rawExistingSource} [COL:${nowIso}]`.trim();

  const baseSource = sourceWithCollection
    .replace(/\s*\[STG:[^\]]*\]/g, '')
    .replace(/\s*\[ARR:[^\]]*\]/g, '')
    .replace(/\s*\[AVISO:[^\]]*\]/g, '')
    .replace(/\s*\[EVT:[^\]]*\]/g, '')
    .trim();

  const stgTag = '[STG:chegou_no_local]';
  const arrTag = `[ARR:${nowIso}]`;
  const noticeTag = stopSequence
    ? `[AVISO:chegou_entrega|${nowIso}|${stopSequence}]`
    : `[AVISO:chegou_entrega|${nowIso}]`;
  const nextSourceChannel = `${baseSource} ${stgTag} ${arrTag} ${noticeTag} ${trimmedHistory}`
    .replace(/\s+/g, ' ')
    .trim();

  const arrivePayload = buildFilteredDeliveryPayload(
    {
      collected_at: fallbackOrder?.collectedAt || nowIso,
      courier_notice: 'chegou_entrega',
      courier_notice_at: nowIso,
      arrived_at_delivery_at: nowIso,
      source_channel: nextSourceChannel,
    },
    supportedOptionalCols
  );

  let { data: updatedRow, error } = await supabase
    .from('deliveries')
    .update(arrivePayload)
    .eq('id', orderId)
    .select('*')
    .single();

  for (let attempt = 0; attempt < 3 && error; attempt += 1) {
    const missingCol = extractMissingDeliveryColumnName(
      error,
      Object.keys(arrivePayload)
    );
    if (!missingCol) break;
    supportedOptionalCols.delete(missingCol);
    delete arrivePayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(arrivePayload)
      .eq('id', orderId)
      .select('*')
      .single();
    updatedRow = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    throw new Error(error.message);
  }

  const rowObj = updatedRow as DbDeliveryRow;
  const stopsMap = await fetchStopsForDeliveries([rowObj.id]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  const normalized = mergeOrderMetadataFallback(
    normalizeOrderFromRows(rowObj, stopsMap.get(rowObj.id) || [], profileMap),
    fallbackOrder
  );

  const fallbackNotice = buildCourierQuickNotice(
    'chegou_entrega',
    nowIso,
    stopSequence
  );
  return {
    ...normalized,
    status:
      normalized.status === 'Em Rota'
        ? 'Coletado / Retirado'
        : normalized.status,
    courierStage: 'chegou_no_local',
    collectedAt: normalized.collectedAt || fallbackOrder?.collectedAt || nowIso,
    arrivedAtDeliveryAt: normalized.arrivedAtDeliveryAt || nowIso,
    courierQuickNotice: normalized.courierQuickNotice || fallbackNotice,
    courierNoticeHistory:
      normalized.courierNoticeHistory &&
      normalized.courierNoticeHistory.length > 0
        ? normalized.courierNoticeHistory
        : [fallbackNotice],
  };
}

export async function confirmDeliveryStopInSupabase(params: {
  order: Order;
  stopId: string;
  receiverName: string;
  proofPhotoDataUrl?: string;
  courier?: Profile;
}): Promise<{ updatedOrder: Order; autoCompleted: boolean }> {
  const { order, stopId, receiverName, proofPhotoDataUrl, courier } = params;
  const deliveredAt = new Date().toISOString();

  const { data: updatedStop, error: stopError } = await supabase
    .from('delivery_stops')
    .update({
      status: 'entregue' as DbStopStatus,
      proof_recipient: receiverName,
      proof_photo_base64: proofPhotoDataUrl || null,
      delivered_at: deliveredAt,
    })
    .eq('id', stopId)
    .select('*')
    .single();

  if (stopError) {
    throw new Error(stopError.message);
  }

  // Re-fetch stops from Supabase so multi-stop orders verify live DB state accurately
  const freshStopsMap = await fetchStopsForDeliveries([order.id]).catch(
    () => new Map<string, DbDeliveryStopRow[]>()
  );
  const freshStopRows = freshStopsMap.get(order.id);
  const updatedStops =
    freshStopRows && freshStopRows.length > 0
      ? freshStopRows
          .slice()
          .sort((a, b) => a.stop_order - b.stop_order)
          .map((row) => normalizeStopFromRow(row, order.destinationNeighborhood))
      : order.stops.map((s) =>
          s.id === stopId
            ? normalizeStopFromRow(
                updatedStop as DbDeliveryStopRow,
                order.destinationNeighborhood
              )
            : s
        );

  const allStopsDelivered =
    updatedStops.length > 0 && updatedStops.every((s) => s.delivered);

  if (!allStopsDelivered) {
    return {
      updatedOrder: {
        ...order,
        stops: updatedStops,
      },
      autoCompleted: false,
    };
  }

  // Todas as paradas concluídas -> atualizar pedido principal para 'entregue', salvar horário e liberar split
  const { data: existingRow } = await supabase
    .from('deliveries')
    .select('*')
    .eq('id', order.id)
    .maybeSingle();

  const rawSource = ensureEssentialSourceTags(
    String((existingRow as DbDeliveryRow | null)?.source_channel || ''),
    order
  );

  const storePayout = Number((order.storePayout ?? 0).toFixed(2));
  const courierSplitPayout = Number(
    (
      order.courierSplitPayout ??
      order.netCourierPayout ??
      order.basePayout
    ).toFixed(2)
  );
  const platformCommission = Number(
    (
      order.platformCommission ??
      order.appliedPlatformFee ??
      order.standardPlatformFee
    ).toFixed(2)
  );

  const splitResult = await triggerAsaasSplitPayout({
    orderId: order.id,
    orderCode: order.code,
    storePayout,
    courierSplitPayout,
    platformCommission,
    courierPixKey: courier?.pixKey || order.assignedCourierPixKey || null,
    merchantId: order.merchantId,
  });

  const sourceWithFin = replaceOrAppendSourceTag(
    rawSource,
    /\s*\[FIN:[^\]]*\]/g,
    '[FIN:liberado_split]'
  );
  const sourceWithCmp = replaceOrAppendSourceTag(
    sourceWithFin,
    /\s*\[CMP:[^\]]*\]/g,
    `[CMP:${deliveredAt}]`
  );
  const finalSource = replaceOrAppendSourceTag(
    sourceWithCmp,
    /\s*\[ASAAS:[^\]]*\]/g,
    `[ASAAS:${encodeURIComponent(splitResult.statusLabel)}|${splitResult.releasedAt}]`
  );

  const supportedOptionalCols = await getSupportedDeliveryOptionalColumns();
  const stopCompletePayload = buildFilteredDeliveryPayload(
    {
      status: 'entregue' as DbDeliveryStatus,
      payment_status: 'repassado' as PaymentStatus,
      status_financeiro: 'liberado_split',
      completed_at: deliveredAt,
      asaas_split_response: splitResult.statusLabel,
      source_channel: finalSource,
    },
    supportedOptionalCols
  );

  let { data: updatedDelivery, error: deliveryError } = await supabase
    .from('deliveries')
    .update(stopCompletePayload)
    .eq('id', order.id)
    .select('*')
    .single();

  for (let attempt = 0; attempt < 4 && deliveryError; attempt += 1) {
    const missingCol = extractMissingDeliveryColumnName(
      deliveryError,
      Object.keys(stopCompletePayload)
    );
    if (!missingCol) break;
    supportedOptionalCols.delete(missingCol);
    delete stopCompletePayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(stopCompletePayload)
      .eq('id', order.id)
      .select('*')
      .single();
    updatedDelivery = retryRes.data;
    deliveryError = retryRes.error;
  }

  if (deliveryError) {
    throw new Error(deliveryError.message);
  }

  const profileMap = new Map<string, Profile>();
  if (courier) {
    profileMap.set(courier.id, courier);
  }

  if (updatedDelivery) {
    const normalized = mergeOrderMetadataFallback(
      normalizeOrderFromRows(
        updatedDelivery as DbDeliveryRow,
        freshStopRows || [],
        profileMap
      ),
      order
    );
    return {
      updatedOrder: {
        ...normalized,
        stops: updatedStops,
        status: 'Entregue',
        financialStatus: 'liberado_split',
        paymentStatus: 'repassado',
        completedAt: normalized.completedAt || deliveredAt,
      },
      autoCompleted: true,
    };
  }

  return {
    updatedOrder: {
      ...order,
      stops: updatedStops,
      status: 'Entregue',
      financialStatus: 'liberado_split',
      paymentStatus: 'repassado',
      completedAt: deliveredAt,
      splitReleasedAt: splitResult.releasedAt,
      asaasSplitStatus: splitResult.statusLabel,
    },
    autoCompleted: true,
  };
}

export async function simulatePixCustodyPaymentInSupabase(
  orderId: string,
  actorRole: UserRole,
  profilesList?: Profile[]
): Promise<Order> {
  if (actorRole !== 'admin') {
    throw new Error(
      'Ação restrita: apenas administradores podem simular o pagamento PIX em custódia.'
    );
  }

  const { data: existingRow, error: fetchError } = await supabase
    .from('deliveries')
    .select('*')
    .eq('id', orderId)
    .single();

  if (fetchError || !existingRow) {
    throw new Error(fetchError?.message || 'Pedido não encontrado no Supabase.');
  }

  const currentSource = String(
    (existingRow as DbDeliveryRow).source_channel || 'Lojista Porto Alegre'
  );
  const nextSource = replaceOrAppendSourceTag(
    currentSource,
    /\s*\[FIN:[^\]]*\]/g,
    '[FIN:retido_em_custodia]'
  );

  let { data: updatedRow, error: updateError } = await supabase
    .from('deliveries')
    .update({
      payment_status: 'pago_lojista' as PaymentStatus,
      status_financeiro: 'retido_em_custodia',
      source_channel: nextSource,
    })
    .eq('id', orderId)
    .select('*')
    .single();

  if (
    updateError &&
    (updateError.code === 'PGRST204' ||
      updateError.code === '42703' ||
      updateError.message.includes('status_financeiro'))
  ) {
    const retryRes = await supabase
      .from('deliveries')
      .update({
        payment_status: 'pago_lojista' as PaymentStatus,
        source_channel: nextSource,
      })
      .eq('id', orderId)
      .select('*')
      .single();
    updatedRow = retryRes.data;
    updateError = retryRes.error;
  }

  if (updateError || !updatedRow) {
    throw new Error(
      updateError?.message || 'Erro ao colocar pedido em custódia no Supabase.'
    );
  }

  const stopsMap = await fetchStopsForDeliveries([(updatedRow as DbDeliveryRow).id]);
  const profileMap = new Map(
    (profilesList || []).map((p) => [p.id, p] as const)
  );
  return normalizeOrderFromRows(
    updatedRow as DbDeliveryRow,
    stopsMap.get((updatedRow as DbDeliveryRow).id) || [],
    profileMap
  );
}

export async function completeDeliveryInSupabase(
  orderId: string,
  courier?: Profile,
  profilesList?: Profile[],
  confirmationCodeInput?: string
): Promise<Order> {
  const { data: existingRow, error: fetchError } = await supabase
    .from('deliveries')
    .select('*')
    .eq('id', orderId)
    .single();

  if (fetchError || !existingRow) {
    throw new Error(fetchError?.message || 'Corrida não encontrada no Supabase.');
  }

  const dbRow = existingRow as DbDeliveryRow;
  const storedCode = resolvePersistedOrDerivedConfirmationCode(dbRow);

  const cleanInputCode = (confirmationCodeInput || '')
    .replace(/\D/g, '')
    .slice(0, 4);

  if (!/^\d{4}$/.test(cleanInputCode)) {
    throw new Error(
      'Informe o código de confirmação de 4 dígitos fornecido pelo cliente.'
    );
  }

  if (storedCode && cleanInputCode !== storedCode) {
    throw new Error(
      'Código de confirmação de 4 dígitos incorreto. Confirme o código com o cliente para liberar o pagamento.'
    );
  }

  const profileMap = new Map<string, Profile>();
  for (const p of profilesList || []) {
    profileMap.set(p.id, p);
  }
  if (courier) {
    profileMap.set(courier.id, courier);
  }

  const currentNormalized = normalizeOrderFromRows(dbRow, [], profileMap);
  const rawSource = ensureEssentialSourceTags(
    String(dbRow.source_channel || 'Lojista Porto Alegre'),
    currentNormalized
  );
  const storePayout = Number((currentNormalized.storePayout ?? 0).toFixed(2));
  const courierSplitPayout = Number(
    (
      currentNormalized.courierSplitPayout ??
      currentNormalized.netCourierPayout ??
      currentNormalized.basePayout
    ).toFixed(2)
  );
  const platformCommission = Number(
    (
      currentNormalized.platformCommission ??
      currentNormalized.appliedPlatformFee ??
      currentNormalized.standardPlatformFee
    ).toFixed(2)
  );

  const splitResult = await triggerAsaasSplitPayout({
    orderId,
    orderCode: currentNormalized.code,
    storePayout,
    courierSplitPayout,
    platformCommission,
    courierPixKey:
      courier?.pixKey || currentNormalized.assignedCourierPixKey || null,
    merchantId: currentNormalized.merchantId,
  });

  const completedAt = splitResult.releasedAt;

  // Marca paradas pendentes como entregues ao finalizar com código válido
  await supabase
    .from('delivery_stops')
    .update({
      status: 'entregue' as DbStopStatus,
      delivered_at: completedAt,
    })
    .eq('delivery_id', orderId)
    .neq('status', 'entregue');

  const sourceWithCode = replaceOrAppendSourceTag(
    rawSource,
    /\s*\[CODE:[^\]]*\]/g,
    `[CODE:${storedCode}]`
  );
  const sourceWithStage = replaceOrAppendSourceTag(
    sourceWithCode,
    /\s*\[STG:[^\]]*\]/g,
    '[STG:entregue]'
  );
  const sourceWithFin = replaceOrAppendSourceTag(
    sourceWithStage,
    /\s*\[FIN:[^\]]*\]/g,
    '[FIN:liberado_split]'
  );
  const sourceWithCmp = replaceOrAppendSourceTag(
    sourceWithFin,
    /\s*\[CMP:[^\]]*\]/g,
    `[CMP:${completedAt}]`
  );
  const finalSource = replaceOrAppendSourceTag(
    sourceWithCmp,
    /\s*\[ASAAS:[^\]]*\]/g,
    `[ASAAS:${encodeURIComponent(splitResult.statusLabel)}|${splitResult.releasedAt}]`
  );

  const supportedOptionalCols = await getSupportedDeliveryOptionalColumns();
  const completePayload = buildFilteredDeliveryPayload(
    {
      status: 'entregue' as DbDeliveryStatus,
      payment_status: 'repassado' as PaymentStatus,
      status_financeiro: 'liberado_split',
      completed_at: completedAt,
      asaas_split_response: splitResult.statusLabel,
      source_channel: finalSource,
    },
    supportedOptionalCols
  );

  let { data: updatedDelivery, error } = await supabase
    .from('deliveries')
    .update(completePayload)
    .eq('id', orderId)
    .select('*')
    .single();

  for (let attempt = 0; attempt < 4 && error; attempt += 1) {
    const missingCol = extractMissingDeliveryColumnName(
      error,
      Object.keys(completePayload)
    );
    if (!missingCol) break;
    supportedOptionalCols.delete(missingCol);
    delete completePayload[missingCol];
    const retryRes = await supabase
      .from('deliveries')
      .update(completePayload)
      .eq('id', orderId)
      .select('*')
      .single();
    updatedDelivery = retryRes.data;
    error = retryRes.error;
  }

  if (error || !updatedDelivery) {
    throw new Error(error?.message || 'Erro ao finalizar entrega no Supabase.');
  }

  const stopsMap = await fetchStopsForDeliveries([
    (updatedDelivery as DbDeliveryRow).id,
  ]);
  const normalized = mergeOrderMetadataFallback(
    normalizeOrderFromRows(
      updatedDelivery as DbDeliveryRow,
      stopsMap.get((updatedDelivery as DbDeliveryRow).id) || [],
      profileMap
    ),
    currentNormalized
  );
  return {
    ...normalized,
    status: 'Entregue',
    courierStage: 'entregue',
    financialStatus: 'liberado_split',
    paymentStatus: 'repassado',
    completedAt: normalized.completedAt || completedAt,
  };
}

/**
 * Populates initial approved test profiles (Admin + 1 Moto Elétrica + 1 Utilitário)
 * and 2 orders in Porto Alegre when the Supabase database is empty.
 */
export async function seedInitialSupabaseData(): Promise<{
  profiles: Profile[];
  orders: Order[];
}> {
  const adminProfile = await insertProfileInSupabase({
    role: 'admin',
    name: 'Administrador RotaJusta',
    document: '',
    phone: 'admin',
    pixKey: 'pix@rotajusta.com.br',
    neighborhood: 'Centro Histórico',
    accessPin: '1234',
    approvalStatus: 'Aprovado',
  });

  const motoEvProfile = await insertProfileInSupabase({
    role: 'entregador',
    name: 'Lucas Ferreira',
    document: '',
    phone: '(51) 99455-8821',
    pixKey: '(51) 99455-8821',
    neighborhood: 'Bom Fim',
    vehicleType: 'Moto',
    propulsion: 'Elétrico',
    hasEar: true,
    accessPin: '1234',
    approvalStatus: 'Aprovado',
  });

  const utilityProfile = await insertProfileInSupabase({
    role: 'entregador',
    name: 'Diego Martins',
    document: '',
    phone: '(51) 99512-6630',
    pixKey: '(51) 99512-6630',
    neighborhood: 'Azenha',
    vehicleType: 'Utilitário / Picape / Van',
    propulsion: 'Combustão',
    hasEar: true,
    accessPin: '1234',
    approvalStatus: 'Aprovado',
  });

  const now = new Date().toISOString();

  const demo1Pricing = calculatePricing('rapida', 4.5, 1);
  const pickup1Coords = resolvePortoAlegreCoordinates(
    'Rua dos Andradas, 1234',
    'Centro Histórico',
    0
  );
  const stop1Coords = resolvePortoAlegreCoordinates(
    'Av. Getúlio Vargas, 890',
    'Menino Deus',
    1
  );

  const order1 = await createDeliveryInSupabase({
    id: '',
    code: '#RS-1041',
    type: 'rapida',
    merchantId: '',
    merchantName: 'Café & Livraria do Centro',
    pickupAddress: 'Rua dos Andradas, 1234',
    pickupNeighborhood: 'Centro Histórico',
    pickupLat: pickup1Coords.lat,
    pickupLng: pickup1Coords.lng,
    destinationNeighborhood: 'Menino Deus',
    distanceKm: 4.5,
    packageCount: 1,
    stops: [
      {
        id: '',
        sequence: 1,
        address: 'Av. Getúlio Vargas, 890',
        neighborhood: 'Menino Deus',
        expectedRecipient: 'Marcos Teixeira',
        recipientNote: 'Apto 402 · Livros + Café Especial (frágil)',
        lat: stop1Coords.lat,
        lng: stop1Coords.lng,
        delivered: false,
      },
    ],
    grossTotal: demo1Pricing.grossTotal,
    standardPlatformFee: demo1Pricing.standardPlatformFee,
    basePayout: demo1Pricing.basePayout,
    status: 'Aguardando',
    createdAt: now,
  });

  const demo2Pricing = calculatePricing('frete', 6, 1, {
    cargoSize: 'grande',
    includeHelper: true,
  });
  const pickup2Coords = resolvePortoAlegreCoordinates(
    'Rua Padre Chagas, 210',
    'Moinhos de Vento',
    0
  );
  const stop2Coords = resolvePortoAlegreCoordinates(
    'Rua João Alfredo, 418',
    'Cidade Baixa',
    1
  );

  const order2 = await createDeliveryInSupabase({
    id: '',
    code: '#RS-1042',
    type: 'frete',
    merchantId: '',
    merchantName: 'Empório Moinhos',
    pickupAddress: 'Rua Padre Chagas, 210',
    pickupNeighborhood: 'Moinhos de Vento',
    pickupLat: pickup2Coords.lat,
    pickupLng: pickup2Coords.lng,
    destinationNeighborhood: 'Cidade Baixa',
    distanceKm: 6,
    packageCount: 1,
    freightDetails: {
      cargoDescription: 'Geladeira duplex, sofá 2 lugares e 4 caixas',
      cargoSize: 'grande',
      includeHelper: true,
      accessNote: 'Elevador de serviço',
    },
    stops: [
      {
        id: '',
        sequence: 1,
        address: 'Rua João Alfredo, 418',
        neighborhood: 'Cidade Baixa',
        expectedRecipient: 'Carla Menezes',
        recipientNote:
          'Geladeira duplex, sofá 2 lugares e 4 caixas · Elevador de serviço',
        lat: stop2Coords.lat,
        lng: stop2Coords.lng,
        delivered: false,
      },
    ],
    grossTotal: demo2Pricing.grossTotal,
    standardPlatformFee: demo2Pricing.standardPlatformFee,
    basePayout: demo2Pricing.basePayout,
    status: 'Aguardando',
    createdAt: now,
  });

  return {
    profiles: [adminProfile, motoEvProfile, utilityProfile],
    orders: [order2, order1],
  };
}

export async function fetchProductsForProfileInSupabase(
  profileId: string
): Promise<StoreProduct[]> {
  const cleanId = profileId.trim();
  if (!cleanId) return [];

  const { data, error } = await runProductQuery<DbProductRow[]>((cols) =>
    supabase.from('products').select(cols).eq('profile_id', cleanId)
  );

  if (error) {
    throw new Error(error.message);
  }

  return (data || []).map(normalizeProductFromDbRow);
}

async function assertApprovedPjStorefrontOwner(
  profileId: string
): Promise<void> {
  const cleanId = profileId.trim();
  if (!cleanId) {
    throw new Error('Identificador da loja inválido.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, person_type, document_number, status')
    .eq('id', cleanId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error('Perfil comercial não encontrado no Supabase.');
  }

  const row = data as {
    id: string;
    role: UserRole;
    person_type?: string | null;
    document_number?: string | null;
    status: string;
  };

  if (row.role !== 'lojista') {
    throw new Error(
      'Apenas contas Pessoa Jurídica (PJ) aprovadas podem gerenciar vitrine, produtos ou link público de loja.'
    );
  }

  const docDigits = onlyDigits(row.document_number || '');
  const isPj =
    row.person_type !== 'PF' &&
    docDigits.length !== 11 &&
    (row.person_type === 'PJ'
      ? docDigits.length === 0 || isValidCnpj(docDigits)
      : docDigits.length === 14 && isValidCnpj(docDigits));

  if (!isPj) {
    throw new Error(
      'Contas Pessoa Física (PF / CPF) não têm acesso à vitrine ou cadastro de produtos. Apenas contas PJ / CNPJ aprovadas.'
    );
  }

  if (mapDbStatusToApproval(row.status) !== 'Aprovado') {
    throw new Error(
      'Sua vitrine/loja será liberada assim que o cadastro PJ/CNPJ for aprovado pela administração.'
    );
  }
}

export async function upsertStoreProductInSupabase(params: {
  profileId: string;
  product: StoreProduct;
}): Promise<StoreProduct> {
  const cleanProfileId = params.profileId.trim();
  if (!cleanProfileId) {
    throw new Error('Identificador da loja inválido para salvar o produto.');
  }

  await assertApprovedPjStorefrontOwner(cleanProfileId);

  const resolvedImages = normalizeProductImages(
    params.product.images,
    params.product.imageUrl
  );

  const basePayload: Record<string, unknown> = {
    id: params.product.id,
    profile_id: cleanProfileId,
    name: params.product.name.trim(),
    description: params.product.description.trim() || null,
    price: Number(Math.max(0, params.product.price).toFixed(2)),
    image_url: resolvedImages[0] || null,
    recommended_vehicle: params.product.recommendedVehicle,
    is_active: Boolean(params.product.active),
  };

  const { data, error } = await runProductQuery<DbProductRow>(
    (cols, includeCategory, includeImages) => {
      const payload: Record<string, unknown> = { ...basePayload };
      if (includeCategory) {
        payload.category = params.product.category?.trim() || null;
      }
      if (includeImages) {
        payload.images = resolvedImages;
      }
      return supabase
        .from('products')
        .upsert(payload, { onConflict: 'id' })
        .select(cols)
        .single();
    }
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProductFromDbRow(data as unknown as DbProductRow);
}

export async function toggleStoreProductActiveInSupabase(params: {
  productId: string;
  profileId: string;
  isActive: boolean;
}): Promise<StoreProduct> {
  await assertApprovedPjStorefrontOwner(params.profileId);

  const { data, error } = await runProductQuery<DbProductRow>((cols) =>
    supabase
      .from('products')
      .update({ is_active: Boolean(params.isActive) })
      .eq('id', params.productId)
      .eq('profile_id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeProductFromDbRow(data as unknown as DbProductRow);
}

export async function deleteStoreProductInSupabase(params: {
  productId: string;
  profileId: string;
}): Promise<void> {
  await assertApprovedPjStorefrontOwner(params.profileId);

  const { error } = await supabase
    .from('products')
    .delete()
    .eq('id', params.productId)
    .eq('profile_id', params.profileId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function saveMerchantStorefrontInSupabase(params: {
  profileId: string;
  storefront: MerchantStorefrontConfig;
  storePixKey?: string;
}): Promise<Profile> {
  await assertApprovedPjStorefrontOwner(params.profileId);

  const { data: existingRow, error: fetchError } = await supabase
    .from('profiles')
    .select('company_legal_name')
    .eq('id', params.profileId)
    .single();

  if (fetchError) {
    throw new Error(fetchError.message);
  }

  const existingRaw = (
    existingRow as { company_legal_name?: string | null } | null
  )?.company_legal_name;
  const { cleanedRaw: existingWithoutPay, payMeta } =
    extractPaymentMetaTag(existingRaw);
  const { cleanLegalName } =
    decodeStorefrontMetaFromCompanyName(existingWithoutPay);

  // Store metadata (name, description, address, coordinates) in profile metadata,
  // while products are persisted in public.products table.
  const storefrontMetaOnly: MerchantStorefrontConfig = {
    ...params.storefront,
    products: [],
  };

  const encodedStorefrontOnly = encodeStorefrontMetaInCompanyName(
    cleanLegalName,
    storefrontMetaOnly
  );
  const encodedCompanyLegal = mergePaymentMetaTag(encodedStorefrontOnly, payMeta);

  const updateFields: Record<string, unknown> = {
    company_legal_name: encodedCompanyLegal,
  };
  if (params.storePixKey !== undefined) {
    updateFields.pix_key = params.storePixKey.trim() || null;
  }

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update(updateFields)
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  if (params.storefront.products && params.storefront.products.length > 0) {
    for (const prod of params.storefront.products) {
      await upsertStoreProductInSupabase({
        profileId: params.profileId,
        product: prod,
      });
    }
  }

  const currentProducts = await fetchProductsForProfileInSupabase(
    params.profileId
  ).catch(() => params.storefront.products || []);

  const normalizedProfile = normalizeProfileFromRow(
    data as unknown as DbProfileRow
  );

  return {
    ...normalizedProfile,
    storefront: {
      ...(normalizedProfile.storefront || params.storefront),
      products: currentProducts,
    },
  };
}

export async function saveMerchantFleetVehiclesInSupabase(params: {
  profileId: string;
  fleetVehicles: PjFleetVehicle[];
}): Promise<Profile> {
  await assertApprovedPjStorefrontOwner(params.profileId);

  const { data: existingRow, error: fetchError } = await supabase
    .from('profiles')
    .select('company_legal_name')
    .eq('id', params.profileId)
    .single();

  if (fetchError) {
    throw new Error(fetchError.message);
  }

  const existingRaw = (
    existingRow as { company_legal_name?: string | null } | null
  )?.company_legal_name;
  const { cleanedRaw: existingWithoutPay, payMeta } =
    extractPaymentMetaTag(existingRaw);
  const { cleanLegalName, storefront } =
    decodeStorefrontMetaFromCompanyName(existingWithoutPay);

  const nextMetaOnly: MerchantStorefrontConfig = {
    ...(storefront || { products: [] }),
    products: [],
    fleetVehicles: params.fleetVehicles.map((v) => ({
      ...v,
      profileId: params.profileId,
    })),
  };

  const encodedCompanyLegal = mergePaymentMetaTag(
    encodeStorefrontMetaInCompanyName(cleanLegalName, nextMetaOnly),
    payMeta
  );

  const { data, error } = await runProfileQuery((cols) =>
    supabase
      .from('profiles')
      .update({ company_legal_name: encodedCompanyLegal })
      .eq('id', params.profileId)
      .select(cols)
      .single()
  );

  if (error) {
    throw new Error(error.message);
  }

  const currentProducts = await fetchProductsForProfileInSupabase(
    params.profileId
  ).catch(() => storefront?.products || []);

  const normalizedProfile = normalizeProfileFromRow(
    data as unknown as DbProfileRow
  );

  return {
    ...normalizedProfile,
    storefront: {
      ...(normalizedProfile.storefront || { products: [] }),
      products: currentProducts,
      fleetVehicles: params.fleetVehicles,
    },
  };
}

export interface PublicStorefrontData {
  merchant: Profile;
  storefront: MerchantStorefrontConfig;
  platformPixKey: string | null;
}

export async function fetchPublicMerchantStorefrontInSupabase(
  merchantId: string
): Promise<PublicStorefrontData | null> {
  const cleanId = merchantId.trim();
  if (!cleanId) return null;

  const baseCols =
    'id, name, phone, person_type, document_number, company_legal_name, role, pix_key, rating_avg, rating_count, status, created_at';

  let includeSeg = supportsBusinessSegmentColumn !== false;
  let includeAvatar = supportsAvatarUrlColumn !== false;
  let rowRes: {
    data: unknown;
    error: { code?: string; message: string } | null;
  } = { data: null, error: null };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const extra: string[] = [];
    if (includeSeg) extra.push('business_segment');
    if (includeAvatar) extra.push('avatar_url');
    const cols = extra.length > 0 ? `${baseCols}, ${extra.join(', ')}` : baseCols;

    rowRes = await supabase
      .from('profiles')
      .select(cols)
      .eq('id', cleanId)
      .maybeSingle();

    if (!rowRes.error) {
      if (includeSeg) supportsBusinessSegmentColumn = true;
      if (includeAvatar) supportsAvatarUrlColumn = true;
      break;
    }

    let retried = false;
    if (includeSeg && isMissingBusinessSegmentError(rowRes.error)) {
      supportsBusinessSegmentColumn = false;
      includeSeg = false;
      retried = true;
    }
    if (includeAvatar && isMissingAvatarUrlError(rowRes.error)) {
      supportsAvatarUrlColumn = false;
      includeAvatar = false;
      retried = true;
    }
    if (!retried) break;
  }

  if (rowRes.error) {
    throw new Error(rowRes.error.message);
  }
  const row = rowRes.data;
  if (!row) return null;

  const merchant = normalizeProfileFromRow(row as unknown as DbProfileRow);
  if (!canAccessMerchantStorefront(merchant)) {
    return null;
  }

  const [platformPixKey, dbProducts] = await Promise.all([
    fetchPlatformPixKey().catch(() => null),
    fetchProductsForProfileInSupabase(cleanId).catch(() => null),
  ]);

  const legacyProducts = merchant.storefront?.products || [];
  const rawProducts =
    dbProducts && dbProducts.length > 0 ? dbProducts : legacyProducts;
  const resolvedProducts = rawProducts.map((p) => ({
    ...p,
    category: p.category || merchant.businessSegment || undefined,
  }));

  const baseStorefront: MerchantStorefrontConfig = {
    ...(merchant.storefront || {}),
    products: resolvedProducts,
  };

  if (!baseStorefront.storeAddress) {
    const { data: recentDeliveries } = await supabase
      .from('deliveries')
      .select('pickup_address, source_channel')
      .ilike('source_channel', `%[UID:${cleanId}]%`)
      .order('created_at', { ascending: false })
      .limit(1);

    const latestPickup = (
      recentDeliveries?.[0] as { pickup_address?: string | null } | undefined
    )?.pickup_address;
    if (latestPickup) {
      const parsed = extractNeighborhoodFromAddress(latestPickup);
      const coords = resolvePortoAlegreCoordinates(
        parsed.address,
        parsed.neighborhood,
        0
      );
      baseStorefront.storeAddress = parsed.address;
      baseStorefront.storeNeighborhood = parsed.neighborhood;
      baseStorefront.storeLat = coords.lat;
      baseStorefront.storeLng = coords.lng;
    }
  }

  return {
    merchant,
    storefront: baseStorefront,
    platformPixKey,
  };
}

export interface PublicActiveStorefrontListing {
  merchantId: string;
  storeName: string;
  storeLogoUrl?: string;
  businessSegment?: string;
  storeDescription?: string;
  storeAddress: string;
  neighborhood: string;
  storeLat: number;
  storeLng: number;
  storePixKey?: string;
  ratingAvg?: number;
  ratingCount?: number;
  activeProducts: StoreProduct[];
}

export interface PublicLandingCatalogData {
  listings: PublicActiveStorefrontListing[];
  platformPixKey: string | null;
}

/**
 * Consulta pública do Comércio Local no RotaJusta:
 * carrega os produtos ativos da tabela `public.products` (`is_active = true`)
 * e associa ao nome, logo, segmento e localização da loja parceira aprovada (sem expor CPF/CNPJ, telefone ou PIN).
 */
export async function fetchPublicLandingCatalogInSupabase(): Promise<PublicLandingCatalogData> {
  const baseStoreProfileCols =
    'id, name, person_type, document_number, company_legal_name, role, pix_key, rating_avg, rating_count, status, created_at';

  const fetchStoreProfiles = async () => {
    let includeSeg = supportsBusinessSegmentColumn !== false;
    let includeAvatar = supportsAvatarUrlColumn !== false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const extra: string[] = [];
      if (includeSeg) extra.push('business_segment');
      if (includeAvatar) extra.push('avatar_url');
      const cols =
        extra.length > 0
          ? `${baseStoreProfileCols}, ${extra.join(', ')}`
          : baseStoreProfileCols;

      const res = await supabase
        .from('profiles')
        .select(cols)
        .eq('status', 'aprovado')
        .eq('role', 'lojista')
        .order('created_at', { ascending: false });

      if (!res.error) {
        if (includeSeg) supportsBusinessSegmentColumn = true;
        if (includeAvatar) supportsAvatarUrlColumn = true;
        return res;
      }

      let retried = false;
      if (includeSeg && isMissingBusinessSegmentError(res.error)) {
        supportsBusinessSegmentColumn = false;
        includeSeg = false;
        retried = true;
      }
      if (includeAvatar && isMissingAvatarUrlError(res.error)) {
        supportsAvatarUrlColumn = false;
        includeAvatar = false;
        retried = true;
      }
      if (!retried) return res;
    }

    return supabase
      .from('profiles')
      .select(baseStoreProfileCols)
      .eq('status', 'aprovado')
      .eq('role', 'lojista')
      .order('created_at', { ascending: false });
  };

  const [productsRes, profilesRes, platformPixKey] = await Promise.all([
    runProductQuery<DbProductRow[]>((cols) =>
      supabase.from('products').select(cols).eq('is_active', true)
    ),
    fetchStoreProfiles(),
    fetchPlatformPixKey().catch(() => null),
  ]);

  if (productsRes.error) {
    throw new Error(productsRes.error.message);
  }
  if (profilesRes.error) {
    throw new Error(profilesRes.error.message);
  }

  const activeProductsByProfile = new Map<string, StoreProduct[]>();
  for (const row of productsRes.data || []) {
    const normalized = normalizeProductFromDbRow(row);
    const list = activeProductsByProfile.get(row.profile_id) || [];
    list.push(normalized);
    activeProductsByProfile.set(row.profile_id, list);
  }

  const listings: PublicActiveStorefrontListing[] = [];

  for (const row of (profilesRes.data || []) as unknown as DbProfileRow[]) {
    const profile = normalizeProfileFromRow(row);
    if (!canAccessMerchantStorefront(profile) || !isPessoaJuridicaProfile(profile)) {
      continue;
    }
    const sf = profile.storefront;
    const dbProducts = activeProductsByProfile.get(profile.id) || [];
    const legacyActive = (sf?.products || []).filter((p) => p.active);
    const rawActiveProducts = dbProducts.length > 0 ? dbProducts : legacyActive;

    if (rawActiveProducts.length === 0) continue;

    const activeProducts = rawActiveProducts.map((p) => ({
      ...p,
      category: p.category || profile.businessSegment || undefined,
    }));

    const resolvedAddress = sf?.storeAddress || 'Rua dos Andradas, 1234';
    const resolvedNeighborhood = sf?.storeNeighborhood || 'Centro Histórico';
    const resolvedCoords =
      sf?.storeLat !== undefined && sf?.storeLng !== undefined
        ? { lat: sf.storeLat, lng: sf.storeLng }
        : resolvePortoAlegreCoordinates(
            resolvedAddress,
            resolvedNeighborhood,
            0
          );

    listings.push({
      merchantId: profile.id,
      storeName:
        sf?.storeName || profile.businessName || profile.name || 'Loja Local',
      storeLogoUrl: profile.avatarUrl || undefined,
      businessSegment: profile.businessSegment || undefined,
      storeDescription: sf?.storeDescription,
      storeAddress: resolvedAddress,
      neighborhood: resolvedNeighborhood,
      storeLat: resolvedCoords.lat,
      storeLng: resolvedCoords.lng,
      storePixKey: profile.pixKey || undefined,
      ratingAvg: profile.ratingAvg,
      ratingCount: profile.ratingCount,
      activeProducts,
    });
  }

  return {
    listings,
    platformPixKey,
  };
}

export async function fetchPublicActiveStorefrontsInSupabase(): Promise<
  PublicActiveStorefrontListing[]
> {
  const { listings } = await fetchPublicLandingCatalogInSupabase();
  return listings;
}

export type VipProfileChoice =
  | 'lojista'
  | 'entregador'
  | 'cliente'
  | 'frete_empresa';

export const VIP_PROFILE_LABELS: Record<VipProfileChoice, string> = {
  lojista: 'Lojista / Empresa',
  entregador: 'Motorista / Entregador',
  cliente: 'Cliente / Mudança',
  frete_empresa: 'Empresa de Mudança / Frete',
};

export interface VipLeadSubmissionResult {
  id: string;
  name: string;
  whatsapp: string;
  document: string;
  documentDigits: string;
  profileCategory: VipProfileChoice;
  profileLabel: string;
  token: string;
  vipStatus: VipLeadStatus;
  alreadyRegistered: boolean;
}

export interface VipInviteDetails {
  id: string;
  name: string;
  whatsapp: string;
  document: string;
  documentDigits: string;
  personType: PersonType;
  profileCategory: VipProfileChoice;
  profileLabel: string;
  vipStatus: VipLeadStatus;
  token: string;
}

export interface CompleteVipInviteInput {
  token: string;
  accessPin: string;
  email?: string;
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  lat?: number;
  lng?: number;
  storeName?: string;
  companyLegalName?: string;
  businessSegment?: string;
  vehicleType?: VehicleType;
  propulsion?: PropulsionType;
  vehicleModel?: string;
  vehicleColor?: string;
  plate?: string;
  pixKey?: string;
  courierDocuments?: CourierDocumentsBundle;
  acceptsMarketing?: boolean;
}

function generateVipActivationToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const length = 16;
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(length);
    window.crypto.getRandomValues(bytes);
    let token = 'RJ';
    for (let i = 0; i < length; i += 1) {
      token += alphabet[bytes[i] % alphabet.length];
    }
    return token;
  }
  const fallback = `${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 10)}`
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return `RJ${fallback.slice(0, 16)}`;
}

function sanitizeInviteToken(rawToken: string): string {
  const clean = (rawToken || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(clean)) {
    return '';
  }
  return clean;
}

interface ParsedVipMeta {
  cat?: string;
  pl?: string;
  wa?: string;
  doc?: string;
  tk?: string;
  vs?: VipLeadStatus;
  relAt?: string;
  ts?: string;
}

function parseVipLeadMeta(rawCompanyLegal?: string | null): ParsedVipMeta | null {
  if (!rawCompanyLegal || !rawCompanyLegal.startsWith('__RJ_VIP_LEAD__:')) {
    return null;
  }
  try {
    return JSON.parse(
      rawCompanyLegal.slice('__RJ_VIP_LEAD__:'.length)
    ) as ParsedVipMeta;
  } catch {
    return null;
  }
}

function encodeVipLeadMeta(meta: ParsedVipMeta): string {
  return `__RJ_VIP_LEAD__:${JSON.stringify(meta)}`;
}

/**
 * Salva o pré-cadastro VIP da capa de pré-lançamento no Supabase (`profiles` com prefixo `vip:`)
 * com CPF/CNPJ validado, status inicial `pendente` e token único de ativação.
 */
export async function registerVipLeadInSupabase(input: {
  profileCategory: VipProfileChoice;
  name: string;
  whatsapp: string;
  document: string;
}): Promise<VipLeadSubmissionResult> {
  const cleanName = input.name.trim();
  if (cleanName.length < 2) {
    throw new Error('Informe seu nome completo para entrar na lista prioritária.');
  }
  if (!isValidBrPhone(input.whatsapp)) {
    throw new Error(
      'Informe um WhatsApp válido com DDD (10 ou 11 dígitos, ex.: (51) 99999-0000).'
    );
  }
  const docValidation = validateCpfOrCnpj(input.document);
  if (!docValidation.valid) {
    throw new Error(
      docValidation.error ||
        'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.'
    );
  }

  const digits = onlyDigits(input.whatsapp);
  const formattedWhatsapp = normalizeBrPhoneForStorage(input.whatsapp);
  const vipPhoneKey = `vip:${digits}`;
  const profileLabel =
    VIP_PROFILE_LABELS[input.profileCategory] || 'Lojista / Empresa';

  const mappedRole: UserRole =
    input.profileCategory === 'entregador' ? 'entregador' : 'lojista';
  const mappedPersonType: PersonType =
    docValidation.kind === 'CNPJ' ? 'PJ' : 'PF';

  const { data: existingByPhone } = await supabase
    .from('profiles')
    .select('id, phone, company_legal_name, status')
    .eq('phone', vipPhoneKey)
    .maybeSingle();

  const { data: existingByDocRows } = await supabase
    .from('profiles')
    .select('id, phone, company_legal_name, status')
    .eq('document_number', docValidation.digits)
    .limit(5);

  const existingActiveAccountWithDoc = (existingByDocRows || []).find(
    (r) =>
      !(r as { phone?: string | null }).phone?.startsWith('vip:') &&
      !parseVipLeadMeta((r as { company_legal_name?: string | null }).company_legal_name)
  );

  if (existingActiveAccountWithDoc) {
    throw new Error(
      'Este CPF/CNPJ já possui uma conta ativa no Rota Justa. Faça login para acessar.'
    );
  }

  const existingVipRow =
    existingByPhone ||
    (existingByDocRows || []).find((r) =>
      Boolean(
        parseVipLeadMeta(
          (r as { company_legal_name?: string | null }).company_legal_name
        ) || (r as { phone?: string | null }).phone?.startsWith('vip:')
      )
    );

  if (existingVipRow?.id) {
    const prevMeta = parseVipLeadMeta(
      (existingVipRow as { company_legal_name?: string | null })
        .company_legal_name
    );
    const preservedToken = prevMeta?.tk || generateVipActivationToken();
    const preservedStatus: VipLeadStatus = prevMeta?.vs || 'pendente';

    const updatedMeta: ParsedVipMeta = {
      cat: input.profileCategory,
      pl: profileLabel,
      wa: formattedWhatsapp,
      doc: docValidation.digits,
      tk: preservedToken,
      vs: preservedStatus,
      relAt: prevMeta?.relAt,
      ts: prevMeta?.ts || new Date().toISOString(),
    };

    const updatePayload: Record<string, unknown> = {
      name: cleanName,
      role: mappedRole,
      person_type: mappedPersonType,
      document_number: docValidation.digits,
      company_legal_name: encodeVipLeadMeta(updatedMeta),
    };

    const { error: updateErr } = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', existingVipRow.id);

    if (updateErr) {
      throw new Error(updateErr.message);
    }

    return {
      id: String(existingVipRow.id),
      name: cleanName,
      whatsapp: formattedWhatsapp,
      document: docValidation.formatted,
      documentDigits: docValidation.digits,
      profileCategory: input.profileCategory,
      profileLabel,
      token: preservedToken,
      vipStatus: preservedStatus,
      alreadyRegistered: true,
    };
  }

  const freshToken = generateVipActivationToken();
  const freshMeta: ParsedVipMeta = {
    cat: input.profileCategory,
    pl: profileLabel,
    wa: formattedWhatsapp,
    doc: docValidation.digits,
    tk: freshToken,
    vs: 'pendente',
    ts: new Date().toISOString(),
  };

  const basePayload: Record<string, unknown> = {
    name: cleanName,
    phone: vipPhoneKey,
    role: mappedRole,
    person_type: mappedPersonType,
    document_number: docValidation.digits,
    company_legal_name: encodeVipLeadMeta(freshMeta),
    status: 'pendente',
    access_pin: '0000',
  };

  const tryInsert = async () => {
    const withExtra = {
      ...basePayload,
      business_segment: `Pré-cadastro VIP · ${profileLabel}`,
      accepts_marketing: true,
    };

    const res = await supabase
      .from('profiles')
      .insert(withExtra)
      .select('id')
      .single();

    if (
      res.error &&
      (isMissingBusinessSegmentError(res.error) ||
        isMissingAcceptsMarketingError(res.error))
    ) {
      return supabase.from('profiles').insert(basePayload).select('id').single();
    }
    return res;
  };

  const { data, error } = await tryInsert();
  if (error) {
    const errLower = (error.message || '').toLowerCase();
    if (error.code === '23505' || errLower.includes('duplicate')) {
      throw new Error(
        'Já existe um pré-cadastro VIP com este WhatsApp ou CPF/CNPJ.'
      );
    }
    throw new Error(error.message);
  }

  return {
    id: String((data as { id?: string } | null)?.id || vipPhoneKey),
    name: cleanName,
    whatsapp: formattedWhatsapp,
    document: docValidation.formatted,
    documentDigits: docValidation.digits,
    profileCategory: input.profileCategory,
    profileLabel,
    token: freshToken,
    vipStatus: 'pendente',
    alreadyRegistered: false,
  };
}

/**
 * Libera o acesso VIP no painel administrativo: altera o status do lead para "liberado"
 * e garante que haja um token único pronto para envio pelo WhatsApp.
 */
export async function releaseVipAccessInSupabase(
  profileId: string
): Promise<Profile> {
  const { data: existingRow, error: fetchErr } =
    await runProfileQuery<DbProfileRow>((cols) =>
      supabase
        .from('profiles')
        .select(cols)
        .eq('id', profileId)
        .single()
    );

  if (fetchErr || !existingRow) {
    throw new Error(
      fetchErr?.message || 'Lead VIP não encontrado no Supabase.'
    );
  }

  const prevMeta = parseVipLeadMeta(existingRow.company_legal_name);
  const existingDocDigits = onlyDigits(
    existingRow.document_number || prevMeta?.doc || ''
  );
  const fallbackCat: VipProfileChoice =
    (prevMeta?.cat as VipProfileChoice | undefined) ||
    (existingRow.role === 'entregador'
      ? 'entregador'
      : existingDocDigits.length === 14
      ? 'lojista'
      : 'cliente');
  const resolvedLabel =
    prevMeta?.pl ||
    VIP_PROFILE_LABELS[fallbackCat] ||
    'Lojista / Empresa';

  const updatedMeta: ParsedVipMeta = {
    cat: fallbackCat,
    pl: resolvedLabel,
    wa: prevMeta?.wa || existingRow.phone || '',
    doc: existingDocDigits || prevMeta?.doc || undefined,
    tk: prevMeta?.tk || generateVipActivationToken(),
    vs: 'liberado',
    relAt: new Date().toISOString(),
    ts: prevMeta?.ts || existingRow.created_at || new Date().toISOString(),
  };

  const { data: updatedRow, error: updateErr } =
    await runProfileQuery<DbProfileRow>((cols) =>
      supabase
        .from('profiles')
        .update({
          company_legal_name: encodeVipLeadMeta(updatedMeta),
        })
        .eq('id', profileId)
        .select(cols)
        .single()
    );

  if (updateErr || !updatedRow) {
    throw new Error(
      updateErr?.message || 'Erro ao liberar acesso VIP no Supabase.'
    );
  }

  return normalizeProfileFromRow(updatedRow);
}

/**
 * Busca os dados do pré-cadastro VIP a partir do parâmetro ?convite=[TOKEN].
 */
export async function fetchVipInviteByTokenInSupabase(
  rawToken: string
): Promise<VipInviteDetails | null> {
  const cleanToken = sanitizeInviteToken(rawToken);
  if (!cleanToken) return null;

  let rows: DbProfileRow[] = [];
  const primary = await runProfileQuery<DbProfileRow[]>((cols) =>
    supabase
      .from('profiles')
      .select(cols)
      .like('company_legal_name', `__RJ_VIP_LEAD__:%${cleanToken}%`)
      .limit(5)
  );

  if (!primary.error && primary.data) {
    rows = primary.data;
  } else {
    const fallback = await supabase
      .from('profiles')
      .select(PUBLIC_DIRECTORY_COLUMNS)
      .like('company_legal_name', `__RJ_VIP_LEAD__:%${cleanToken}%`)
      .limit(5);
    if (fallback.error) {
      throw new Error(fallback.error.message);
    }
    rows = (fallback.data || []) as unknown as DbProfileRow[];
  }

  for (const row of rows) {
    const meta = parseVipLeadMeta(row.company_legal_name);
    if (!meta?.tk || meta.tk.toLowerCase() !== cleanToken.toLowerCase()) {
      continue;
    }

    const docDigits = onlyDigits(row.document_number || meta.doc || '');
    const personType: PersonType =
      row.person_type === 'PJ' || docDigits.length === 14 ? 'PJ' : 'PF';
    const rawWa = meta.wa || (row.phone || '').replace(/^vip:/, '');
    const formattedWa = isValidBrPhone(rawWa)
      ? normalizeBrPhoneForStorage(rawWa)
      : rawWa;
    const category =
      (meta.cat as VipProfileChoice | undefined) ||
      (row.role === 'entregador'
        ? 'entregador'
        : personType === 'PJ'
        ? 'lojista'
        : 'cliente');
    const profileLabel =
      meta.pl || VIP_PROFILE_LABELS[category] || 'Lojista / Empresa';
    const vipStatus: VipLeadStatus = meta.vs || 'pendente';

    return {
      id: row.id,
      name: row.name,
      whatsapp: formattedWa,
      document: formatSmartCpfOrCnpjMask(docDigits),
      documentDigits: docDigits,
      personType,
      profileCategory: category,
      profileLabel,
      vipStatus,
      token: meta.tk,
    };
  }

  return null;
}

/**
 * Conclui e ativa a conta VIP a partir do link de convite (?convite=[TOKEN]).
 */
export async function completeVipInviteRegistrationInSupabase(
  input: CompleteVipInviteInput
): Promise<Profile> {
  const cleanToken = sanitizeInviteToken(input.token);
  if (!cleanToken) {
    throw new Error('Link de convite inválido ou corrompido.');
  }

  const invite = await fetchVipInviteByTokenInSupabase(cleanToken);
  if (!invite) {
    throw new Error(
      'Convite VIP não encontrado ou já utilizado. Solicite suporte ou faça login.'
    );
  }
  if (invite.vipStatus === 'pendente') {
    throw new Error(
      'Seu acesso VIP ainda está pendente de liberação pela administração do Rota Justa.'
    );
  }
  if (invite.vipStatus === 'ativado') {
    throw new Error(
      'Este convite VIP já foi utilizado para ativar sua conta. Faça login normalmente.'
    );
  }

  const cleanPin = input.accessPin.trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error('Crie uma senha/PIN numérica com exatamente 4 dígitos.');
  }

  const cleanStreet = input.street.trim();
  const cleanNumber = input.number.trim();
  const cleanNeighborhood = input.neighborhood.trim();
  if (!cleanStreet || !cleanNumber || !cleanNeighborhood) {
    throw new Error(
      'Preencha CEP/Rua, Número e Bairro para concluir o seu cadastro.'
    );
  }

  const cleanEmail = normalizeEmail(input.email || '');
  if (!cleanEmail || !isValidEmail(cleanEmail)) {
    throw new Error(
      'Informe um endereço de e-mail válido e obrigatório (ex.: nome@dominio.com).'
    );
  }
  await assertEmailIsAvailable(cleanEmail, invite.id);

  const normalizedPhone = normalizeBrPhoneForStorage(invite.whatsapp);
  const phoneVariants = formatBrPhoneVariants(normalizedPhone);
  if (phoneVariants.length > 0) {
    const { data: conflictPhoneRows } = await supabase
      .from('profiles')
      .select('id')
      .in('phone', phoneVariants)
      .neq('id', invite.id)
      .limit(1);
    if (conflictPhoneRows && conflictPhoneRows.length > 0) {
      throw new Error(
        'Já existe outra conta ativa cadastrada com este telefone. Faça login para acessar.'
      );
    }
  }

  const isCourier = invite.profileCategory === 'entregador';
  const docDigits = invite.documentDigits;
  const resolvedPersonType: PersonType =
    docDigits.length === 14 ? 'PJ' : 'PF';
  const resolvedRole: UserRole = isCourier ? 'entregador' : 'lojista';

  if (isCourier) {
    const vType = input.vehicleType || 'Moto';
    if (!input.vehicleModel?.trim() || !input.vehicleColor?.trim()) {
      throw new Error(
        'Informe a marca/modelo e a cor do veículo para concluir o seu cadastro.'
      );
    }
    if (vType !== 'Bike' && !isValidBrazilianPlate(input.plate || '')) {
      throw new Error(
        'Informe uma placa válida em letras maiúsculas (ex.: ABC1D23 ou ABC-1234).'
      );
    }
    const docs = input.courierDocuments;
    if (
      !docs?.cnhOuRg ||
      !docs?.comprovanteResidencia ||
      !docs?.selfieDocumento ||
      (vType !== 'Bike' && !docs?.crlv)
    ) {
      throw new Error(
        vType === 'Bike'
          ? 'Envie os documentos obrigatórios: RG/CNH, Comprovante de Residência e Selfie com documento.'
          : 'Envie os 4 documentos obrigatórios: CNH, CRLV do veículo, Comprovante de Residência e Selfie com documento.'
      );
    }
  }

  const fullAddressLine = formatFullAddressLine({
    street: cleanStreet,
    number: cleanNumber,
    complement: input.complement,
  });

  const resolvedStoreName =
    resolvedPersonType === 'PJ'
      ? (input.storeName || invite.name).trim()
      : invite.name;
  const resolvedCompanyLegal =
    resolvedPersonType === 'PJ'
      ? (input.companyLegalName || input.storeName || invite.name).trim()
      : undefined;

  const storefrontPayload: MerchantStorefrontConfig = {
    storeName: resolvedPersonType === 'PJ' ? resolvedStoreName : undefined,
    storeCep: input.cep.trim() || undefined,
    storeAddress: fullAddressLine,
    storeNeighborhood: cleanNeighborhood,
    storeLat: input.lat,
    storeLng: input.lng,
    products: [],
  };

  const cleanVehicleModel = isCourier ? input.vehicleModel?.trim() || null : null;
  const cleanVehicleColor = isCourier ? input.vehicleColor?.trim() || null : null;
  const cleanVehiclePlate =
    isCourier && input.vehicleType !== 'Bike'
      ? normalizePlateForDisplay(input.plate) || null
      : null;

  const courierMetaEncoded = isCourier
    ? encodeCourierIdentityMeta({
        m: cleanVehicleModel || undefined,
        c: cleanVehicleColor || undefined,
        p: cleanVehiclePlate || undefined,
        ds: 'em_analise_documentos',
        ver: false,
        docs: input.courierDocuments
          ? {
              ...input.courierDocuments,
              submittedAt:
                input.courierDocuments.submittedAt || new Date().toISOString(),
            }
          : undefined,
        addr: fullAddressLine,
        cep: input.cep.trim() || undefined,
        nb: cleanNeighborhood,
      })
    : null;

  const targetStatus: DbApprovalStatus = isCourier
    ? 'em_analise_documentos'
    : 'aprovado';

  const baseUpdate: Record<string, unknown> = {
    name: resolvedPersonType === 'PJ' ? resolvedStoreName : invite.name,
    phone: normalizedPhone,
    email: cleanEmail,
    role: resolvedRole,
    person_type: resolvedPersonType,
    document_number: docDigits || null,
    company_legal_name: isCourier
      ? courierMetaEncoded
      : encodeStorefrontMetaInCompanyName(resolvedCompanyLegal, storefrontPayload),
    vehicle_type: isCourier ? input.vehicleType || 'Moto' : null,
    propulsion: isCourier ? input.propulsion || 'Combustão' : null,
    pix_key: isCourier ? input.pixKey?.trim() || null : null,
    status: targetStatus,
    access_pin: cleanPin,
  };

  const runCompleteVipUpdate = (statusToWrite: DbApprovalStatus) =>
    runProfileQuery<DbProfileRow>(
      (
        cols,
        includeMarketing,
        includeIdentity,
        includeBusinessSegment
      ) => {
        const payload: Record<string, unknown> = {
          ...baseUpdate,
          status: statusToWrite,
        };
        if (includeMarketing) {
          payload.accepts_marketing =
            input.acceptsMarketing !== undefined ? input.acceptsMarketing : true;
        }
        if (includeBusinessSegment) {
          payload.business_segment =
            !isCourier && input.businessSegment?.trim()
              ? input.businessSegment.trim()
              : null;
        }
        if (includeIdentity) {
          payload.vehicle_model = cleanVehicleModel;
          payload.vehicle_color = cleanVehicleColor;
          payload.vehicle_plate = cleanVehiclePlate;
        } else if (isCourier && courierMetaEncoded) {
          payload.company_legal_name = courierMetaEncoded;
        }

        return supabase
          .from('profiles')
          .update(payload)
          .eq('id', invite.id)
          .select(cols)
          .single();
      }
    );

  let { data, error } = await runCompleteVipUpdate(targetStatus);
  if (
    error &&
    isCourier &&
    targetStatus === 'em_analise_documentos' &&
    isStatusCheckConstraintError(error)
  ) {
    ({ data, error } = await runCompleteVipUpdate('pendente'));
  }

  if (error || !data) {
    const errLower = (error?.message || '').toLowerCase();
    if (error?.code === '23505' || errLower.includes('duplicate')) {
      throw new Error(
        'Telefone, e-mail ou CPF/CNPJ já está vinculado a outra conta ativa.'
      );
    }
    throw new Error(
      error?.message || 'Não foi possível concluir seu cadastro no Supabase.'
    );
  }

  return normalizeProfileFromRow(data);
}

export async function fetchVipWaitlistCountInSupabase(): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .like('phone', 'vip:%');

  if (error) {
    return 0;
  }
  return count ?? 0;
}

const AVALIACOES_ENTREGA_LOCAL_STORAGE_KEY =
  'rotajusta_avaliacoes_entrega_fallback_v1';

function readLocalCustomerDeliveryRatings(): CustomerDeliveryRating[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AVALIACOES_ENTREGA_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CustomerDeliveryRating =>
        Boolean(item && typeof item === 'object' && item.deliveryId && item.stars)
      )
      .map((item) => ({
        ...item,
        stars: Math.min(5, Math.max(1, Math.round(Number(item.stars) || 5))),
        tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
        source: item.source || 'local_fallback',
      }));
  } catch {
    return [];
  }
}

function writeLocalCustomerDeliveryRatings(
  items: CustomerDeliveryRating[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AVALIACOES_ENTREGA_LOCAL_STORAGE_KEY,
      JSON.stringify(items.slice(0, 250))
    );
  } catch {
    // Ignora erro de quota do localStorage
  }
}

function parseRatingTagsField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((t) => String(t).trim()).filter(Boolean);
      }
    } catch {
      return raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function normalizeCustomerDeliveryRatingFromRow(
  row: Record<string, unknown>
): CustomerDeliveryRating {
  const rawStars = Number(row.stars ?? row.estrelas ?? row.rating ?? 5);
  return {
    id: String(row.id || `av_${Date.now()}`),
    deliveryId: String(row.delivery_id || row.pedido_id || ''),
    orderCode: row.order_code ? String(row.order_code) : undefined,
    courierId: String(row.courier_id || row.entregador_id || ''),
    courierName: row.courier_name
      ? String(row.courier_name)
      : row.entregador_nome
      ? String(row.entregador_nome)
      : undefined,
    customerId:
      row.customer_id || row.cliente_id || row.buyer_id
        ? String(row.customer_id || row.cliente_id || row.buyer_id)
        : undefined,
    customerName: String(
      row.customer_name || row.cliente_nome || 'Cliente'
    ),
    customerPhone:
      row.customer_phone || row.cliente_telefone
        ? String(row.customer_phone || row.cliente_telefone)
        : undefined,
    customerCpf:
      row.customer_cpf || row.cliente_cpf
        ? String(row.customer_cpf || row.cliente_cpf)
        : undefined,
    stars: Math.min(5, Math.max(1, Math.round(rawStars || 5))),
    tags: parseRatingTagsField(row.tags),
    comment:
      row.comment || row.observacao
        ? String(row.comment || row.observacao)
        : undefined,
    source: 'supabase',
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mergeDeduplicatedCustomerRatings(
  remoteItems: CustomerDeliveryRating[],
  localItems: CustomerDeliveryRating[]
): CustomerDeliveryRating[] {
  const byKey = new Map<string, CustomerDeliveryRating>();
  for (const item of [...remoteItems, ...localItems]) {
    if (!item.deliveryId) continue;
    const key = `${item.deliveryId}::${item.courierId || 'courier'}`;
    if (!byKey.has(key)) {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function fetchCustomerDeliveryRatingsInSupabase(): Promise<
  CustomerDeliveryRating[]
> {
  const localItems = readLocalCustomerDeliveryRatings();
  try {
    const { data, error } = await supabase
      .from('avaliacoes_entrega')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) {
      return localItems;
    }

    const remoteItems = (data as Record<string, unknown>[])
      .map(normalizeCustomerDeliveryRatingFromRow)
      .filter((item) => Boolean(item.deliveryId));

    return mergeDeduplicatedCustomerRatings(remoteItems, localItems);
  } catch {
    return localItems;
  }
}

function extractMissingAvaliacaoColumn(
  error: { code?: string | null; message?: string | null } | null,
  candidateKeys: string[]
): string | null {
  if (!error) return null;
  const msg = String(error.message || '');
  const code = String(error.code || '');
  if (
    code !== 'PGRST204' &&
    code !== '42703' &&
    !msg.toLowerCase().includes('column')
  ) {
    return null;
  }
  for (const key of candidateKeys) {
    if (msg.includes(`'${key}'`) || msg.includes(`"${key}"`) || msg.includes(`.${key}`)) {
      return key;
    }
  }
  return null;
}

export async function submitCustomerDeliveryRatingInSupabase(params: {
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
}): Promise<{
  rating: CustomerDeliveryRating;
  customerId?: string;
  ratingAvg?: number;
  ratingCount?: number;
}> {
  const safeStars = Math.min(5, Math.max(1, Math.round(params.stars)));
  const cleanTags = Array.from(
    new Set((params.tags || []).map((t) => String(t).trim()).filter(Boolean))
  );
  const cleanComment = params.comment?.trim() || undefined;
  const nowIso = new Date().toISOString();

  const localRecord: CustomerDeliveryRating = {
    id: `av_local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    deliveryId: params.deliveryId,
    orderCode: params.orderCode,
    courierId: params.courierId,
    courierName: params.courierName,
    customerId: params.customerId,
    customerName: params.customerName || 'Cliente',
    customerPhone: params.customerPhone,
    customerCpf: params.customerCpf,
    stars: safeStars,
    tags: cleanTags,
    comment: cleanComment,
    source: 'local_fallback',
    createdAt: nowIso,
  };

  let savedRating: CustomerDeliveryRating | null = null;

  try {
    const insertPayload: Record<string, unknown> = {
      delivery_id: params.deliveryId,
      order_code: params.orderCode || null,
      courier_id: params.courierId,
      courier_name: params.courierName || null,
      customer_id: params.customerId || null,
      customer_name: params.customerName || 'Cliente',
      customer_phone: params.customerPhone || null,
      customer_cpf: params.customerCpf || null,
      stars: safeStars,
      tags: cleanTags,
      comment: cleanComment || null,
    };

    let insertedRow: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { data, error } = await supabase
        .from('avaliacoes_entrega')
        .insert(insertPayload)
        .select('*')
        .single();

      if (!error && data) {
        insertedRow = data as Record<string, unknown>;
        break;
      }

      const missingCol = extractMissingAvaliacaoColumn(
        error,
        Object.keys(insertPayload)
      );
      if (!missingCol) {
        break;
      }
      delete insertPayload[missingCol];
    }

    if (insertedRow) {
      savedRating = normalizeCustomerDeliveryRatingFromRow(insertedRow);
    }
  } catch {
    // Fallback local assumirá abaixo sem travar o entregador
  }

  const currentLocal = readLocalCustomerDeliveryRatings();
  if (savedRating) {
    // Garante que uma cópia local antiga da mesma entrega não duplique
    const filteredLocal = currentLocal.filter(
      (item) =>
        !(
          item.deliveryId === savedRating!.deliveryId &&
          item.courierId === savedRating!.courierId
        )
    );
    if (filteredLocal.length !== currentLocal.length) {
      writeLocalCustomerDeliveryRatings(filteredLocal);
    }
  } else {
    const nextLocal = mergeDeduplicatedCustomerRatings([localRecord], currentLocal);
    writeLocalCustomerDeliveryRatings(nextLocal);
    savedRating = localRecord;
  }

  let ratingAvg: number | undefined;
  let ratingCount: number | undefined;

  if (params.customerId && params.customerId !== params.courierId) {
    try {
      const allCustomerRatings = await fetchCustomerDeliveryRatingsInSupabase();
      const targetCustomerRatings = allCustomerRatings.filter(
        (item) => item.customerId === params.customerId
      );

      const { data: mutualRows } = await supabase
        .from('ratings')
        .select('stars')
        .eq('to_profile_id', params.customerId);

      const allStars = [
        ...targetCustomerRatings.map((item) => item.stars),
        ...((mutualRows || []) as Array<{ stars: number }>).map((r) =>
          Number(r.stars || 0)
        ),
      ].filter((val) => val >= 1 && val <= 5);

      if (allStars.length > 0) {
        ratingCount = allStars.length;
        ratingAvg = Number(
          (
            allStars.reduce((acc, s) => acc + s, 0) / allStars.length
          ).toFixed(2)
        );
        await supabase
          .from('profiles')
          .update({
            rating_avg: ratingAvg,
            rating_count: ratingCount,
          })
          .eq('id', params.customerId);
      }
    } catch {
      // Silencioso para nunca impedir a conclusão na rua
    }
  }

  return {
    rating: savedRating,
    customerId: params.customerId,
    ratingAvg,
    ratingCount,
  };
}



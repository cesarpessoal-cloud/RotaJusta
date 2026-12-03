import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Bike,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  MessageCircle,
  PackageCheck,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Trash2,
  Truck,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { AdminProfileUpdateInput } from '../lib/supabaseService';
import {
  ApprovalStatus,
  CourierDocumentFileMeta,
  CustomerDeliveryRating,
  Order,
  PaymentStatus,
  PersonType,
  PixKeyType,
  Profile,
  PropulsionType,
  Rating,
  UserRole,
  VehicleType,
} from '../types';
import {
  formatPaymentMethodLabel,
  getPixKeyPlaceholder,
  inferPixKeyType,
  PIX_KEY_TYPES,
} from '../utils/pix';
import {
  formatVehicleModelAndColor,
  isValidBrazilianPlate,
} from '../utils/courierIdentity';
import { getFipeGroupForVehicleType } from '../utils/fipeApi';
import {
  createCourierDocumentSignedUrl,
  uploadImageToSupabaseStorage,
} from '../lib/supabaseStorage';
import {
  formatCnpjMask,
  formatCpfMask,
  formatCpfOrCnpj,
  formatSmartCpfOrCnpjMask,
  isValidCnpj,
  isValidCpf,
  onlyDigits,
} from '../utils/documentValidation';
import {
  exportAuthorizedEmailsCsv,
  isValidEmail,
} from '../utils/emailValidation';
import {
  extractPhoneDigits,
  formatLoginPhoneOrAdmin,
  formatPhoneMask,
  isValidBrPhone,
} from '../utils/phoneValidation';
import {
  formatPickupCode,
  normalizeCodeSearchQuery,
} from '../utils/pickupCode';
import { formatBRL, formatDateTimeBR, hasCleanMobilityDiscount } from '../utils/pricing';
import {
  buildWhatsAppUrl,
  formatShortTimeBR,
  getOrderShortSummary,
  isOrderFinished,
  isOrderInProgress,
} from '../utils/quickNotice';
import {
  BIKE_RADIUS_OPTIONS,
  getPropulsionOptionsForVehicle,
  VEHICLE_CATEGORIES,
} from '../utils/vehicleCompatibility';
import {
  OTHER_BUSINESS_SEGMENT_OPTION,
  parseBusinessSegmentToForm,
  resolveFinalBusinessSegment,
} from '../utils/businessSegments';
import { BusinessSegmentField } from './BusinessSegmentField';
import { CourierAvatar, VehiclePlateBadge } from './CourierAvatar';
import { FipeVehicleFields } from './FipeVehicleFields';
import {
  ApprovalStatusBadge,
  FinancialCustodyBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  PropulsionTag,
  VerifiedSealBadge,
} from './EvBadge';
import { RatingBadge } from './RatingWidgets';
import { RotaJustaLogo } from './RotaJustaLogo';

interface AdminPanelProps {
  currentAdminId: string;
  profiles: Profile[];
  orders: Order[];
  ratings: Rating[];
  customerRatings?: CustomerDeliveryRating[];
  platformPixKey: string | null;
  isDatabaseEmpty: boolean;
  isSeeding: boolean;
  onUpdateApproval: (profileId: string, status: ApprovalStatus) => Promise<void>;
  onReleaseVipAccess: (profileId: string) => Promise<void>;
  onEditProfile: (input: AdminProfileUpdateInput) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onRefreshData: () => Promise<void>;
  onSeedTestData: () => Promise<void>;
  onUpdatePlatformPixKey: (pixKey: string) => Promise<void>;
  onMarkRepasseDone: (orderId: string) => Promise<void>;
  onConfirmOrderCollected?: (orderId: string) => Promise<void>;
  onSimulatePixCustody?: (orderId: string) => Promise<void>;
}

type AdminSectionTab =
  | 'vip'
  | 'cadastros'
  | 'pedidos'
  | 'entregadores'
  | 'financeiro'
  | 'avaliacoes';
type AdminCadastrosTypeFilter = 'Todos' | 'PF' | 'PJ';
type AdminCourierStatusFilter = 'Todos' | 'Online' | ApprovalStatus;

function getProfileCategory(
  profile: Profile
): 'pf' | 'pj' | 'entregador' | 'admin' {
  if (profile.role === 'admin') return 'admin';
  if (profile.role === 'entregador' || profile.role === 'motorista') {
    return 'entregador';
  }
  const docDigits = onlyDigits(profile.documentNumber || profile.document || '');
  if (
    profile.personType === 'PF' ||
    (!profile.personType && docDigits.length === 11)
  ) {
    return 'pf';
  }
  return 'pj';
}

function getOrderedCourierDocuments(
  profile: Profile
): CourierDocumentFileMeta[] {
  const docs = profile.courierDocuments;
  if (!docs) return [];
  const items: CourierDocumentFileMeta[] = [];
  if (docs.cnhOuRg) items.push(docs.cnhOuRg);
  if (docs.crlv) items.push(docs.crlv);
  if (docs.comprovanteResidencia) items.push(docs.comprovanteResidencia);
  if (docs.selfieDocumento) items.push(docs.selfieDocumento);
  return items;
}

function isPendingStatus(status: ApprovalStatus): boolean {
  return (
    status === 'Aguardando Aprovação' || status === 'Em Análise de Documentos'
  );
}

export function AdminPanel({
  currentAdminId,
  profiles,
  orders,
  ratings,
  customerRatings = [],
  platformPixKey,
  isDatabaseEmpty,
  isSeeding,
  onUpdateApproval,
  onReleaseVipAccess,
  onEditProfile,
  onDeleteProfile,
  onRefreshData,
  onSeedTestData,
  onUpdatePlatformPixKey,
  onMarkRepasseDone,
  onConfirmOrderCollected,
  onSimulatePixCustody,
}: AdminPanelProps) {
  const [adminTab, setAdminTab] = useState<AdminSectionTab>('cadastros');
  const [vipStatusFilter, setVipStatusFilter] = useState<
    'Todos' | 'pendente' | 'liberado'
  >('Todos');
  const [vipSearch, setVipSearch] = useState('');
  const [releasingVipId, setReleasingVipId] = useState<string | null>(null);
  const [copiedVipTokenId, setCopiedVipTokenId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'Todos' | ApprovalStatus>(
    'Todos'
  );
  const [cadastrosTypeFilter, setCadastrosTypeFilter] =
    useState<AdminCadastrosTypeFilter>('Todos');
  const [profileSearch, setProfileSearch] = useState('');
  const [courierStatusFilter, setCourierStatusFilter] =
    useState<AdminCourierStatusFilter>('Todos');
  const [courierSearch, setCourierSearch] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderScopeTab, setOrderScopeTab] = useState<'em_curso' | 'finalizados'>(
    'em_curso'
  );
  const [expandedAdminOrderId, setExpandedAdminOrderId] = useState<string | null>(
    null
  );
  const [collectingOrderId, setCollectingOrderId] = useState<string | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<'Todos' | PaymentStatus>(
    'Todos'
  );
  const [officialPixType, setOfficialPixType] = useState<PixKeyType>(() =>
    inferPixKeyType(platformPixKey)
  );
  const [officialPixInput, setOfficialPixInput] = useState<string>(
    platformPixKey || ''
  );
  const [isSavingOfficialPix, setIsSavingOfficialPix] = useState(false);
  const [officialPixMsg, setOfficialPixMsg] = useState<string | null>(null);
  const [copiedPixId, setCopiedPixId] = useState<string | null>(null);
  const [processingRepasseId, setProcessingRepasseId] = useState<string | null>(
    null
  );
  const [simulatingCustodyOrderId, setSimulatingCustodyOrderId] = useState<
    string | null
  >(null);

  // Edit User Modal state
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAcceptsMarketing, setEditAcceptsMarketing] = useState(false);
  const [editRole, setEditRole] = useState<UserRole>('entregador');
  const [editPersonType, setEditPersonType] = useState<PersonType>('PF');
  const [editDocument, setEditDocument] = useState('');
  const [editCompanyLegalName, setEditCompanyLegalName] = useState('');
  const [editBusinessSegmentOption, setEditBusinessSegmentOption] =
    useState('');
  const [editBusinessSegmentCustom, setEditBusinessSegmentCustom] =
    useState('');
  const [editStatus, setEditStatus] = useState<ApprovalStatus>('Aprovado');
  const [editAccessPin, setEditAccessPin] = useState('');
  const [editPixKey, setEditPixKey] = useState('');
  const [editVehicleType, setEditVehicleType] = useState<VehicleType>('Moto');
  const [editPropulsion, setEditPropulsion] =
    useState<PropulsionType>('Elétrico');
  const [editBikeRadiusKm, setEditBikeRadiusKm] = useState<number | null>(3);
  const [editHasEar, setEditHasEar] = useState(false);
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editVehicleModel, setEditVehicleModel] = useState('');
  const [editVehicleColor, setEditVehicleColor] = useState('');
  const [editPlate, setEditPlate] = useState('');
  const [isCompressingEditAvatar, setIsCompressingEditAvatar] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // CSV Export feedback state
  const [exportCsvFeedback, setExportCsvFeedback] = useState<{
    type: 'ok' | 'info';
    text: string;
  } | null>(null);

  // View Details Modal state
  const [viewingProfile, setViewingProfile] = useState<Profile | null>(null);

  // Secure Temporary Signed Document Preview state
  const [signedDocPreview, setSignedDocPreview] = useState<{
    profileName: string;
    doc: CourierDocumentFileMeta;
    url: string;
    expiresInSeconds: number;
    isTemporarySignedUrl: boolean;
  } | null>(null);
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  const [docPreviewError, setDocPreviewError] = useState<string | null>(null);
  const [approvingProfileId, setApprovingProfileId] = useState<string | null>(
    null
  );

  // Delete Confirmation Modal state
  const [deletingProfile, setDeletingProfile] = useState<Profile | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    setOfficialPixInput(platformPixKey || '');
    if (platformPixKey) {
      setOfficialPixType(inferPixKeyType(platformPixKey));
    }
  }, [platformPixKey]);

  const pendingProfiles = useMemo(
    () => profiles.filter((p) => isPendingStatus(p.approvalStatus)),
    [profiles]
  );

  const approvedDriversCount = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role === 'entregador' || p.role === 'motorista') &&
          p.approvalStatus === 'Aprovado'
      ).length,
    [profiles]
  );

  const onlineDriversCount = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role === 'entregador' || p.role === 'motorista') &&
          p.approvalStatus === 'Aprovado' &&
          Boolean(p.isOnline)
      ).length,
    [profiles]
  );

  const totalEvIncentive = useMemo(
    () => orders.reduce((acc, ord) => acc + (ord.evBonusApplied ?? 0), 0),
    [orders]
  );

  const completedOrders = useMemo(
    () => orders.filter((o) => o.status === 'Entregue'),
    [orders]
  );

  const financialSummary = useMemo(() => {
    const totalGross = completedOrders.reduce((acc, o) => acc + o.grossTotal, 0);
    const pendingRepasseOrders = completedOrders.filter(
      (o) => o.paymentStatus !== 'repassado'
    );
    const pendingRepasseAmount = pendingRepasseOrders.reduce(
      (acc, o) => acc + (o.netCourierPayout ?? o.basePayout),
      0
    );
    const settledOrders = completedOrders.filter(
      (o) => o.paymentStatus === 'repassado'
    );
    const settledAmount = settledOrders.reduce(
      (acc, o) => acc + (o.netCourierPayout ?? o.basePayout),
      0
    );
    const totalPlatformFees = completedOrders.reduce(
      (acc, o) => acc + (o.appliedPlatformFee ?? o.standardPlatformFee),
      0
    );
    return {
      totalGross,
      pendingCount: pendingRepasseOrders.length,
      pendingRepasseAmount,
      settledCount: settledOrders.length,
      settledAmount,
      totalPlatformFees,
    };
  }, [completedOrders]);

  const custodySummary = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'Cancelado');
    const getSplitValues = (o: Order) => {
      const valorLoja = Number(
        (o.storePayout ?? o.storefrontOrder?.productsSubtotal ?? 0).toFixed(2)
      );
      const valorEntregador = Number(
        (o.courierSplitPayout ?? o.netCourierPayout ?? o.basePayout).toFixed(2)
      );
      const comissao = Number(
        (
          o.platformCommission ??
          o.appliedPlatformFee ??
          o.standardPlatformFee
        ).toFixed(2)
      );
      return {
        valorLoja,
        valorEntregador,
        comissao,
        total: Number((valorLoja + valorEntregador + comissao).toFixed(2)),
      };
    };

    const inCustodyOrders = activeOrders.filter(
      (o) =>
        o.financialStatus === 'retido_em_custodia' ||
        (o.financialStatus !== 'liberado_split' &&
          o.paymentStatus === 'pago_lojista')
    );
    const releasedSplitOrders = activeOrders.filter(
      (o) =>
        o.financialStatus === 'liberado_split' ||
        (o.status === 'Entregue' && o.paymentStatus === 'repassado')
    );
    const awaitingPixOrders = activeOrders.filter(
      (o) =>
        (o.financialStatus || 'aguardando_pagamento') ===
          'aguardando_pagamento' &&
        o.paymentStatus !== 'pago_lojista' &&
        o.paymentStatus !== 'repassado'
    );

    const emCustodiaTotal = inCustodyOrders.reduce(
      (acc, o) => acc + getSplitValues(o).total,
      0
    );
    const comissaoPrevistaCustodia = inCustodyOrders.reduce(
      (acc, o) => acc + getSplitValues(o).comissao,
      0
    );
    const liberadoLojaEntregadorTotal = releasedSplitOrders.reduce((acc, o) => {
      const { valorLoja, valorEntregador } = getSplitValues(o);
      return acc + valorLoja + valorEntregador;
    }, 0);
    const comissaoRotaJustaTotal = releasedSplitOrders.reduce(
      (acc, o) => acc + getSplitValues(o).comissao,
      0
    );

    const custodyQueueOrders = activeOrders.filter(
      (o) =>
        o.financialStatus !== 'liberado_split' &&
        !(o.status === 'Entregue' && o.paymentStatus === 'repassado')
    );

    return {
      emCustodiaTotal,
      inCustodyCount: inCustodyOrders.length,
      comissaoPrevistaCustodia,
      liberadoLojaEntregadorTotal,
      releasedSplitCount: releasedSplitOrders.length,
      comissaoRotaJustaTotal,
      awaitingPixCount: awaitingPixOrders.length,
      custodyQueueOrders,
    };
  }, [orders]);

  const filteredCompletedOrders = useMemo(() => {
    if (paymentFilter === 'Todos') return completedOrders;
    return completedOrders.filter(
      (o) => (o.paymentStatus || 'pendente_pagamento') === paymentFilter
    );
  }, [completedOrders, paymentFilter]);

  const vipLeadProfiles = useMemo(
    () => profiles.filter((p) => Boolean(p.isVipLead)),
    [profiles]
  );

  const pendingVipLeadsCount = useMemo(
    () =>
      vipLeadProfiles.filter((p) => (p.vipStatus || 'pendente') === 'pendente')
        .length,
    [vipLeadProfiles]
  );

  const releasedVipLeadsCount = useMemo(
    () => vipLeadProfiles.filter((p) => p.vipStatus === 'liberado').length,
    [vipLeadProfiles]
  );

  const filteredVipLeads = useMemo(() => {
    const query = vipSearch.trim().toLowerCase();
    const queryDigits = onlyDigits(vipSearch);
    return vipLeadProfiles.filter((lead) => {
      const leadStatus = lead.vipStatus || 'pendente';
      if (vipStatusFilter !== 'Todos' && leadStatus !== vipStatusFilter) {
        return false;
      }
      if (query) {
        const docDigits = onlyDigits(lead.documentNumber || lead.document || '');
        const phoneDigits = onlyDigits(lead.phone || '');
        const matchesText =
          lead.name.toLowerCase().includes(query) ||
          (lead.vipProfileLabel || '').toLowerCase().includes(query) ||
          lead.phone.toLowerCase().includes(query);
        const matchesDigits =
          queryDigits.length > 0 &&
          (docDigits.includes(queryDigits) || phoneDigits.includes(queryDigits));
        if (!matchesText && !matchesDigits) {
          return false;
        }
      }
      return true;
    });
  }, [vipLeadProfiles, vipStatusFilter, vipSearch]);

  const handleReleaseVipClick = async (profileId: string) => {
    setReleasingVipId(profileId);
    try {
      await onReleaseVipAccess(profileId);
    } finally {
      setReleasingVipId(null);
    }
  };

  const handleCopyVipInviteUrl = async (leadId: string, url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopiedVipTokenId(leadId);
      window.setTimeout(() => {
        setCopiedVipTokenId((prev) => (prev === leadId ? null : prev));
      }, 2400);
    } catch {
      // Ignora erro de permissão de clipboard
    }
  };

  const cadastrosProfiles = useMemo(
    () =>
      profiles.filter((p) => {
        if (p.isVipLead) return false;
        const cat = getProfileCategory(p);
        return cat === 'pf' || cat === 'pj' || cat === 'admin';
      }),
    [profiles]
  );

  const courierProfiles = useMemo(
    () =>
      profiles.filter(
        (p) => !p.isVipLead && getProfileCategory(p) === 'entregador'
      ),
    [profiles]
  );

  const pendingCadastrosCount = useMemo(
    () =>
      cadastrosProfiles.filter((p) => isPendingStatus(p.approvalStatus)).length,
    [cadastrosProfiles]
  );

  const pendingCouriersCount = useMemo(
    () =>
      courierProfiles.filter((p) => isPendingStatus(p.approvalStatus)).length,
    [courierProfiles]
  );

  const cadastrosCategoryCounts = useMemo(() => {
    let pf = 0;
    let pj = 0;
    for (const p of cadastrosProfiles) {
      const cat = getProfileCategory(p);
      if (cat === 'pf') pf += 1;
      else if (cat === 'pj') pj += 1;
    }
    return {
      all: cadastrosProfiles.length,
      pf,
      pj,
    };
  }, [cadastrosProfiles]);

  const cadastrosStatusCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let blocked = 0;
    for (const p of cadastrosProfiles) {
      if (isPendingStatus(p.approvalStatus)) pending += 1;
      else if (p.approvalStatus === 'Aprovado') approved += 1;
      else if (p.approvalStatus === 'Bloqueado') blocked += 1;
    }
    return { all: cadastrosProfiles.length, pending, approved, blocked };
  }, [cadastrosProfiles]);

  const courierStatusCounts = useMemo(() => {
    let online = 0;
    let inAnalysis = 0;
    let pending = 0;
    let approved = 0;
    let blocked = 0;
    for (const p of courierProfiles) {
      if (p.approvalStatus === 'Aprovado' && Boolean(p.isOnline)) online += 1;
      if (p.approvalStatus === 'Em Análise de Documentos') inAnalysis += 1;
      else if (p.approvalStatus === 'Aguardando Aprovação') pending += 1;
      else if (p.approvalStatus === 'Aprovado') approved += 1;
      else if (p.approvalStatus === 'Bloqueado') blocked += 1;
    }
    return {
      all: courierProfiles.length,
      online,
      inAnalysis,
      pending,
      approved,
      blocked,
    };
  }, [courierProfiles]);

  const marketingOptInCount = useMemo(
    () =>
      profiles.filter(
        (p) => Boolean(p.acceptsMarketing) && Boolean(p.email && p.email.trim())
      ).length,
    [profiles]
  );

  const handleExportAuthorizedEmails = () => {
    const result = exportAuthorizedEmailsCsv(profiles);
    if (result.count === 0) {
      setExportCsvFeedback({
        type: 'info',
        text: 'Nenhum usuário com e-mail cadastrado optou por receber comunicações até o momento.',
      });
    } else {
      setExportCsvFeedback({
        type: 'ok',
        text: `Lista exportada com ${result.count} ${
          result.count === 1 ? 'e-mail autorizado' : 'e-mails autorizados'
        } (${result.filename}).`,
      });
    }
  };

  const filteredCadastrosProfiles = useMemo(() => {
    const query = profileSearch.trim().toLowerCase();
    const queryDigits = onlyDigits(profileSearch);

    return cadastrosProfiles.filter((p) => {
      if (statusFilter !== 'Todos' && p.approvalStatus !== statusFilter) {
        return false;
      }

      if (cadastrosTypeFilter !== 'Todos') {
        const cat = getProfileCategory(p);
        if (cadastrosTypeFilter === 'PF' && cat !== 'pf') return false;
        if (cadastrosTypeFilter === 'PJ' && cat !== 'pj') return false;
      }

      if (query) {
        const docDigits = onlyDigits(p.documentNumber || p.document || '');
        const phoneDigits = onlyDigits(p.phone || '');
        const matchesText =
          p.name.toLowerCase().includes(query) ||
          (p.businessName || '').toLowerCase().includes(query) ||
          (p.companyLegalName || '').toLowerCase().includes(query) ||
          (p.businessSegment || '').toLowerCase().includes(query) ||
          (p.email || '').toLowerCase().includes(query) ||
          p.phone.toLowerCase().includes(query);
        const matchesDigits =
          queryDigits.length > 0 &&
          (docDigits.includes(queryDigits) || phoneDigits.includes(queryDigits));
        if (!matchesText && !matchesDigits) {
          return false;
        }
      }

      return true;
    });
  }, [cadastrosProfiles, statusFilter, cadastrosTypeFilter, profileSearch]);

  const filteredCourierProfiles = useMemo(() => {
    const query = courierSearch.trim().toLowerCase();
    const queryDigits = onlyDigits(courierSearch);

    return courierProfiles.filter((p) => {
      if (courierStatusFilter === 'Online') {
        if (!(p.approvalStatus === 'Aprovado' && Boolean(p.isOnline))) {
          return false;
        }
      } else if (
        courierStatusFilter !== 'Todos' &&
        p.approvalStatus !== courierStatusFilter
      ) {
        return false;
      }

      if (query) {
        const docDigits = onlyDigits(p.documentNumber || p.document || '');
        const phoneDigits = onlyDigits(p.phone || '');
        const matchesText =
          p.name.toLowerCase().includes(query) ||
          (p.email || '').toLowerCase().includes(query) ||
          p.phone.toLowerCase().includes(query) ||
          (p.vehicleType || '').toLowerCase().includes(query) ||
          (p.vehicleModel || '').toLowerCase().includes(query) ||
          (p.plate || '').toLowerCase().includes(query);
        const matchesDigits =
          queryDigits.length > 0 &&
          (docDigits.includes(queryDigits) || phoneDigits.includes(queryDigits));
        if (!matchesText && !matchesDigits) {
          return false;
        }
      }

      return true;
    });
  }, [courierProfiles, courierStatusFilter, courierSearch]);

  const adminOrderCounts = useMemo(() => {
    let inProgress = 0;
    let finished = 0;
    for (const order of orders) {
      if (isOrderInProgress(order.status)) inProgress += 1;
      else if (isOrderFinished(order.status)) finished += 1;
    }
    return { inProgress, finished };
  }, [orders]);

  const filteredAdminOrders = useMemo(() => {
    const scopedOrders = orders.filter((order) =>
      orderScopeTab === 'em_curso'
        ? isOrderInProgress(order.status)
        : isOrderFinished(order.status)
    );
    const raw = orderSearch.trim().toLowerCase();
    if (!raw) return scopedOrders;
    const normalizedCode = normalizeCodeSearchQuery(orderSearch);
    return scopedOrders.filter((order) => {
      if (
        order.code.toLowerCase().includes(raw) ||
        normalizeCodeSearchQuery(order.code).includes(normalizedCode)
      ) {
        return true;
      }
      if (
        order.stops.some((s) => {
          const pkgCode = s.pickupCode || formatPickupCode(s.id);
          return (
            pkgCode.toLowerCase().includes(raw) ||
            normalizeCodeSearchQuery(pkgCode).includes(normalizedCode)
          );
        })
      ) {
        return true;
      }
      return (
        order.merchantName.toLowerCase().includes(raw) ||
        (order.storefrontOrder?.customerName || '').toLowerCase().includes(raw) ||
        order.pickupNeighborhood.toLowerCase().includes(raw) ||
        order.destinationNeighborhood.toLowerCase().includes(raw) ||
        (order.assignedCourierName || '').toLowerCase().includes(raw)
      );
    });
  }, [orders, orderScopeTab, orderSearch]);

  const handleSaveOfficialPix = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfficialPixMsg(null);
    setIsSavingOfficialPix(true);
    try {
      await onUpdatePlatformPixKey(officialPixInput.trim());
      setOfficialPixMsg('Chave Pix oficial do RotaJusta atualizada no Supabase.');
    } finally {
      setIsSavingOfficialPix(false);
    }
  };

  const handleCopyCourierPix = async (id: string, key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedPixId(id);
      window.setTimeout(() => setCopiedPixId(null), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRepasseClick = async (orderId: string) => {
    setProcessingRepasseId(orderId);
    try {
      await onMarkRepasseDone(orderId);
    } finally {
      setProcessingRepasseId(null);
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

  const handleSimulatePixCustodyClick = async (orderId: string) => {
    if (!onSimulatePixCustody) return;
    setSimulatingCustodyOrderId(orderId);
    try {
      await onSimulatePixCustody(orderId);
    } finally {
      setSimulatingCustodyOrderId(null);
    }
  };

  const openEditModal = (profile: Profile) => {
    setEditingProfile(profile);
    setEditName(profile.name || '');
    setEditPhone(
      profile.role === 'admin'
        ? formatLoginPhoneOrAdmin(profile.phone || '')
        : formatPhoneMask(profile.phone || '') || profile.phone || ''
    );
    setEditEmail(profile.email || '');
    setEditAcceptsMarketing(Boolean(profile.acceptsMarketing));
    setEditRole(profile.role);
    const inferredPersonType: PersonType =
      profile.personType ||
      (onlyDigits(profile.documentNumber || profile.document).length === 14
        ? 'PJ'
        : 'PF');
    setEditPersonType(inferredPersonType);
    setEditDocument(
      formatCpfOrCnpj(
        profile.documentNumber || profile.document,
        inferredPersonType
      )
    );
    setEditCompanyLegalName(profile.companyLegalName || '');
    const segForm = parseBusinessSegmentToForm(profile.businessSegment);
    setEditBusinessSegmentOption(segForm.selectedOption);
    setEditBusinessSegmentCustom(segForm.customText);
    setEditStatus(profile.approvalStatus);
    setEditAccessPin('');
    setEditPixKey(profile.pixKey || '');
    const vType: VehicleType = profile.vehicleType || 'Moto';
    setEditVehicleType(vType);
    const allowedProps = getPropulsionOptionsForVehicle(vType);
    const currentProp = profile.propulsion;
    setEditPropulsion(
      currentProp && allowedProps.includes(currentProp)
        ? currentProp
        : allowedProps[0]
    );
    setEditBikeRadiusKm(
      profile.bikeMaxRadiusKm === undefined ? 3 : profile.bikeMaxRadiusKm
    );
    setEditHasEar(Boolean(profile.hasEar));
    setEditAvatarUrl(profile.avatarUrl || '');
    setEditVehicleModel(profile.vehicleModel || '');
    setEditVehicleColor(profile.vehicleColor || '');
    setEditPlate(profile.plate || '');
    setEditError(null);
  };

  const handleEditVehicleChange = (nextVehicle: VehicleType) => {
    const prevGroup = getFipeGroupForVehicleType(editVehicleType);
    const nextGroup = getFipeGroupForVehicleType(nextVehicle);
    setEditVehicleType(nextVehicle);
    if (prevGroup !== nextGroup) {
      setEditVehicleModel('');
    }
    const allowed = getPropulsionOptionsForVehicle(nextVehicle);
    if (!allowed.includes(editPropulsion)) {
      setEditPropulsion(allowed[0]);
    }
    if (nextVehicle === 'Bike') {
      if (editBikeRadiusKm === undefined) {
        setEditBikeRadiusKm(3);
      }
      setEditPlate('');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile) return;
    setEditError(null);

    if (!editName.trim() || !editPhone.trim()) {
      setEditError('Nome e telefone/usuário de acesso são obrigatórios.');
      return;
    }

    if (
      !(editRole === 'admin' && editPhone.trim().toLowerCase() === 'admin') &&
      !isValidBrPhone(editPhone)
    ) {
      setEditError(
        'Telefone incompleto ou inválido. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
      );
      return;
    }

    const docDigits = onlyDigits(editDocument);
    if (docDigits.length > 0) {
      if (editPersonType === 'PF' && !isValidCpf(docDigits)) {
        setEditError('CPF inválido. Confira os 11 dígitos ou deixe em branco.');
        return;
      }
      if (editPersonType === 'PJ' && !isValidCnpj(docDigits)) {
        setEditError('CNPJ inválido. Confira os 14 dígitos ou deixe em branco.');
        return;
      }
    }

    if (editEmail.trim() && !isValidEmail(editEmail)) {
      setEditError('Informe um e-mail válido (ex.: nome@dominio.com) ou deixe em branco.');
      return;
    }

    if (editAccessPin.trim() && !/^\d{4}$/.test(editAccessPin.trim())) {
      setEditError('O novo PIN deve conter exatamente 4 dígitos numéricos.');
      return;
    }

    const isDriverRole = editRole === 'entregador' || editRole === 'motorista';
    if (
      isDriverRole &&
      editVehicleType !== 'Bike' &&
      editPlate.trim() &&
      !isValidBrazilianPlate(editPlate)
    ) {
      setEditError('Informe uma placa válida (ex.: ABC1D23 ou ABC1234) ou deixe em branco.');
      return;
    }

    if (
      editRole === 'lojista' &&
      editBusinessSegmentOption === OTHER_BUSINESS_SEGMENT_OPTION &&
      !editBusinessSegmentCustom.trim()
    ) {
      setEditError(
        'Informe o segmento do negócio ao selecionar "Outro (especificar)".'
      );
      return;
    }

    const finalBusinessSegment =
      editRole === 'lojista'
        ? resolveFinalBusinessSegment(
            editBusinessSegmentOption,
            editBusinessSegmentCustom
          ) || null
        : null;

    setIsSavingEdit(true);
    try {
      await onEditProfile({
        profileId: editingProfile.id,
        name: editName.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        acceptsMarketing: editAcceptsMarketing,
        role: editRole,
        personType: editPersonType,
        documentNumber: editDocument,
        companyLegalName: editCompanyLegalName.trim(),
        businessSegment: finalBusinessSegment,
        approvalStatus: editStatus,
        accessPin: editAccessPin.trim() || undefined,
        pixKey: editPixKey.trim(),
        vehicleType: isDriverRole ? editVehicleType : null,
        propulsion: isDriverRole ? editPropulsion : null,
        bikeMaxRadiusKm:
          isDriverRole && editVehicleType === 'Bike'
            ? editBikeRadiusKm
            : null,
        hasEar: isDriverRole ? editHasEar : false,
        avatarUrl: editAvatarUrl.trim() || null,
        vehicleModel: isDriverRole ? editVehicleModel.trim() || null : null,
        vehicleColor: isDriverRole ? editVehicleColor.trim() || null : null,
        plate:
          isDriverRole && editVehicleType !== 'Bike'
            ? editPlate.trim().toUpperCase() || null
            : null,
      });
      setEditingProfile(null);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar cadastro no Supabase.'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingProfile) return;
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await onDeleteProfile(deletingProfile.id);
      setDeletingProfile(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir este usuário.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p] as const)),
    [profiles]
  );

  const orderById = useMemo(
    () => new Map(orders.map((o) => [o.id, o] as const)),
    [orders]
  );

  const ratingsSummary = useMemo(() => {
    const allStars = [
      ...ratings.map((r) => r.stars),
      ...customerRatings.map((r) => r.stars),
    ];
    if (allStars.length === 0) {
      return { count: 0, avg: 0, fiveStarCount: 0 };
    }
    const sum = allStars.reduce((acc, s) => acc + s, 0);
    const fiveStarCount = allStars.filter((s) => s === 5).length;
    return {
      count: allStars.length,
      avg: Number((sum / allStars.length).toFixed(1)),
      fiveStarCount,
    };
  }, [ratings, customerRatings]);

  const customerRatingStats = useMemo(() => {
    type Bucket = {
      key: string;
      customerId?: string;
      customerName: string;
      customerPhone?: string;
      sum: number;
      count: number;
      items: CustomerDeliveryRating[];
    };

    const byId = new Map<string, Bucket>();
    const byPhone = new Map<string, Bucket>();
    const byName = new Map<string, Bucket>();
    const summaries = new Map<string, Bucket>();

    const addToMap = (
      map: Map<string, Bucket>,
      key: string,
      item: CustomerDeliveryRating
    ) => {
      if (!key) return;
      const existing = map.get(key);
      if (existing) {
        existing.sum += item.stars;
        existing.count += 1;
        existing.items.push(item);
        if (!existing.customerId && item.customerId) {
          existing.customerId = item.customerId;
        }
        if (!existing.customerPhone && item.customerPhone) {
          existing.customerPhone = item.customerPhone;
        }
      } else {
        map.set(key, {
          key,
          customerId: item.customerId,
          customerName: item.customerName || 'Cliente',
          customerPhone: item.customerPhone,
          sum: item.stars,
          count: 1,
          items: [item],
        });
      }
    };

    for (const item of customerRatings) {
      if (item.customerId) {
        addToMap(byId, item.customerId, item);
      }
      const phoneDigits = onlyDigits(item.customerPhone || '');
      if (phoneDigits.length >= 8) {
        addToMap(byPhone, phoneDigits, item);
      }
      const normName = (item.customerName || '').trim().toLowerCase();
      if (normName) {
        addToMap(byName, normName, item);
      }

      const summaryKey =
        item.customerId ||
        (phoneDigits.length >= 8 ? `tel:${phoneDigits}` : `name:${normName || item.id}`);
      addToMap(summaries, summaryKey, item);
    }

    const clientSummaries = Array.from(summaries.values())
      .map((bucket) => ({
        key: bucket.key,
        customerId: bucket.customerId,
        customerName: bucket.customerName,
        customerPhone: bucket.customerPhone,
        avg: Number((bucket.sum / bucket.count).toFixed(2)),
        count: bucket.count,
        items: bucket.items,
      }))
      .sort((a, b) => b.count - a.count || b.avg - a.avg);

    return { byId, byPhone, byName, clientSummaries };
  }, [customerRatings]);

  const getEffectiveProfileRating = (profile: Profile) => {
    const mutualForProfile = ratings.filter((r) => r.toProfileId === profile.id);
    const phoneDigits = onlyDigits(profile.phone || '');
    const custBucket =
      customerRatingStats.byId.get(profile.id) ||
      (getProfileCategory(profile) === 'pf' && phoneDigits.length >= 8
        ? customerRatingStats.byPhone.get(phoneDigits)
        : undefined);

    const combinedCount = mutualForProfile.length + (custBucket?.count || 0);
    if (combinedCount > 0 && combinedCount >= (profile.ratingCount ?? 0)) {
      const combinedSum =
        mutualForProfile.reduce((acc, r) => acc + r.stars, 0) +
        (custBucket?.sum || 0);
      return {
        avg: Number((combinedSum / combinedCount).toFixed(2)),
        count: combinedCount,
      };
    }

    return {
      avg: profile.ratingAvg,
      count: profile.ratingCount,
    };
  };

  const getCustomerRatingForOrder = (order: Order) => {
    const cid = order.buyerId || order.storefrontOrder?.customerId;
    const phoneDigits = onlyDigits(
      order.buyerPhone || order.storefrontOrder?.customerPhone || ''
    );
    const cname = (order.storefrontOrder?.customerName || '').trim().toLowerCase();

    const bucket =
      (cid ? customerRatingStats.byId.get(cid) : undefined) ||
      (phoneDigits.length >= 8
        ? customerRatingStats.byPhone.get(phoneDigits)
        : undefined) ||
      (cname ? customerRatingStats.byName.get(cname) : undefined);

    if (bucket && bucket.count > 0) {
      return {
        avg: Number((bucket.sum / bucket.count).toFixed(2)),
        count: bucket.count,
      };
    }

    if (cid) {
      const matchedProfile = profileById.get(cid);
      if (matchedProfile && (matchedProfile.ratingCount ?? 0) > 0) {
        return {
          avg: matchedProfile.ratingAvg,
          count: matchedProfile.ratingCount,
        };
      }
    }

    return null;
  };

  const roleLabel = (profile: Profile) => {
    const cat = getProfileCategory(profile);
    if (cat === 'admin') return 'Administrador';
    if (cat === 'pf') return 'Pessoa Física (PF) · Entregas / Frete';
    if (cat === 'pj') return 'Lojista / Empresa (PJ)';
    if (profile.role === 'motorista') {
      return 'Motorista / Entregador (PF)';
    }
    return 'Entregador / Motorista (PF)';
  };

  const handleOpenCourierDocument = async (
    profile: Profile,
    doc: CourierDocumentFileMeta
  ) => {
    const key = `${profile.id}:${doc.docKey}`;
    setDocPreviewError(null);
    setLoadingDocKey(key);
    try {
      const signed = await createCourierDocumentSignedUrl(doc, 300);
      setSignedDocPreview({
        profileName: profile.businessName || profile.name,
        doc,
        url: signed.url,
        expiresInSeconds: signed.expiresInSeconds,
        isTemporarySignedUrl: signed.isTemporarySignedUrl,
      });
    } catch (err) {
      setDocPreviewError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o link seguro temporário do documento.'
      );
    } finally {
      setLoadingDocKey(null);
    }
  };

  const handleOneClickApproveCourier = async (profileId: string) => {
    setApprovingProfileId(profileId);
    try {
      await onUpdateApproval(profileId, 'Aprovado');
      if (viewingProfile?.id === profileId) {
        setViewingProfile((prev) =>
          prev
            ? {
                ...prev,
                approvalStatus: 'Aprovado',
                isVerified: true,
              }
            : null
        );
      }
    } finally {
      setApprovingProfileId(null);
    }
  };

  const renderProfileCard = (profile: Profile) => {
    const category = getProfileCategory(profile);
    const isPj = category === 'pj';
    const isPfSolicitante = category === 'pf';
    const isDriver = category === 'entregador';
    const courierDocsList = isDriver ? getOrderedCourierDocuments(profile) : [];

    const effectiveRating = getEffectiveProfileRating(profile);

    return (
      <article
        key={profile.id}
        className="rounded-xl border border-zinc-200 bg-white p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <CourierAvatar
              name={profile.businessName || profile.name}
              avatarUrl={profile.avatarUrl}
              variant={isPj ? 'store' : 'person'}
              size="md"
            />
            <h3 className="font-display text-base font-semibold text-zinc-900">
              {profile.businessName || profile.name}
            </h3>
            <RatingBadge avg={effectiveRating.avg} count={effectiveRating.count} />
            {isPfSolicitante && (
              <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                <User className="h-3 w-3" aria-hidden="true" />
                <span>Pessoa Física (PF)</span>
              </span>
            )}
            {isPj && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                <Store className="h-3 w-3" aria-hidden="true" />
                <span>Lojista / Empresa (PJ)</span>
              </span>
            )}
            {isDriver && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                <span>Entregador / Motorista (PF)</span>
              </span>
            )}
            {category === 'admin' && (
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <span>Admin</span>
              </span>
            )}
            <ApprovalStatusBadge status={profile.approvalStatus} />
            {isDriver && profile.isVerified && <VerifiedSealBadge compact />}
            {isDriver && profile.approvalStatus === 'Aprovado' && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                  profile.isOnline
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-zinc-200 bg-zinc-100 text-zinc-600'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    profile.isOnline ? 'bg-emerald-500' : 'bg-zinc-400'
                  }`}
                  aria-hidden="true"
                />
                <span>{profile.isOnline ? 'ONLINE' : 'OFFLINE'}</span>
              </span>
            )}
            {profile.propulsion && (
              <PropulsionTag propulsion={profile.propulsion} />
            )}
            {profile.acceptsMarketing ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <MailCheck className="h-3 w-3" aria-hidden="true" />
                <span>Recebe e-mails</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-500">
                <Mail className="h-3 w-3" aria-hidden="true" />
                <span>Não optou</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-3">
            <p>
              <span className="text-zinc-400">Perfil:</span>{' '}
              <strong className="font-medium text-zinc-800">
                {roleLabel(profile)}
              </strong>
            </p>
            <p>
              <span className="text-zinc-400">Responsável:</span>{' '}
              <span className="text-zinc-800">{profile.name}</span>
            </p>
            <p>
              <span className="text-zinc-400">
                {isPj ? 'CNPJ (PJ):' : 'CPF (PF):'}
              </span>{' '}
              <span className="font-mono text-zinc-800 tabular-nums">
                {formatCpfOrCnpj(
                  profile.documentNumber || profile.document,
                  isPj ? 'PJ' : 'PF'
                ) || 'Não informado'}
              </span>
            </p>
            {isPj && profile.companyLegalName && (
              <p>
                <span className="text-zinc-400">Razão Social:</span>{' '}
                <span className="text-zinc-800">{profile.companyLegalName}</span>
              </p>
            )}
            {profile.businessSegment && (
              <p>
                <span className="text-zinc-400">Segmento:</span>{' '}
                <span className="font-medium text-emerald-800">
                  {profile.businessSegment}
                </span>
              </p>
            )}
            <p>
              <span className="text-zinc-400">Telefone:</span>{' '}
              <span className="font-mono text-zinc-800">{profile.phone}</span>
            </p>
            <p>
              <span className="text-zinc-400">E-mail:</span>{' '}
              <span className="text-zinc-800">
                {profile.email || 'Não informado'}
              </span>
            </p>
            <p>
              <span className="text-zinc-400">Bairro POA:</span>{' '}
              <span className="text-zinc-800">{profile.neighborhood}</span>
            </p>
            <p>
              <span className="text-zinc-400">Cadastro:</span>{' '}
              <span className="font-mono text-zinc-800 tabular-nums">
                {formatDateTimeBR(profile.createdAt)}
              </span>
            </p>

            {profile.vehicleType && (
              <p>
                <span className="text-zinc-400">Veículo:</span>{' '}
                <span className="text-zinc-800">
                  {profile.vehicleType}
                  {formatVehicleModelAndColor(
                    profile.vehicleModel,
                    profile.vehicleColor
                  )
                    ? ` — ${formatVehicleModelAndColor(
                        profile.vehicleModel,
                        profile.vehicleColor
                      )}`
                    : ''}
                </span>
              </p>
            )}

            {isDriver && (
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-400">Placa:</span>
                {profile.vehicleType === 'Bike' ? (
                  <span className="text-zinc-800 font-medium">
                    Bicicleta (não exigida)
                  </span>
                ) : (
                  <VehiclePlateBadge plate={profile.plate} compact />
                )}
              </div>
            )}

            {isDriver && (
              <p>
                <span className="text-zinc-400">CNH / EAR:</span>{' '}
                <span className="font-mono text-zinc-800">
                  {profile.cnhNumber || 'Não informada'}
                </span>{' '}
                ·{' '}
                <span
                  className={
                    profile.hasEar
                      ? 'font-semibold text-emerald-700'
                      : 'text-zinc-600'
                  }
                >
                  {profile.hasEar ? 'EAR Confirmado' : 'Sem EAR'}
                </span>
              </p>
            )}

            {profile.pixKey && (
              <p>
                <span className="text-zinc-400">Chave Pix:</span>{' '}
                <span className="font-mono text-zinc-800">
                  {profile.pixKey}
                </span>
              </p>
            )}
          </div>

          {isDriver && courierDocsList.length > 0 && (
            <div className="rounded-lg border border-sky-200/80 bg-sky-50/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-sky-950">
                  <Lock className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                  <span>
                    Documentos Enviados ({courierDocsList.length}) · Bucket Privado
                  </span>
                </span>
                <span className="text-sky-800">
                  Clique para abrir via link seguro temporário (5 min)
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {courierDocsList.map((doc) => {
                  const key = `${profile.id}:${doc.docKey}`;
                  const isBusy = loadingDocKey === key;
                  return (
                    <button
                      key={doc.docKey}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenCourierDocument(profile, doc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100/70 disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2
                          className="h-3 w-3 animate-spin text-sky-700"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          className="h-3 w-3 text-sky-700"
                          aria-hidden="true"
                        />
                      )}
                      <span>{doc.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* View Details + Approval / Block + Edit & Delete Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setViewingProfile(profile)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
            <span>Detalhes</span>
          </button>
          {profile.approvalStatus !== 'Aprovado' && (
            <button
              type="button"
              disabled={approvingProfileId === profile.id}
              onClick={() => void handleOneClickApproveCourier(profile.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {approvingProfileId === profile.id
                  ? 'Aprovando...'
                  : isDriver
                  ? 'Aprovar e Verificar'
                  : 'Aprovar'}
              </span>
            </button>
          )}
          {profile.approvalStatus !== 'Bloqueado' &&
            profile.id !== currentAdminId && (
              <button
                type="button"
                onClick={() => onUpdateApproval(profile.id, 'Bloqueado')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap"
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bloquear</span>
              </button>
            )}
          <button
            type="button"
            onClick={() => openEditModal(profile)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />
            <span>Editar</span>
          </button>
          {profile.id === currentAdminId ? (
            <span
              title="Não é possível excluir o próprio usuário Admin logado"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-2 text-[11px] font-medium text-zinc-400 whitespace-nowrap cursor-not-allowed"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Protegido</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setDeletingProfile(profile);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excluir</span>
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-8">
      {/* Header & Official Brand */}
      <section className="flex flex-col gap-4 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <RotaJustaLogo variant="navbar" />
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
            Painel Administrativo
          </h1>
          <p className="text-sm text-zinc-600 max-w-2xl">
            Seções organizadas por área para aprovações de cadastros PF/PJ,
            pedidos em curso, entregadores, financeiro e avaliações.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isDatabaseEmpty && (
            <button
              type="button"
              disabled={isSeeding}
              onClick={onSeedTestData}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isSeeding
                  ? 'Carregando...'
                  : 'Carregar Dados Iniciais de Teste no Supabase'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefreshData}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Atualizar do Supabase</span>
          </button>
        </div>
      </section>

      {/* Organized Top-Level Admin Tabs */}
      <div
        role="tablist"
        aria-label="Seções do Painel Administrativo"
        className="flex flex-wrap items-center gap-2 border-b border-zinc-200 pb-4"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'vip'}
          onClick={() => setAdminTab('vip')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'vip'
              ? 'bg-emerald-600 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Leads VIP</span>
          {pendingVipLeadsCount > 0 ? (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                adminTab === 'vip'
                  ? 'bg-white text-emerald-700'
                  : 'bg-amber-500 text-white'
              }`}
            >
              {pendingVipLeadsCount}
            </span>
          ) : (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                adminTab === 'vip'
                  ? 'bg-white/20 text-white'
                  : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              {vipLeadProfiles.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'cadastros'}
          onClick={() => setAdminTab('cadastros')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'cadastros'
              ? 'bg-zinc-900 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cadastros PF/PJ e Aprovações</span>
          {pendingCadastrosCount > 0 && (
            <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {pendingCadastrosCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'pedidos'}
          onClick={() => setAdminTab('pedidos')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'pedidos'
              ? 'bg-zinc-900 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <Truck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Pedidos / Entregas</span>
          {adminOrderCounts.inProgress > 0 && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                adminTab === 'pedidos'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-zinc-100 text-zinc-800'
              }`}
            >
              {adminOrderCounts.inProgress}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'entregadores'}
          onClick={() => setAdminTab('entregadores')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'entregadores'
              ? 'bg-zinc-900 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <Bike className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Entregadores</span>
          {pendingCouriersCount > 0 ? (
            <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {pendingCouriersCount}
            </span>
          ) : (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                adminTab === 'entregadores'
                  ? 'bg-white/15 text-zinc-200'
                  : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              {courierProfiles.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'financeiro'}
          onClick={() => setAdminTab('financeiro')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'financeiro'
              ? 'bg-emerald-600 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Financeiro &amp; Repasses</span>
          {financialSummary.pendingCount > 0 && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                adminTab === 'financeiro'
                  ? 'bg-white text-emerald-700'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {financialSummary.pendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={adminTab === 'avaliacoes'}
          onClick={() => setAdminTab('avaliacoes')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            adminTab === 'avaliacoes'
              ? 'bg-amber-500 text-white'
              : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <Star className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Avaliações (Estrelas)</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
              adminTab === 'avaliacoes'
                ? 'bg-white text-amber-800'
                : 'bg-amber-100 text-amber-900'
            }`}
          >
            {ratings.length + customerRatings.length}
          </span>
        </button>
      </div>

      {/* Admin KPI Strip */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5">
          <p className="text-xs font-medium text-amber-900">Aguardando Aprovação</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {pendingProfiles.length}
          </p>
          <p className="mt-1 text-xs text-amber-800/80">Fila de revisão manual</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Condutores Aprovados</p>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {approvedDriversCount}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <span
              className={`h-2 w-2 rounded-full ${
                onlineDriversCount > 0
                  ? 'bg-emerald-500 animate-pulse'
                  : 'bg-zinc-400'
              }`}
              aria-hidden="true"
            />
            <span>{onlineDriversCount} ONLINE agora em POA</span>
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Pedidos em Porto Alegre</p>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {orders.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {completedOrders.length} concluído(s)
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5">
          <p className="text-xs font-medium text-emerald-900">Desconto Bike/EV Aplicado</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {formatBRL(totalEvIncentive)}
          </p>
          <p className="mt-1 text-xs text-emerald-800">50% de desconto na taxa para bikes e elétricos</p>
        </div>
      </section>

      {adminTab === 'avaliacoes' ? (
        <section className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-xs font-medium text-zinc-500">
                Total de Avaliações
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
                {ratingsSummary.count}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Mútuas + avaliações rápidas de clientes
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
              <p className="text-xs font-medium text-amber-900">
                Média Geral da Rede
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
                {ratingsSummary.count > 0
                  ? `★ ${ratingsSummary.avg.toFixed(1)}`
                  : '—'}
              </p>
              <p className="mt-1 text-xs text-amber-800/80">
                Escala de 1 a 5 estrelas
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
              <p className="text-xs font-medium text-emerald-900">
                Notas Máximas (5 ★)
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {ratingsSummary.fiveStarCount}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                Excelência em entregas e coletas
              </p>
            </div>
          </div>

          {/* Avaliações Rápidas de Clientes pelos Entregadores (avaliacoes_entrega) */}
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Avaliações de Clientes pelos Entregadores
              </h2>
              <p className="text-xs text-zinc-500">
                Nota média dos clientes e feedbacks rápidos registrados após a confirmação da entrega.
              </p>
            </div>

            {customerRatingStats.clientSummaries.length > 0 && (
              <div className="flex flex-wrap gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
                {customerRatingStats.clientSummaries.map((summary) => (
                  <div
                    key={summary.key}
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-zinc-900">
                      {summary.customerName}
                    </span>
                    <RatingBadge
                      avg={summary.avg}
                      count={summary.count}
                      compact
                    />
                  </div>
                ))}
              </div>
            )}

            {customerRatings.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center space-y-1.5">
                <Star
                  className="mx-auto h-7 w-7 text-amber-500"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-zinc-900">
                  Nenhuma avaliação de cliente registrada ainda.
                </p>
                <p className="text-xs text-zinc-500">
                  Quando o entregador concluir uma entrega pelo código de 4 dígitos e avaliar o cliente, a nota aparecerá aqui.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white overflow-hidden">
                {customerRatings.map((item) => {
                  const linkedOrder = orderById.get(item.deliveryId);
                  const courierUser = profileById.get(item.courierId);
                  const matchedCustomer = item.customerId
                    ? profileById.get(item.customerId)
                    : undefined;
                  const custAvg = item.customerId
                    ? customerRatingStats.byId.get(item.customerId)
                    : undefined;

                  return (
                    <div
                      key={item.id}
                      className="p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-zinc-900">
                            {item.orderCode || linkedOrder?.code || 'Pedido'}
                          </span>
                          <span className="text-zinc-400">·</span>
                          <span className="font-medium text-zinc-700">
                            Entregador:{' '}
                            <strong className="text-zinc-900">
                              {item.courierName || courierUser?.name || 'Entregador'}
                            </strong>
                          </span>
                          <span className="text-zinc-400">→</span>
                          <span className="font-semibold text-emerald-800">
                            {matchedCustomer?.name || item.customerName}
                          </span>
                          {custAvg && (
                            <RatingBadge
                              avg={Number((custAvg.sum / custAvg.count).toFixed(2))}
                              count={custAvg.count}
                              compact
                            />
                          )}
                        </div>

                        {item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {item.tags.map((tag) => {
                              const isNegative =
                                tag === 'Demora para atender' ||
                                tag === 'Endereço confuso' ||
                                tag === 'Dificuldade com código';
                              return (
                                <span
                                  key={tag}
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                    isNegative
                                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  }`}
                                >
                                  {tag}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {item.comment && (
                          <p className="text-xs text-zinc-700 italic">
                            &ldquo;{item.comment}&rdquo;
                          </p>
                        )}

                        <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
                          {formatDateTimeBR(item.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {[1, 2, 3, 4, 5].map((starVal) => (
                          <Star
                            key={starVal}
                            className={`h-4 w-4 ${
                              starVal <= item.stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-zinc-200'
                            }`}
                            aria-hidden="true"
                          />
                        ))}
                        <span className="ml-1 font-mono text-xs font-bold text-zinc-900">
                          {item.stars}/5
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Histórico de Avaliações Mútuas
              </h2>
              <p className="text-xs text-zinc-500">
                Notas trocadas entre Lojistas/PF e Entregadores após entregas concluídas.
              </p>
            </div>

            {ratings.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
                <Star
                  className="mx-auto h-8 w-8 text-amber-500"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-zinc-900">
                  Nenhuma avaliação registrada ainda.
                </p>
                <p className="text-xs text-zinc-500">
                  Assim que pedidos forem concluídos e avaliados por lojistas ou
                  entregadores, as notas aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white overflow-hidden">
                {ratings.map((item) => {
                  const fromUser = profileById.get(item.fromProfileId);
                  const toUser = profileById.get(item.toProfileId);
                  const linkedOrder = orderById.get(item.deliveryId);

                  return (
                    <div
                      key={item.id}
                      className="p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-zinc-900">
                            {linkedOrder?.code || 'Pedido'}
                          </span>
                          <span className="text-zinc-400">·</span>
                          <span className="font-medium text-zinc-800">
                            {fromUser?.name || 'Usuário'}
                          </span>
                          <span className="text-zinc-400">avaliou</span>
                          <span className="font-semibold text-emerald-800">
                            {toUser?.name || 'Usuário'}
                          </span>
                          {toUser && (
                            <RatingBadge
                              avg={toUser.ratingAvg}
                              count={toUser.ratingCount}
                              compact
                            />
                          )}
                        </div>
                        {item.comment ? (
                          <p className="text-xs text-zinc-700 italic">
                            &ldquo;{item.comment}&rdquo;
                          </p>
                        ) : (
                          <p className="text-xs text-zinc-400">
                            Sem comentário adicional
                          </p>
                        )}
                        <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
                          {formatDateTimeBR(item.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {[1, 2, 3, 4, 5].map((starVal) => (
                          <Star
                            key={starVal}
                            className={`h-4 w-4 ${
                              starVal <= item.stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-zinc-200'
                            }`}
                            aria-hidden="true"
                          />
                        ))}
                        <span className="ml-1 font-mono text-xs font-bold text-zinc-900">
                          {item.stars}/5
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : adminTab === 'financeiro' ? (
        <div className="space-y-6">
          {/* Chave Pix Oficial RotaJusta */}
          <form
            onSubmit={handleSaveOfficialPix}
            className="rounded-xl border border-emerald-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-zinc-900">
                  Chave Pix Oficial do RotaJusta
                </h2>
              </div>
              <span className="text-xs text-zinc-500">
                Exibida para lojistas que escolherem &ldquo;Pix para Plataforma RotaJusta&rdquo;
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-end">
              <div className="sm:col-span-3">
                <label
                  htmlFor="admin-pix-type"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Tipo de Chave Pix
                </label>
                <select
                  id="admin-pix-type"
                  value={officialPixType}
                  onChange={(e) => setOfficialPixType(e.target.value as PixKeyType)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                >
                  {PIX_KEY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="admin-pix-key"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Chave Pix Oficial (salva no perfil Admin)
                </label>
                <input
                  id="admin-pix-key"
                  type="text"
                  value={officialPixInput}
                  onChange={(e) => setOfficialPixInput(e.target.value)}
                  placeholder={getPixKeyPlaceholder(officialPixType)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={isSavingOfficialPix}
                  className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {isSavingOfficialPix ? 'Salvando...' : 'Salvar Chave Pix Oficial'}
                </button>
              </div>
            </div>

            {officialPixMsg && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                {officialPixMsg}
              </p>
            )}
          </form>

          {/* Custody & Split Summary Cards (Asaas Custody Flow) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-900">
                Custódia &amp; Split de Pagamentos (Asaas)
              </h2>
              <span className="text-xs text-zinc-500">
                {custodySummary.awaitingPixCount} pedido(s) aguardando pagamento PIX
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                <p className="text-xs font-semibold text-sky-900">
                  Em Custódia (Aguardando Entrega)
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-sky-900 tabular-nums">
                  {formatBRL(custodySummary.emCustodiaTotal)}
                </p>
                <p className="mt-1 text-xs text-sky-800/90">
                  {custodySummary.inCustodyCount} pedido(s) retido(s) até código de 4 dígitos
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="text-xs font-semibold text-emerald-900">
                  Liberado (Loja + Entregador)
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {formatBRL(custodySummary.liberadoLojaEntregadorTotal)}
                </p>
                <p className="mt-1 text-xs text-emerald-800">
                  {custodySummary.releasedSplitCount} split(s) liberado(s) na entrega
                </p>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-4">
                <p className="text-xs font-semibold text-zinc-700">
                  Comissão Rota Justa
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-zinc-900 tabular-nums">
                  {formatBRL(custodySummary.comissaoRotaJustaTotal)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Previsto em custódia:{' '}
                  <span className="font-mono font-semibold text-zinc-800">
                    {formatBRL(custodySummary.comissaoPrevistaCustodia)}
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Active Custody Queue & Admin PIX Simulation */}
          {custodySummary.custodyQueueOrders.length > 0 && (
            <section className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 sm:p-5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-zinc-900">
                    Pagamentos PIX &amp; Custódia Ativa
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Pedidos aguardando PIX ou retidos em custódia aguardando o código de 4 dígitos no ato da entrega.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {custodySummary.custodyQueueOrders.map((order) => {
                  const storePayout =
                    order.storePayout ?? order.storefrontOrder?.productsSubtotal ?? 0;
                  const courierSplit =
                    order.courierSplitPayout ??
                    order.netCourierPayout ??
                    order.basePayout;
                  const commission =
                    order.platformCommission ??
                    order.appliedPlatformFee ??
                    order.standardPlatformFee;
                  const effectiveCustody =
                    order.financialStatus ||
                    (order.paymentStatus === 'pago_lojista'
                      ? 'retido_em_custodia'
                      : 'aguardando_pagamento');

                  return (
                    <article
                      key={`custody-${order.id}`}
                      className="rounded-xl border border-zinc-200 bg-white p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-zinc-900">
                            {order.code}
                          </span>
                          <span className="text-zinc-500">·</span>
                          <span className="font-medium text-zinc-800">
                            {order.merchantName}
                          </span>
                          <OrderStatusBadge status={order.status} />
                          <FinancialCustodyBadge status={effectiveCustody} compact />
                          {order.confirmationCode && (
                            <span className="print:hidden rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-800">
                              Cód. Cliente: {order.confirmationCode}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
                          {storePayout > 0 && (
                            <span>
                              Loja:{' '}
                              <strong className="font-mono text-zinc-900 tabular-nums">
                                {formatBRL(storePayout)}
                              </strong>
                            </span>
                          )}
                          <span>
                            Entregador:{' '}
                            <strong className="font-mono text-emerald-700 tabular-nums">
                              {formatBRL(courierSplit)}
                            </strong>
                          </span>
                          <span>
                            Comissão:{' '}
                            <strong className="font-mono text-zinc-900 tabular-nums">
                              {formatBRL(commission)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {onSimulatePixCustody &&
                        effectiveCustody === 'aguardando_pagamento' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={simulatingCustodyOrderId === order.id}
                              onClick={() => void handleSimulatePixCustodyClick(order.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap"
                            >
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {simulatingCustodyOrderId === order.id
                                  ? 'Simulando PIX...'
                                  : 'Simular Pagamento PIX'}
                              </span>
                            </button>
                          </div>
                        )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Legacy Repasses Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-xs font-medium text-zinc-500">
                Movimentado (Concluídas)
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-zinc-900 tabular-nums">
                {formatBRL(financialSummary.totalGross)}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Taxa plataforma retida:{' '}
                <span className="font-mono font-medium text-zinc-800">
                  {formatBRL(financialSummary.totalPlatformFees)}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
              <p className="text-xs font-medium text-amber-900">
                Pendentes de Repasse / Pix
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-amber-800 tabular-nums">
                {formatBRL(financialSummary.pendingRepasseAmount)}
              </p>
              <p className="mt-1 text-xs text-amber-800/80">
                {financialSummary.pendingCount} entrega(s) concluída(s) aguardando
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
              <p className="text-xs font-medium text-emerald-900">
                Repasses Concluídos
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(financialSummary.settledAmount)}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                {financialSummary.settledCount} repasse(s) marcado(s) como pago(s)
              </p>
            </div>
          </div>

          {/* Completed Orders Repasses List */}
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-zinc-900">
                  Financeiro &amp; Repasses (Entregas Concluídas)
                </h2>
                <p className="text-xs text-zinc-500">
                  Copie a Chave Pix do entregador para efetuar o repasse e marque como
                  concluído no Supabase.
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 overflow-x-auto">
                {(
                  [
                    { value: 'Todos', label: 'Todos' },
                    { value: 'pendente_pagamento', label: 'Aguardando Pix' },
                    { value: 'pago_lojista', label: 'Pix Confirmado' },
                    { value: 'repassado', label: 'Repassado' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setPaymentFilter(item.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      paymentFilter === item.value
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredCompletedOrders.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
                <Wallet
                  className="mx-auto h-8 w-8 text-emerald-600"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-zinc-900">
                  Nenhuma entrega concluída para esse filtro financeiro.
                </p>
                <p className="text-xs text-zinc-500">
                  Assim que uma entrega for finalizada no Mural do Entregador, ela
                  aparecerá aqui para conciliação Pix.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCompletedOrders.map((order) => {
                  const courierProfile = order.assignedCourierId
                    ? profiles.find((p) => p.id === order.assignedCourierId)
                    : undefined;
                  const courierPix =
                    order.assignedCourierPixKey || courierProfile?.pixKey;
                  const netPayout = order.netCourierPayout ?? order.basePayout;
                  const fee =
                    order.appliedPlatformFee ?? order.standardPlatformFee;

                  return (
                    <article
                      key={order.id}
                      className="rounded-xl border border-zinc-200 bg-white p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-zinc-900">
                            {order.code}
                          </span>
                          <span className="text-zinc-400">·</span>
                          <span className="font-medium text-zinc-800">
                            {order.pickupNeighborhood} →{' '}
                            {order.destinationNeighborhood}
                          </span>
                          <FinancialCustodyBadge status={order.financialStatus} compact />
                          <PaymentStatusBadge status={order.paymentStatus} compact />
                          <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
                            {formatPaymentMethodLabel(order.paymentMethod)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-600">
                          <span>
                            Entregador:{' '}
                            <strong className="text-zinc-900">
                              {order.assignedCourierName || 'Condutor'}
                            </strong>
                          </span>
                          {order.assignedCourierPropulsion && (
                            <PropulsionTag
                              propulsion={order.assignedCourierPropulsion}
                            />
                          )}
                          <span>
                            Total:{' '}
                            <strong className="font-mono text-zinc-900">
                              {formatBRL(order.grossTotal)}
                            </strong>
                          </span>
                          <span>
                            Repasse:{' '}
                            <strong className="font-mono text-emerald-700">
                              {formatBRL(netPayout)}
                            </strong>
                          </span>
                          <span>
                            Taxa app:{' '}
                            <strong className="font-mono text-zinc-900">
                              {formatBRL(fee)}
                            </strong>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-zinc-500">Chave Pix do condutor:</span>
                          {courierPix ? (
                            <>
                              <code className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono font-semibold text-zinc-900">
                                {courierPix}
                              </code>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyCourierPix(order.id, courierPix)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50"
                              >
                                {copiedPixId === order.id ? (
                                  <>
                                    <Check
                                      className="h-3 w-3 text-emerald-600"
                                      aria-hidden="true"
                                    />
                                    <span>Copiada</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                    <span>Copiar Pix</span>
                                  </>
                                )}
                              </button>
                            </>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              Não cadastrada
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {order.paymentStatus !== 'repassado' ? (
                          <button
                            type="button"
                            disabled={processingRepasseId === order.id}
                            onClick={() => void handleRepasseClick(order.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {processingRepasseId === order.id
                                ? 'Atualizando...'
                                : 'Marcar Repasse Concluído'}
                            </span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Repasse Finalizado</span>
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : adminTab === 'vip' ? (
        /* TAB: Gestão de Leads VIP (Pré-cadastro da Tela Inicial) */
        <section className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Gestão de Leads VIP (Pré-Cadastro)
              </h2>
              <p className="text-xs text-zinc-500">
                Revise CPF/CNPJ, perfil e WhatsApp dos pré-cadastrados, libere o acesso e envie o convite exclusivo de ativação.
              </p>
            </div>

            <div className="relative w-full lg:w-80">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={vipSearch}
                onChange={(e) => setVipSearch(e.target.value)}
                placeholder="Buscar por nome, CPF/CNPJ, WhatsApp ou perfil..."
                className="w-full rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 overflow-x-auto w-fit max-w-full">
            {(
              [
                { value: 'Todos', label: `Todos (${vipLeadProfiles.length})` },
                {
                  value: 'pendente',
                  label: `Pendentes (${pendingVipLeadsCount})`,
                },
                {
                  value: 'liberado',
                  label: `Liberados (${releasedVipLeadsCount})`,
                },
              ] as const
            ).map((st) => (
              <button
                key={st.value}
                type="button"
                onClick={() => setVipStatusFilter(st.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  vipStatusFilter === st.value
                    ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {filteredVipLeads.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
              <Sparkles
                className="mx-auto h-8 w-8 text-emerald-600"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-zinc-900">
                Nenhum lead VIP encontrado para os filtros selecionados.
              </p>
              <p className="text-xs text-zinc-500">
                Novos cadastros realizados no formulário VIP da tela inicial aparecerão aqui automaticamente.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredVipLeads.map((lead) => {
                const leadStatus = lead.vipStatus || 'pendente';
                const isReleased = leadStatus === 'liberado';
                const formattedDoc =
                  formatSmartCpfOrCnpjMask(
                    lead.documentNumber || lead.document || ''
                  ) || 'Não informado';
                const profileLabel =
                  lead.vipProfileLabel ||
                  (lead.role === 'entregador'
                    ? 'Motorista / Entregador'
                    : lead.personType === 'PJ'
                    ? 'Lojista / Empresa'
                    : 'Cliente / Mudança');
                const inviteUrl = `https://userotajusta.com.br/?convite=${
                  lead.vipToken || ''
                }`;
                const whatsappMessage = `Olá ${lead.name}! Seu acesso VIP ao Rota Justa foi liberado. Conclua seu cadastro agora pelo link: ${inviteUrl}`;
                const whatsappHref = buildWhatsAppUrl({
                  phone: lead.phone,
                  message: whatsappMessage,
                });

                return (
                  <article
                    key={lead.id}
                    className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-2.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-semibold text-zinc-900">
                          {lead.name}
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-semibold text-zinc-800">
                          {lead.role === 'entregador' ? (
                            <Bike className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          ) : lead.personType === 'PJ' ? (
                            <Store className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <User className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          )}
                          <span>{profileLabel}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                            isReleased
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {isReleased ? 'liberado' : 'pendente'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-4">
                        <p>
                          <span className="text-zinc-400">Telefone / WhatsApp:</span>{' '}
                          <span className="font-mono font-medium text-zinc-900">
                            {lead.phone}
                          </span>
                        </p>
                        <p>
                          <span className="text-zinc-400">CPF / CNPJ:</span>{' '}
                          <span className="font-mono font-medium text-zinc-900 tabular-nums">
                            {formattedDoc}
                          </span>
                        </p>
                        <p>
                          <span className="text-zinc-400">Perfil:</span>{' '}
                          <span className="font-semibold text-zinc-900">
                            {profileLabel}
                          </span>
                        </p>
                        <p>
                          <span className="text-zinc-400">Cadastro:</span>{' '}
                          <span className="font-mono text-zinc-800 tabular-nums">
                            {formatDateTimeBR(lead.createdAt)}
                          </span>
                        </p>
                      </div>

                      {lead.vipToken && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                          <span className="inline-flex items-center gap-1 font-mono bg-zinc-100 border border-zinc-200 rounded px-2 py-0.5 text-zinc-700">
                            <KeyRound className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                            <span>Token: {lead.vipToken}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isReleased ? (
                        <button
                          type="button"
                          disabled={releasingVipId === lead.id}
                          onClick={() => void handleReleaseVipClick(lead.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {releasingVipId === lead.id
                              ? 'Liberando...'
                              : 'Liberar Acesso'}
                          </span>
                        </button>
                      ) : (
                        <>
                          <a
                            href={whatsappHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
                          >
                            <MessageCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Enviar convite no WhatsApp</span>
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyVipInviteUrl(lead.id, inviteUrl)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {copiedVipTokenId === lead.id
                                ? 'Link copiado!'
                                : 'Copiar link'}
                            </span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setDeletingProfile(lead);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : adminTab === 'cadastros' ? (
        /* TAB: Cadastros PF/PJ e Aprovações */
        <section className="space-y-4">
          {pendingVipLeadsCount > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Há{' '}
                <strong className="font-mono">{pendingVipLeadsCount}</strong>{' '}
                lead(s) VIP aguardando liberação de acesso na aba{' '}
                <strong>Leads VIP</strong>.
              </span>
              <button
                type="button"
                onClick={() => {
                  setAdminTab('vip');
                  setVipStatusFilter('pendente');
                }}
                className="self-start sm:self-auto rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
              >
                Gerenciar Leads VIP →
              </button>
            </div>
          )}
          {pendingCouriersCount > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Há{' '}
                <strong className="font-mono">{pendingCouriersCount}</strong>{' '}
                entregador(es) aguardando validação/aprovação na aba{' '}
                <strong>Entregadores</strong>.
              </span>
              <button
                type="button"
                onClick={() => {
                  setAdminTab('entregadores');
                  setCourierStatusFilter(
                    courierStatusCounts.inAnalysis > 0
                      ? 'Em Análise de Documentos'
                      : 'Aguardando Aprovação'
                  );
                }}
                className="self-start sm:self-auto rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                Revisar Entregadores Pendentes →
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Cadastros PF/PJ e Aprovações
              </h2>
              <p className="text-xs text-zinc-500">
                Aprove contas Pessoa Jurídica (PJ/CNPJ) para liberar a vitrine local e gerencie contas Pessoa Física (PF).
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleExportAuthorizedEmails}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Exportar Lista de E-mails Autorizados (CSV)</span>
                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-700 border border-emerald-200">
                  {marketingOptInCount}
                </span>
              </button>

              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={profileSearch}
                  onChange={(e) => setProfileSearch(e.target.value)}
                  placeholder="Buscar por nome, loja, e-mail, CPF, CNPJ..."
                  className="w-full rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {exportCsvFeedback && (
            <div
              className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium ${
                exportCsvFeedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <span>{exportCsvFeedback.text}</span>
              <button
                type="button"
                onClick={() => setExportCsvFeedback(null)}
                aria-label="Fechar aviso de exportação"
                className="rounded p-0.5 hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* PF / PJ Filter + Approval Status Filter */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 overflow-x-auto">
              {(
                [
                  {
                    value: 'Todos',
                    label: `Todos PF/PJ (${cadastrosCategoryCounts.all})`,
                  },
                  {
                    value: 'PJ',
                    label: `Lojistas / PJ (${cadastrosCategoryCounts.pj})`,
                  },
                  {
                    value: 'PF',
                    label: `Pessoa Física / PF (${cadastrosCategoryCounts.pf})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setCadastrosTypeFilter(tab.value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    cadastrosTypeFilter === tab.value
                      ? 'bg-zinc-900 text-white shadow-xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 overflow-x-auto">
              {(
                [
                  { value: 'Todos', label: `Todos (${cadastrosStatusCounts.all})` },
                  {
                    value: 'Aguardando Aprovação',
                    label: `Pendentes (${cadastrosStatusCounts.pending})`,
                  },
                  {
                    value: 'Aprovado',
                    label: `Aprovados (${cadastrosStatusCounts.approved})`,
                  },
                  {
                    value: 'Bloqueado',
                    label: `Bloqueados (${cadastrosStatusCounts.blocked})`,
                  },
                ] as const
              ).map((st) => (
                <button
                  key={st.value}
                  type="button"
                  onClick={() => setStatusFilter(st.value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st.value
                      ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {filteredCadastrosProfiles.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
              <ShieldCheck
                className="mx-auto h-8 w-8 text-emerald-600"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-zinc-900">
                Nenhum cadastro PF/PJ encontrado para os filtros selecionados.
              </p>
              <p className="text-xs text-zinc-500">
                Ajuste o filtro de tipo de pessoa, status ou busca para visualizar outros cadastros.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredCadastrosProfiles.map((profile) =>
                renderProfileCard(profile)
              )}
            </div>
          )}
        </section>
      ) : adminTab === 'entregadores' ? (
        /* TAB: Entregadores e Motoristas */
        <section className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Entregadores e Motoristas
              </h2>
              <p className="text-xs text-zinc-500">
                Aprove novos condutores, acompanhe disponibilidade ONLINE/OFFLINE, placas, veículos e CNH/EAR.
              </p>
            </div>

            <div className="relative w-full lg:w-80">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={courierSearch}
                onChange={(e) => setCourierSearch(e.target.value)}
                placeholder="Buscar entregador, veículo, placa ou CPF..."
                className="w-full rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 overflow-x-auto w-fit max-w-full">
            {(
              [
                { value: 'Todos', label: `Todos (${courierStatusCounts.all})` },
                {
                  value: 'Em Análise de Documentos',
                  label: `Em Análise de Docs (${courierStatusCounts.inAnalysis})`,
                },
                {
                  value: 'Aguardando Aprovação',
                  label: `Pendentes (${courierStatusCounts.pending})`,
                },
                {
                  value: 'Online',
                  label: `Online Agora (${courierStatusCounts.online})`,
                },
                {
                  value: 'Aprovado',
                  label: `Aprovados (${courierStatusCounts.approved})`,
                },
                {
                  value: 'Bloqueado',
                  label: `Bloqueados (${courierStatusCounts.blocked})`,
                },
              ] as const
            ).map((st) => (
              <button
                key={st.value}
                type="button"
                onClick={() => setCourierStatusFilter(st.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  courierStatusFilter === st.value
                    ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {docPreviewError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 flex items-center justify-between gap-2">
              <span>{docPreviewError}</span>
              <button
                type="button"
                onClick={() => setDocPreviewError(null)}
                className="rounded p-0.5 hover:bg-red-100"
                aria-label="Fechar erro"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {filteredCourierProfiles.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center space-y-2">
              <Bike
                className="mx-auto h-8 w-8 text-emerald-600"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-zinc-900">
                Nenhum entregador encontrado para os filtros selecionados.
              </p>
              <p className="text-xs text-zinc-500">
                Ajuste o filtro ou a busca para visualizar os entregadores cadastrados.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredCourierProfiles.map((profile) =>
                renderProfileCard(profile)
              )}
            </div>
          )}
        </section>
      ) : (
        /* TAB: Pedidos / Entregas */
        <section className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <div>
              <h2 className="font-display text-xl font-semibold text-zinc-900">
                Pedidos e Corridas em Porto Alegre
              </h2>
              <p className="text-xs text-zinc-500">
                Separação clara entre entregas em andamento e corridas finalizadas.
              </p>
            </div>

            {/* Abas Em curso vs Finalizados */}
            <div
              role="tablist"
              aria-label="Filtrar corridas por andamento"
              className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/80 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={orderScopeTab === 'em_curso'}
                onClick={() => setOrderScopeTab('em_curso')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  orderScopeTab === 'em_curso'
                    ? 'bg-zinc-950 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                <span>Em curso</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    orderScopeTab === 'em_curso'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {adminOrderCounts.inProgress}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={orderScopeTab === 'finalizados'}
                onClick={() => setOrderScopeTab('finalizados')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  orderScopeTab === 'finalizados'
                    ? 'bg-zinc-950 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                <span>Finalizados</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    orderScopeTab === 'finalizados'
                      ? 'bg-white/15 text-zinc-200'
                      : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {adminOrderCounts.finished}
                </span>
              </button>
            </div>
          </div>

          <div className="relative w-full lg:w-80">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Buscar por código #RS-XXXX, bairro ou nome..."
              aria-label="Buscar corridas por código #RS-XXXX, bairro ou usuário"
              className="w-full rounded-lg border border-zinc-300 bg-white pl-8 pr-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        {filteredAdminOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-10 text-center text-xs text-zinc-500">
            {orderSearch.trim()
              ? `Nenhuma corrida encontrada em "${
                  orderScopeTab === 'em_curso' ? 'Em curso' : 'Finalizados'
                }" para "${orderSearch}".`
              : orderScopeTab === 'em_curso'
              ? 'Nenhum pedido em curso no momento.'
              : 'Nenhum pedido finalizado ou cancelado ainda.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredAdminOrders.map((order) => {
              const isExpanded = expandedAdminOrderId === order.id;
              const isEv = hasCleanMobilityDiscount(
                order.assignedCourierPropulsion,
                order.assignedCourierVehicleType
              );
              const customerDisplay =
                order.storefrontOrder?.customerName ||
                order.destinationNeighborhood;
              const customerOrderRating = getCustomerRatingForOrder(order);
              const collectedTime = formatShortTimeBR(order.collectedAt);

              return (
                <article
                  key={order.id}
                  className={`rounded-xl border bg-white p-4 transition-colors ${
                    order.status === 'Coletado / Retirado'
                      ? 'border-indigo-200 bg-indigo-50/20'
                      : 'border-zinc-200'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-xs font-bold text-zinc-950">
                          {order.code}
                        </span>
                        <span className="truncate text-sm font-semibold text-zinc-950">
                          {order.merchantName}
                        </span>
                        <span className="text-xs text-zinc-400">→</span>
                        <span className="truncate text-xs font-medium text-zinc-700">
                          {customerDisplay}
                        </span>
                        {customerOrderRating && (
                          <RatingBadge
                            avg={customerOrderRating.avg}
                            count={customerOrderRating.count}
                            compact
                          />
                        )}
                        <OrderStatusBadge
                          status={order.status}
                          timestamp={
                            order.status === 'Coletado / Retirado'
                              ? order.collectedAt
                              : undefined
                          }
                        />
                        <FinancialCustodyBadge
                          status={order.financialStatus}
                          compact
                        />
                        {order.confirmationCode && (
                          <span className="print:hidden inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900 tabular-nums">
                            <span>Cód. Entrega:</span>
                            <strong className="tracking-wider">
                              {order.confirmationCode}
                            </strong>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-zinc-600">
                        {getOrderShortSummary(order)} ·{' '}
                        <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                          {formatBRL(order.grossTotal)}
                        </span>
                        {order.assignedCourierName
                          ? ` · Entregador: ${order.assignedCourierName}`
                          : ' · Aguardando entregador'}
                        {order.status === 'Coletado / Retirado' && collectedTime
                          ? ` · Retirado às ${collectedTime}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onSimulatePixCustody &&
                        order.status !== 'Cancelado' &&
                        (order.financialStatus || 'aguardando_pagamento') ===
                          'aguardando_pagamento' &&
                        order.paymentStatus !== 'pago_lojista' &&
                        order.paymentStatus !== 'repassado' && (
                          <button
                            type="button"
                            disabled={simulatingCustodyOrderId === order.id}
                            onClick={() => void handleSimulatePixCustodyClick(order.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap"
                          >
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {simulatingCustodyOrderId === order.id
                                ? 'Simulando...'
                                : 'Simular Pagamento PIX'}
                            </span>
                          </button>
                        )}

                      {order.status === 'Em Rota' && onConfirmOrderCollected && (
                        <button
                          type="button"
                          disabled={collectingOrderId === order.id}
                          onClick={() => handleConfirmCollectedClick(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
                        >
                          <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {collectingOrderId === order.id
                              ? 'Confirmando...'
                              : 'Pedido coletado / retirado'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAdminOrderId((prev) =>
                            prev === order.id ? null : order.id
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 whitespace-nowrap"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Detalhes</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 grid gap-3 border-t border-zinc-100 pt-3 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          Modalidade e Trajeto
                        </p>
                        <p className="mt-0.5 font-medium text-zinc-800">
                          {order.type === 'rapida'
                            ? `Rápida (${order.distanceKm?.toLocaleString('pt-BR')} km)`
                            : order.type === 'frete'
                            ? `Frete Utilitário (${order.distanceKm?.toLocaleString('pt-BR')} km)`
                            : `Rota (${order.packageCount} pct)`}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {order.pickupNeighborhood} → {order.destinationNeighborhood}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          Entregador e Avaliação
                        </p>
                        {order.assignedCourierName ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-zinc-800">
                              {order.assignedCourierName}
                            </span>
                            <RatingBadge
                              avg={order.assignedCourierRatingAvg}
                              count={order.assignedCourierRatingCount}
                              compact
                            />
                            <PropulsionTag propulsion={order.assignedCourierPropulsion} />
                          </div>
                        ) : (
                          <p className="mt-0.5 text-zinc-400">Aguardando aceite</p>
                        )}
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          Split &amp; Taxa / Bônus EV
                        </p>
                        {isEv ? (
                          <p className="mt-0.5 font-mono font-medium text-emerald-700 tabular-nums">
                            Comissão{' '}
                            {formatBRL(
                              order.platformCommission ??
                                order.appliedPlatformFee ??
                                Number((order.standardPlatformFee * 0.5).toFixed(2))
                            )}{' '}
                            (-50% · +{formatBRL(order.evBonusApplied ?? 0)})
                          </p>
                        ) : (
                          <p className="mt-0.5 font-mono text-zinc-700 tabular-nums">
                            Comissão{' '}
                            {formatBRL(
                              order.platformCommission ??
                                order.appliedPlatformFee ??
                                order.standardPlatformFee
                            )}
                          </p>
                        )}
                        <p className="text-[11px] text-zinc-600 font-mono tabular-nums">
                          Entregador:{' '}
                          {formatBRL(
                            order.courierSplitPayout ??
                              order.netCourierPayout ??
                              order.basePayout
                          )}
                          {(order.storePayout ?? order.storefrontOrder?.productsSubtotal ?? 0) > 0
                            ? ` · Loja: ${formatBRL(
                                order.storePayout ??
                                  order.storefrontOrder?.productsSubtotal ??
                                  0
                              )}`
                            : ''}
                        </p>
                      </div>

                      <div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          Códigos e Horários
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-600 tabular-nums">
                          Criado em {formatDateTimeBR(order.createdAt)}
                        </p>
                        {order.confirmationCode && (
                          <div className="print:hidden mt-1 inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-900 tabular-nums">
                            <span>Código de Confirmação (4 dígitos):</span>
                            <strong className="font-mono text-xs font-black tracking-[0.18em] text-emerald-800">
                              {order.confirmationCode}
                            </strong>
                          </div>
                        )}
                        {order.collectedAt && (
                          <p className="text-[11px] font-medium text-indigo-700 tabular-nums">
                            Coletado em {formatDateTimeBR(order.collectedAt)}
                          </p>
                        )}
                        {order.stops.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {order.stops.map((st) => (
                              <span
                                key={st.id}
                                className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600"
                              >
                                {st.pickupCode || formatPickupCode(st.id)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Modal de Edição Completa de Usuário (Admin) */}
      {editingProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 p-4 overflow-y-auto"
          onClick={() => !isSavingEdit && setEditingProfile(null)}
        >
          <div
            className="my-auto w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 bg-zinc-50/70">
              <div>
                <h2
                  id="admin-edit-user-title"
                  className="font-display text-base font-bold text-zinc-900"
                >
                  Editar Cadastro no Supabase
                </h2>
                <p className="text-xs text-zinc-500">
                  Alterações aplicadas diretamente na tabela profiles.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingProfile(null)}
                aria-label="Fechar modal"
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleEditSubmit}
              className="p-5 space-y-4 max-h-[80vh] overflow-y-auto"
            >
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Nome / Loja
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Telefone / Usuário de Login
                  </label>
                  <input
                    type={editRole === 'admin' ? 'text' : 'tel'}
                    inputMode={editRole === 'admin' ? 'text' : 'numeric'}
                    maxLength={15}
                    required
                    value={editPhone}
                    onChange={(e) =>
                      setEditPhone(
                        editRole === 'admin'
                          ? formatLoginPhoneOrAdmin(e.target.value)
                          : formatPhoneMask(e.target.value)
                      )
                    }
                    placeholder={
                      editRole === 'admin'
                        ? '(51) 99999-0000 ou admin'
                        : '(51) 99999-0000'
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder:font-sans focus:border-emerald-600 focus:outline-none"
                  />
                  {editPhone.trim().length > 0 &&
                    !(
                      editRole === 'admin' &&
                      (editPhone.trim().toLowerCase() === 'admin' ||
                        /^[a-z]+$/.test(editPhone.trim().toLowerCase()))
                    ) &&
                    extractPhoneDigits(editPhone).length > 0 &&
                    !isValidBrPhone(editPhone) && (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        Informe DDD + número completo (10 ou 11 dígitos).
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="email@exemplo.com"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Chave Pix
                  </label>
                  <input
                    type="text"
                    value={editPixKey}
                    onChange={(e) => setEditPixKey(e.target.value)}
                    placeholder="CPF, telefone, e-mail ou aleatória"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Perfil (role)
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="lojista">
                      lojista (Pessoa Física PF ou Lojista PJ)
                    </option>
                    <option value="entregador">entregador</option>
                    <option value="motorista">motorista</option>
                    <option value="admin">admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Status de Acesso
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as ApprovalStatus)
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="Aprovado">aprovado</option>
                    <option value="Em Análise de Documentos">
                      em_analise_documentos
                    </option>
                    <option value="Aguardando Aprovação">pendente</option>
                    <option value="Bloqueado">bloqueado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Tipo de Pessoa
                  </label>
                  <select
                    value={editPersonType}
                    onChange={(e) => {
                      const next = e.target.value as PersonType;
                      setEditPersonType(next);
                      setEditDocument(
                        next === 'PJ'
                          ? formatCnpjMask(editDocument)
                          : formatCpfMask(editDocument)
                      );
                    }}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="PF">PF (Pessoa Física)</option>
                    <option value="PJ">PJ (Pessoa Jurídica)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {editPersonType === 'PJ' ? 'CNPJ' : 'CPF'} (document_number)
                  </label>
                  <input
                    type="text"
                    value={editDocument}
                    onChange={(e) =>
                      setEditDocument(
                        editPersonType === 'PJ'
                          ? formatCnpjMask(e.target.value)
                          : formatCpfMask(e.target.value)
                      )
                    }
                    placeholder={
                      editPersonType === 'PJ'
                        ? '00.000.000/0001-00'
                        : '000.000.000-00'
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {editPersonType === 'PJ' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Razão Social (PJ)
                    </label>
                    <input
                      type="text"
                      value={editCompanyLegalName}
                      onChange={(e) => setEditCompanyLegalName(e.target.value)}
                      placeholder="Razão social da empresa"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                )}

                {editRole === 'lojista' && (
                  <div className="sm:col-span-2">
                    <BusinessSegmentField
                      idPrefix="admin-edit"
                      selectedOption={editBusinessSegmentOption}
                      customText={editBusinessSegmentCustom}
                      onChangeSelectedOption={setEditBusinessSegmentOption}
                      onChangeCustomText={setEditBusinessSegmentCustom}
                      required={false}
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Novo PIN de Acesso (4 dígitos — deixe em branco para manter o atual)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={editAccessPin}
                    onChange={(e) =>
                      setEditAccessPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="•••• (opcional)"
                    className="w-full sm:w-56 rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 cursor-pointer text-xs text-zinc-800">
                    <input
                      type="checkbox"
                      checked={editAcceptsMarketing}
                      onChange={(e) => setEditAcceptsMarketing(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>
                      Optou por receber novidades e dicas operacionais por e-mail (LGPD)
                    </span>
                  </label>
                </div>
              </div>

              {/* Logomarca da Loja (PJ) ou Foto de Perfil (PF / Entregador / Admin) */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-800">
                  {editPersonType === 'PJ'
                    ? 'Logomarca da Loja (PJ)'
                    : 'Foto de Perfil'}
                </p>
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white p-3">
                  <CourierAvatar
                    name={editName || editingProfile.name}
                    avatarUrl={editAvatarUrl || undefined}
                    variant={editPersonType === 'PJ' ? 'store' : 'person'}
                    size="md"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">
                      <Camera
                        className="h-3.5 w-3.5 text-emerald-600"
                        aria-hidden="true"
                      />
                      <span>
                        {isCompressingEditAvatar
                          ? 'Enviando...'
                          : editAvatarUrl
                          ? editPersonType === 'PJ'
                            ? 'Trocar Logomarca'
                            : 'Trocar Foto'
                          : editPersonType === 'PJ'
                          ? 'Enviar Logomarca'
                          : 'Enviar Foto'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={isCompressingEditAvatar}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setIsCompressingEditAvatar(true);
                          setEditError(null);
                          try {
                            const publicUrl = await uploadImageToSupabaseStorage({
                              file,
                              folder: 'profiles',
                              ownerId: editingProfile.id,
                              maxWidth: editPersonType === 'PJ' ? 480 : 320,
                              quality: 0.8,
                            });
                            setEditAvatarUrl(publicUrl);
                          } catch (err) {
                            setEditError(
                              err instanceof Error
                                ? err.message
                                : 'Erro ao enviar imagem.'
                            );
                          } finally {
                            setIsCompressingEditAvatar(false);
                          }
                        }}
                      />
                    </label>
                    {editAvatarUrl && (
                      <button
                        type="button"
                        onClick={() => setEditAvatarUrl('')}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(editRole === 'entregador' || editRole === 'motorista') && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
                  <p className="text-xs font-semibold text-zinc-800">
                    Veículo, Placa e Propulsão
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Tipo de Veículo
                      </label>
                      <select
                        value={editVehicleType}
                        onChange={(e) =>
                          handleEditVehicleChange(e.target.value as VehicleType)
                        }
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      >
                        {VEHICLE_CATEGORIES.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Propulsão
                      </label>
                      <select
                        value={editPropulsion}
                        onChange={(e) =>
                          setEditPropulsion(e.target.value as PropulsionType)
                        }
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      >
                        {getPropulsionOptionsForVehicle(editVehicleType).map(
                          (p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>

                  <FipeVehicleFields
                    key={editingProfile.id}
                    idPrefix="admin-edit"
                    vehicleType={editVehicleType}
                    vehicleModel={editVehicleModel}
                    vehicleColor={editVehicleColor}
                    plate={editPlate}
                    onChangeVehicleModel={setEditVehicleModel}
                    onChangeVehicleColor={setEditVehicleColor}
                    onChangePlate={setEditPlate}
                    required={false}
                    plateRequired={false}
                  />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">

                    {editVehicleType === 'Bike' && (
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Raio máximo (Bike)
                        </label>
                        <select
                          value={
                            editBikeRadiusKm === null
                              ? 'unlimited'
                              : String(editBikeRadiusKm)
                          }
                          onChange={(e) =>
                            setEditBikeRadiusKm(
                              e.target.value === 'unlimited'
                                ? null
                                : Number(e.target.value)
                            )
                          }
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        >
                          {BIKE_RADIUS_OPTIONS.map((opt) => (
                            <option
                              key={opt.shortLabel}
                              value={
                                opt.value === null
                                  ? 'unlimited'
                                  : String(opt.value)
                              }
                            >
                              {opt.fullLabel}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-xs text-zinc-800 pt-2 sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={editHasEar}
                        onChange={(e) => setEditHasEar(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <span>CNH com EAR confirmado</span>
                    </label>
                  </div>
                </div>
              )}

              {editError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {editError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => setEditingProfile(null)}
                  className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {isSavingEdit ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Visualização de Detalhes do Usuário */}
      {viewingProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-view-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 p-4 overflow-y-auto"
          onClick={() => setViewingProfile(null)}
        >
          <div
            className="my-auto w-full max-w-xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 bg-zinc-50/70">
              <div className="flex items-center gap-3">
                <CourierAvatar
                  name={viewingProfile.businessName || viewingProfile.name}
                  avatarUrl={viewingProfile.avatarUrl}
                  variant={
                    getProfileCategory(viewingProfile) === 'pj'
                      ? 'store'
                      : 'person'
                  }
                  size="md"
                />
                <div className="space-y-0.5">
                  <h2
                    id="admin-view-user-title"
                    className="font-display text-base font-bold text-zinc-900"
                  >
                    {viewingProfile.businessName || viewingProfile.name}
                  </h2>
                  <p className="text-xs text-zinc-500">
                    {roleLabel(viewingProfile)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingProfile(null)}
                aria-label="Fechar detalhes"
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <ApprovalStatusBadge status={viewingProfile.approvalStatus} />
                {getProfileCategory(viewingProfile) === 'entregador' &&
                  viewingProfile.isVerified && <VerifiedSealBadge compact />}
                <RatingBadge
                  avg={getEffectiveProfileRating(viewingProfile).avg}
                  count={getEffectiveProfileRating(viewingProfile).count}
                />
                {viewingProfile.twoFactorEnabled && (
                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                    2FA Ativo
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-zinc-400">Nome / Responsável</p>
                  <p className="font-semibold text-zinc-900 mt-0.5">
                    {viewingProfile.name}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">
                    {getProfileCategory(viewingProfile) === 'pj'
                      ? 'CNPJ (Pessoa Jurídica)'
                      : 'CPF (Pessoa Física)'}
                  </p>
                  <p className="font-mono font-semibold text-zinc-900 mt-0.5 tabular-nums">
                    {formatCpfOrCnpj(
                      viewingProfile.documentNumber || viewingProfile.document,
                      getProfileCategory(viewingProfile) === 'pj' ? 'PJ' : 'PF'
                    ) || 'Não informado'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">Telefone / Login</p>
                  <p className="font-mono text-zinc-900 mt-0.5">
                    {viewingProfile.phone}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">E-mail & Consentimento</p>
                  <p className="text-zinc-900 mt-0.5 break-all">
                    {viewingProfile.email || 'Não informado'}
                  </p>
                  <p className="mt-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        viewingProfile.acceptsMarketing
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-zinc-200 text-zinc-600'
                      }`}
                    >
                      {viewingProfile.acceptsMarketing
                        ? 'Recebe e-mails'
                        : 'Não optou'}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">Chave Pix</p>
                  <p className="font-mono text-zinc-900 mt-0.5">
                    {viewingProfile.pixKey || 'Não cadastrada'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">Data de Cadastro</p>
                  <p className="font-mono text-zinc-900 mt-0.5 tabular-nums">
                    {formatDateTimeBR(viewingProfile.createdAt)}
                  </p>
                </div>
                {viewingProfile.address && (
                  <div className="sm:col-span-2">
                    <p className="text-zinc-400">Endereço / Bairro</p>
                    <p className="text-zinc-900 mt-0.5">
                      {viewingProfile.address} · {viewingProfile.neighborhood}
                    </p>
                  </div>
                )}
                {viewingProfile.companyLegalName && (
                  <div className="sm:col-span-2">
                    <p className="text-zinc-400">Razão Social (PJ)</p>
                    <p className="text-zinc-900 mt-0.5">
                      {viewingProfile.companyLegalName}
                    </p>
                  </div>
                )}
                {viewingProfile.businessSegment && (
                  <div className="sm:col-span-2">
                    <p className="text-zinc-400">Segmento do Negócio</p>
                    <p className="font-semibold text-emerald-800 mt-0.5">
                      {viewingProfile.businessSegment}
                    </p>
                  </div>
                )}
                {viewingProfile.vehicleType && (
                  <div className="sm:col-span-2 space-y-1.5">
                    <p className="text-zinc-400">Veículo, Placa &amp; Propulsão</p>
                    <p className="text-zinc-900">
                      {viewingProfile.vehicleType} ·{' '}
                      {viewingProfile.propulsion || 'Padrão'}
                      {formatVehicleModelAndColor(
                        viewingProfile.vehicleModel,
                        viewingProfile.vehicleColor
                      )
                        ? ` · ${formatVehicleModelAndColor(
                            viewingProfile.vehicleModel,
                            viewingProfile.vehicleColor
                          )}`
                        : ''}
                      {viewingProfile.vehicleType === 'Bike'
                        ? ` · Raio: ${
                            viewingProfile.bikeMaxRadiusKm === null
                              ? 'Sem limite'
                              : `${viewingProfile.bikeMaxRadiusKm ?? 3} km`
                          }`
                        : ''}
                    </p>
                    {viewingProfile.vehicleType !== 'Bike' && (
                      <div>
                        <VehiclePlateBadge plate={viewingProfile.plate} compact />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Documentos Privados do Entregador (via link temporário) */}
              {getProfileCategory(viewingProfile) === 'entregador' && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-sky-950 flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                      <span>Documentação Privada (documentos-entregadores)</span>
                    </p>
                    {viewingProfile.verifiedAt && (
                      <span className="text-[11px] font-medium text-emerald-700">
                        Verificado em {formatDateTimeBR(viewingProfile.verifiedAt)}
                      </span>
                    )}
                  </div>
                  {getOrderedCourierDocuments(viewingProfile).length === 0 ? (
                    <p className="text-zinc-500">
                      Nenhum documento enviado até o momento.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {getOrderedCourierDocuments(viewingProfile).map((doc) => {
                        const key = `${viewingProfile.id}:${doc.docKey}`;
                        const isBusy = loadingDocKey === key;
                        return (
                          <button
                            key={doc.docKey}
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleOpenCourierDocument(viewingProfile, doc)
                            }
                            className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-white px-3 py-2 text-left hover:bg-sky-50 disabled:opacity-60"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-zinc-900 truncate">
                                {doc.label}
                              </p>
                              <p className="text-[11px] text-zinc-500 truncate">
                                {doc.fileName}
                              </p>
                            </div>
                            <span className="inline-flex items-center gap-1 font-semibold text-sky-700 shrink-0">
                              {isBusy ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ExternalLink
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>Abrir</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 pt-3">
                {viewingProfile.approvalStatus !== 'Aprovado' && (
                  <button
                    type="button"
                    disabled={approvingProfileId === viewingProfile.id}
                    onClick={() =>
                      void handleOneClickApproveCourier(viewingProfile.id)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {getProfileCategory(viewingProfile) === 'entregador'
                        ? 'Aprovar e Verificar Entregador'
                        : 'Aprovar Cadastro'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingProfile;
                    setViewingProfile(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Editar Cadastro</span>
                </button>
                {viewingProfile.id !== currentAdminId && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingProfile;
                      setViewingProfile(null);
                      setDeleteError(null);
                      setDeletingProfile(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Excluir</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewingProfile(null)}
                  className="rounded-lg bg-zinc-900 px-4 py-2 font-semibold text-white hover:bg-zinc-800"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Visualização Segura Temporária de Documento do Entregador */}
      {signedDocPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-doc-preview-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/80 p-4 overflow-y-auto"
          onClick={() => setSignedDocPreview(null)}
        >
          <div
            className="my-auto w-full max-w-3xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-5 py-3.5">
              <div className="min-w-0">
                <h2
                  id="admin-doc-preview-title"
                  className="font-display text-sm sm:text-base font-bold text-zinc-900 truncate"
                >
                  {signedDocPreview.doc.label} — {signedDocPreview.profileName}
                </h2>
                <p className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    {signedDocPreview.isTemporarySignedUrl
                      ? `Link seguro temporário (expira em ${Math.round(
                          signedDocPreview.expiresInSeconds / 60
                        )} min)`
                      : 'Visualização privada protegida'}
                  </span>
                  <span>·</span>
                  <span className="font-mono truncate max-w-[260px]">
                    {signedDocPreview.doc.fileName}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSignedDocPreview(null)}
                aria-label="Fechar documento"
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="bg-zinc-100 p-4 flex items-center justify-center max-h-[70vh] overflow-auto">
              {signedDocPreview.doc.mimeType.includes('pdf') ? (
                <iframe
                  title={signedDocPreview.doc.label}
                  src={signedDocPreview.url}
                  className="h-[62vh] w-full rounded-lg border border-zinc-300 bg-white"
                />
              ) : (
                <img
                  src={signedDocPreview.url}
                  alt={signedDocPreview.doc.label}
                  className="max-h-[62vh] w-auto max-w-full rounded-lg border border-zinc-200 bg-white object-contain shadow-sm"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-white px-5 py-3 text-xs">
              <span className="text-zinc-500">
                Bucket privado: <code className="font-mono">{signedDocPreview.doc.bucket}</code>
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={signedDocPreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abrir em nova aba</span>
                </a>
                <button
                  type="button"
                  onClick={() => setSignedDocPreview(null)}
                  className="rounded-lg bg-zinc-900 px-4 py-2 font-semibold text-white hover:bg-zinc-800"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão de Usuário */}
      {deletingProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 p-4"
          onClick={() => !isDeleting && setDeletingProfile(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="admin-delete-user-title"
                className="font-display text-base font-bold text-zinc-900"
              >
                Tem certeza que deseja excluir este usuário permanentemente?
              </h2>
              <p className="text-xs text-zinc-600">
                Usuário:{' '}
                <strong className="text-zinc-900">
                  {deletingProfile.businessName || deletingProfile.name}
                </strong>{' '}
                ({roleLabel(deletingProfile)}). Essa ação remove o cadastro da
                tabela <code className="font-mono">profiles</code> no Supabase.
              </p>
            </div>

            {deleteError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {deleteError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingProfile(null)}
                className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isDeleting ? 'Excluindo...' : 'Excluir Permanentemente'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

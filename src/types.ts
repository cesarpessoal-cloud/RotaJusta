export type TabId = 'lojista' | 'entregador' | 'cadastro' | 'admin';

export type OrderType = 'rapida' | 'rota' | 'frete';

export type OrderStatus =
  | 'Aguardando'
  | 'Em Rota'
  | 'Coletado / Retirado'
  | 'Entregue'
  | 'Cancelado';

export type UserRole = 'lojista' | 'entregador' | 'motorista' | 'admin';

export type VehicleType =
  | 'Bike'
  | 'Moto'
  | 'Carro Pequeno (Passeio)'
  | 'Utilitário / Picape / Van';

export type PropulsionType =
  | 'Elétrico'
  | 'Combustão'
  | 'Propulsão Humana (Convencional)'
  | 'Elétrica / Pedal Assistido (E-Bike)';

export type ApprovalStatus =
  | 'Aguardando Aprovação'
  | 'Em Análise de Documentos'
  | 'Aprovado'
  | 'Bloqueado';

export type CourierDocumentKey =
  | 'cnhOuRg'
  | 'crlv'
  | 'comprovanteResidencia'
  | 'selfieDocumento';

export interface CourierDocumentFileMeta {
  docKey: CourierDocumentKey;
  label: string;
  bucket: string;
  path: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
  uploadedAt: string;
  fallbackDataUrl?: string;
}

export interface CourierDocumentsBundle {
  cnhOuRg?: CourierDocumentFileMeta;
  crlv?: CourierDocumentFileMeta;
  comprovanteResidencia?: CourierDocumentFileMeta;
  selfieDocumento?: CourierDocumentFileMeta;
  lgpdAcceptedAt?: string;
  submittedAt?: string;
  verifiedAt?: string;
}

export type CargoSize = 'medio' | 'grande';

export type PixKeyType =
  | 'CPF/CNPJ'
  | 'CPF'
  | 'Telefone'
  | 'E-mail'
  | 'Chave Aleatória';

export type CourierStage =
  | 'aceito'
  | 'em_coleta'
  | 'em_rota'
  | 'chegou_no_local'
  | 'entregue';

export type PixPaymentMethod = 'pix_direto' | 'pix_plataforma';

export type PaymentStatus = 'pendente_pagamento' | 'pago_lojista' | 'repassado';

export type FinancialCustodyStatus =
  | 'aguardando_pagamento'
  | 'retido_em_custodia'
  | 'liberado_split';

export type PersonType = 'PF' | 'PJ';

export type OrderFlowDirection = 'enviar' | 'receber';

export type PickupScheduleMode = 'imediata' | 'agendada';

export type CourierQuickNoticeType =
  | 'chegando_coleta'
  | 'chegou_coleta'
  | 'pedido_coletado'
  | 'chegando_entrega'
  | 'chegou_entrega';

export interface CourierQuickNotice {
  type: CourierQuickNoticeType;
  message: string;
  updatedAt: string;
  stopSequence?: number;
}

export interface PickupSchedule {
  mode: PickupScheduleMode;
  readyAt?: string;
  deadlineAt?: string;
}

export interface FreightDetails {
  cargoDescription: string;
  cargoSize: CargoSize;
  includeHelper: boolean;
  accessNote: string;
  selectedFleetVehicleId?: string;
  selectedFleetCompanyId?: string;
  selectedFleetCompanyName?: string;
  selectedFleetVehicleLabel?: string;
  selectedFleetCostPerKm?: number;
  selectedFleetBaseFee?: number;
}

export type PjFleetVehicleCategory =
  | 'Utilitário / Fiorino'
  | 'VUC / HR'
  | 'Caminhão Baú'
  | 'Moto'
  | 'Carro / Passeio';

export interface PjFleetVehicle {
  id: string;
  profileId?: string;
  category: PjFleetVehicleCategory;
  model: string;
  capacityDescription: string;
  costPerKm: number;
  baseFee?: number;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface StoreProduct {
  id: string;
  profileId?: string;
  name: string;
  description: string;
  price: number;
  imageUrl?: string;
  images?: string[];
  recommendedVehicle: VehicleType;
  category?: string;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface MerchantStorefrontConfig {
  storeName?: string;
  storeDescription?: string;
  storeCep?: string;
  storeAddress?: string;
  storeNeighborhood?: string;
  storeLat?: number;
  storeLng?: number;
  products: StoreProduct[];
  fleetVehicles?: PjFleetVehicle[];
}

export interface StorefrontOrderItemSummary {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface StorefrontOrderSummary {
  items: StorefrontOrderItemSummary[];
  productsSubtotal: number;
  freightTotal: number;
  grandTotal: number;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
}

export type VipLeadStatus = 'pendente' | 'liberado' | 'ativado';

export interface Profile {
  id: string;
  role: UserRole;
  personType?: PersonType;
  name: string;
  businessName?: string;
  companyLegalName?: string;
  businessSegment?: string;
  document: string; // CPF ou CNPJ formatado ou dígitos
  documentNumber?: string; // Somente dígitos numéricos
  phone: string;
  email?: string;
  acceptsMarketing?: boolean;
  pixKeyType?: PixKeyType;
  pixKey?: string;
  asaasWalletId?: string;
  neighborhood: string;
  address?: string;
  cep?: string;
  street?: string;
  addressNumber?: string;
  addressComplement?: string;
  city?: string;
  uf?: string;
  twoFactorEnabled?: boolean;
  avatarUrl?: string;
  vehicleType?: VehicleType;
  propulsion?: PropulsionType;
  vehicleModel?: string;
  vehicleColor?: string;
  plate?: string;
  cnhNumber?: string;
  hasEar?: boolean;
  dailyPassInterest?: boolean;
  bikeMaxRadiusKm?: number | null;
  ratingAvg?: number;
  ratingCount?: number;
  isOnline?: boolean;
  approvalStatus: ApprovalStatus;
  accountStatusRaw?: string;
  isVerified?: boolean;
  verifiedAt?: string;
  courierDocuments?: CourierDocumentsBundle;
  storefront?: MerchantStorefrontConfig;
  isVipLead?: boolean;
  vipCategory?: string;
  vipProfileLabel?: string;
  vipStatus?: VipLeadStatus;
  vipToken?: string;
  vipReleasedAt?: string;
  createdAt: string;
}

export interface Rating {
  id: string;
  deliveryId: string;
  fromProfileId: string;
  toProfileId: string;
  stars: number;
  comment?: string;
  createdAt: string;
}

export interface CustomerDeliveryRating {
  id: string;
  deliveryId: string;
  orderCode?: string;
  courierId: string;
  courierName?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerCpf?: string;
  stars: number; // 1..5
  tags: string[];
  comment?: string;
  source?: 'supabase' | 'local_fallback';
  createdAt: string;
}

export type MutualRatingDirection =
  | 'courier_to_customer'
  | 'customer_to_courier'
  | 'customer_to_store';

export interface MutualDeliveryRating {
  id: string;
  deliveryId: string;
  orderCode?: string;
  direction: MutualRatingDirection;
  fromRole: 'entregador' | 'cliente' | 'lojista';
  fromProfileId?: string;
  fromName?: string;
  toRole: 'cliente' | 'entregador' | 'loja';
  toProfileId?: string;
  toName: string;
  toPhone?: string;
  toCpf?: string;
  stars: number; // 1..5
  tags: string[];
  comment?: string;
  source?: 'supabase' | 'local_fallback';
  createdAt: string;
}

export interface DeliveryStop {
  id: string;
  pickupCode?: string;
  sequence: number;
  address: string;
  neighborhood: string;
  expectedRecipient?: string;
  recipientNote?: string;
  lat?: number;
  lng?: number;
  delivered: boolean;
  receiverName?: string;
  proofPhotoDataUrl?: string;
  deliveredAt?: string;
}

export interface Order {
  id: string;
  code: string;
  type: OrderType;
  requestedVehicle?: VehicleType;
  flowDirection?: OrderFlowDirection;
  pickupSchedule?: PickupSchedule;
  merchantId: string;
  merchantName: string;
  merchantPhone?: string;
  buyerId?: string;
  buyerCpf?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  merchantRatingAvg?: number;
  merchantRatingCount?: number;
  pickupAddress: string;
  pickupNeighborhood: string;
  pickupLat?: number;
  pickupLng?: number;
  destinationNeighborhood: string;
  distanceKm?: number; // For 'rapida' and 'frete'
  packageCount: number; // 1 for 'rapida'/'frete', N for 'rota'
  freightDetails?: FreightDetails;
  storefrontOrder?: StorefrontOrderSummary;
  stops: DeliveryStop[];
  grossTotal: number; // Valor total do pedido pago pelo lojista
  standardPlatformFee: number; // Taxa operacional inicial da plataforma conforme modal
  basePayout: number; // Repasse líquido base após taxa operacional inicial
  status: OrderStatus;
  paymentMethod?: PixPaymentMethod;
  paymentStatus?: PaymentStatus;
  financialStatus?: FinancialCustodyStatus;
  confirmationCode?: string;
  storePayout?: number;
  courierSplitPayout?: number;
  platformCommission?: number;
  splitReleasedAt?: string;
  asaasSplitStatus?: string;
  assignedCourierId?: string;
  assignedCourierName?: string;
  assignedCourierAvatarUrl?: string;
  assignedCourierVehicleType?: VehicleType;
  assignedCourierVehicleModel?: string;
  assignedCourierVehicleColor?: string;
  assignedCourierPlate?: string;
  assignedCourierPixKey?: string;
  assignedCourierPropulsion?: PropulsionType;
  assignedCourierRatingAvg?: number;
  assignedCourierRatingCount?: number;
  appliedPlatformFee?: number;
  evBonusApplied?: number;
  netCourierPayout?: number;
  courierStage?: CourierStage;
  courierQuickNotice?: CourierQuickNotice;
  courierNoticeHistory?: CourierQuickNotice[];
  createdAt: string;
  readyForPickupAt?: string;
  acceptedAt?: string;
  collectedAt?: string;
  arrivedAtDeliveryAt?: string;
  completedAt?: string;
}

export interface PricingBreakdown {
  vehicleCategory: VehicleType;
  baseKm: number;
  perKmRate: number;
  perPackageRate: number;
  perPackageFee: number;
  grossTotal: number;
  baseComponent: number;
  extraDistanceComponent: number;
  extraKm: number;
  cargoSizeComponent: number;
  helperComponent: number;
  standardPlatformFee: number;
  basePayout: number;
  evDiscountedFee: number;
  evBonus: number;
  evNetPayout: number;
  combustionPlatformFee: number;
  combustionNetPayout: number;
}

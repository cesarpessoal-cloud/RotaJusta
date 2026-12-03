import { CourierQuickNotice, CourierQuickNoticeType, Order, OrderStatus } from '../types';

export interface QuickNoticeMeta {
  type: CourierQuickNoticeType;
  stage: 'pickup' | 'delivery';
  courierButtonLabel: string;
  clientHeadline: string;
  clientSubtext: string;
  tone: 'amber' | 'emerald' | 'blue';
}

export const QUICK_NOTICE_META: Record<CourierQuickNoticeType, QuickNoticeMeta> = {
  chegando_coleta: {
    type: 'chegando_coleta',
    stage: 'pickup',
    courierButtonLabel: 'Estou chegando (Coleta)',
    clientHeadline: 'Entregador a caminho — chegando para retirar',
    clientSubtext:
      'Separe o pacote e tenha o código de retirada em mãos para agilizar o atendimento.',
    tone: 'blue',
  },
  chegou_coleta: {
    type: 'chegou_coleta',
    stage: 'pickup',
    courierButtonLabel: 'Cheguei na coleta',
    clientHeadline: 'Entregador chegou no local de coleta!',
    clientSubtext:
      'O entregador já está aguardando para retirar o pedido. Confira o código antes de entregar.',
    tone: 'amber',
  },
  pedido_coletado: {
    type: 'pedido_coletado',
    stage: 'pickup',
    courierButtonLabel: 'Pedido coletado / retirado',
    clientHeadline: 'Pedido coletado / retirado pelo entregador!',
    clientSubtext:
      'O entregador já retirou o pedido no local de coleta e está seguindo para a entrega.',
    tone: 'emerald',
  },
  chegando_entrega: {
    type: 'chegando_entrega',
    stage: 'delivery',
    courierButtonLabel: 'Estou chegando (Entrega)',
    clientHeadline: 'Entregador chegando — aguarde na calçada/portaria!',
    clientSubtext:
      'Fique atento na portaria ou calçada para receber a entrega sem atrasos.',
    tone: 'blue',
  },
  chegou_entrega: {
    type: 'chegou_entrega',
    stage: 'delivery',
    courierButtonLabel: 'Cheguei no Local de Entrega',
    clientHeadline: 'Entregador chegou no local de entrega!',
    clientSubtext:
      'O entregador já está no local de entrega. Tenha em mãos o código de confirmação de 4 dígitos e informe apenas ao receber o pedido.',
    tone: 'emerald',
  },
};

export function getQuickNoticeMessage(
  type: CourierQuickNoticeType
): string {
  return QUICK_NOTICE_META[type].clientHeadline;
}

export function buildCourierQuickNotice(
  type: CourierQuickNoticeType,
  updatedAt = new Date().toISOString(),
  stopSequence?: number
): CourierQuickNotice {
  return {
    type,
    message: getQuickNoticeMessage(type),
    updatedAt,
    ...(stopSequence ? { stopSequence } : {}),
  };
}

export function isCourierQuickNoticeType(
  value: string | null | undefined
): value is CourierQuickNoticeType {
  return (
    value === 'chegando_coleta' ||
    value === 'chegou_coleta' ||
    value === 'pedido_coletado' ||
    value === 'chegando_entrega' ||
    value === 'chegou_entrega'
  );
}

export function isOrderFinished(status: OrderStatus | string): boolean {
  const normalized = String(status || '').toLowerCase().trim();
  return (
    normalized === 'entregue' ||
    normalized === 'finalizado' ||
    normalized === 'finalizada' ||
    normalized === 'concluido' ||
    normalized === 'concluído' ||
    normalized === 'concluida' ||
    normalized === 'concluída' ||
    normalized === 'cancelado' ||
    normalized === 'cancelada' ||
    normalized === 'cancelled'
  );
}

export function isOrderInProgress(status: OrderStatus | string): boolean {
  return !isOrderFinished(status);
}

export function isOrderAssignedActive(status: OrderStatus | string): boolean {
  if (isOrderFinished(status)) return false;
  const normalized = String(status || '').toLowerCase().trim();
  return (
    normalized !== 'aguardando' &&
    normalized !== 'disponivel' &&
    normalized !== 'disponível' &&
    normalized !== 'pendente'
  );
}

export function getRealTimeStageLabel(order: Order): string {
  if (order.status === 'Entregue') return 'Entregue';
  if (order.status === 'Cancelado') return 'Cancelado';
  if (
    order.courierStage === 'chegou_no_local' ||
    order.courierQuickNotice?.type === 'chegou_entrega'
  ) {
    return 'Chegou no Local de Entrega';
  }
  if (
    order.courierStage === 'em_rota' ||
    order.status === 'Coletado / Retirado' ||
    Boolean(order.collectedAt)
  ) {
    return 'Em Rota de Entrega';
  }
  if (
    order.status === 'Em Rota' ||
    order.courierStage === 'aceito' ||
    order.courierStage === 'em_coleta' ||
    Boolean(order.assignedCourierId)
  ) {
    return 'Em Coleta (A caminho da loja)';
  }
  if (order.storefrontOrder && order.status === 'Aguardando') {
    const isPaid =
      order.paymentStatus === 'pago_lojista' ||
      order.paymentStatus === 'repassado' ||
      order.financialStatus === 'retido_em_custodia' ||
      order.financialStatus === 'liberado_split';
    if (!isPaid) {
      return 'Aguardando Pagamento PIX';
    }
    if (!order.readyForPickupAt) {
      return 'Em Preparo / Embalagem na Loja';
    }
    return 'Pronto p/ Retirada · Chamando Entregador';
  }
  return 'Aguardando Entregador';
}

export function formatShortTimeBR(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getOrderShortSummary(order: Order): string {
  if (order.storefrontOrder && order.storefrontOrder.items.length > 0) {
    const itemsText = order.storefrontOrder.items
      .slice(0, 2)
      .map((it) => `${it.quantity}x ${it.name}`)
      .join(', ');
    const extraCount =
      order.storefrontOrder.items.length > 2
        ? ` +${order.storefrontOrder.items.length - 2}`
        : '';
    return `${itemsText}${extraCount} · Entrega em ${order.destinationNeighborhood}`;
  }
  if (order.type === 'frete') {
    const cargo = order.freightDetails?.cargoDescription || 'Pequeno Frete';
    return `${cargo} · ${order.pickupNeighborhood} → ${order.destinationNeighborhood}`;
  }
  if (order.type === 'rota') {
    return `Rota (${order.packageCount} pacotes) · ${order.pickupNeighborhood} → ${order.destinationNeighborhood}`;
  }
  const distText =
    order.distanceKm !== undefined
      ? ` (${order.distanceKm.toLocaleString('pt-BR')} km)`
      : '';
  return `${order.pickupNeighborhood} → ${order.destinationNeighborhood}${distText}`;
}

export function buildTrackingUrl(orderCodeOrId: string): string {
  const cleanCode = String(orderCodeOrId || '')
    .trim()
    .replace(/^#/, '');
  if (typeof window === 'undefined') {
    return `/?rastreio=${encodeURIComponent(cleanCode)}`;
  }
  return `${window.location.origin}/?rastreio=${encodeURIComponent(cleanCode)}`;
}

export function buildThirdPartyShareUrl(orderCodeOrId: string): string {
  const cleanCode = String(orderCodeOrId || '')
    .trim()
    .replace(/^#/, '');
  if (typeof window === 'undefined') {
    return `/acompanhar/${encodeURIComponent(cleanCode)}`;
  }
  return `${window.location.origin}/acompanhar/${encodeURIComponent(cleanCode)}`;
}

export function buildThirdPartyShareWhatsAppMessage(params: {
  orderCode: string;
  confirmationCode?: string;
  statusLabel: string;
  courierName?: string;
  shareUrl: string;
}): string {
  const { orderCode, confirmationCode, statusLabel, courierName, shareUrl } =
    params;

  const lines = [
    `Olá! Compartilhei o acompanhamento da entrega ${orderCode} (RotaJusta) com você.`,
    `Status atual: ${statusLabel}`,
    courierName ? `Entregador: ${courierName}` : '',
    confirmationCode
      ? `Código de confirmação (4 dígitos) para informar somente ao receber o pedido: ${confirmationCode}`
      : '',
    '',
    `Acompanhe ao vivo e veja o código aqui: ${shareUrl}`,
  ].filter((line, idx, arr) => {
    if (line === '' && arr[idx - 1] === '') return false;
    return line !== '' || idx === 4;
  });

  return lines.join('\n');
}

export function extractBrPhoneDigits(raw?: string | null): string | null {
  if (!raw) return null;
  const phoneCandidateMatch = raw.match(
    /(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?\d{4,5}[-\s]?\d{4}/
  );
  const target = phoneCandidateMatch ? phoneCandidateMatch[0] : raw;
  const digits = target.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits;
  }
  return null;
}

export function buildQuickNoticeWhatsAppMessage(params: {
  stage: 'pickup' | 'delivery';
  orderCode: string;
  activeNoticeType?: CourierQuickNoticeType;
  courierName?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  vehiclePlate?: string;
  trackingUrl?: string;
}): string {
  const {
    stage,
    orderCode,
    activeNoticeType,
    courierName,
    vehicleType,
    vehicleModel,
    vehicleColor,
    vehiclePlate,
    trackingUrl,
  } = params;

  const cleanName = courierName?.trim();
  const intro = cleanName
    ? `Olá! Sou ${cleanName}, seu entregador do RotaJusta`
    : `Olá! Sou seu entregador do RotaJusta`;

  const modelColorParts = [vehicleModel?.trim(), vehicleColor?.trim()].filter(
    Boolean
  );
  const modelColorStr = modelColorParts.join(' • ');
  const cleanPlate = vehiclePlate?.trim().toUpperCase();

  let vehicleDetail = '';
  if (vehicleType === 'Bike') {
    vehicleDetail = modelColorStr
      ? ` (Bicicleta: ${modelColorStr})`
      : ` (Bicicleta)`;
  } else {
    const detailBits: string[] = [];
    if (modelColorStr) {
      detailBits.push(modelColorStr);
    } else if (vehicleType) {
      detailBits.push(vehicleType);
    }
    if (cleanPlate) {
      detailBits.push(`placa ${cleanPlate}`);
    }
    if (detailBits.length > 0) {
      vehicleDetail = ` (${detailBits.join(', ')})`;
    }
  }

  let body: string;
  if (stage === 'pickup') {
    if (activeNoticeType === 'pedido_coletado') {
      body = `${intro}${vehicleDetail}. Já coletei/retirei o pedido ${orderCode} e estou seguindo para o destino.`;
    } else if (activeNoticeType === 'chegou_coleta') {
      body = `${intro}${vehicleDetail}. Já cheguei no local de coleta para retirar o pedido ${orderCode}.`;
    } else {
      body = `${intro}${vehicleDetail}. Estou chegando para retirar o pedido ${orderCode}.`;
    }
  } else if (activeNoticeType === 'chegou_entrega') {
    body = `${intro}${vehicleDetail}. Já cheguei no local de entrega com o pedido ${orderCode}. Estou aguardando na portaria/calçada!`;
  } else {
    body = `${intro}${vehicleDetail}. Estou chegando com o pedido ${orderCode}, por favor aguarde na calçada/portaria.`;
  }

  if (trackingUrl) {
    return `${body}\n\nAcompanhe o pedido ${orderCode} em tempo real: ${trackingUrl}`;
  }
  return body;
}

export function buildMerchantShareWhatsAppMessage(params: {
  orderCode: string;
  statusLabel: string;
  activeNotice?: CourierQuickNotice;
  courierName?: string;
  vehicleSummary?: string;
  plate?: string;
  trackingUrl?: string;
}): string {
  const {
    orderCode,
    statusLabel,
    activeNotice,
    courierName,
    vehicleSummary,
    plate,
    trackingUrl,
  } = params;

  const statusLine = activeNotice
    ? activeNotice.message
    : `Status atual do pedido ${orderCode}: ${statusLabel}`;

  const courierParts = [
    courierName ? `Entregador: ${courierName}` : '',
    vehicleSummary || '',
    plate ? `Placa ${plate}` : '',
  ].filter(Boolean);

  const courierLine =
    courierParts.length > 0 ? `\n${courierParts.join(' · ')}` : '';
  const trackLine = trackingUrl
    ? `\n\nRastreie em tempo real: ${trackingUrl}`
    : '';

  return `Atualização do pedido ${orderCode} (RotaJusta): ${statusLine}.${courierLine}${trackLine}`;
}

export function buildWhatsAppUrl(params: {
  phone?: string | null;
  message: string;
}): string {
  const encodedMessage = encodeURIComponent(params.message);
  const brDigits = extractBrPhoneDigits(params.phone);
  if (brDigits) {
    return `https://wa.me/${brDigits}?text=${encodedMessage}`;
  }
  return `https://wa.me/?text=${encodedMessage}`;
}

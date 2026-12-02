import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  FileText,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import { Order, Profile } from '../types';
import { formatPaymentMethodLabel } from '../utils/pix';
import { formatBRL, formatDateTimeBR } from '../utils/pricing';
import { extractBrPhoneDigits } from '../utils/quickNotice';
import { BrandLogo } from './BrandLogo';

interface DeliveryLabelPrintModalProps {
  order: Order;
  merchantProfile?: Profile;
  onClose: () => void;
}

type LabelPrintFormat = '80mm' | 'a4';

function formatBrPhoneDisplay(rawDigits?: string | null): string | null {
  if (!rawDigits) return null;
  let d = rawDigits.replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) {
    d = d.slice(2);
  }
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return rawDigits;
}

function extractCleanRecipientComplement(rawNote?: string | null): string {
  if (!rawNote) return '';
  const cleanedSegments = rawNote
    .split(/\s*·\s*/)
    .map((seg) => seg.trim())
    .filter((seg) => {
      if (!seg) return false;
      const lower = seg.toLowerCase();
      return (
        !lower.startsWith('pedido vitrine:') &&
        !lower.startsWith('produtos:') &&
        !lower.startsWith('frete:') &&
        !lower.startsWith('total:') &&
        !lower.startsWith('whatsapp:')
      );
    });
  return cleanedSegments.join(' · ');
}

export function DeliveryLabelPrintModal({
  order,
  merchantProfile,
  onClose,
}: DeliveryLabelPrintModalProps) {
  // All React hooks strictly at the top before any conditional return
  const [printFormat, setPrintFormat] = useState<LabelPrintFormat>('80mm');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const trackingUrl = useMemo(
    () => `https://userotajusta.com.br/?pedido=${encodeURIComponent(order.code)}`,
    [order.code]
  );

  useEffect(() => {
    document.body.classList.add('printing-delivery-label');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.classList.remove('printing-delivery-label');
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(trackingUrl, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [trackingUrl]);

  const storeName =
    order.merchantName ||
    merchantProfile?.businessName ||
    merchantProfile?.name ||
    'Loja Solicitante';
  const storePhone =
    formatBrPhoneDisplay(
      extractBrPhoneDigits(order.merchantPhone || merchantProfile?.phone)
    ) ||
    order.merchantPhone ||
    merchantProfile?.phone ||
    'Não informado';

  const primaryStop = order.stops[0];
  const customerName =
    order.storefrontOrder?.customerName ||
    primaryStop?.expectedRecipient ||
    'Cliente / Destinatário';

  const detectedCustomerPhone =
    formatBrPhoneDisplay(
      extractBrPhoneDigits(
        order.buyerPhone ||
          order.storefrontOrder?.customerPhone ||
          primaryStop?.recipientNote ||
          primaryStop?.expectedRecipient
      )
    ) ||
    order.buyerPhone ||
    order.storefrontOrder?.customerPhone ||
    'Não informado';
  const buyerCpf = order.buyerCpf?.trim() || null;
  const buyerEmail =
    order.buyerEmail?.trim() ||
    order.storefrontOrder?.customerEmail?.trim() ||
    null;

  const isPaid =
    order.paymentStatus === 'pago_lojista' ||
    order.paymentStatus === 'repassado';
  const collectibleAmount =
    order.storefrontOrder?.grandTotal ?? order.grossTotal;
  const paymentMethodLabel = formatPaymentMethodLabel(order.paymentMethod);

  const packageObservations = useMemo(() => {
    const parts: string[] = [];
    if (order.freightDetails?.cargoDescription) {
      parts.push(`Carga: ${order.freightDetails.cargoDescription}`);
    }
    if (order.freightDetails?.accessNote) {
      parts.push(`Acesso: ${order.freightDetails.accessNote}`);
    }
    return parts;
  }, [order]);

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delivery-label-modal-title"
      className="delivery-label-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="delivery-label-modal-chrome my-auto w-full max-w-3xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Controls (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-3 sm:px-6">
          <div className="space-y-0.5">
            <h2
              id="delivery-label-modal-title"
              className="font-display text-sm sm:text-base font-bold text-zinc-900 flex items-center gap-2"
            >
              <Printer
                className="h-4 w-4 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <span>Comanda / Etiqueta de Entrega · {order.code}</span>
            </h2>
            <p className="text-[11px] text-zinc-500">
              Visualização otimizada para impressora térmica de cupom 80mm e folha A4.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Formato de impressão"
              className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5"
            >
              <button
                type="button"
                onClick={() => setPrintFormat('80mm')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  printFormat === '80mm'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Térmica 80mm</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintFormat('a4')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  printFormat === 'a4'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Folha A4</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Imprimir Agora</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Printable Sheet Preview Area */}
        <div className="delivery-label-scroll-area max-h-[78vh] overflow-y-auto bg-zinc-100 p-4 sm:p-6">
          <article
            className={`delivery-label-sheet mx-auto bg-white text-zinc-950 border-2 border-zinc-900 shadow-sm ${
              printFormat === '80mm'
                ? 'format-80mm max-w-[320px] p-3.5 text-xs'
                : 'format-a4 max-w-[680px] p-6 sm:p-8 text-sm'
            }`}
          >
            {/* Header: ROTA JUSTA + Large Delivery Code */}
            <header className="border-b-2 border-dashed border-zinc-900 pb-3 text-center space-y-2">
              <div className="flex items-center justify-center">
                <BrandLogo
                  variant="compact"
                  theme="light"
                  showSubtitle={false}
                />
              </div>

              <div className="space-y-0.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-700">
                  Comanda / Etiqueta de Entrega
                </p>
                <p
                  className={`font-mono font-black tracking-wider text-zinc-950 ${
                    printFormat === '80mm'
                      ? 'text-2xl'
                      : 'text-3xl sm:text-4xl'
                  }`}
                >
                  {order.code}
                </p>
                <p className="text-[10px] font-mono text-zinc-600">
                  Emitido em {formatDateTimeBR(order.createdAt)} ·{' '}
                  {order.type === 'frete'
                    ? 'Pequeno Frete'
                    : order.type === 'rota'
                    ? `Rota (${order.stops.length} paradas)`
                    : 'Entrega Rápida'}
                </p>
              </div>
            </header>

            {/* QR Code Block */}
            <section className="border-b-2 border-dashed border-zinc-900 py-3 flex flex-col items-center justify-center text-center gap-1.5">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code do pedido ${order.code}`}
                  className={`border border-zinc-300 bg-white p-1 object-contain ${
                    printFormat === '80mm' ? 'h-28 w-28' : 'h-32 w-32'
                  }`}
                />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center border border-dashed border-zinc-400 text-[10px] text-zinc-500">
                  Gerando QR Code...
                </div>
              )}
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-700">
                Rastreio / Abertura do Pedido
              </p>
              <p className="font-mono text-[10px] text-zinc-700 break-all">
                userotajusta.com.br/?pedido={order.code}
              </p>
            </section>

            {/* Pickup & Delivery Data */}
            <div
              className={`border-b-2 border-dashed border-zinc-900 py-3 grid gap-3 ${
                printFormat === 'a4' ? 'sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {/* Pickup Data */}
              <section className="space-y-1 rounded border border-zinc-300 p-2.5">
                <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-900 border-b border-zinc-200 pb-1">
                  Dados de Coleta (Origem)
                </h3>
                <p className="font-bold text-zinc-950">{storeName}</p>
                <p className="text-zinc-800">
                  <span className="font-semibold">Telefone:</span>{' '}
                  <span className="font-mono">{storePhone}</span>
                </p>
                <p className="text-zinc-700 leading-snug">
                  <span className="font-semibold">Endereço:</span>{' '}
                  {order.pickupAddress} ·{' '}
                  <strong>{order.pickupNeighborhood}</strong>
                </p>
              </section>

              {/* Delivery Data */}
              <section className="space-y-1.5 rounded border border-zinc-900 bg-zinc-50/70 p-2.5">
                <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-900 border-b border-zinc-300 pb-1">
                  Dados de Entrega (Destino)
                </h3>

                {order.stops.length <= 1 ? (
                  <>
                    <p className="font-bold text-zinc-950">{customerName}</p>
                    <p className="text-zinc-800">
                      <span className="font-semibold">Telefone:</span>{' '}
                      <span className="font-mono">{detectedCustomerPhone}</span>
                    </p>
                    {buyerCpf && (
                      <p className="text-zinc-800">
                        <span className="font-semibold">CPF:</span>{' '}
                        <span className="font-mono">{buyerCpf}</span>
                      </p>
                    )}
                    {buyerEmail && (
                      <p className="text-zinc-800 break-all">
                        <span className="font-semibold">E-mail:</span>{' '}
                        <span>{buyerEmail}</span>
                      </p>
                    )}
                    {primaryStop && (
                      <>
                        <p className="text-zinc-900 leading-snug">
                          <span className="font-semibold">Endereço:</span>{' '}
                          {primaryStop.address}
                        </p>
                        <p className="text-zinc-900">
                          <span className="font-semibold">Bairro:</span>{' '}
                          <strong>{primaryStop.neighborhood}</strong>
                        </p>
                        <p className="text-zinc-800 leading-snug">
                          <span className="font-semibold">
                            Complemento / Referência:
                          </span>{' '}
                          {extractCleanRecipientComplement(primaryStop.recipientNote) ||
                            order.freightDetails?.accessNote ||
                            'Não informado'}
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-zinc-800">
                      <span className="font-semibold">Contato principal:</span>{' '}
                      {customerName} ·{' '}
                      <span className="font-mono">{detectedCustomerPhone}</span>
                    </p>
                    {order.stops.map((stop) => {
                      const stopPhone = formatBrPhoneDisplay(
                        extractBrPhoneDigits(
                          stop.recipientNote || stop.expectedRecipient
                        )
                      );
                      const cleanStopCompl = extractCleanRecipientComplement(
                        stop.recipientNote
                      );
                      return (
                        <div
                          key={stop.id}
                          className="border-t border-zinc-300 pt-1.5 space-y-0.5"
                        >
                          <p className="font-bold text-zinc-950">
                            Parada #{stop.sequence}:{' '}
                            {stop.expectedRecipient || 'Destinatário'}
                          </p>
                          {stopPhone && (
                            <p className="font-mono text-[11px] text-zinc-800">
                              Tel: {stopPhone}
                            </p>
                          )}
                          <p className="text-zinc-900 leading-snug">
                            {stop.address} · <strong>{stop.neighborhood}</strong>
                          </p>
                          <p className="text-zinc-700 leading-snug">
                            Compl./Ref.: {cleanStopCompl || 'Não informado'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Itens e Valores do Pedido (separado do complemento do destinatário) */}
            {order.storefrontOrder && order.storefrontOrder.items.length > 0 ? (
              <section className="border-b-2 border-dashed border-zinc-900 py-3 space-y-1.5">
                <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-900">
                  Itens e Valores do Pedido
                </h3>
                <ul className="space-y-0.5 text-[11px] text-zinc-900">
                  {order.storefrontOrder.items.map((item) => (
                    <li
                      key={item.productId}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        <strong className="font-mono">{item.quantity}x</strong>{' '}
                        {item.name}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatBRL(item.lineTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-zinc-300 pt-1 space-y-0.5 text-[11px] text-zinc-700">
                  <div className="flex justify-between">
                    <span>Subtotal Produtos</span>
                    <span className="font-mono tabular-nums">
                      {formatBRL(order.storefrontOrder.productsSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Frete RotaJusta</span>
                    <span className="font-mono tabular-nums">
                      {formatBRL(order.storefrontOrder.freightTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-zinc-950">
                    <span>Total do Pedido</span>
                    <span className="font-mono tabular-nums">
                      {formatBRL(order.storefrontOrder.grandTotal)}
                    </span>
                  </div>
                </div>
              </section>
            ) : (
              <section className="border-b-2 border-dashed border-zinc-900 py-3 space-y-1 text-[11px] text-zinc-800">
                <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-900">
                  Resumo da Solicitação / Volumes
                </h3>
                <div className="flex justify-between">
                  <span>Modalidade</span>
                  <span className="font-semibold">
                    {order.type === 'frete'
                      ? 'Pequeno Frete'
                      : order.type === 'rota'
                      ? `Rota (${order.stops.length} paradas)`
                      : 'Entrega Rápida'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Volumes / Distância</span>
                  <span className="font-mono tabular-nums">
                    {order.packageCount} vol · {order.distanceKm} km
                  </span>
                </div>
                {order.freightDetails?.cargoDescription && (
                  <p className="text-zinc-700">
                    <span className="font-semibold">Carga:</span>{' '}
                    {order.freightDetails.cargoDescription}
                  </p>
                )}
                <div className="flex justify-between border-t border-zinc-300 pt-1 font-bold text-zinc-950">
                  <span>Total da Entrega</span>
                  <span className="font-mono tabular-nums">
                    {formatBRL(order.grossTotal)}
                  </span>
                </div>
              </section>
            )}

            {/* 4-Digit Delivery Confirmation Code */}
            {order.confirmationCode && (
              <section className="border-b-2 border-dashed border-zinc-900 py-3">
                <div className="rounded border-2 border-zinc-950 bg-zinc-50 p-2.5 text-center space-y-0.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-800">
                    Código de Confirmação de Entrega
                  </p>
                  <p
                    className={`font-mono font-black tracking-[0.28em] text-zinc-950 tabular-nums ${
                      printFormat === '80mm' ? 'text-2xl' : 'text-3xl'
                    }`}
                  >
                    {order.confirmationCode}
                  </p>
                  <p className="text-[10px] text-zinc-700">
                    Solicitar ao destinatário somente no ato do recebimento.
                  </p>
                </div>
              </section>
            )}

            {/* Financial Status Highlight */}
            <section className="border-b-2 border-dashed border-zinc-900 py-3">
              {isPaid ? (
                <div className="rounded border-2 border-zinc-950 bg-zinc-100 p-2.5 text-center space-y-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-700">
                    Status Financeiro
                  </p>
                  <p
                    className={`font-black uppercase tracking-wider text-zinc-950 ${
                      printFormat === '80mm' ? 'text-lg' : 'text-xl'
                    }`}
                  >
                    PAGO
                  </p>
                  <p className="text-[11px] font-medium text-zinc-700">
                    {formatBRL(collectibleAmount)} · {paymentMethodLabel}
                  </p>
                </div>
              ) : (
                <div className="rounded border-2 border-zinc-950 bg-zinc-950 p-2.5 text-center text-white space-y-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-200">
                    Status Financeiro · Atenção Entregador
                  </p>
                  <p
                    className={`font-black uppercase tracking-wide ${
                      printFormat === '80mm' ? 'text-sm' : 'text-base sm:text-lg'
                    }`}
                  >
                    COBRAR NA ENTREGA: {formatBRL(collectibleAmount)} (
                    {paymentMethodLabel})
                  </p>
                </div>
              )}
            </section>

            {/* Package Notes & Courier Signature */}
            <footer className="pt-3 space-y-4">
              <div className="space-y-1.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-900">
                  Observações do Pacote
                </p>
                {packageObservations.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-zinc-800">
                    {packageObservations.map((obs, idx) => (
                      <li key={idx}>• {obs}</li>
                    ))}
                  </ul>
                )}
                <div className="min-h-[40px] rounded border border-dashed border-zinc-400 bg-zinc-50/40 p-2 text-[10px] text-zinc-500">
                  Anotações / Conferência na retirada:
                </div>
              </div>

              <div className="pt-5 text-center space-y-1">
                <div className="border-t border-zinc-900 pt-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-900">
                    Assinatura / Conferência do Entregador
                  </p>
                  <p className="text-[10px] text-zinc-600">
                    Nome Legível · Documento · Data / Hora
                  </p>
                </div>
              </div>
            </footer>
          </article>
        </div>

        {/* Bottom Print Actions (hidden when printing) */}
        <div className="no-print flex items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Imprimir Agora</span>
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
}

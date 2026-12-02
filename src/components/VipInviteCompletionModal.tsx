import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bike,
  CheckCircle2,
  FileCheck2,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  UploadCloud,
  User,
  X,
} from 'lucide-react';
import {
  completeVipInviteRegistrationInSupabase,
  fetchVipInviteByTokenInSupabase,
  VipInviteDetails,
} from '../lib/supabaseService';
import { uploadCourierDocumentToPrivateStorage } from '../lib/supabaseStorage';
import {
  CourierDocumentFileMeta,
  CourierDocumentKey,
  CourierDocumentsBundle,
  Profile,
  PropulsionType,
  VehicleType,
} from '../types';
import { StructuredAddressValue } from '../utils/addressLookup';
import {
  OTHER_BUSINESS_SEGMENT_OPTION,
  resolveFinalBusinessSegment,
} from '../utils/businessSegments';
import { isValidBrazilianPlate } from '../utils/courierIdentity';
import { isValidEmail, normalizeEmail } from '../utils/emailValidation';
import { getPropulsionOptionsForVehicle } from '../utils/vehicleCompatibility';
import { AddressAutocompleteFields } from './AddressAutocompleteFields';
import { BrandLogo } from './BrandLogo';
import { BusinessSegmentField } from './BusinessSegmentField';
import { FipeVehicleFields } from './FipeVehicleFields';
import { LegalDocTab, LegalModal } from './LegalModal';

interface VipInviteCompletionModalProps {
  token: string;
  onClose: () => void;
  onGoToLogin: () => void;
  onActivationSuccess: (activatedProfile: Profile) => Promise<void> | void;
}

export function VipInviteCompletionModal({
  token,
  onClose,
  onGoToLogin,
  onActivationSuccess,
}: VipInviteCompletionModalProps) {
  // ALL React hooks strictly at the top before any conditional return
  const [isLoadingInvite, setIsLoadingInvite] = useState<boolean>(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invite, setInvite] = useState<VipInviteDetails | null>(null);

  const [accessPin, setAccessPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [emailInput, setEmailInput] = useState<string>('');

  const [addressValue, setAddressValue] = useState<StructuredAddressValue>({
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    cityUf: 'Porto Alegre / RS',
  });

  // Lojista / Empresa extra fields
  const [storeName, setStoreName] = useState<string>('');
  const [companyLegalName, setCompanyLegalName] = useState<string>('');
  const [segmentOption, setSegmentOption] = useState<string>('');
  const [segmentCustom, setSegmentCustom] = useState<string>('');

  // Motorista / Entregador extra fields
  const [vehicleType, setVehicleType] = useState<VehicleType>('Moto');
  const [propulsion, setPropulsion] = useState<PropulsionType>('Combustão');
  const [vehicleModel, setVehicleModel] = useState<string>('');
  const [vehicleColor, setVehicleColor] = useState<string>('');
  const [plate, setPlate] = useState<string>('');
  const [pixKey, setPixKey] = useState<string>('');

  // Private document uploads ("documentos-entregadores")
  const [courierDocs, setCourierDocs] = useState<CourierDocumentsBundle>({});
  const [uploadingDocKey, setUploadingDocKey] =
    useState<CourierDocumentKey | null>(null);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);

  const [acceptedTerms, setAcceptedTerms] = useState<boolean>(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingInvite(true);
    setInviteError(null);

    void fetchVipInviteByTokenInSupabase(token)
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setInviteError(
            'Convite VIP não encontrado ou expirado. Verifique o link recebido no WhatsApp ou solicite um novo acesso na página inicial.'
          );
          setInvite(null);
          return;
        }
        setInvite(found);
        setStoreName(found.name);
        setCompanyLegalName(found.name);
      })
      .catch((err) => {
        if (cancelled) return;
        setInviteError(
          err instanceof Error
            ? err.message
            : 'Não foi possível validar seu convite no Supabase.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingInvite(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const normalizedEmailInput = normalizeEmail(emailInput);
  const hasEmailTyped = normalizedEmailInput.length > 0;
  const isEmailFormatValid = isValidEmail(normalizedEmailInput);

  const handleVehicleTypeChange = (nextVehicle: VehicleType) => {
    setVehicleType(nextVehicle);
    if (nextVehicle === 'Bike') {
      setPropulsion('Propulsão Humana (Convencional)');
      setPlate('');
    } else {
      setPropulsion((prev) =>
        prev === 'Elétrica / Pedal Assistido (E-Bike)' || prev === 'Elétrico'
          ? 'Elétrico'
          : 'Combustão'
      );
    }
  };

  const handleCourierDocumentUpload = async (
    docKey: CourierDocumentKey,
    label: string,
    file?: File | null
  ) => {
    if (!file || !invite) return;
    setDocUploadError(null);
    setSubmitError(null);
    setUploadingDocKey(docKey);
    try {
      const uploadedMeta: CourierDocumentFileMeta =
        await uploadCourierDocumentToPrivateStorage({
          file,
          ownerId: invite.id || invite.token,
          docKey,
          label,
        });
      setCourierDocs((prev) => ({
        ...prev,
        [docKey]: uploadedMeta,
        lgpdAcceptedAt: new Date().toISOString(),
      }));
    } catch (err) {
      setDocUploadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar este documento para o armazenamento privado.'
      );
    } finally {
      setUploadingDocKey(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    setSubmitError(null);

    const cleanPin = accessPin.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setSubmitError('Crie uma senha/PIN numérica com exatamente 4 dígitos.');
      return;
    }
    if (cleanPin !== confirmPin.trim()) {
      setSubmitError('Os dois campos de senha/PIN de 4 dígitos não conferem.');
      return;
    }

    const cleanEmail = normalizeEmail(emailInput);
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setSubmitError(
        'Informe um endereço de e-mail válido e obrigatório para ativar sua conta.'
      );
      return;
    }

    if (
      !addressValue.street.trim() ||
      !addressValue.number.trim() ||
      !addressValue.neighborhood.trim()
    ) {
      setSubmitError(
        'Preencha seu endereço completo (Rua/Avenida, Número e Bairro) para ativar sua conta.'
      );
      return;
    }

    const isCourier = invite.profileCategory === 'entregador';
    const isPjMerchant = !isCourier && invite.personType === 'PJ';

    if (isPjMerchant) {
      if (!storeName.trim()) {
        setSubmitError('Informe o nome da sua loja ou empresa.');
        return;
      }
      if (
        segmentOption === OTHER_BUSINESS_SEGMENT_OPTION &&
        !segmentCustom.trim()
      ) {
        setSubmitError('Descreva o segmento do seu negócio.');
        return;
      }
    }

    if (isCourier) {
      if (uploadingDocKey) {
        setSubmitError(
          'Aguarde a conclusão do envio do documento para o armazenamento seguro.'
        );
        return;
      }
      if (!vehicleModel.trim() || !vehicleColor.trim()) {
        setSubmitError(
          'Selecione a marca/modelo e a cor do seu veículo para concluir o cadastro.'
        );
        return;
      }
      if (vehicleType !== 'Bike' && !isValidBrazilianPlate(plate)) {
        setSubmitError(
          'Informe uma placa válida em letras maiúsculas (ex.: ABC1D23 ou ABC-1234).'
        );
        return;
      }
      if (
        !courierDocs.cnhOuRg ||
        !courierDocs.comprovanteResidencia ||
        !courierDocs.selfieDocumento ||
        (vehicleType !== 'Bike' && !courierDocs.crlv)
      ) {
        setSubmitError(
          vehicleType === 'Bike'
            ? 'Envie os documentos obrigatórios: RG/CNH, Comprovante de Residência e Selfie com documento.'
            : 'Envie todos os 4 documentos obrigatórios: CNH, CRLV do veículo, Comprovante de Residência e Selfie com documento.'
        );
        return;
      }
    }

    if (!acceptedTerms) {
      setSubmitError(
        'Para concluir seu cadastro, concorde com os Termos de Uso e Política de Privacidade do Rota Justa.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const finalSegment = isPjMerchant
        ? resolveFinalBusinessSegment(segmentOption, segmentCustom)
        : undefined;

      const activated = await completeVipInviteRegistrationInSupabase({
        token: invite.token,
        accessPin: cleanPin,
        email: cleanEmail,
        cep: addressValue.cep,
        street: addressValue.street,
        number: addressValue.number,
        complement: addressValue.complement,
        neighborhood: addressValue.neighborhood,
        lat: addressValue.lat,
        lng: addressValue.lng,
        storeName: isPjMerchant ? storeName.trim() : undefined,
        companyLegalName: isPjMerchant
          ? companyLegalName.trim() || storeName.trim()
          : undefined,
        businessSegment: finalSegment || undefined,
        vehicleType: isCourier ? vehicleType : undefined,
        propulsion: isCourier ? propulsion : undefined,
        vehicleModel: isCourier ? vehicleModel.trim() : undefined,
        vehicleColor: isCourier ? vehicleColor.trim() : undefined,
        plate:
          isCourier && vehicleType !== 'Bike'
            ? plate.trim().toUpperCase()
            : undefined,
        pixKey: isCourier ? pixKey.trim() || undefined : undefined,
        courierDocuments: isCourier
          ? {
              ...courierDocs,
              lgpdAcceptedAt:
                courierDocs.lgpdAcceptedAt || new Date().toISOString(),
              submittedAt: new Date().toISOString(),
            }
          : undefined,
        acceptsMarketing: true,
      });

      await onActivationSuccess(activated);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Erro ao concluir seu cadastro no Supabase.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vip-invite-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-zinc-200 bg-zinc-50 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo variant="navbar" theme="light" hideSubtitleOnMobile />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar conclusão de cadastro"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 transition-colors shrink-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[82vh] overflow-y-auto p-5 sm:p-7 space-y-6">
          {isLoadingInvite ? (
            <div className="py-12 text-center space-y-3">
              <Loader2
                className="mx-auto h-8 w-8 animate-spin text-emerald-600"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-zinc-800">
                Validando seu convite VIP no Supabase...
              </p>
              <p className="text-xs text-zinc-500 font-mono">
                Token: {token}
              </p>
            </div>
          ) : inviteError || !invite ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600 border border-red-200">
                <AlertCircle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="vip-invite-modal-title"
                  className="font-display text-xl font-bold text-zinc-900"
                >
                  Convite VIP indisponível
                </h2>
                <p className="text-sm text-zinc-600 max-w-md mx-auto">
                  {inviteError || 'Este link de convite não é válido.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-zinc-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  Voltar ao início
                </button>
                <button
                  type="button"
                  onClick={onGoToLogin}
                  className="rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Já tenho conta · Entrar
                </button>
              </div>
            </div>
          ) : invite.vipStatus === 'pendente' ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                <ShieldCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="vip-invite-modal-title"
                  className="font-display text-xl font-bold text-zinc-900"
                >
                  Acesso VIP aguardando liberação
                </h2>
                <p className="text-sm text-zinc-600 max-w-md mx-auto">
                  Olá, <strong>{invite.name}</strong>! Seu pré-cadastro VIP já está registrado, mas ainda aguarda a liberação da equipe Rota Justa para ativar a conta.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-zinc-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Voltar ao início
              </button>
            </div>
          ) : invite.vipStatus === 'ativado' ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="vip-invite-modal-title"
                  className="font-display text-xl font-bold text-zinc-900"
                >
                  Conta VIP já ativada!
                </h2>
                <p className="text-sm text-zinc-600 max-w-md mx-auto">
                  Este convite já foi concluído. Acesse com seu WhatsApp{' '}
                  <span className="font-mono font-semibold text-zinc-900">
                    {invite.whatsapp}
                  </span>{' '}
                  e sua senha/PIN de 4 dígitos.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToLogin}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Ir para Login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Convite VIP Liberado</span>
                </div>
                <h2
                  id="vip-invite-modal-title"
                  className="font-display text-2xl font-bold tracking-tight text-zinc-900"
                >
                  Conclua seu cadastro
                </h2>
                <p className="text-xs sm:text-sm text-zinc-600">
                  Seus dados iniciais do pré-cadastro VIP já estão preenchidos abaixo. Crie sua senha/PIN e informe seu endereço para ativar sua conta imediatamente.
                </p>
              </div>

              {/* Pre-filled VIP data from Supabase (read-only) */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-900 uppercase tracking-wide">
                    Dados confirmados no pré-cadastro VIP
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-white border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                    {invite.profileCategory === 'entregador' ? (
                      <Bike className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : invite.personType === 'PJ' ? (
                      <Store className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{invite.profileLabel}</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                      Nome
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={invite.name}
                      className="w-full rounded-lg border border-emerald-200/80 bg-white px-3 py-2 text-xs font-semibold text-zinc-900 cursor-default"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                      Telefone / WhatsApp
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={invite.whatsapp}
                      className="w-full rounded-lg border border-emerald-200/80 bg-white px-3 py-2 font-mono text-xs font-semibold text-zinc-900 cursor-default"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                      CPF ou CNPJ
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={invite.document || 'Não informado'}
                      className="w-full rounded-lg border border-emerald-200/80 bg-white px-3 py-2 font-mono text-xs font-semibold text-zinc-900 cursor-default"
                    />
                  </div>
                </div>
              </div>

              {/* Password / 4-digit Access PIN + Mandatory Email */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="vip-complete-pin"
                    className="block text-xs font-semibold text-zinc-700 mb-1"
                  >
                    Crie sua Senha / PIN (4 dígitos) *
                  </label>
                  <div className="relative">
                    <KeyRound
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id="vip-complete-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={accessPin}
                      onChange={(e) =>
                        setAccessPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 py-2.5 font-mono text-sm tracking-[0.35em] text-zinc-900 placeholder:tracking-normal placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="vip-complete-pin-confirm"
                    className="block text-xs font-semibold text-zinc-700 mb-1"
                  >
                    Confirmar Senha / PIN *
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id="vip-complete-pin-confirm"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={confirmPin}
                      onChange={(e) =>
                        setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 py-2.5 font-mono text-sm tracking-[0.35em] text-zinc-900 placeholder:tracking-normal placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="vip-complete-email"
                    className="block text-xs font-semibold text-zinc-700 mb-1"
                  >
                    E-mail *
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id="vip-complete-email"
                      type="email"
                      required
                      aria-invalid={hasEmailTyped && !isEmailFormatValid}
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="nome@dominio.com"
                      className={`w-full rounded-lg border bg-white pl-9 pr-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none ${
                        hasEmailTyped && !isEmailFormatValid
                          ? 'border-red-400 focus:border-red-600'
                          : 'border-zinc-300 focus:border-emerald-600'
                      }`}
                    />
                  </div>
                  {hasEmailTyped && !isEmailFormatValid && (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      Informe um e-mail válido (ex.: nome@dominio.com).
                    </p>
                  )}
                </div>
              </div>

              {/* Merchant PJ Extra Details */}
              {invite.profileCategory !== 'entregador' &&
                invite.personType === 'PJ' && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3.5">
                    <p className="text-xs font-bold text-zinc-800">
                      Dados comerciais da loja / empresa
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="vip-complete-store-name"
                          className="block text-xs font-semibold text-zinc-700 mb-1"
                        >
                          Nome da Loja / Nome Fantasia *
                        </label>
                        <input
                          id="vip-complete-store-name"
                          type="text"
                          required
                          value={storeName}
                          onChange={(e) => setStoreName(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="vip-complete-legal-name"
                          className="block text-xs font-semibold text-zinc-700 mb-1"
                        >
                          Razão Social
                        </label>
                        <input
                          id="vip-complete-legal-name"
                          type="text"
                          value={companyLegalName}
                          onChange={(e) => setCompanyLegalName(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                    <BusinessSegmentField
                      idPrefix="vip-complete"
                      selectedOption={segmentOption}
                      customText={segmentCustom}
                      onChangeSelectedOption={setSegmentOption}
                      onChangeCustomText={setSegmentCustom}
                      required={false}
                    />
                  </div>
                )}

              {/* Courier Extra Details: Documentação e Veículo */}
              {invite.profileCategory === 'entregador' && (
                <div className="rounded-xl border border-emerald-200/80 bg-zinc-50/80 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2.5">
                    <div>
                      <p className="text-sm font-bold text-zinc-900">
                        Documentação e Veículo
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Informe o veículo e envie os documentos obrigatórios para validação interna.
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Bucket Privado</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="vip-complete-vehicle"
                        className="block text-xs font-semibold text-zinc-700 mb-1"
                      >
                        Tipo de Veículo *
                      </label>
                      <select
                        id="vip-complete-vehicle"
                        value={vehicleType}
                        onChange={(e) =>
                          handleVehicleTypeChange(e.target.value as VehicleType)
                        }
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      >
                        <option value="Moto">Moto</option>
                        <option value="Carro Pequeno (Passeio)">
                          Carro / Fiorino
                        </option>
                        <option value="Utilitário / Picape / Van">
                          Van / Utilitário
                        </option>
                        <option value="Bike">Bicicleta</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="vip-complete-propulsion"
                        className="block text-xs font-semibold text-zinc-700 mb-1"
                      >
                        Propulsão *
                      </label>
                      <select
                        id="vip-complete-propulsion"
                        value={propulsion}
                        onChange={(e) =>
                          setPropulsion(e.target.value as PropulsionType)
                        }
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                      >
                        {getPropulsionOptionsForVehicle(vehicleType).map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <FipeVehicleFields
                    idPrefix="vip-complete-fipe"
                    vehicleType={vehicleType}
                    vehicleModel={vehicleModel}
                    vehicleColor={vehicleColor}
                    plate={plate}
                    onChangeVehicleModel={setVehicleModel}
                    onChangeVehicleColor={setVehicleColor}
                    onChangePlate={setPlate}
                    required
                    plateRequired={vehicleType !== 'Bike'}
                  />

                  <div>
                    <label
                      htmlFor="vip-complete-pix"
                      className="block text-xs font-semibold text-zinc-700 mb-1"
                    >
                      Chave Pix para repasses (opcional agora)
                    </label>
                    <input
                      id="vip-complete-pix"
                      type="text"
                      value={pixKey}
                      onChange={(e) => setPixKey(e.target.value)}
                      placeholder="CPF, Telefone, E-mail ou Chave Aleatória"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  {/* Mandatory Document Uploads (foto ou PDF) */}
                  <div className="space-y-2.5 pt-1">
                    <p className="text-xs font-bold text-zinc-800">
                      Envio obrigatório de documentos (Foto ou PDF · máx. 10 MB)
                    </p>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {(
                        [
                          {
                            key: 'cnhOuRg' as CourierDocumentKey,
                            label:
                              vehicleType === 'Bike'
                                ? 'RG ou CNH (Bicicleta)'
                                : 'CNH (Habilitação)',
                            hint:
                              vehicleType === 'Bike'
                                ? 'Frente e verso legível'
                                : 'CNH ativa com foto visível',
                            required: true,
                          },
                          {
                            key: 'crlv' as CourierDocumentKey,
                            label: 'CRLV do Veículo',
                            hint:
                              vehicleType === 'Bike'
                                ? 'Dispensado para Bicicleta'
                                : 'Documento atualizado do veículo',
                            required: vehicleType !== 'Bike',
                          },
                          {
                            key: 'comprovanteResidencia' as CourierDocumentKey,
                            label: 'Comprovante de Residência',
                            hint: 'Água, luz, internet ou fatura recente',
                            required: true,
                          },
                          {
                            key: 'selfieDocumento' as CourierDocumentKey,
                            label: 'Selfie com Documento',
                            hint: 'Rosto visível segurando o RG/CNH',
                            required: true,
                          },
                        ] as const
                      ).map((docItem) => {
                        const uploaded = courierDocs[docItem.key];
                        const isUploadingThis = uploadingDocKey === docItem.key;
                        const isDisabled =
                          docItem.key === 'crlv' && vehicleType === 'Bike';

                        return (
                          <label
                            key={docItem.key}
                            htmlFor={`vip-doc-${docItem.key}`}
                            className={`flex flex-col justify-between rounded-xl border p-3 transition-colors ${
                              isDisabled
                                ? 'border-zinc-200 bg-zinc-100/70 opacity-65 cursor-not-allowed'
                                : uploaded
                                ? 'border-emerald-300 bg-emerald-50/70 cursor-pointer hover:bg-emerald-50'
                                : 'border-zinc-300 bg-white cursor-pointer hover:border-emerald-500'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-zinc-900">
                                  {docItem.label}{' '}
                                  {docItem.required && (
                                    <span className="text-red-600">*</span>
                                  )}
                                </p>
                                <p className="text-[11px] text-zinc-500 mt-0.5">
                                  {docItem.hint}
                                </p>
                              </div>
                              {isUploadingThis ? (
                                <Loader2
                                  className="h-4 w-4 animate-spin text-emerald-600 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : uploaded ? (
                                <FileCheck2
                                  className="h-4 w-4 text-emerald-600 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <UploadCloud
                                  className="h-4 w-4 text-zinc-400 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </div>

                            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                              {isDisabled ? (
                                <span className="text-zinc-500 font-medium">
                                  Não exigido para Bicicleta
                                </span>
                              ) : uploaded ? (
                                <span className="truncate font-medium text-emerald-800">
                                  Enviado: {uploaded.fileName}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <FileUp className="h-3 w-3" aria-hidden="true" />
                                  <span>Selecionar foto ou PDF</span>
                                </span>
                              )}
                            </div>

                            <input
                              id={`vip-doc-${docItem.key}`}
                              type="file"
                              accept="image/*,.pdf,application/pdf"
                              disabled={isDisabled || Boolean(uploadingDocKey)}
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                void handleCourierDocumentUpload(
                                  docItem.key,
                                  docItem.label,
                                  file
                                );
                                e.target.value = '';
                              }}
                            />
                          </label>
                        );
                      })}
                    </div>

                    {docUploadError && (
                      <p
                        role="alert"
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700"
                      >
                        {docUploadError}
                      </p>
                    )}

                    {/* LGPD Short Security Notice */}
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950">
                      <ShieldCheck
                        className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        <strong>Privacidade LGPD:</strong> seus documentos são salvos em
                        armazenamento privado criptografado apenas para validação interna de
                        segurança do Rota Justa, sem exibição pública.
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Address Fields */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                <AddressAutocompleteFields
                  idPrefix="vip-complete-address"
                  sectionLabel="Endereço completo para ativação *"
                  value={addressValue}
                  onChange={setAddressValue}
                  compact
                />
              </div>

              {/* Terms acceptance */}
              <label className="flex items-start gap-2.5 text-xs text-zinc-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>
                  Li e concordo com os{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('termos')}
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                  >
                    Termos de Uso
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('privacidade')}
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                  >
                    Política de Privacidade
                  </button>{' '}
                  do Rota Justa.
                </span>
              </label>

              {submitError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {submitError}
                </p>
              )}

              {!isEmailFormatValid && (
                <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Informe um e-mail válido no campo <strong>E-mail *</strong> para liberar a ativação da conta.
                </p>
              )}

              <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end pt-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmitting ||
                    Boolean(uploadingDocKey) ||
                    !isEmailFormatValid
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>
                        {invite.profileCategory === 'entregador'
                          ? 'Enviando documentos...'
                          : 'Ativando conta...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {invite.profileCategory === 'entregador'
                          ? 'Enviar documentos e concluir'
                          : 'Ativar conta e entrar'}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {legalModalTab && (
        <LegalModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
          onAccept={() => {
            setAcceptedTerms(true);
            setLegalModalTab(null);
          }}
        />
      )}
    </div>
  );
}

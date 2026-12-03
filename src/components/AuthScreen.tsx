import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  Trash2,
  User,
  UserPlus,
  Zap,
} from 'lucide-react';
import { AddressAutocompleteFields } from './AddressAutocompleteFields';
import { BusinessSegmentField } from './BusinessSegmentField';
import { CourierAvatar } from './CourierAvatar';
import { FipeVehicleFields } from './FipeVehicleFields';
import { LegalDocTab, LegalModal } from './LegalModal';
import { PWAInstallButton } from './PWAInstallButton';
import { RotaJustaLogo } from './RotaJustaLogo';
import {
  insertProfileInSupabase,
  loginWithPhoneAndPin,
  verifyLoginTwoFactor,
} from '../lib/supabaseService';
import {
  PersonType,
  PixKeyType,
  Profile,
  PropulsionType,
  VehicleType,
} from '../types';
import {
  formatCnpjMask,
  formatCpfMask,
  isValidCnpj,
  isValidCpf,
  lookupCnpjBrasilApi,
  onlyDigits,
} from '../utils/documentValidation';
import {
  OTHER_BUSINESS_SEGMENT_OPTION,
  resolveFinalBusinessSegment,
} from '../utils/businessSegments';
import {
  formatFullAddressLine,
  splitCityUf,
  StructuredAddressValue,
  validateRequiredStructuredAddress,
} from '../utils/addressLookup';
import { isValidBrazilianPlate } from '../utils/courierIdentity';
import { getFipeGroupForVehicleType } from '../utils/fipeApi';
import { isValidEmail, normalizeEmail } from '../utils/emailValidation';
import {
  extractPhoneDigits,
  formatLoginPhoneOrAdmin,
  formatPhoneMask,
  isValidBrPhone,
} from '../utils/phoneValidation';
import { uploadImageToSupabaseStorage } from '../lib/supabaseStorage';
import { getPixKeyPlaceholder, PIX_KEY_TYPES } from '../utils/pix';
import { hasCleanMobilityDiscount } from '../utils/pricing';
import {
  BIKE_RADIUS_OPTIONS,
  getVehicleCompatibilityLabel,
  VEHICLE_CATEGORIES,
} from '../utils/vehicleCompatibility';

export type AuthTab = 'entrar' | 'cadastrar';
export type RegProfileChoice =
  | 'pf_solicitante'
  | 'pj_lojista'
  | 'pf_entregador';

interface AuthScreenProps {
  onLoginSuccess: (profile: Profile) => void;
  isDatabaseEmpty: boolean;
  isCheckingEmpty: boolean;
  isSeeding: boolean;
  dbError: string | null;
  onSeedTestData: () => Promise<void>;
  onRetryConnection: () => Promise<void>;
  initialTab?: AuthTab;
  initialRegChoice?: RegProfileChoice;
  onBackToLanding?: () => void;
}

export function AuthScreen({
  onLoginSuccess,
  isDatabaseEmpty,
  isCheckingEmpty,
  isSeeding,
  dbError,
  onSeedTestData,
  onRetryConnection,
  initialTab = 'entrar',
  initialRegChoice = 'pf_solicitante',
  onBackToLanding,
}: AuthScreenProps) {
  const [authTab, setAuthTab] = useState<AuthTab>(initialTab);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Pending / Blocked / 2FA challenge state
  const [pendingProfile, setPendingProfile] = useState<Profile | null>(null);
  const [blockedProfile, setBlockedProfile] = useState<Profile | null>(null);
  const [twoFactorProfile, setTwoFactorProfile] = useState<Profile | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorError, setTwoFactorError] = useState('');
  const [isVerifying2FA, setIsVerifying2FA] = useState(false);

  // Registration form state
  const [regChoice, setRegChoice] =
    useState<RegProfileChoice>(initialRegChoice);
  const [regDocument, setRegDocument] = useState('');
  const [companyLegalName, setCompanyLegalName] = useState('');
  const [isLookingUpCnpj, setIsLookingUpCnpj] = useState(false);
  const [cnpjLookupStatus, setCnpjLookupStatus] = useState<{
    cnpj: string;
    isActive: boolean;
    statusText: string;
    message?: string;
  } | null>(null);
  const lastLookedUpCnpjRef = useRef<string>('');

  const [regName, setRegName] = useState('');
  const [regSegmentOption, setRegSegmentOption] = useState('');
  const [regSegmentCustom, setRegSegmentCustom] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPin, setRegPin] = useState('');
  const [regCustomerAddr, setRegCustomerAddr] =
    useState<StructuredAddressValue>({
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      cityUf: 'Porto Alegre / RS',
    });
  const [vehicleType, setVehicleType] = useState<VehicleType>('Moto');
  const [propulsion, setPropulsion] = useState<PropulsionType>('Elétrico');
  const [regAvatarUrl, setRegAvatarUrl] = useState<string>('');
  const [isCompressingAvatar, setIsCompressingAvatar] = useState(false);
  const [regVehicleModel, setRegVehicleModel] = useState<string>('');
  const [regVehicleColor, setRegVehicleColor] = useState<string>('');
  const [regVehiclePlate, setRegVehiclePlate] = useState<string>('');
  const [bikeMaxRadiusKm, setBikeMaxRadiusKm] = useState<number | null>(3);
  const [hasEar, setHasEar] = useState<boolean>(false);
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('Telefone');
  const [pixKey, setPixKey] = useState<string>('');
  const [acceptedTerms, setAcceptedTerms] = useState<boolean>(false);
  const [acceptsMarketing, setAcceptsMarketing] = useState<boolean>(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [regError, setRegError] = useState('');

  useEffect(() => {
    setAuthTab(initialTab);
    setPendingProfile(null);
    setBlockedProfile(null);
    setTwoFactorProfile(null);
    setLoginError('');
    setRegError('');
  }, [initialTab]);

  useEffect(() => {
    setRegChoice(initialRegChoice);
    setRegDocument('');
    setCompanyLegalName('');
    setRegSegmentOption('');
    setRegSegmentCustom('');
    setRegCustomerAddr({
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      cityUf: 'Porto Alegre / RS',
    });
    setCnpjLookupStatus(null);
    lastLookedUpCnpjRef.current = '';
    setRegError('');
  }, [initialRegChoice]);

  const regRole: 'lojista' | 'entregador' =
    regChoice === 'pf_entregador' ? 'entregador' : 'lojista';
  const regPersonType: PersonType =
    regChoice === 'pj_lojista' ? 'PJ' : 'PF';

  const handleVehicleTypeChange = (nextVehicle: VehicleType) => {
    const prevGroup = getFipeGroupForVehicleType(vehicleType);
    const nextGroup = getFipeGroupForVehicleType(nextVehicle);
    setVehicleType(nextVehicle);
    if (prevGroup !== nextGroup) {
      setRegVehicleModel('');
    }
    if (nextVehicle === 'Bike') {
      setPropulsion((prev) =>
        prev === 'Combustão' || prev === 'Propulsão Humana (Convencional)'
          ? 'Propulsão Humana (Convencional)'
          : 'Elétrica / Pedal Assistido (E-Bike)'
      );
      setRegVehiclePlate('');
    } else {
      setPropulsion((prev) =>
        prev === 'Combustão' || prev === 'Propulsão Humana (Convencional)'
          ? 'Combustão'
          : 'Elétrico'
      );
    }
  };

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRegError('');
    setIsCompressingAvatar(true);
    try {
      const publicUrl = await uploadImageToSupabaseStorage({
        file,
        folder: 'profiles',
        ownerId:
          onlyDigits(regDocument) ||
          onlyDigits(regPhone) ||
          regPersonType.toLowerCase(),
        maxWidth: regPersonType === 'PJ' ? 480 : 320,
        quality: 0.8,
      });
      setRegAvatarUrl(publicUrl);
    } catch (err) {
      setRegError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar a imagem selecionada.'
      );
    } finally {
      setIsCompressingAvatar(false);
      e.target.value = '';
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setPendingProfile(null);
    setBlockedProfile(null);

    const trimmedLogin = loginIdentifier.trim();
    if (!trimmedLogin) {
      setLoginError('Informe seu telefone cadastrado com DDD ou o usuário admin.');
      return;
    }
    if (trimmedLogin.toLowerCase() !== 'admin' && !isValidBrPhone(trimmedLogin)) {
      setLoginError(
        'Telefone incompleto ou inválido. Informe DDD + número (10 ou 11 dígitos, ex.: (51) 99999-0000) ou o usuário admin.'
      );
      return;
    }
    if (!/^\d{4}$/.test(loginPin.trim())) {
      setLoginError('Digite o PIN de 4 dígitos numéricos.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const profile = await loginWithPhoneAndPin(loginIdentifier, loginPin);
      if (!profile) {
        setLoginError('Telefone/usuário ou PIN de 4 dígitos incorreto.');
        return;
      }

      if (
        (profile.approvalStatus === 'Aguardando Aprovação' ||
          profile.approvalStatus === 'Em Análise de Documentos') &&
        profile.role !== 'lojista'
      ) {
        setPendingProfile(profile);
        return;
      }

      if (profile.approvalStatus === 'Bloqueado') {
        setBlockedProfile(profile);
        return;
      }

      if (profile.twoFactorEnabled) {
        setTwoFactorProfile(profile);
        setTwoFactorCode('');
        setTwoFactorError('');
        return;
      }

      onLoginSuccess(profile);
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Erro ao consultar o Supabase.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRecheckPending = async () => {
    if (!pendingProfile) return;
    setIsLoggingIn(true);
    setLoginError('');
    try {
      const refreshed = await loginWithPhoneAndPin(
        loginIdentifier.trim() || pendingProfile.phone,
        loginPin.trim() || regPin.trim()
      );
      if (!refreshed) {
        setPendingProfile(null);
        setAuthTab('entrar');
        return;
      }
      if (refreshed.approvalStatus === 'Aprovado') {
        if (refreshed.twoFactorEnabled) {
          setPendingProfile(null);
          setTwoFactorProfile(refreshed);
          setTwoFactorCode('');
          setTwoFactorError('');
          return;
        }
        onLoginSuccess(refreshed);
        return;
      }
      if (refreshed.approvalStatus === 'Bloqueado') {
        setPendingProfile(null);
        setBlockedProfile(refreshed);
        return;
      }
      setPendingProfile(refreshed);
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Erro ao verificar status.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorProfile) return;
    setTwoFactorError('');

    if (!/^\d{6}$/.test(twoFactorCode.trim())) {
      setTwoFactorError('Digite o código de 6 dígitos do aplicativo autenticador.');
      return;
    }

    setIsVerifying2FA(true);
    try {
      const ok = await verifyLoginTwoFactor(
        twoFactorProfile.id,
        twoFactorCode.trim()
      );
      if (!ok) {
        setTwoFactorError('Código de 6 dígitos inválido ou expirado.');
        return;
      }
      const verifiedProfile = twoFactorProfile;
      setTwoFactorProfile(null);
      setTwoFactorCode('');
      onLoginSuccess(verifiedProfile);
    } catch (err) {
      setTwoFactorError(
        err instanceof Error
          ? err.message
          : 'Erro ao validar código 2FA no Supabase.'
      );
    } finally {
      setIsVerifying2FA(false);
    }
  };

  const handleSelectRegChoice = (choice: RegProfileChoice) => {
    const prevWasPj = regChoice === 'pj_lojista';
    const nextIsPj = choice === 'pj_lojista';
    setRegChoice(choice);
    setRegError('');
    if (prevWasPj !== nextIsPj) {
      setRegDocument('');
      setCompanyLegalName('');
      setRegSegmentOption('');
      setRegSegmentCustom('');
      setCnpjLookupStatus(null);
      lastLookedUpCnpjRef.current = '';
    }
  };

  const handleDocumentChange = (raw: string) => {
    setRegError('');
    if (regPersonType === 'PJ') {
      const masked = formatCnpjMask(raw);
      setRegDocument(masked);
      const digits = onlyDigits(masked);
      if (digits !== cnpjLookupStatus?.cnpj) {
        setCnpjLookupStatus(null);
        setCompanyLegalName('');
      }
      if (digits.length < 14) {
        lastLookedUpCnpjRef.current = '';
      }
    } else {
      setRegDocument(formatCpfMask(raw));
    }
  };

  const runCnpjLookup = async (rawCnpj: string) => {
    const digits = onlyDigits(rawCnpj);
    if (!isValidCnpj(digits)) {
      setCnpjLookupStatus({
        cnpj: digits,
        isActive: false,
        statusText: 'INVÁLIDO',
        message: 'CNPJ matematicamente inválido. Confira os 14 dígitos.',
      });
      return null;
    }

    lastLookedUpCnpjRef.current = digits;
    setIsLookingUpCnpj(true);
    setRegError('');
    try {
      const result = await lookupCnpjBrasilApi(digits);
      setCnpjLookupStatus({
        cnpj: digits,
        isActive: result.isActive,
        statusText: result.statusText,
        message: result.errorMessage,
      });
      if (result.isActive && result.companyLegalName) {
        setCompanyLegalName(result.companyLegalName);
        if (!regName.trim()) {
          setRegName(result.tradeName || result.companyLegalName);
        }
      }
      return result;
    } finally {
      setIsLookingUpCnpj(false);
    }
  };

  useEffect(() => {
    if (regPersonType !== 'PJ') return;
    const digits = onlyDigits(regDocument);
    if (
      digits.length === 14 &&
      isValidCnpj(digits) &&
      lastLookedUpCnpjRef.current !== digits &&
      !isLookingUpCnpj
    ) {
      void runCnpjLookup(digits);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regDocument, regPersonType]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setPendingProfile(null);
    setBlockedProfile(null);

    if (!acceptedTerms) {
      setRegError(
        'Para concluir o cadastro, leia e concorde com os Termos de Uso e a Política de Privacidade do RotaJusta.'
      );
      return;
    }

    const cleanEmail = normalizeEmail(regEmail);
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setRegError(
        'Informe um e-mail válido (ex.: nome@dominio.com) para concluir o cadastro.'
      );
      return;
    }

    const docDigits = onlyDigits(regDocument);

    if (regPersonType === 'PJ') {
      if (!isValidCnpj(docDigits)) {
        setRegError(
          'CNPJ inválido. Verifique os dígitos informados (não são aceitos números repetidos ou dígitos verificadores incorretos).'
        );
        return;
      }

      let verifiedLegalName = companyLegalName.trim();

      // Garante validação na Receita via BrasilAPI se ainda não consultado ou inativo
      if (
        !cnpjLookupStatus ||
        cnpjLookupStatus.cnpj !== docDigits ||
        !cnpjLookupStatus.isActive
      ) {
        const lookup = await runCnpjLookup(docDigits);
        if (lookup && !lookup.isActive) {
          setRegError(
            lookup.errorMessage ||
              'Este CNPJ não está com situação ATIVA na Receita Federal.'
          );
          return;
        }
        if (lookup?.isActive && lookup.companyLegalName) {
          verifiedLegalName = lookup.companyLegalName;
        }
      }

      const trimmedLegalName = (verifiedLegalName || companyLegalName).trim();
      const trimmedStoreName = regName.trim();

      if (!trimmedLegalName) {
        setRegError(
          'Informe a Razão Social da empresa para concluir o cadastro PJ.'
        );
        return;
      }
      if (!trimmedStoreName) {
        setRegError(
          'Informe o Nome da Loja / Nome Fantasia para concluir o cadastro PJ.'
        );
        return;
      }
      if (!isValidBrPhone(regPhone)) {
        setRegError(
          'WhatsApp / Telefone incompleto ou inválido. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
        );
        return;
      }

      const finalSegment = resolveFinalBusinessSegment(
        regSegmentOption,
        regSegmentCustom
      );
      if (!regSegmentOption) {
        setRegError('Selecione o segmento do negócio da sua loja.');
        return;
      }
      if (
        regSegmentOption === OTHER_BUSINESS_SEGMENT_OPTION &&
        !regSegmentCustom.trim()
      ) {
        setRegError(
          'Informe o segmento do seu negócio no campo de texto obrigatório.'
        );
        return;
      }

      if (!/^\d{4}$/.test(regPin.trim())) {
        setRegError('Crie um PIN numérico com exatamente 4 dígitos.');
        return;
      }

      setIsRegistering(true);
      try {
        const created = await insertProfileInSupabase({
          role: 'lojista',
          personType: 'PJ',
          name: trimmedStoreName,
          companyLegalName: trimmedLegalName,
          businessSegment: finalSegment,
          avatarUrl: regAvatarUrl || undefined,
          email: cleanEmail,
          acceptsMarketing,
          phone: regPhone.trim(),
          document: regDocument,
          documentNumber: docDigits,
          neighborhood: 'Porto Alegre',
          hasEar: false,
          accessPin: regPin.trim(),
          approvalStatus: 'Aguardando Aprovação',
        });
        setLoginIdentifier(created.phone);
        setLoginPin(regPin.trim());
        setPendingProfile(created);
      } catch (err) {
        setRegError(
          err instanceof Error
            ? err.message
            : 'Erro ao criar conta no Supabase.'
        );
      } finally {
        setIsRegistering(false);
      }
      return;
    }

    // Pessoa Física (Solicitante PF ou Entregador PF) -> exige CPF válido
    if (!isValidCpf(docDigits)) {
      setRegError(
        'CPF inválido. Verifique os 11 dígitos (não são aceitos números repetidos ou dígitos verificadores incorretos).'
      );
      return;
    }

    if (!regName.trim()) {
      setRegError('Preencha seu nome completo.');
      return;
    }
    if (!isValidBrPhone(regPhone)) {
      setRegError(
        'Telefone incompleto ou inválido. Informe DDD + número com 10 ou 11 dígitos (ex.: (51) 99999-0000).'
      );
      return;
    }

    if (!/^\d{4}$/.test(regPin.trim())) {
      setRegError('Crie um PIN numérico com exatamente 4 dígitos.');
      return;
    }

    let resolvedCustomerAddrLine: string | undefined;
    let resolvedCustomerCity: string | undefined;
    let resolvedCustomerUf: string | undefined;

    if (regRole === 'lojista') {
      const addrError = validateRequiredStructuredAddress(regCustomerAddr);
      if (addrError) {
        setRegError(`Endereço obrigatório do cliente: ${addrError}`);
        return;
      }
      resolvedCustomerAddrLine = formatFullAddressLine(regCustomerAddr);
      const parsedCityUf = splitCityUf(regCustomerAddr.cityUf);
      resolvedCustomerCity = parsedCityUf.city;
      resolvedCustomerUf = parsedCityUf.uf;
    }

    if (regRole === 'entregador') {
      if (!regVehicleModel.trim() || !regVehicleColor.trim()) {
        setRegError(
          'Selecione a marca, o modelo e a cor do veículo para identificação segura do cliente.'
        );
        return;
      }
      if (vehicleType !== 'Bike') {
        if (!regVehiclePlate.trim() || !isValidBrazilianPlate(regVehiclePlate)) {
          setRegError(
            'Informe uma placa válida em letras maiúsculas (ex.: ABC1D23 ou ABC-1234).'
          );
          return;
        }
      }
    }

    setIsRegistering(true);
    try {
      const created = await insertProfileInSupabase({
        role: regRole,
        personType: 'PF',
        name: regName.trim(),
        email: cleanEmail,
        acceptsMarketing,
        phone: regPhone.trim(),
        document: regDocument,
        documentNumber: docDigits,
        address: regRole === 'lojista' ? resolvedCustomerAddrLine : undefined,
        cep: regRole === 'lojista' ? regCustomerAddr.cep.trim() : undefined,
        street: regRole === 'lojista' ? regCustomerAddr.street.trim() : undefined,
        addressNumber:
          regRole === 'lojista' ? regCustomerAddr.number.trim() : undefined,
        addressComplement:
          regRole === 'lojista'
            ? regCustomerAddr.complement.trim() || undefined
            : undefined,
        neighborhood:
          regRole === 'lojista'
            ? regCustomerAddr.neighborhood.trim() || 'Porto Alegre'
            : 'Porto Alegre',
        city: regRole === 'lojista' ? resolvedCustomerCity : undefined,
        uf: regRole === 'lojista' ? resolvedCustomerUf : undefined,
        avatarUrl: regAvatarUrl || undefined,
        vehicleType: regRole === 'entregador' ? vehicleType : undefined,
        propulsion: regRole === 'entregador' ? propulsion : undefined,
        vehicleModel:
          regRole === 'entregador' ? regVehicleModel.trim() : undefined,
        vehicleColor:
          regRole === 'entregador' ? regVehicleColor.trim() : undefined,
        plate:
          regRole === 'entregador' && vehicleType !== 'Bike'
            ? regVehiclePlate.trim().toUpperCase()
            : regRole === 'entregador' && regVehiclePlate.trim()
            ? regVehiclePlate.trim().toUpperCase()
            : undefined,
        bikeMaxRadiusKm:
          regRole === 'entregador' && vehicleType === 'Bike'
            ? bikeMaxRadiusKm
            : undefined,
        hasEar: regRole === 'entregador' ? hasEar : false,
        pixKey: regRole === 'entregador' ? pixKey.trim() || undefined : undefined,
        accessPin: regPin.trim(),
        approvalStatus:
          regRole === 'lojista' ? 'Aprovado' : 'Aguardando Aprovação',
      });

      if (regRole === 'lojista') {
        onLoginSuccess(created);
      } else {
        setLoginIdentifier(created.phone);
        setLoginPin(regPin.trim());
        setPendingProfile(created);
      }
    } catch (err) {
      setRegError(
        err instanceof Error ? err.message : 'Erro ao criar conta no Supabase.'
      );
    } finally {
      setIsRegistering(false);
    }
  };

  // Step 2: 2FA Authenticator Challenge View
  if (twoFactorProfile) {
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-7 space-y-5 shadow-xs">
          <div className="flex justify-center">
            <RotaJustaLogo variant="navbar" />
          </div>
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700">
              <KeyRound className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold text-emerald-700">
              Verificação em Duas Etapas (2FA)
            </p>
            <h1 className="font-display text-xl font-bold text-zinc-900">
              Olá, {twoFactorProfile.name}
            </h1>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Digite o código de 6 dígitos exibido no seu aplicativo autenticador
              para concluir o acesso ao RotaJusta.
            </p>
          </div>

          <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-2fa-code"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Código de 6 dígitos do Autenticador
              </label>
              <input
                id="login-2fa-code"
                type="text"
                inputMode="numeric"
                autoFocus
                maxLength={6}
                value={twoFactorCode}
                onChange={(e) =>
                  setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                placeholder="000000"
                className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 text-center font-mono text-lg font-semibold tracking-[0.35em] text-zinc-900 placeholder:text-zinc-300 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {twoFactorError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {twoFactorError}
              </p>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={isVerifying2FA}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {isVerifying2FA ? 'Validando...' : 'Confirmar e Entrar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTwoFactorProfile(null);
                  setTwoFactorCode('');
                  setTwoFactorError('');
                }}
                className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Voltar
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Friendly Pending Analysis View (PJ Lojista or Entregador)
  if (pendingProfile) {
    const isPendingPjProfile = pendingProfile.personType === 'PJ';
    const isDocsReview =
      pendingProfile.approvalStatus === 'Em Análise de Documentos';
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-7 space-y-5 shadow-xs text-center">
          <div className="flex justify-center">
            <RotaJustaLogo variant="hero" />
          </div>

          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 border border-amber-200 text-amber-600">
            <Clock className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-emerald-700">
              Porto Alegre (RS) · {isDocsReview ? 'Validação de Documentos' : 'Análise Cadastral'}
            </p>
            <h1 className="font-display text-xl font-bold text-zinc-900">
              {isPendingPjProfile
                ? 'Cadastro PJ Recebido — Em Análise'
                : isDocsReview
                ? 'Documentação em Análise'
                : 'Cadastro em Análise'}
            </h1>
            <p className="text-sm text-zinc-700 leading-relaxed">
              {isPendingPjProfile
                ? 'Seu cadastro empresarial foi recebido e está em análise para liberação da vitrine/loja. Enquanto estiver pendente de aprovação no Admin, a criação e edição de produtos e a vitrine pública permanecem bloqueadas.'
                : isDocsReview
                ? 'Seus documentos foram enviados com segurança para nosso armazenamento privado e estão em validação interna. Assim que aprovados no Admin, seu selo Verificado e o mural de entregas serão liberados.'
                : 'Seu cadastro está em análise pela equipe RotaJusta de Porto Alegre. Assim que aprovado, seu mural de entregas será liberado.'}
            </p>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-left text-xs text-zinc-600 space-y-1">
            <p>
              <span className="text-zinc-400">
                {isPendingPjProfile ? 'Loja / Empresa:' : 'Nome:'}
              </span>{' '}
              <strong className="text-zinc-900">
                {pendingProfile.businessName || pendingProfile.name}
              </strong>
            </p>
            {isPendingPjProfile && pendingProfile.companyLegalName && (
              <p>
                <span className="text-zinc-400">Razão Social:</span>{' '}
                <span className="text-zinc-800">
                  {pendingProfile.companyLegalName}
                </span>
              </p>
            )}
            {pendingProfile.businessSegment && (
              <p>
                <span className="text-zinc-400">Segmento:</span>{' '}
                <span className="text-zinc-800">
                  {pendingProfile.businessSegment}
                </span>
              </p>
            )}
            <p>
              <span className="text-zinc-400">Telefone / Login:</span>{' '}
              <span className="font-mono text-zinc-800">{pendingProfile.phone}</span>
            </p>
            {pendingProfile.vehicleType && (
              <p>
                <span className="text-zinc-400">Veículo:</span>{' '}
                <span className="text-zinc-800">
                  {pendingProfile.vehicleType} ({pendingProfile.propulsion})
                </span>
              </p>
            )}
          </div>

          {loginError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {loginError}
            </p>
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleRecheckPending()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isLoggingIn ? 'Verificando...' : 'Verificar Aprovação'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingProfile(null);
                setAuthTab('entrar');
              }}
              className="flex-1 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50"
            >
              Voltar para Entrar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Friendly Blocked Account View
  if (blockedProfile) {
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-red-200 bg-white p-7 space-y-5 shadow-xs text-center">
          <div className="flex justify-center">
            <RotaJustaLogo variant="navbar" />
          </div>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 border border-red-200 text-red-600">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-zinc-900">
              Acesso Suspenso
            </h1>
            <p className="text-sm text-zinc-600 leading-relaxed">
              O perfil de <strong>{blockedProfile.name}</strong> encontra-se bloqueado
              pela moderação. Entre em contato com a equipe RotaJusta de Porto Alegre.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setBlockedProfile(null);
              setAuthTab('entrar');
            }}
            className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Voltar para Entrar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 flex flex-col justify-between px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-lg space-y-6 my-auto">
        {onBackToLanding && (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voltar ao início</span>
            </button>
            <span className="text-[11px] font-medium text-zinc-500">
              Porto Alegre · RS
            </span>
          </div>
        )}

        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <RotaJustaLogo variant="hero" />
          </div>
          <p className="text-sm text-zinc-600">
            Entregas urbanas, rotas e pequenos fretes com taxa fixa justa em{' '}
            <strong className="font-semibold text-zinc-800">Porto Alegre · RS</strong>
          </p>

          {/* Resumo Objetivo dos Perfis */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-left">
            <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
              <p className="text-[11px] font-bold text-zinc-900">PF · Cliente</p>
              <p className="text-[11px] text-zinc-600 leading-snug">
                Compra nas lojas e solicita entregas/coletas
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
              <p className="text-[11px] font-bold text-emerald-700">PJ · Lojista</p>
              <p className="text-[11px] text-zinc-600 leading-snug">
                Anuncia na vitrine local e gerencia vendas/entregas
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2">
              <p className="text-[11px] font-bold text-zinc-900">Entregador</p>
              <p className="text-[11px] text-zinc-600 leading-snug">
                Aceita corridas e executa entregas via Pix
              </p>
            </div>
          </div>

          <div className="flex justify-center pt-0.5">
            <PWAInstallButton />
          </div>
        </div>

        {dbError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="h-4 w-4 text-red-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{dbError}</span>
            </div>
            <button
              type="button"
              onClick={() => void onRetryConnection()}
              className="rounded-md border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100 shrink-0"
            >
              Tentar
            </button>
          </div>
        )}

        {/* Main Auth Card */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7 space-y-6 shadow-xs">
          {/* Two Tabs: Entrar / Cadastrar-se */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthTab('entrar');
                setRegError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
                authTab === 'entrar'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <LogIn className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Entrar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAuthTab('cadastrar');
                setLoginError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
                authTab === 'cadastrar'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <UserPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Cadastrar-se</span>
            </button>
          </div>

          {authTab === 'entrar' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Telefone (ou usuário <span className="font-mono">admin</span>)
                </label>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    id="login-identifier"
                    type="text"
                    maxLength={15}
                    value={loginIdentifier}
                    onChange={(e) =>
                      setLoginIdentifier(formatLoginPhoneOrAdmin(e.target.value))
                    }
                    placeholder="(51) 99999-0000 ou admin"
                    className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 py-2.5 font-mono text-sm text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                {loginIdentifier.trim().length > 0 &&
                  loginIdentifier.trim().toLowerCase() !== 'admin' &&
                  !/^[a-z]+$/.test(loginIdentifier.trim().toLowerCase()) &&
                  !isValidBrPhone(loginIdentifier) && (
                    <p className="mt-1 text-[11px] font-medium text-amber-700">
                      Digite DDD + número (10 ou 11 dígitos).
                    </p>
                  )}
              </div>

              <div>
                <label
                  htmlFor="login-pin"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  PIN de 4 dígitos
                </label>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    id="login-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={loginPin}
                    onChange={(e) =>
                      setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="••••"
                    className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 py-2.5 font-mono text-sm tracking-[0.35em] text-zinc-900 placeholder:tracking-normal placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {loginError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>{isLoggingIn ? 'Entrando...' : 'Entrar no RotaJusta'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div>
                <span className="block text-xs font-semibold text-zinc-700 mb-2">
                  Como você deseja usar o RotaJusta?
                </span>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectRegChoice('pf_solicitante')}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                      regChoice === 'pf_solicitante'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <User
                      className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-semibold">
                        Pessoa Física (Quero enviar pacotes ou pedir frete)
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Exige CPF válido · Acesso imediato para solicitar entregas e
                        fretes
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectRegChoice('pj_lojista')}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                      regChoice === 'pj_lojista'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Store
                      className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-semibold">
                        Empresa / Lojista (Quero despachar vendas)
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Exige CNPJ ativo · Vitrine/loja liberada após aprovação no Admin
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectRegChoice('pf_entregador')}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                      regChoice === 'pf_entregador'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Bike
                      className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs font-semibold">
                        Entregador / Motorista (Quero fazer entregas)
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Exige CPF válido · Mural liberado após aprovação Admin
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* CPF / CNPJ Validation + BrasilAPI Lookup */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
                <label
                  htmlFor="reg-auth-document"
                  className="block text-xs font-semibold text-zinc-800"
                >
                  {regPersonType === 'PJ'
                    ? 'CNPJ da Empresa (Obrigatório)'
                    : 'CPF (Obrigatório)'}
                </label>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="reg-auth-document"
                    type="text"
                    inputMode="numeric"
                    value={regDocument}
                    onChange={(e) => handleDocumentChange(e.target.value)}
                    placeholder={
                      regPersonType === 'PJ'
                        ? '00.000.000/0001-00'
                        : '000.000.000-00'
                    }
                    className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />

                  {regPersonType === 'PJ' && (
                    <button
                      type="button"
                      disabled={
                        isLookingUpCnpj || onlyDigits(regDocument).length !== 14
                      }
                      onClick={() => void runCnpjLookup(regDocument)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isLookingUpCnpj ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Consultando...</span>
                        </>
                      ) : (
                        <>
                          <Search className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Consultar CNPJ</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Inline Real-Time Validation Feedback */}
                {regPersonType === 'PF' &&
                  onlyDigits(regDocument).length === 11 &&
                  !isValidCpf(regDocument) && (
                    <p className="text-xs font-medium text-red-700">
                      CPF matematicamente inválido. Confira os 11 dígitos.
                    </p>
                  )}
                {regPersonType === 'PF' &&
                  onlyDigits(regDocument).length === 11 &&
                  isValidCpf(regDocument) && (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>CPF válido (Módulo 11 verificado)</span>
                    </p>
                  )}

                {regPersonType === 'PJ' &&
                  onlyDigits(regDocument).length === 14 &&
                  !isValidCnpj(regDocument) && (
                    <p className="text-xs font-medium text-red-700">
                      CNPJ matematicamente inválido. Confira os 14 dígitos.
                    </p>
                  )}

                {regPersonType === 'PJ' && cnpjLookupStatus && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      cnpjLookupStatus.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    {cnpjLookupStatus.isActive ? (
                      <div className="space-y-0.5">
                        <p className="font-semibold flex items-center gap-1.5">
                          <Building2
                            className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Situação Cadastral: ATIVA</span>
                        </p>
                        {companyLegalName && (
                          <p className="text-[11px] text-emerald-800">
                            Razão Social: <strong>{companyLegalName}</strong>
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="font-medium">
                        {cnpjLookupStatus.message ||
                          `Situação Cadastral: ${cnpjLookupStatus.statusText}`}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {regChoice === 'pj_lojista' && (
                <div>
                  <label
                    htmlFor="reg-auth-legal-name"
                    className="block text-xs font-semibold text-zinc-700 mb-1.5"
                  >
                    Razão Social <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="reg-auth-legal-name"
                    type="text"
                    required
                    value={companyLegalName}
                    onChange={(e) => {
                      setCompanyLegalName(e.target.value);
                      if (regError) setRegError('');
                    }}
                    placeholder="Ex: Café e Livraria do Centro Ltda"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="reg-auth-name"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  {regChoice === 'pj_lojista'
                    ? 'Nome da Loja / Nome Fantasia'
                    : 'Nome Completo'}{' '}
                  <span className="text-red-600">*</span>
                </label>
                <input
                  id="reg-auth-name"
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => {
                    setRegName(e.target.value);
                    if (regError) setRegError('');
                  }}
                  placeholder={
                    regChoice === 'pj_lojista'
                      ? 'Ex: Café & Livraria do Centro'
                      : regChoice === 'pf_solicitante'
                      ? 'Ex: Mariana Costa'
                      : 'Ex: João Carlos Silveira'
                  }
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              {regChoice === 'pj_lojista' && (
                <BusinessSegmentField
                  idPrefix="reg-auth"
                  selectedOption={regSegmentOption}
                  customText={regSegmentCustom}
                  onChangeSelectedOption={(val) => {
                    setRegSegmentOption(val);
                    if (regError) setRegError('');
                  }}
                  onChangeCustomText={(val) => {
                    setRegSegmentCustom(val);
                    if (regError) setRegError('');
                  }}
                  required
                />
              )}

              {/* Logomarca da Loja (PJ) ou Foto de Perfil (PF / Entregador) */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
                <div>
                  <span className="block text-xs font-semibold text-zinc-800">
                    {regChoice === 'pj_lojista'
                      ? 'Logomarca da Loja'
                      : 'Foto de Perfil'}{' '}
                    <span className="font-normal text-zinc-500">
                      (enviada ao Supabase Storage)
                    </span>
                  </span>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {regChoice === 'pj_lojista'
                      ? 'Exibida ao lado do nome da sua loja na vitrine pública, ofertas e catálogo completo.'
                      : regChoice === 'pf_entregador'
                      ? 'Foto nítida do rosto exibida na aprovação e para conferência do cliente na corrida.'
                      : 'Foto exibida no seu perfil e solicitações no RotaJusta.'}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <CourierAvatar
                    name={
                      regName ||
                      (regChoice === 'pj_lojista'
                        ? companyLegalName || 'Loja'
                        : 'Usuário')
                    }
                    avatarUrl={regAvatarUrl || undefined}
                    variant={regChoice === 'pj_lojista' ? 'store' : 'person'}
                    size="lg"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="reg-profile-avatar"
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                    >
                      <Camera
                        className="h-3.5 w-3.5 text-emerald-600"
                        aria-hidden="true"
                      />
                      <span>
                        {isCompressingAvatar
                          ? 'Enviando imagem...'
                          : regAvatarUrl
                          ? regChoice === 'pj_lojista'
                            ? 'Trocar Logomarca'
                            : 'Trocar Foto'
                          : regChoice === 'pj_lojista'
                          ? 'Enviar Logomarca da Loja'
                          : 'Enviar Foto de Perfil'}
                      </span>
                      <input
                        id="reg-profile-avatar"
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleAvatarFileChange(e)}
                        className="sr-only"
                      />
                    </label>
                    {regAvatarUrl && (
                      <button
                        type="button"
                        onClick={() => setRegAvatarUrl('')}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-auth-email"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  E-mail <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    id="reg-auth-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => {
                      setRegEmail(e.target.value);
                      if (regError) setRegError('');
                    }}
                    placeholder="nome@dominio.com"
                    className={`w-full rounded-lg border bg-white pl-9 pr-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none ${
                      regEmail.trim().length > 0 && !isValidEmail(regEmail)
                        ? 'border-red-300 focus:border-red-500'
                        : 'border-zinc-300 focus:border-emerald-600'
                    }`}
                  />
                </div>
                {regEmail.trim().length > 0 && !isValidEmail(regEmail) && (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    Formato de e-mail inválido. Use um endereço como nome@dominio.com.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reg-auth-phone"
                    className="block text-xs font-semibold text-zinc-700 mb-1.5"
                  >
                    WhatsApp / Telefone
                  </label>
                  <input
                    id="reg-auth-phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    value={regPhone}
                    onChange={(e) => setRegPhone(formatPhoneMask(e.target.value))}
                    placeholder="(51) 99999-0000"
                    className={`w-full rounded-lg border bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none ${
                      extractPhoneDigits(regPhone).length > 0 &&
                      !isValidBrPhone(regPhone)
                        ? 'border-amber-300 focus:border-amber-500'
                        : 'border-zinc-300 focus:border-emerald-600'
                    }`}
                  />
                  {extractPhoneDigits(regPhone).length > 0 &&
                    !isValidBrPhone(regPhone) && (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        Informe DDD + número completo (10 ou 11 dígitos).
                      </p>
                    )}
                </div>

                <div>
                  <label
                    htmlFor="reg-auth-pin"
                    className="block text-xs font-semibold text-zinc-700 mb-1.5"
                  >
                    PIN de Acesso (4 dígitos)
                  </label>
                  <input
                    id="reg-auth-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={regPin}
                    onChange={(e) =>
                      setRegPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="Ex: 1234"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm tracking-[0.3em] text-zinc-900 placeholder:tracking-normal placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {regChoice === 'pf_solicitante' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                  <p className="text-[11px] font-medium text-emerald-900">
                    Validação de Segurança da Conta · Este endereço será salvo no seu perfil para autopreenchimento nas suas compras.
                  </p>
                  <AddressAutocompleteFields
                    idPrefix="reg-customer"
                    sectionLabel="Endereço Principal do Cliente (Obrigatório)"
                    separateCityAndUf
                    requiredFields
                    value={regCustomerAddr}
                    onChange={(next) => {
                      setRegCustomerAddr(next);
                      if (regError) setRegError('');
                    }}
                  />
                </div>
              )}

              {regRole === 'entregador' && (
                <div className="space-y-3.5 border-t border-zinc-200 pt-3.5">
                  <div>
                    <span className="block text-xs font-semibold text-zinc-700 mb-1.5">
                      Tipo de Veículo
                    </span>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {VEHICLE_CATEGORIES.map((vt) => (
                        <button
                          key={vt}
                          type="button"
                          onClick={() => handleVehicleTypeChange(vt)}
                          className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                            vehicleType === vt
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          {vt}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Serviços compatíveis:{' '}
                      <strong className="text-zinc-700">
                        {getVehicleCompatibilityLabel(vehicleType)}
                      </strong>
                    </p>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-zinc-700 mb-1.5">
                      Propulsão
                    </span>
                    {vehicleType === 'Bike' ? (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPropulsion('Propulsão Humana (Convencional)')
                          }
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                            propulsion === 'Propulsão Humana (Convencional)'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <Bike
                            className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Propulsão Humana (Convencional)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPropulsion('Elétrica / Pedal Assistido (E-Bike)')
                          }
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                            propulsion === 'Elétrica / Pedal Assistido (E-Bike)'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <Zap
                            className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Elétrica / Pedal Assistido (E-Bike)</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPropulsion('Elétrico')}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                            propulsion === 'Elétrico'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <Zap
                            className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Elétrico</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPropulsion('Combustão')}
                          className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                            propulsion === 'Combustão'
                              ? 'border-zinc-900 bg-zinc-100 text-zinc-900 font-semibold'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          Combustão
                        </button>
                      </div>
                    )}
                  </div>

                  {vehicleType === 'Bike' && (
                    <div>
                      <span className="block text-xs font-semibold text-zinc-700 mb-1.5">
                        Raio máximo por entrega (km)
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {BIKE_RADIUS_OPTIONS.map((opt) => (
                          <button
                            key={opt.shortLabel}
                            type="button"
                            onClick={() => setBikeMaxRadiusKm(opt.value)}
                            className={`rounded-lg border px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                              bikeMaxRadiusKm === opt.value
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                                : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {hasCleanMobilityDiscount(propulsion, vehicleType) && (
                    <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <CheckCircle2
                        className="inline h-3.5 w-3.5 mr-1 text-emerald-600"
                        aria-hidden="true"
                      />
                      {propulsion === 'Propulsão Humana (Convencional)'
                        ? 'Selo Bike · Desconto automático de 50% na taxa operacional da plataforma.'
                        : propulsion === 'Elétrica / Pedal Assistido (E-Bike)'
                        ? 'Selo E-Bike · Desconto automático de 50% na taxa operacional da plataforma.'
                        : 'Selo Elétrico · Desconto automático de 50% na taxa operacional da plataforma.'}
                    </p>
                  )}

                  {/* Identificação do Veículo (Modelo, Cor e Placa) */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-3">
                    <div>
                      <span className="block text-xs font-bold text-zinc-900">
                        Identificação do Veículo &amp; Segurança do Cliente
                      </span>
                      <p className="text-[11px] text-zinc-600">
                        Sua foto de perfil, modelo/cor e placa aparecem ao cliente
                        no momento da corrida para conferência na porta.
                      </p>
                    </div>

                    <FipeVehicleFields
                      idPrefix="reg"
                      vehicleType={vehicleType}
                      vehicleModel={regVehicleModel}
                      vehicleColor={regVehicleColor}
                      plate={regVehiclePlate}
                      onChangeVehicleModel={setRegVehicleModel}
                      onChangeVehicleColor={setRegVehicleColor}
                      onChangePlate={setRegVehiclePlate}
                    />
                  </div>

                  <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 cursor-pointer text-xs text-zinc-800">
                    <input
                      type="checkbox"
                      checked={hasEar}
                      onChange={(e) => setHasEar(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>
                      Possuo CNH com observação <strong>EAR</strong>
                    </span>
                  </label>

                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
                    <div>
                      <span className="block text-xs font-semibold text-zinc-800">
                        Chave Pix para Recebimentos
                      </span>
                      <p className="text-[11px] text-zinc-500">
                        Usada para receber pagamentos diretos dos lojistas e repasses do
                        RotaJusta.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="reg-pix-type"
                          className="block text-[11px] font-medium text-zinc-600 mb-1"
                        >
                          Tipo de Chave Pix
                        </label>
                        <select
                          id="reg-pix-type"
                          value={pixKeyType}
                          onChange={(e) => setPixKeyType(e.target.value as PixKeyType)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        >
                          {PIX_KEY_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label
                          htmlFor="reg-pix-key"
                          className="block text-[11px] font-medium text-zinc-600 mb-1"
                        >
                          Chave Pix
                        </label>
                        <input
                          id="reg-pix-key"
                          type="text"
                          value={pixKey}
                          onChange={(e) => setPixKey(e.target.value)}
                          placeholder={getPixKeyPlaceholder(pixKeyType)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <label className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3.5 py-3 cursor-pointer text-xs text-zinc-700 leading-relaxed">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      setAcceptedTerms(e.target.checked);
                      if (e.target.checked) setRegError('');
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600 shrink-0"
                  />
                  <span>
                    Li e concordo com os{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setLegalModalTab('termos');
                      }}
                      className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                    >
                      Termos de Uso
                    </button>{' '}
                    e a{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setLegalModalTab('privacidade');
                      }}
                      className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                    >
                      Política de Privacidade
                    </button>{' '}
                    do RotaJusta <span className="text-red-600 font-semibold">*</span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 cursor-pointer text-xs text-zinc-600 leading-relaxed hover:bg-zinc-50/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={acceptsMarketing}
                    onChange={(e) => setAcceptsMarketing(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600 shrink-0"
                  />
                  <span>
                    Aceito receber novidades, dicas operacionais e atualizações do
                    RotaJusta por e-mail{' '}
                    <span className="text-zinc-400">(opcional)</span>
                  </span>
                </label>
              </div>

              {regError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {regError}
                </p>
              )}

              <button
                type="submit"
                disabled={isRegistering}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isRegistering
                    ? 'Enviando...'
                    : regChoice === 'pj_lojista'
                    ? 'Enviar Cadastro PJ para Análise'
                    : regRole === 'lojista'
                    ? 'Criar Conta e Entrar'
                    : 'Enviar Cadastro para Análise'}
                </span>
              </button>
            </form>
          )}
        </div>

        {/* Discreet Seed Option ONLY when Supabase database is completely empty */}
        {!isCheckingEmpty && isDatabaseEmpty && !dbError && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Banco Supabase vazio. Popule perfis de teste (Admin + Moto Elétrica +
              Utilitário) e 2 pedidos em POA.
            </span>
            <button
              type="button"
              disabled={isSeeding}
              onClick={() => void onSeedTestData()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isSeeding
                  ? 'Carregando...'
                  : 'Carregar Dados Iniciais de Teste no Supabase'}
              </span>
            </button>
          </div>
        )}
      </div>

      <footer className="text-center text-xs text-zinc-500 pt-6 space-y-2.5">
        <div className="flex justify-center">
          <RotaJustaLogo variant="navbar" />
        </div>
        <p>
          Soluções Logísticas Inteligentes · Porto Alegre (RS)
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setLegalModalTab('termos')}
            className="font-semibold text-zinc-600 hover:text-emerald-700"
          >
            Termos de Uso
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setLegalModalTab('privacidade')}
            className="font-semibold text-zinc-600 hover:text-emerald-700"
          >
            Política de Privacidade
          </button>
        </div>
      </footer>

      {legalModalTab && (
        <LegalModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
          onAccept={
            authTab === 'cadastrar'
              ? () => {
                  setAcceptedTerms(true);
                  setRegError('');
                  setLegalModalTab(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

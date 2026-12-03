import { POA_CENTER, resolvePortoAlegreCoordinates } from '../constants/portoAlegre';

export interface CepLookupResult {
  ok: boolean;
  cep: string;
  street: string;
  neighborhood: string;
  city: string;
  uf: string;
  lat?: number;
  lng?: number;
  source?: 'viacep' | 'brasilapi';
  errorMessage?: string;
}

export interface PhotonSuggestion {
  id: string;
  label: string;
  street: string;
  housenumber: string;
  neighborhood: string;
  city: string;
  uf: string;
  cep: string;
  lat: number;
  lng: number;
}

export interface StructuredAddressValue {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  cityUf: string;
  lat?: number;
  lng?: number;
}

const BRAZIL_STATE_TO_UF: Record<string, string> = {
  'acre': 'AC',
  'alagoas': 'AL',
  'amapa': 'AP',
  'amapá': 'AP',
  'amazonas': 'AM',
  'bahia': 'BA',
  'ceara': 'CE',
  'ceará': 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  'espírito santo': 'ES',
  'goias': 'GO',
  'goiás': 'GO',
  'maranhao': 'MA',
  'maranhão': 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  'para': 'PA',
  'pará': 'PA',
  'paraiba': 'PB',
  'paraíba': 'PB',
  'parana': 'PR',
  'paraná': 'PR',
  'pernambuco': 'PE',
  'piaui': 'PI',
  'piauí': 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  'rondonia': 'RO',
  'rondônia': 'RO',
  'roraima': 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  'são paulo': 'SP',
  'sergipe': 'SE',
  'tocantins': 'TO',
};

const nominatimSearchCache = new Map<string, PhotonSuggestion[]>();
const nominatimGeocodeCache = new Map<string, { lat: number; lng: number }>();

export function onlyCepDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 8);
}

export function formatCepMask(value: string): string {
  const digits = onlyCepDigits(value);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function mapStateNameToUf(state?: string): string {
  if (!state) return 'RS';
  const trimmed = state.trim();
  if (trimmed.length === 2) return trimmed.toUpperCase();
  return BRAZIL_STATE_TO_UF[trimmed.toLowerCase()] || 'RS';
}

export function formatCityUf(city?: string, uf?: string): string {
  const cleanCity = (city || '').trim();
  const cleanUf = (uf || '').trim().toUpperCase();
  if (cleanCity && cleanUf) return `${cleanCity} / ${cleanUf}`;
  if (cleanCity) return cleanCity;
  return 'Porto Alegre / RS';
}

export function formatFullAddressLine(addr: {
  street: string;
  number: string;
  complement?: string;
}): string {
  const street = addr.street.trim();
  const num = addr.number.trim();
  const comp = (addr.complement || '').trim();
  if (!street) return '';
  const base = num ? `${street}, ${num}` : street;
  return comp ? `${base} - ${comp}` : base;
}

export function parseFullAddressLine(
  fullAddress: string,
  defaultNeighborhood = 'Centro Histórico'
): StructuredAddressValue {
  const raw = (fullAddress || '').trim();
  if (!raw) {
    return {
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: defaultNeighborhood,
      cityUf: 'Porto Alegre / RS',
    };
  }

  const commaIdx = raw.indexOf(',');
  if (commaIdx === -1) {
    return {
      cep: '',
      street: raw,
      number: '',
      complement: '',
      neighborhood: defaultNeighborhood,
      cityUf: 'Porto Alegre / RS',
    };
  }

  const streetPart = raw.slice(0, commaIdx).trim();
  const restPart = raw.slice(commaIdx + 1).trim();
  const dashSplit = restPart.split(/\s+-\s+/);
  const numberPart = (dashSplit[0] || '').trim();
  const complementPart = dashSplit.slice(1).join(' - ').trim();

  return {
    cep: '',
    street: streetPart,
    number: numberPart,
    complement: complementPart,
    neighborhood: defaultNeighborhood,
    cityUf: 'Porto Alegre / RS',
  };
}

export function splitCityUf(cityUf?: string): { city: string; uf: string } {
  const raw = (cityUf || '').trim();
  if (!raw) return { city: 'Porto Alegre', uf: 'RS' };
  const slashParts = raw.split('/');
  if (slashParts.length >= 2) {
    const city = slashParts[0].trim();
    const uf = slashParts[slashParts.length - 1]
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 2)
      .toUpperCase();
    return { city, uf };
  }
  const dashMatch = raw.match(/^(.*?)\s*-\s*([a-zA-Z]{2})$/);
  if (dashMatch) {
    return {
      city: dashMatch[1].trim(),
      uf: dashMatch[2].toUpperCase(),
    };
  }
  return { city: raw, uf: '' };
}

export function buildStructuredAddressFromProfile(profile?: {
  cep?: string;
  address?: string;
  street?: string;
  addressNumber?: string;
  addressComplement?: string;
  neighborhood?: string;
  city?: string;
  uf?: string;
} | null): StructuredAddressValue {
  if (!profile) {
    return {
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      cityUf: 'Porto Alegre / RS',
    };
  }
  const fallbackNb =
    profile.neighborhood && profile.neighborhood !== 'Porto Alegre'
      ? profile.neighborhood
      : '';
  const parsed = parseFullAddressLine(profile.address || '', fallbackNb);
  const resolvedCity = (profile.city || '').trim() || splitCityUf(parsed.cityUf).city;
  const resolvedUf = (profile.uf || '').trim().toUpperCase() || splitCityUf(parsed.cityUf).uf;

  return {
    cep: profile.cep?.trim() || parsed.cep || '',
    street: profile.street?.trim() || parsed.street || '',
    number: profile.addressNumber?.trim() || parsed.number || '',
    complement: profile.addressComplement?.trim() || parsed.complement || '',
    neighborhood: fallbackNb || parsed.neighborhood || '',
    cityUf: formatCityUf(resolvedCity || 'Porto Alegre', resolvedUf || 'RS'),
  };
}

export function validateRequiredStructuredAddress(
  addr: StructuredAddressValue
): string | null {
  if (onlyCepDigits(addr.cep).length !== 8) {
    return 'Informe um CEP válido com 8 dígitos (ex.: 90010-000).';
  }
  if (addr.street.trim().length < 3) {
    return 'Informe a Rua / Logradouro completo.';
  }
  if (!addr.number.trim()) {
    return 'Informe o Número do endereço (ou "S/N" se não houver).';
  }
  if (addr.neighborhood.trim().length < 2) {
    return 'Informe o Bairro.';
  }
  const { city, uf } = splitCityUf(addr.cityUf);
  if (city.length < 2) {
    return 'Informe a Cidade.';
  }
  if (uf.length !== 2) {
    return 'Informe a UF com 2 letras (ex.: RS).';
  }
  return null;
}

interface NominatimAddressObj {
  road?: string;
  pedestrian?: string;
  footway?: string;
  cycleway?: string;
  street?: string;
  house_number?: string;
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  city_district?: string;
  city?: string;
  town?: string;
  municipality?: string;
  state?: string;
  postcode?: string;
}

interface NominatimItem {
  place_id?: number | string;
  osm_id?: number | string;
  lat?: string;
  lon?: string;
  display_name?: string;
  address?: NominatimAddressObj;
}

function parseNominatimItem(item: NominatimItem): PhotonSuggestion | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const addr = item.address || {};
  const fallbackFirstPart = (item.display_name || '').split(',')[0]?.trim() || '';
  const street = (
    addr.road ||
    addr.pedestrian ||
    addr.street ||
    addr.footway ||
    addr.cycleway ||
    fallbackFirstPart
  ).trim();
  if (!street) return null;

  const housenumber = (addr.house_number || '').trim();
  const neighborhood = (
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.city_district ||
    ''
  ).trim();
  const city = (
    addr.city ||
    addr.town ||
    addr.municipality ||
    'Porto Alegre'
  ).trim();
  const uf = mapStateNameToUf(addr.state);
  const cep = addr.postcode ? formatCepMask(addr.postcode) : '';

  const labelParts = [
    housenumber ? `${street}, ${housenumber}` : street,
    neighborhood || undefined,
    `${city}/${uf}`,
  ].filter(Boolean);

  return {
    id: `nom-${String(item.place_id ?? item.osm_id ?? '')}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    label: labelParts.join(' · '),
    street,
    housenumber,
    neighborhood,
    city,
    uf,
    cep,
    lat,
    lng,
  };
}

function parsePhotonFeature(feature: {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}): PhotonSuggestion | null {
  const coords = feature.geometry?.coordinates;
  const props = feature.properties;
  if (!coords || coords.length < 2 || !props) return null;

  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const rawStreet =
    (typeof props.street === 'string' && props.street) ||
    (typeof props.name === 'string' && props.name) ||
    '';
  const street = rawStreet.trim();
  if (!street) return null;

  const housenumber =
    typeof props.housenumber === 'string' ? props.housenumber.trim() : '';
  const neighborhood = (
    (typeof props.district === 'string' && props.district) ||
    (typeof props.suburb === 'string' && props.suburb) ||
    (typeof props.neighbourhood === 'string' && props.neighbourhood) ||
    (typeof props.quarter === 'string' && props.quarter) ||
    ''
  ).trim();

  const city = (
    (typeof props.city === 'string' && props.city) ||
    (typeof props.town === 'string' && props.town) ||
    (typeof props.municipality === 'string' && props.municipality) ||
    (typeof props.county === 'string' && props.county) ||
    'Porto Alegre'
  ).trim();

  const uf = mapStateNameToUf(
    typeof props.state === 'string' ? props.state : undefined
  );
  const cep =
    typeof props.postcode === 'string' ? formatCepMask(props.postcode) : '';

  const labelParts = [
    housenumber ? `${street}, ${housenumber}` : street,
    neighborhood || undefined,
    `${city}/${uf}`,
  ].filter(Boolean);

  return {
    id: `${String(props.osm_id ?? '')}-${lat.toFixed(5)}-${lng.toFixed(5)}-${street}`,
    label: labelParts.join(' · '),
    street,
    housenumber,
    neighborhood,
    city,
    uf,
    cep,
    lat,
    lng,
  };
}

export async function searchPhotonAddresses(
  query: string,
  signal?: AbortSignal
): Promise<PhotonSuggestion[]> {
  const cleaned = query.trim();
  if (cleaned.length < 3) return [];

  const qParam = encodeURIComponent(`${cleaned} Porto Alegre`);
  const url = `https://photon.komoot.io/api/?q=${qParam}&lat=-30.0346&lon=-51.2177&limit=5`;

  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Erro na busca de endereço (${response.status}).`);
  }

  const data = (await response.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: Record<string, unknown>;
    }>;
  };

  if (!Array.isArray(data.features)) return [];

  const seen = new Set<string>();
  const results: PhotonSuggestion[] = [];

  for (const feat of data.features) {
    const parsed = parsePhotonFeature(feat);
    if (!parsed) continue;
    const dedupeKey = `${parsed.street.toLowerCase()}|${parsed.neighborhood.toLowerCase()}|${parsed.city.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    results.push(parsed);
  }

  return results;
}

/**
 * Busca endereços de Porto Alegre/RS via Nominatim (OpenStreetMap),
 * com cache em memória e fallback silencioso para Photon caso necessário.
 */
export async function searchNominatimAddresses(
  query: string,
  signal?: AbortSignal
): Promise<PhotonSuggestion[]> {
  const cleaned = query.trim();
  if (cleaned.length < 3) return [];

  const cacheKey = cleaned.toLowerCase();
  const cached = nominatimSearchCache.get(cacheKey);
  if (cached) return cached;

  const searchQuery = cleaned.toLowerCase().includes('porto alegre')
    ? cleaned
    : `${cleaned}, Porto Alegre, RS, Brasil`;

  const url =
    `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=br&limit=5` +
    `&viewbox=-51.31,-29.93,-51.01,-30.27&q=${encodeURIComponent(searchQuery)}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'pt-BR,pt;q=0.9',
      },
      signal,
    });

    if (response.ok) {
      const data = (await response.json()) as NominatimItem[];
      if (Array.isArray(data) && data.length > 0) {
        const seen = new Set<string>();
        const results: PhotonSuggestion[] = [];
        for (const item of data) {
          const parsed = parseNominatimItem(item);
          if (!parsed) continue;
          const dedupeKey = `${parsed.street.toLowerCase()}|${parsed.neighborhood.toLowerCase()}|${parsed.city.toLowerCase()}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          results.push(parsed);
        }
        if (results.length > 0) {
          nominatimSearchCache.set(cacheKey, results);
          return results;
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  // Fallback secundário para autocomplete se Nominatim estiver indisponível ou vazio
  try {
    const fallbackResults = await searchPhotonAddresses(cleaned, signal);
    if (fallbackResults.length > 0) {
      nominatimSearchCache.set(cacheKey, fallbackResults);
    }
    return fallbackResults;
  } catch (err) {
    if (signal?.aborted) throw err;
    return [];
  }
}

/**
 * Converte endereço de Porto Alegre/RS em coordenadas (lat, lng) via Nominatim/OpenStreetMap,
 * com fallback seguro para bairro conhecido ou centro de Porto Alegre (-30.0346, -51.2177).
 */
export async function geocodePortoAlegreWithNominatim(
  street: string,
  neighborhood = '',
  city = 'Porto Alegre',
  signal?: AbortSignal
): Promise<{ lat: number; lng: number; fromFallback: boolean }> {
  const cleanStreet = street.trim();
  const cleanNeighborhood = neighborhood.trim();
  const cleanCity = city.trim() || 'Porto Alegre';
  const cacheKey = `${cleanStreet.toLowerCase()}|${cleanNeighborhood.toLowerCase()}|${cleanCity.toLowerCase()}`;

  const cached = nominatimGeocodeCache.get(cacheKey);
  if (cached) {
    return { ...cached, fromFallback: false };
  }

  const queryParts = [cleanStreet, cleanNeighborhood, cleanCity, 'RS', 'Brasil']
    .filter(Boolean)
    .join(', ');

  if (queryParts.length >= 4) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4500);
    const forwardAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', forwardAbort, { once: true });
    }

    try {
      const url =
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=br&limit=1` +
        `&viewbox=-51.31,-29.93,-51.01,-30.27&q=${encodeURIComponent(queryParts)}`;

      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'pt-BR,pt;q=0.9',
        },
        signal: controller.signal,
      });

      if (res.ok) {
        const items = (await res.json()) as NominatimItem[];
        const first = items?.[0];
        const lat = Number(first?.lat);
        const lng = Number(first?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const coords = { lat, lng };
          nominatimGeocodeCache.set(cacheKey, coords);
          return { ...coords, fromFallback: false };
        }
      }
    } catch {
      // Segue para fallback seguro de Porto Alegre
    } finally {
      window.clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', forwardAbort);
      }
    }
  }

  if (cleanNeighborhood) {
    const resolved = resolvePortoAlegreCoordinates(
      cleanStreet,
      cleanNeighborhood,
      0
    );
    return { lat: resolved.lat, lng: resolved.lng, fromFallback: true };
  }

  return { lat: POA_CENTER.lat, lng: POA_CENTER.lng, fromFallback: true };
}

export async function lookupCep(rawCep: string): Promise<CepLookupResult> {
  const cep = onlyCepDigits(rawCep);
  if (cep.length !== 8) {
    return {
      ok: false,
      cep,
      street: '',
      neighborhood: '',
      city: '',
      uf: '',
      errorMessage: 'CEP deve ter 8 dígitos.',
    };
  }

  // 1. Primário: ViaCEP
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as {
          erro?: boolean | string;
          cep?: string;
          logradouro?: string;
          bairro?: string;
          localidade?: string;
          uf?: string;
        };

        if (!data.erro && (data.logradouro || data.localidade)) {
          const street = (data.logradouro || '').trim();
          const neighborhood = (data.bairro || '').trim();
          const city = (data.localidade || '').trim();
          const uf = (data.uf || '').trim().toUpperCase();

          const geo = await geocodePortoAlegreWithNominatim(
            street,
            neighborhood,
            city
          );

          return {
            ok: true,
            cep: formatCepMask(data.cep || cep),
            street,
            neighborhood,
            city,
            uf,
            lat: geo.lat,
            lng: geo.lng,
            source: 'viacep',
          };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Segue para fallback BrasilAPI v2
  }

  // 2. Fallback: BrasilAPI CEP v2
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cep/v2/${cep}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as {
          cep?: string;
          street?: string;
          neighborhood?: string;
          city?: string;
          state?: string;
          location?: {
            coordinates?: {
              latitude?: string | number;
              longitude?: string | number;
            };
          };
        };

        const street = (data.street || '').trim();
        const neighborhood = (data.neighborhood || '').trim();
        const city = (data.city || '').trim();
        const uf = (data.state || '').trim().toUpperCase();

        const rawLat = Number(data.location?.coordinates?.latitude);
        const rawLng = Number(data.location?.coordinates?.longitude);
        const hasValidCoords =
          Number.isFinite(rawLat) &&
          Number.isFinite(rawLng) &&
          rawLat !== 0 &&
          rawLng !== 0;

        const geo = hasValidCoords
          ? { lat: rawLat, lng: rawLng }
          : await geocodePortoAlegreWithNominatim(street, neighborhood, city);

        return {
          ok: true,
          cep: formatCepMask(data.cep || cep),
          street,
          neighborhood,
          city,
          uf,
          lat: geo.lat,
          lng: geo.lng,
          source: 'brasilapi',
        };
      }

      if (res.status === 404) {
        return {
          ok: false,
          cep: formatCepMask(cep),
          street: '',
          neighborhood: '',
          city: '',
          uf: '',
          errorMessage: 'CEP não encontrado. Digite a rua abaixo para buscar.',
        };
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Ambos os serviços falharam ou deram timeout
  }

  return {
    ok: false,
    cep: formatCepMask(cep),
    street: '',
    neighborhood: '',
    city: '',
    uf: '',
    errorMessage:
      'Não foi possível consultar o CEP agora. Digite o nome da rua para autocompletar.',
  };
}

/**
 * Calcula distância urbana aproximada em km entre duas coordenadas (Haversine * 1.35).
 */
export function calculateUrbanDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Raio da Terra em km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
  // Fator de tortuosidade urbana (Haversine * 1.35)
  const urbanKm = straightKm * 1.35;
  return Math.max(1, Number(urbanKm.toFixed(1)));
}

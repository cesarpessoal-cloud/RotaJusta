export const BUSINESS_SEGMENT_PRESETS = [
  'Ferragem e Construção',
  'Farmácia e Saúde',
  'Mercado e Mercearia',
  'Alimentação e Lanches',
  'Pet Shop e Agropecuária',
  'Autopeças e Elétrica',
  'Papelaria e Bazar',
  'Vestuário e Acessórios',
] as const;

export const OTHER_BUSINESS_SEGMENT_OPTION = 'Outro (especificar)';

export const ALL_BUSINESS_SEGMENT_OPTIONS: readonly string[] = [
  ...BUSINESS_SEGMENT_PRESETS,
  OTHER_BUSINESS_SEGMENT_OPTION,
];

export function findPresetBusinessSegment(
  value?: string | null
): string | undefined {
  const clean = (value || '').trim().toLowerCase();
  if (!clean) return undefined;
  return BUSINESS_SEGMENT_PRESETS.find((p) => p.toLowerCase() === clean);
}

export function parseBusinessSegmentToForm(value?: string | null): {
  selectedOption: string;
  customText: string;
} {
  const trimmed = (value || '').trim();
  if (!trimmed) {
    return { selectedOption: '', customText: '' };
  }
  const preset = findPresetBusinessSegment(trimmed);
  if (preset) {
    return { selectedOption: preset, customText: '' };
  }
  return {
    selectedOption: OTHER_BUSINESS_SEGMENT_OPTION,
    customText: trimmed,
  };
}

export function resolveFinalBusinessSegment(
  selectedOption: string,
  customText: string
): string {
  if (selectedOption === OTHER_BUSINESS_SEGMENT_OPTION) {
    return customText.trim();
  }
  return selectedOption.trim();
}

import {
  ALL_BUSINESS_SEGMENT_OPTIONS,
  OTHER_BUSINESS_SEGMENT_OPTION,
} from '../utils/businessSegments';

interface BusinessSegmentFieldProps {
  idPrefix: string;
  selectedOption: string;
  customText: string;
  onChangeSelectedOption: (nextOption: string) => void;
  onChangeCustomText: (nextText: string) => void;
  required?: boolean;
  label?: string;
}

export function BusinessSegmentField({
  idPrefix,
  selectedOption,
  customText,
  onChangeSelectedOption,
  onChangeCustomText,
  required = true,
  label = 'Segmento do Negócio',
}: BusinessSegmentFieldProps) {
  const isOtherSelected = selectedOption === OTHER_BUSINESS_SEGMENT_OPTION;

  return (
    <div className="space-y-2">
      <div>
        <label
          htmlFor={`${idPrefix}-business-segment`}
          className="block text-xs font-semibold text-zinc-700 mb-1"
        >
          {label}
          {required ? (
            <span className="text-red-600 ml-0.5">*</span>
          ) : (
            <span className="text-zinc-400 font-normal ml-1">(opcional)</span>
          )}
        </label>
        <select
          id={`${idPrefix}-business-segment`}
          value={selectedOption}
          required={required}
          onChange={(e) => {
            const val = e.target.value;
            onChangeSelectedOption(val);
            if (val !== OTHER_BUSINESS_SEGMENT_OPTION) {
              onChangeCustomText('');
            }
          }}
          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
        >
          <option value="">Selecione o segmento da loja...</option>
          {ALL_BUSINESS_SEGMENT_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </div>

      {isOtherSelected && (
        <div>
          <label
            htmlFor={`${idPrefix}-business-segment-custom`}
            className="block text-[11px] font-semibold text-zinc-700 mb-1"
          >
            Qual é o segmento do seu negócio?{' '}
            <span className="text-red-600">*</span>
          </label>
          <input
            id={`${idPrefix}-business-segment-custom`}
            type="text"
            maxLength={60}
            required
            value={customText}
            onChange={(e) => onChangeCustomText(e.target.value)}
            placeholder="Ex: Floricultura e Plantas, Ótica, Informática..."
            className="w-full rounded-lg border border-emerald-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}

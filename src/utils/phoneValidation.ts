/**
 * Utilitários de máscara e validação para telefones brasileiros (10 ou 11 dígitos).
 * Aceita apenas dígitos numéricos, limita a 11 dígitos e formata como:
 * - 10 dígitos: (XX) XXXX-XXXX
 * - 11 dígitos: (XX) XXXXX-XXXX
 */

export function extractPhoneDigits(value: string): string {
  return (value || '').replace(/\D/g, '').slice(0, 11);
}

export function formatPhoneMask(value: string): string {
  const d = extractPhoneDigits(value);
  if (!d) return '';
  if (d.length <= 2) return d;
  if (d.length <= 6) {
    return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  }
  if (d.length <= 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
}

/**
 * Permite digitar o usuário especial "admin" no login/edição de administrador
 * ou aplica estritamente a máscara numérica de telefone (10/11 dígitos).
 */
export function formatLoginPhoneOrAdmin(value: string): string {
  const raw = value || '';
  const trimmedLower = raw.trim().toLowerCase();
  const hasDigits = /\d/.test(raw);
  if (!hasDigits && trimmedLower.length > 0 && 'admin'.startsWith(trimmedLower)) {
    return trimmedLower;
  }
  return formatPhoneMask(raw);
}

export function isValidBrPhone(value: string): boolean {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length !== 10 && digits.length !== 11) {
    return false;
  }
  // Rejeita sequências repetidas como 11111111111 ou 0000000000
  if (/^(\d)\1+$/.test(digits)) {
    return false;
  }
  // DDD válido no Brasil vai de 11 a 99
  const ddd = Number(digits.slice(0, 2));
  if (Number.isNaN(ddd) || ddd < 11 || ddd > 99) {
    return false;
  }
  return true;
}

export function normalizeBrPhoneForStorage(value: string): string {
  const trimmed = (value || '').trim();
  if (trimmed.toLowerCase() === 'admin') {
    return 'admin';
  }
  return formatPhoneMask(trimmed);
}

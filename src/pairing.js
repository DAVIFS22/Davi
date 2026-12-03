/**
 * Funções puras usadas no login por código de pareamento e na reconexão.
 * Ficam separadas de index.js para poderem ser testadas sem abrir conexão.
 */

export const MIN_PHONE_DIGITS = 10;
export const MAX_PHONE_DIGITS = 15;

/**
 * Limpa e valida o número do bot para o código de pareamento.
 * Aceita "+55 (11) 99999-9999", "55 11 99999 9999" etc. e devolve só os dígitos
 * ("5511999999999"). Lança um Error com mensagem em português se for inválido.
 */
export function normalizePhoneNumber(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new Error('PAIRING_NUMBER está vazio.');

  // Só são aceitos dígitos e os separadores comuns: + espaço - ( ) .
  if (/[^\d+\s\-().]/.test(raw)) {
    throw new Error(
      `PAIRING_NUMBER inválido ("${raw}"): use só dígitos, com DDI e DDD, ex.: 5511999999999.`,
    );
  }
  if (raw.indexOf('+') > 0 || raw.split('+').length > 2) {
    throw new Error(`PAIRING_NUMBER inválido ("${raw}"): o "+" só pode aparecer no início.`);
  }

  const digits = raw.replace(/\D/g, '');
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    throw new Error(
      `PAIRING_NUMBER inválido ("${raw}"): tem ${digits.length} dígitos, ` +
        `mas precisa ter de ${MIN_PHONE_DIGITS} a ${MAX_PHONE_DIGITS} ` +
        '(DDI + DDD + número, ex.: 5511999999999).',
    );
  }
  if (digits.startsWith('0')) {
    throw new Error(
      `PAIRING_NUMBER inválido ("${raw}"): não comece com 0; use o DDI do país (ex.: 55 para o Brasil).`,
    );
  }
  return digits;
}

/** Formata o código de 8 caracteres como "ABCD-EFGH" para facilitar a leitura. */
export function formatPairingCode(code) {
  const c = String(code ?? '').toUpperCase();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/**
 * Espera antes da tentativa de reconexão número `attempt` (começa em 1):
 * 2s, 4s, 8s, 16s, 32s, 60s, 60s...
 */
export function reconnectDelay(attempt, { baseMs = 2000, maxMs = 60000 } = {}) {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(maxMs, baseMs * 2 ** (n - 1));
}

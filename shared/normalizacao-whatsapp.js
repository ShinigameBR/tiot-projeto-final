/**
 * Canonicaliza números brasileiros para comparação da allowlist.
 *
 * O WhatsApp pode entregar o JID legado de celular brasileiro sem o nono
 * dígito inserido após o DDD. Ex.: 5584991855799 e 558491855799 representam
 * o mesmo telefone. Para números +55 com 13 dígitos, removemos esse nono dígito
 * ao formar a chave de comparação.
 */
export function normalizarNumeroAutorizacao(valor) {
  const digitos = String(valor ?? '').replace(/\D/g, '');
  if (!digitos) return '';

  const numeroBrasileiroComNonoDigito = digitos.startsWith('55')
    && digitos.length === 13
    && digitos[4] === '9';

  return numeroBrasileiroComNonoDigito
    ? `${digitos.slice(0, 4)}${digitos.slice(5)}`
    : digitos;
}

import { normalizarNumeroAutorizacao } from '../../shared/normalizacao-whatsapp.js';

/**
 * Camada de seguranca do agente.
 *
 *  - allowlist de numeros (sem numero na lista, nada acontece)
 *  - rate limit por numero
 *  - confirmacao de acoes sensiveis com expiracao
 *  - normalizacao/classificacao de "SIM" e "NAO"
 */
const AFIRMATIVAS = ['sim', 's', 'confirmo', 'confirmar', 'pode', 'ok', 'okay', 'manda', 'autorizo', '1'];
const NEGATIVAS = ['nao', 'n', 'cancela', 'cancelar', 'aborta', 'abortar', 'deixa', '0'];

export function criarSeguranca({
  numerosPermitidos = [],
  rateLimitPorMinuto = 10,
  ttlConfirmacaoMs = 5 * 60 * 1000,
  log = console.log,
}) {
  const janelas = new Map(); // numero -> [timestamps]
  const pendentes = new Map(); // numero -> { resumo, executar, expiraEm, criadoEm }
  let avisouListaVazia = false;

  return {
    /** Lista vazia = ninguem autorizado (padrao seguro). */
    numeroAutorizado(numero) {
      const alvo = normalizarNumeroAutorizacao(numero);
      const permitidos = numerosPermitidos.map(normalizarNumeroAutorizacao);
      if (permitidos.length === 0) {
        if (!avisouListaVazia) {
          log('ATENCAO: WHATSAPP_ALLOWED_NUMBERS esta vazio — todas as mensagens serao recusadas.');
          avisouListaVazia = true;
        }
        return false;
      }
      return permitidos.includes(alvo);
    },

    /** Retorna { permitido, restantes } controlando mensagens por minuto. */
    verificarRateLimit(numero) {
      const chave = normalizarNumeroAutorizacao(numero);
      const agora = Date.now();
      const recentes = (janelas.get(chave) || []).filter((t) => agora - t < 60_000);
      if (recentes.length >= rateLimitPorMinuto) {
        janelas.set(chave, recentes);
        return { permitido: false, restantes: 0 };
      }
      recentes.push(agora);
      janelas.set(chave, recentes);
      return { permitido: true, restantes: rateLimitPorMinuto - recentes.length };
    },

    registrarPendente(numero, { resumo, executar }) {
      const chave = normalizarNumeroAutorizacao(numero);
      const pendente = {
        resumo,
        executar,
        criadoEm: Date.now(),
        expiraEm: Date.now() + ttlConfirmacaoMs,
      };
      pendentes.set(chave, pendente);
      return pendente;
    },

    obterPendente(numero) {
      const chave = normalizarNumeroAutorizacao(numero);
      const pendente = pendentes.get(chave);
      if (!pendente) return null;
      if (Date.now() > pendente.expiraEm) {
        pendentes.delete(chave);
        return { expirado: true, ...pendente };
      }
      return pendente;
    },

    limparPendente(numero) {
      pendentes.delete(normalizarNumeroAutorizacao(numero));
    },

    classificarResposta(texto) {
      const normalizado = String(texto ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[.!?]/g, '')
        .trim();
      if (AFIRMATIVAS.includes(normalizado)) return 'sim';
      if (NEGATIVAS.includes(normalizado)) return 'nao';
      return null;
    },

    ttlMinutos: Math.round(ttlConfirmacaoMs / 60000),
  };
}


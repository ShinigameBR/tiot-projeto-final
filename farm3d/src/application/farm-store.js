import { criarEstadoInicial, normalizarTelemetria } from '../domain/farm-model.js';

/**
 * Estado em memória do gêmeo digital. Atualizações são imutáveis e passam pela
 * validação de domínio antes de chegar à interface ou à cena 3D.
 */
export function criarFarmStore(estadoInicial = criarEstadoInicial()) {
  let estado = Object.freeze({
    ...estadoInicial,
    ajustesAtivos: Object.freeze({ ...(estadoInicial.ajustesAtivos || {}) }),
  });

  return Object.freeze({
    getSnapshot() {
      return estado;
    },
    dispatch(parcial) {
      const aceito = normalizarTelemetria(parcial);
      const alteracoes = {};
      for (const [chave, valor] of Object.entries(aceito)) {
        if (chave === 'ajustesAtivos') {
          const atual = estado.ajustesAtivos || {};
          const proximo = valor || {};
          const chaves = new Set([...Object.keys(atual), ...Object.keys(proximo)]);
          let igual = Object.keys(atual).length === Object.keys(proximo).length;
          if (igual) {
            for (const c of chaves) {
              if (atual[c] !== proximo[c]) { igual = false; break; }
            }
          }
          if (!igual) alteracoes.ajustesAtivos = Object.freeze({ ...proximo });
          continue;
        }
        if (!Object.is(estado[chave], valor)) alteracoes[chave] = valor;
      }
      if (Object.keys(alteracoes).length === 0) return {};
      estado = Object.freeze({ ...estado, ...alteracoes });
      return alteracoes;
    },
  });
}

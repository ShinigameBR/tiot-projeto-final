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
      if (Object.keys(aceito).length === 0) return {};
      estado = Object.freeze({
        ...estado,
        ...aceito,
        ...(Object.hasOwn(aceito, 'ajustesAtivos')
          ? { ajustesAtivos: Object.freeze({ ...aceito.ajustesAtivos }) }
          : {}),
      });
      return aceito;
    },
  });
}

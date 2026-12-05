import { ATUADORES, COMANDOS } from '../domain/farm-model.js';

/** Caso de uso para publicar comandos e correlacionar a confirmação via MQTT. */
export function criarServicoComandosAtuadores({
  publicar,
  obterEstado,
  aoMudarPendencias = () => {},
  aoExpirar = () => {},
  tempoLimiteMs = 6000,
}) {
  const pendencias = new Map();
  const atuadores = new Map(ATUADORES.map((atuador) => [atuador.key, atuador]));

  function notificarPendencias() {
    aoMudarPendencias(new Map(pendencias));
  }

  function solicitar(atuadorOuChave, ligar) {
    const atuador = typeof atuadorOuChave === 'string'
      ? atuadores.get(atuadorOuChave)
      : atuadores.get(atuadorOuChave?.key);
    if (!atuador) return { sucesso: false, motivo: 'atuador_invalido' };
    if (obterEstado()[atuador.key] === ligar) return { sucesso: false, motivo: 'estado_ja_aplicado' };
    if (pendencias.has(atuador.key)) return { sucesso: false, motivo: 'comando_pendente' };

    if (!publicar(COMANDOS[atuador.key], ligar ? 'ON' : 'OFF')) {
      return { sucesso: false, motivo: 'broker_offline' };
    }

    const anterior = pendencias.get(atuador.key);
    if (anterior) globalThis.clearTimeout(anterior.timer);
    const pendencia = { ligar, timer: null };
    pendencia.timer = globalThis.setTimeout(() => {
      if (pendencias.get(atuador.key) !== pendencia) return;
      pendencias.delete(atuador.key);
      notificarPendencias();
      aoExpirar(atuador);
    }, tempoLimiteMs);
    pendencias.set(atuador.key, pendencia);
    notificarPendencias();
    return { sucesso: true };
  }

  function confirmar(telemetria) {
    let houveConfirmacao = false;
    for (const [chave, pendencia] of pendencias) {
      if (!Object.hasOwn(telemetria, chave) || telemetria[chave] !== pendencia.ligar) continue;
      globalThis.clearTimeout(pendencia.timer);
      pendencias.delete(chave);
      houveConfirmacao = true;
    }
    if (houveConfirmacao) notificarPendencias();
  }

  function limpar() {
    for (const pendencia of pendencias.values()) globalThis.clearTimeout(pendencia.timer);
    pendencias.clear();
    notificarPendencias();
  }

  return Object.freeze({
    solicitar,
    confirmar,
    limpar,
    obterPendencias: () => new Map(pendencias),
  });
}

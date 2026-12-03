/**
 * Cache de estado alimentado pelo broker (mensagens retained incluidas).
 * Usado pela ferramenta ler_sensor para responder "agora".
 */
const VALIDADE_MS = 90_000;

export function criarEstado() {
  const valores = new Map(); // topico -> { valor, recebidoEm }

  return {
    registrar(topico, payload) {
      valores.set(topico, { valor: payload.toString(), recebidoEm: Date.now() });
    },
    obter(topico) {
      const item = valores.get(topico);
      if (!item) return null;
      return {
        valor: item.valor,
        recebidoEm: item.recebidoEm,
        idadeSegundos: Math.round((Date.now() - item.recebidoEm) / 1000),
        obsoleto: Date.now() - item.recebidoEm > VALIDADE_MS,
      };
    },
  };
}

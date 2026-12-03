import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Log de auditoria: registro imutavel de quem pediu, o que o modelo entendeu
 * e o que foi efetivamente executado. Formato JSON Lines (uma linha por evento).
 */
export function criarAuditoria(arquivo) {
  let fila = Promise.resolve();

  async function garantirDiretorio() {
    await fs.mkdir(path.dirname(arquivo), { recursive: true });
  }

  return {
    async registrar(evento) {
      const linha = JSON.stringify({ ts: new Date().toISOString(), ...evento });
      // Serializa as escritas para nao intercalar linhas.
      fila = fila
        .then(async () => {
          await garantirDiretorio();
          await fs.appendFile(arquivo, `${linha}\n`, 'utf8');
        })
        .catch((erro) => console.error('[auditoria] falha ao gravar:', erro.message));
      return fila;
    },
  };
}

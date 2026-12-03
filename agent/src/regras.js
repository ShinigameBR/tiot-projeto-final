import fs from 'node:fs/promises';
import path from 'node:path';
import { resolverSensor } from './catalogo.js';

const COOLDOWN_MS = 10 * 60 * 1000; // nao repete o mesmo alerta antes disso

/**
 * Alertas personalizados criados pelo usuario via linguagem natural
 * ("me avisa quando a umidade cair abaixo de 40%").
 *
 * Ficam persistidos em agent/data/alertas.json e sao avaliados pelo agente
 * a cada leitura nova do sensor correspondente.
 */
export function criarRegras({ arquivo, publicarMensagem, log = console.log }) {
  let regras = [];
  let gravando = Promise.resolve();

  async function persistir() {
    const conteudo = JSON.stringify(regras, null, 2);
    gravando = gravando
      .then(async () => {
        await fs.mkdir(path.dirname(arquivo), { recursive: true });
        await fs.writeFile(arquivo, conteudo, 'utf8');
      })
      .catch((erro) => log('falha ao salvar alertas:', erro.message));
    return gravando;
  }

  async function carregar() {
    try {
      const bruto = await fs.readFile(arquivo, 'utf8');
      regras = JSON.parse(bruto);
      log(`${regras.length} alerta(s) personalizado(s) carregado(s)`);
    } catch {
      regras = [];
    }
  }

  function adicionar({ sensorChave, condicao, valor, numero, nome }) {
    const sensor = resolverSensor(sensorChave);
    if (!sensor) throw new Error(`Sensor desconhecido: ${sensorChave}`);
    if (!Number.isFinite(valor)) throw new Error('Valor do limiar invalido');
    if (!['acima', 'abaixo'].includes(condicao)) throw new Error('Condicao deve ser "acima" ou "abaixo"');

    const regra = {
      id: `alerta_${Date.now().toString(36)}`,
      sensor: sensor.chave,
      rotulo: sensor.rotulo,
      unidade: sensor.unidade,
      condicao,
      valor,
      numero,
      nome: nome || null,
      criadoEm: new Date().toISOString(),
      ativa: false,
      ultimoDisparo: null,
    };
    regras.push(regra);
    persistir();
    return regra;
  }

  function remover(id) {
    const antes = regras.length;
    regras = regras.filter((r) => r.id !== id);
    if (regras.length !== antes) persistir();
    return regras.length !== antes;
  }

  function listar(numero) {
    const chave = String(numero ?? '').replace(/\D/g, '');
    return regras.filter((r) => !chave || r.numero === chave);
  }

  /**
   * Avalia todas as regras do sensor. Dispara quando a condicao passa a ser
   * verdadeira (borda de subida) e respeita o cooldown.
   */
  async function avaliar(sensorChave, valor) {
    const numero = Number(valor);
    if (!Number.isFinite(numero)) return;

    for (const regra of regras) {
      if (regra.sensor !== sensorChave) continue;

      const satisfeita = regra.condicao === 'acima' ? numero > regra.valor : numero < regra.valor;

      if (!satisfeita) {
        regra.ativa = false;
        continue;
      }
      if (regra.ativa) continue;

      const agora = Date.now();
      const desdeUltimo = regra.ultimoDisparo ? agora - new Date(regra.ultimoDisparo).getTime() : Infinity;
      regra.ativa = true;
      if (desdeUltimo < COOLDOWN_MS) continue;

      regra.ultimoDisparo = new Date(agora).toISOString();
      persistir();

      const comparacao = regra.condicao === 'acima' ? 'acima de' : 'abaixo de';
      await publicarMensagem({
        to: regra.numero,
        body:
          `ALERTA PERSONALIZADO\n` +
          `${regra.rotulo}: ${numero.toFixed(1)}${regra.unidade} ` +
          `(seu limite: ${comparacao} ${regra.valor}${regra.unidade})\n` +
          `Envie /status para ver o cenario completo.`,
      });
      log(`alerta ${regra.id} disparado (${regra.rotulo} = ${numero})`);
    }
  }

  return { carregar, adicionar, remover, listar, avaliar };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import { resolverDispositivo, resolverSensor } from './catalogo.js';

const MAX_CONDICOES = 8;
const OPERADORES = new Set(['acima', 'abaixo', 'igual']);

/**
 * Regras persistentes de atuacao por telemetria.
 * Uma regra dispara apenas na transicao de falso para verdadeiro e rearma
 * quando o conjunto volta a ficar falso. Na inicializacao, o primeiro estado
 * completo apenas cria a linha de base; nao executa uma acao inesperada.
 */
export function criarAgendamentos({ arquivo, executarAcao, notificar, irrigacaoMaxMin = 15, log = console.log }) {
  let itens = [];
  let filaGravacao = Promise.resolve();
  const estadosAnteriores = new Map();

  function persistir() {
    const snapshot = JSON.stringify(itens, null, 2);
    filaGravacao = filaGravacao
      .then(async () => {
        await fs.mkdir(path.dirname(arquivo), { recursive: true });
        await fs.writeFile(arquivo, snapshot, 'utf8');
      })
      .catch((erro) => log('falha ao salvar agendamentos:', erro.message));
    return filaGravacao;
  }

  async function carregar() {
    try {
      const bruto = await fs.readFile(arquivo, 'utf8');
      const dados = JSON.parse(bruto);
      itens = Array.isArray(dados) ? dados : [];
      log(`${itens.length} agendamento(s) carregado(s)`);
    } catch (erro) {
      if (erro.code !== 'ENOENT') log('arquivo de agendamentos invalido; iniciando lista vazia:', erro.message);
      itens = [];
    }
  }

  function normalizarCondicoes(condicoes) {
    if (!Array.isArray(condicoes) || condicoes.length < 1 || condicoes.length > MAX_CONDICOES) {
      throw new Error(`Informe de 1 a ${MAX_CONDICOES} condicoes.`);
    }
    return condicoes.map((condicao) => {
      const sensor = resolverSensor(condicao.sensor);
      const valor = Number(condicao.valor);
      if (!sensor) throw new Error(`Sensor desconhecido: ${condicao.sensor}`);
      if (!OPERADORES.has(condicao.condicao)) throw new Error('Condicao deve ser acima, abaixo ou igual.');
      if (!Number.isFinite(valor)) throw new Error(`Limiar invalido para ${sensor.rotulo}.`);
      return { sensor: sensor.chave, rotulo: sensor.rotulo, topico: sensor.topico, unidade: sensor.unidade, condicao: condicao.condicao, valor };
    });
  }

  function adicionar({ condicoes, operador, dispositivo, acao, duracaoMin, numero, nome }) {
    if (!['todas', 'qualquer'].includes(operador)) throw new Error('Operador do grupo deve ser todas ou qualquer.');
    const device = resolverDispositivo(dispositivo);
    if (!device) throw new Error(`Dispositivo desconhecido: ${dispositivo}`);
    if (!['ligar', 'desligar'].includes(acao)) throw new Error('Acao deve ser ligar ou desligar.');

    let duracao = null;
    if (acao === 'ligar' && device.sensivel) {
      duracao = Number(duracaoMin);
      const limite = device.chave === 'irrigacao' ? irrigacaoMaxMin : (device.limiteDuracaoMin ?? 60);
      if (!Number.isFinite(duracao) || duracao < 1) {
        throw new Error(`A acao automatica em ${device.rotulo} exige duracao_min entre 1 e ${limite}.`);
      }
      duracao = Math.min(Math.round(duracao), limite);
    } else if (duracaoMin !== undefined && duracaoMin !== null) {
      duracao = Math.min(60, Math.max(1, Math.round(Number(duracaoMin))));
    }

    const regra = {
      id: `ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      numero: String(numero ?? '').replace(/\D/g, ''),
      nome: nome || null,
      condicoes: normalizarCondicoes(condicoes),
      operador,
      dispositivo: device.chave,
      dispositivoRotulo: device.rotulo,
      acao,
      duracaoMin: duracao,
      criadaEm: new Date().toISOString(),
      ultimaExecucao: null,
      habilitado: true,
    };
    itens.push(regra);
    estadosAnteriores.delete(regra.id);
    persistir();
    return regra;
  }

  function listar(numero) {
    const dono = String(numero ?? '').replace(/\D/g, '');
    return itens.filter((item) => !dono || item.numero === dono).map((item) => ({ ...item }));
  }

  function remover(id, numero) {
    const dono = String(numero ?? '').replace(/\D/g, '');
    const antes = itens.length;
    itens = itens.filter((item) => !(item.id === id && item.numero === dono));
    estadosAnteriores.delete(id);
    if (itens.length !== antes) persistir();
    return itens.length !== antes;
  }

  function valorSatisfaz(valor, condicao) {
    if (!Number.isFinite(valor)) return false;
    if (condicao.condicao === 'acima') return valor > condicao.valor;
    if (condicao.condicao === 'abaixo') return valor < condicao.valor;
    return valor === condicao.valor;
  }

  function satisfazerGrupo(regra, estado) {
    const valores = regra.condicoes.map((c) => {
      const leitura = estado.obter(c.topico);
      if (!leitura || leitura.obsoleto) return null;
      return valorSatisfaz(Number(leitura.valor), c);
    });
    if (valores.some((valor) => valor === null)) return null;
    return regra.operador === 'todas' ? valores.every(Boolean) : valores.some(Boolean);
  }

  async function avaliar(estado) {
    for (const regra of itens) {
      if (!regra.habilitado) continue;
      const satisfeita = satisfazerGrupo(regra, estado);
      if (satisfeita === null) continue;

      if (!estadosAnteriores.has(regra.id)) {
        estadosAnteriores.set(regra.id, satisfeita);
        continue;
      }

      const anterior = estadosAnteriores.get(regra.id);
      if (anterior === satisfeita) continue;
      estadosAnteriores.set(regra.id, satisfeita);
      if (!satisfeita) continue;

      try {
        const resultado = await executarAcao(regra);
        regra.ultimaExecucao = new Date().toISOString();
        persistir();
        const resumoCondicoes = regra.condicoes
          .map((c) => `${c.rotulo} ${c.condicao} ${c.valor}${c.unidade}`)
          .join(regra.operador === 'todas' ? ' e ' : ' ou ');
        const complemento = resultado?.duracao ? ` por ${resultado.duracao} min` : '';
        await notificar({
          to: regra.numero,
          body: `AGENDAMENTO EXECUTADO\nQuando ${resumoCondicoes}, ${regra.acao} ${regra.dispositivoRotulo}${complemento}.\nID: ${regra.id}`,
        });
        log(`agendamento ${regra.id} executado`);
      } catch (erro) {
        log(`falha ao executar agendamento ${regra.id}:`, erro.message);
        await notificar({ to: regra.numero, body: `Falha no agendamento ${regra.id}: ${erro.message}` });
      }
    }
  }

  return { carregar, adicionar, listar, remover, avaliar };
}

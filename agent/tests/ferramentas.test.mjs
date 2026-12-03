/**
 * Testes das regras de negocio do agente (sem LLM, sem broker).
 *
 *   cd agent && npm test
 *
 * Cobre: resolucao de nomes do catalogo, allowlist, rate limit, confirmacao,
 * limite de irrigacao, allowlist de ferramentas e disparo/cooldown de alertas.
 */
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

import { resolverDispositivo, resolverSensor } from '../src/catalogo.js';
import { criarSeguranca } from '../src/seguranca.js';
import { criarRegras } from '../src/regras.js';
import { criarControleAtuadores, criarExecutor, DEFINICOES } from '../src/ferramentas.js';

let ok = 0;
let falhas = 0;

async function teste(nome, fn) {
  try {
    await fn();
    ok += 1;
    console.log(`OK    ${nome}`);
  } catch (erro) {
    falhas += 1;
    console.log(`FALHA ${nome}\n      -> ${erro.message}`);
  }
}

// ---------------------------------------------------------------- catalogo
await teste('resolve "temperatura"', () => assert.equal(resolverSensor('temperatura').chave, 'temperatura'));
await teste('resolve "umidade do solo" sem confundir com umidade do ar', () =>
  assert.equal(resolverSensor('umidade do solo').chave, 'umidade_solo'));
await teste('resolve "Umidade" para o ar', () => assert.equal(resolverSensor('Umidade').chave, 'umidade'));
await teste('resolve "luz" para luminosidade', () => assert.equal(resolverSensor('luz').chave, 'luminosidade'));
await teste('resolve "bomba" para irrigacao', () =>
  assert.equal(resolverDispositivo('bomba').chave, 'irrigacao'));
await teste('resolve "ventilador" para exaustor', () =>
  assert.equal(resolverDispositivo('ventilador').chave, 'exaustor'));
await teste('sensor inexistente retorna null', () => assert.equal(resolverSensor('nitrogenio'), null));

// --------------------------------------------------------------- seguranca
const seg = criarSeguranca({
  numerosPermitidos: ['5511999999999'],
  rateLimitPorMinuto: 3,
  ttlConfirmacaoMs: 60_000,
  log: () => {},
});

await teste('allowlist aceita numero autorizado', () =>
  assert.equal(seg.numeroAutorizado('5511999999999@c.us'), true));
await teste('allowlist recusa numero desconhecido', () =>
  assert.equal(seg.numeroAutorizado('5511888888888'), false));
await teste('classifica SIM', () => assert.equal(seg.classificarResposta('Sim!'), 'sim'));
await teste('classifica NAO com acento', () => assert.equal(seg.classificarResposta('não'), 'nao'));
await teste('texto ambiguo nao vira SIM/NAO', () =>
  assert.equal(seg.classificarResposta('talvez depois'), null));

await teste('rate limit bloqueia na 4a mensagem', () => {
  const s = criarSeguranca({ numerosPermitidos: ['1'], rateLimitPorMinuto: 3, log: () => {} });
  assert.equal(s.verificarRateLimit('1').permitido, true);
  assert.equal(s.verificarRateLimit('1').permitido, true);
  assert.equal(s.verificarRateLimit('1').permitido, true);
  assert.equal(s.verificarRateLimit('1').permitido, false);
});

await teste('confirmacao pendente executa a acao registrada', () => {
  const s = criarSeguranca({ numerosPermitidos: ['1'], ttlConfirmacaoMs: 60_000, log: () => {} });
  let executou = false;
  s.registrarPendente('1', { resumo: 'x', executar: () => { executou = true; } });
  s.obterPendente('1').executar();
  assert.equal(executou, true);
});

// -------------------------------------------------------------- ferramentas
const publicados = [];
const mensagensAlerta = [];
const estadoFalso = {
  obter: (topico) =>
    topico === 'fazenda/estufa/temperatura'
      ? { valor: '31.4', idadeSegundos: 3, obsoleto: false }
      : topico.endsWith('/state')
        ? { valor: 'OFF', idadeSegundos: 2, obsoleto: false }
        : null,
};

const arquivoAlertas = path.join(os.tmpdir(), `fazenda-alertas-teste-${Date.now()}.json`);
const regras = criarRegras({
  arquivo: arquivoAlertas,
  publicarMensagem: async (m) => mensagensAlerta.push(m),
  log: () => {},
});

const seg2 = criarSeguranca({
  numerosPermitidos: ['5511999999999'],
  ttlConfirmacaoMs: 60_000,
  log: () => {},
});
const atuadores = criarControleAtuadores({
  publicar: (topico, valor) => publicados.push([topico, valor]),
  irrigacaoMaxMin: 15,
  log: () => {},
});

const executor = criarExecutor({
  estado: estadoFalso,
  regras,
  seguranca: seg2,
  atuadores,
  numero: '5511999999999',
  nomeUsuario: 'Teste',
  ha: { url: 'http://localhost:8123', token: '' },
  irrigacaoMaxMin: 15,
  log: () => {},
});

await teste('catalogo expoe 6 ferramentas', () => assert.equal(DEFINICOES.length, 6));

await teste('ler_sensor devolve valor do cache', async () => {
  const r = await executor('ler_sensor', { nome: 'temperatura' });
  assert.equal(r.valor, '31.4');
  assert.equal(r.unidade, '°C');
});

await teste('ler_sensor avisa quando nao ha leitura', async () => {
  const r = await executor('ler_sensor', { nome: 'luminosidade' });
  assert.ok(r.erro.includes('Nenhuma leitura'));
});

await teste('consultar_historico sem HA_TOKEN retorna erro claro', async () => {
  const r = await executor('consultar_historico', { sensor: 'temperatura', horas: 3 });
  assert.ok(r.erro.includes('HA_TOKEN'));
});

await teste('irrigacao NAO publica sem confirmacao', async () => {
  const r = await executor('controlar_dispositivo', {
    dispositivo: 'irrigacao',
    acao: 'ligar',
    duracao_min: 40,
  });
  assert.equal(r.status, 'aguardando_confirmacao');
  assert.equal(publicados.length, 0, `nada deveria ser publicado, veio ${JSON.stringify(publicados)}`);
  assert.equal(r.limite_maximo_min, 15);
});

await teste('pedido de 40 min e reduzido ao limite de 15', () => {
  const pendente = seg2.obterPendente('5511999999999');
  assert.ok(pendente);
  assert.ok(pendente.resumo.includes('15 min'), pendente.resumo);
});

await teste('exaustor liga imediatamente', async () => {
  const r = await executor('controlar_dispositivo', { dispositivo: 'ventilador', acao: 'ligar' });
  assert.equal(r.executado, true);
  assert.deepEqual(publicados.at(-1), ['fazenda/exaustor/set', 'ON']);
});

await teste('desligar irrigacao publica OFF', async () => {
  await executor('controlar_dispositivo', { dispositivo: 'irrigacao', acao: 'desligar' });
  assert.deepEqual(publicados.at(-1), ['fazenda/irrigacao/set', 'OFF']);
});

await teste('criar_alerta persiste a regra', async () => {
  const r = await executor('criar_alerta', { sensor: 'umidade', condicao: 'abaixo', valor: 40 });
  assert.equal(r.criado, true);
  assert.equal(regras.listar('5511999999999').length, 1);
});

await teste('listar_dispositivos devolve os 3 atuadores', async () => {
  const r = await executor('listar_dispositivos', {});
  assert.equal(r.dispositivos.length, 3);
});

await teste('ferramenta fora da allowlist e recusada', async () => {
  const r = await executor('publicar_topico_livre', { topico: 'qualquer' });
  assert.ok(r.erro.includes('nao permitida'));
});

// ------------------------------------------------------------------- regras
await teste('regra dispara ao cruzar o limiar', async () => {
  regras.adicionar({ sensorChave: 'umidade_solo', condicao: 'abaixo', valor: 30, numero: '5511999999999' });
  await regras.avaliar('umidade_solo', 45);
  assert.equal(mensagensAlerta.length, 0, 'nao deveria disparar com 45%');
  await regras.avaliar('umidade_solo', 22);
  assert.equal(mensagensAlerta.length, 1, 'deveria disparar com 22%');
  await regras.avaliar('umidade_solo', 20);
  assert.equal(mensagensAlerta.length, 1, 'nao deve repetir na mesma descida');
});

await teste('cooldown impede repeticao mesmo apos rearmar', async () => {
  await regras.avaliar('umidade_solo', 60);
  await regras.avaliar('umidade_solo', 10);
  assert.equal(mensagensAlerta.length, 1, 'cooldown de 10 min deve suprimir o novo disparo');
});

await fs.rm(arquivoAlertas, { force: true });

console.log(`\n${ok} passaram, ${falhas} falharam`);
process.exit(falhas ? 1 : 0);

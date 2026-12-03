import mqtt from 'mqtt';
import { config } from './config.js';
import { DISPOSITIVOS, SENSORES } from './catalogo.js';
import { criarEstado } from './estado.js';
import { criarAuditoria } from './auditoria.js';
import { criarSeguranca } from './seguranca.js';
import { criarRegras } from './regras.js';
import { criarControleAtuadores, criarExecutor, DEFINICOES } from './ferramentas.js';
import { conversar } from './llm.js';
import { montarPromptSistema } from './prompt.js';

const log = (...args) => console.log(`[agente ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const AJUDA = [
  '*Comandos diretos (funcionam sem o LLM):*',
  '/status - leituras atuais e estado dos atuadores',
  '/regar [min] - liga a irrigacao (max 5 min por aqui)',
  '/ventilar [min] - liga o exaustor',
  '/luz on|off - iluminacao de cultivo',
  '/desligar - desliga todos os atuadores',
  '/alertas - lista seus alertas personalizados',
  '/cancelar_alerta <id>',
  '/cenario normal|onda_calor|seca|falha_sensor - muda o cenario simulado',
  '',
  'Ou fale naturalmente: "ta quente ai?", "me avisa quando o solo ficar abaixo de 30%".',
].join('\n');

// ---------------------------------------------------------------------------
// Dependencias de dominio
// ---------------------------------------------------------------------------
const estado = criarEstado();
const auditoria = criarAuditoria(config.arquivoAuditoria);

const client = mqtt.connect(config.mqtt.url, {
  username: config.mqtt.username,
  password: config.mqtt.password,
  clientId: `fazenda-agente-${process.pid}`,
  will: {
    topic: 'fazenda/agente/status',
    payload: 'OFFLINE',
    retain: true,
    qos: 1,
  },
});

function responder(destino, corpo) {
  client.publish(config.topicoSaida, JSON.stringify({ to: destino, body: corpo }), { qos: 1 });
}

const seguranca = criarSeguranca({
  numerosPermitidos: config.seguranca.numerosPermitidos,
  rateLimitPorMinuto: config.seguranca.rateLimitPorMinuto,
  ttlConfirmacaoMs: config.seguranca.ttlConfirmacaoMs,
  log,
});

const atuadores = criarControleAtuadores({
  publicar: (topico, valor) => client.publish(topico, valor, { qos: 1 }),
  irrigacaoMaxMin: config.seguranca.irrigacaoMaxMin,
  log,
});

const regras = criarRegras({
  arquivo: config.arquivoAlertas,
  publicarMensagem: ({ to, body }) => responder(to, body),
  log,
});

const promptSistema = montarPromptSistema({ irrigacaoMaxMin: config.seguranca.irrigacaoMaxMin });

const SENSOR_POR_TOPICO = new Map(
  Object.entries(SENSORES).map(([chave, definicao]) => [definicao.topico, chave]),
);

/** Memoria curta por numero (para entender "e a umidade?" depois de "ta quente?"). */
const memorias = new Map();

const apenasDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const leitura = (topico) => estado.obter(topico)?.valor ?? '--';

function estadoAtuador(chave) {
  const valor = estado.obter(`${DISPOSITIVOS[chave].base}/state`)?.valor;
  if (valor === 'ON') return 'ligado';
  if (valor === 'OFF') return 'desligado';
  return 'sem leitura';
}

function formatarStatus() {
  return [
    '*Status da estufa*',
    `Temperatura: ${leitura(SENSORES.temperatura.topico)} C`,
    `Umidade do ar: ${leitura(SENSORES.umidade.topico)}%`,
    `Umidade do solo: ${leitura(SENSORES.umidade_solo.topico)}%`,
    `Luminosidade: ${leitura(SENSORES.luminosidade.topico)} lx`,
    `Exaustor: ${estadoAtuador('exaustor')} | Irrigacao: ${estadoAtuador('irrigacao')} | Luz: ${estadoAtuador('iluminacao')}`,
    `Cenario simulado: ${leitura('fazenda/sistema/cenario')}`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Comandos diretos (fallback deterministico)
// ---------------------------------------------------------------------------
async function tratarComandoDireto(texto, numero) {
  if (!texto.startsWith('/')) return null;

  const partes = texto.slice(1).trim().split(/\s+/);
  const comando = (partes.shift() || '').toLowerCase();
  const argumentos = partes.join(' ');
  const minutos = Number(partes[0]) || null;

  switch (comando) {
    case 'ajuda':
    case 'help':
    case 'comandos':
      return AJUDA;

    case 'status':
      return formatarStatus();

    case 'regar': {
      const duracao = Math.min(minutos || 5, config.seguranca.irrigacaoMaxMin);
      atuadores.ligar(DISPOSITIVOS.irrigacao, duracao);
      return `Irrigacao ligada por ${duracao} min (comando direto). Desliga sozinha no fim.`;
    }

    case 'ventilar': {
      const duracao = minutos || 10;
      atuadores.ligar(DISPOSITIVOS.exaustor, duracao);
      return `Exaustor ligado por ${duracao} min (comando direto).`;
    }

    case 'luz': {
      const desligar = /off|deslig|apag/i.test(argumentos);
      if (desligar) atuadores.desligar(DISPOSITIVOS.iluminacao);
      else atuadores.ligar(DISPOSITIVOS.iluminacao);
      return `Iluminacao ${desligar ? 'desligada' : 'ligada'} (comando direto).`;
    }

    case 'desligar':
    case 'parar':
      for (const dispositivo of Object.values(DISPOSITIVOS)) atuadores.desligar(dispositivo);
      return 'Todos os atuadores desligados.';

    case 'alertas': {
      const lista = regras.listar(numero);
      if (lista.length === 0) return 'Voce nao tem alertas personalizados.';
      return [
        '*Seus alertas:*',
        ...lista.map((r) => `${r.id}: ${r.rotulo} ${r.condicao} ${r.valor}${r.unidade}`),
      ].join('\n');
    }

    case 'cancelar_alerta': {
      const removido = regras.remover(argumentos);
      return removido ? `Alerta ${argumentos} removido.` : `Nao encontrei o alerta "${argumentos}".`;
    }

    case 'cenario': {
      const cenario = argumentos.trim();
      if (!['normal', 'onda_calor', 'seca', 'falha_sensor'].includes(cenario)) {
        return 'Cenarios validos: normal, onda_calor, seca, falha_sensor.';
      }
      client.publish('fazenda/sistema/cenario/set', cenario, { qos: 1 });
      return `Cenario alterado para "${cenario}". O dashboard e a fazenda 3D vao reagir.`;
    }

    default:
      return `Comando desconhecido.\n\n${AJUDA}`;
  }
}

// ---------------------------------------------------------------------------
// Fluxo principal de uma mensagem
// ---------------------------------------------------------------------------
async function tratarMensagem(evento) {
  const numero = apenasDigitos(evento.from);
  const texto = String(evento.body ?? '').trim();
  const nome = evento.name || null;

  if (!texto) return;

  // 1. Allowlist de numeros
  if (!seguranca.numeroAutorizado(numero)) {
    log(`IGNORADO — numero nao autorizado: ${numero}`);
    await auditoria.registrar({
      numero,
      nome,
      mensagem: texto,
      tipo: 'ignorado',
      motivo: 'numero_nao_autorizado',
    });
    return;
  }

  // 2. Rate limit
  const limite = seguranca.verificarRateLimit(numero);
  if (!limite.permitido) {
    responder(numero, 'Muitas mensagens em pouco tempo. Aguarde um minuto, por favor.');
    await auditoria.registrar({ numero, nome, mensagem: texto, tipo: 'bloqueado', motivo: 'rate_limit' });
    return;
  }

  // 3. Confirmacao pendente de acao sensivel
  const pendente = seguranca.obterPendente(numero);
  if (pendente?.expirado) {
    seguranca.limparPendente(numero);
    responder(numero, `A confirmacao de "${pendente.resumo}" expirou. Se ainda quiser, peca de novo.`);
  } else if (pendente) {
    const intencao = seguranca.classificarResposta(texto);

    if (intencao === 'sim') {
      seguranca.limparPendente(numero);
      const resultado = pendente.executar();
      const complemento = resultado?.duracao ? ` Desliga automaticamente em ${resultado.duracao} min.` : '';
      responder(numero, `Confirmado: ${pendente.resumo}.${complemento}`);
      await auditoria.registrar({
        numero,
        nome,
        mensagem: texto,
        tipo: 'confirmacao',
        acao: pendente.resumo,
        resultado: 'executado',
      });
      return;
    }

    if (intencao === 'nao') {
      seguranca.limparPendente(numero);
      responder(numero, 'Ok, acao cancelada. Nada foi acionado.');
      await auditoria.registrar({
        numero,
        nome,
        mensagem: texto,
        tipo: 'confirmacao',
        acao: pendente.resumo,
        resultado: 'cancelado_pelo_usuario',
      });
      return;
    }
    // Se nao for SIM/NAO, segue o fluxo normal e a confirmacao continua valida.
  }

  // 4. Comandos diretos (fallback)
  const respostaDireta = await tratarComandoDireto(texto, numero);
  if (respostaDireta !== null) {
    responder(numero, respostaDireta);
    await auditoria.registrar({
      numero,
      nome,
      mensagem: texto,
      tipo: 'comando_direto',
      resposta: respostaDireta.slice(0, 200),
    });
    return;
  }

  // 5. Agente LLM
  const historico = memorias.get(numero) || [];
  const mensagens = [...historico, { role: 'user', content: texto }];

  const executarFerramenta = criarExecutor({
    estado,
    regras,
    seguranca,
    atuadores,
    numero,
    nomeUsuario: nome,
    ha: config.ha,
    irrigacaoMaxMin: config.seguranca.irrigacaoMaxMin,
    log,
  });

  try {
    const resultado = await conversar({
      mensagens,
      promptSistema,
      ferramentas: DEFINICOES,
      executarFerramenta,
      log,
    });

    const resposta = resultado.texto || 'Nao consegui formular uma resposta. Tente de novo.';
    memorias.set(
      numero,
      [...mensagens.slice(-6), { role: 'assistant', content: resposta }],
    );

    responder(numero, resposta);

    await auditoria.registrar({
      numero,
      nome,
      mensagem: texto,
      tipo: 'agente_llm',
      modelo: config.llm.modelo,
      ferramentas: resultado.chamadas,
      resposta,
    });
  } catch (erro) {
    log('falha no agente LLM:', erro.message);
    const aviso =
      'Estou com dificuldade para falar com o modelo de IA agora.\n' +
      'As automacoes da estufa continuam funcionando e voce pode usar os comandos diretos:\n' +
      '/status, /regar, /ventilar, /luz on|off, /desligar';
    responder(numero, aviso);
    await auditoria.registrar({
      numero,
      nome,
      mensagem: texto,
      tipo: 'fallback',
      motivo: erro.message,
    });
  }
}

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
client.on('connect', () => {
  log(`conectado ao broker ${config.mqtt.url}`);
  client.subscribe(['fazenda/#', config.topicoEntrada], { qos: 1 });
  client.publish('fazenda/agente/status', 'ONLINE', { retain: true, qos: 1 });
  log(`modelo: ${config.llm.modelo} (${config.llm.baseUrl})`);
  log(`sensores conhecidos: ${Object.keys(SENSORES).join(', ')}`);
  log(`dispositivos: ${Object.keys(DISPOSITIVOS).join(', ')}`);
});

client.on('error', (erro) => log('erro MQTT:', erro.message));

client.on('message', async (topico, payload) => {
  try {
    if (topico === config.topicoEntrada) {
      const evento = JSON.parse(payload.toString());
      await tratarMensagem(evento);
      return;
    }

    if (topico.startsWith('fazenda/')) {
      estado.registrar(topico, payload);
      const chaveSensor = SENSOR_POR_TOPICO.get(topico);
      if (chaveSensor) await regras.avaliar(chaveSensor, Number(payload.toString()));
    }
  } catch (erro) {
    log('erro ao processar mensagem:', erro.message);
  }
});

process.on('SIGINT', () => {
  log('encerrando...');
  client.publish('fazenda/agente/status', 'OFFLINE', { retain: true });
  client.end(true, () => process.exit(0));
});

await regras.carregar();
log('agente iniciado');

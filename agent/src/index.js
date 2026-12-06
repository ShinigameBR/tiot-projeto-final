import mqtt from 'mqtt';
import { config } from './config.js';
import { DISPOSITIVOS, SENSORES, resolverDispositivo } from './catalogo.js';
import { criarEstado } from './estado.js';
import { criarAuditoria } from './auditoria.js';
import { criarAgendamentos } from './agendamentos.js';
import { criarSeguranca } from './seguranca.js';
import { criarRegras } from './regras.js';
import { criarControleAtuadores, criarExecutor, DEFINICOES } from './ferramentas.js';
import { conversar } from './llm.js';
import { montarPromptSistema } from './prompt.js';

const log = (...args) => console.log(`[agente ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const AJUDA = [
  '*Comandos diretos (funcionam sem o LLM):*',
  '/status - leituras atuais e estado dos atuadores',
  '/regar [min] - solicita irrigacao; exige SIM por texto (max 5 min por aqui)',
  '/ventilar [min] - liga o exaustor',
  '/luz on|off - iluminacao de cultivo',
  '/atuador <chave> on|off [min] - controla; atuadores sensiveis pedem SIM por texto',
  '/desligar - desliga todos os atuadores',
  '/alertas - lista seus alertas personalizados',
  '/cancelar_alerta <id>',
  '/agendamentos - lista suas regras automaticas',
  '/cancelar_agendamento <id>',
  '/cenario normal|onda_calor|seca|falha_sensor - muda o cenario simulado',
  '',
  'Ou fale naturalmente: "ta quente ai?", "me avisa quando o solo ficar abaixo de 30%".',
].join('\n');

// ---------------------------------------------------------------------------
// Dependencias de dominio
// ---------------------------------------------------------------------------
const estado = criarEstado();
const auditoria = criarAuditoria(config.arquivoAuditoria);
let heartbeatTimer;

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

function publicarUltimaSaida(texto) {
  const resumo = String(texto ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 180);

  client.publish(
    'fazenda/agente/ultima_saida',
    JSON.stringify({ texto: resumo }),
    { qos: 1, retain: true },
  );
}

function responder(destino, corpo) {
  client.publish(
    config.topicoSaida,
    JSON.stringify({ to: destino, body: corpo }),
    { qos: 1 },
  );

  publicarUltimaSaida(corpo);
}

function publicarHeartbeatAgent() {
  if (!client.connected) return;

  client.publish(
    'fazenda/agente/heartbeat',
    new Date().toISOString(),
    { qos: 0, retain: false },
  );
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

const agendamentos = criarAgendamentos({
  arquivo: config.arquivoAgendamentos,
  irrigacaoMaxMin: config.seguranca.irrigacaoMaxMin,
  executarAcao: async (regra) => {
    const dispositivo = DISPOSITIVOS[regra.dispositivo];
    if (!dispositivo) throw new Error(`Dispositivo removido do catalogo: ${regra.dispositivo}`);
    if (regra.acao === 'desligar') {
      atuadores.desligar(dispositivo);
      return { duracao: null };
    }
    return atuadores.ligar(dispositivo, regra.duracaoMin);
  },
  notificar: ({ to, body }) => responder(to, body),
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
    '*Status da fazenda*',
    `Temperatura: ${leitura(SENSORES.temperatura.topico)} C`,
    `Umidade do ar: ${leitura(SENSORES.umidade.topico)}%`,
    `Umidade do solo: ${leitura(SENSORES.umidade_solo.topico)}%`,
    `Luminosidade: ${leitura(SENSORES.luminosidade.topico)} lx`,
    `Rebanho: ${leitura(SENSORES.bovinos_total.topico)} bovinos, ${leitura(SENSORES.bezerros.topico)} bezerros; vacinas pendentes: ${leitura(SENSORES.vacinas_pendentes.topico)}`,
    `Lago: O2 ${leitura(SENSORES.oxigenio_dissolvido.topico)} mg/L; pH ${leitura(SENSORES.ph_agua.topico)}; amonia ${leitura(SENSORES.amonia.topico)} mg/L`,
    `Energia: consumo ${leitura(SENSORES.consumo_potencia.topico)} W; solar ${leitura(SENSORES.geracao_solar.topico)} W; bateria ${leitura(SENSORES.bateria_percentual.topico)}%`,
    `Exaustor: ${estadoAtuador('exaustor')} | Irrigacao: ${estadoAtuador('irrigacao')} | Luz: ${estadoAtuador('iluminacao')}`,
    `Lago: aerador ${estadoAtuador('aerador_lago')} | alimentador ${estadoAtuador('alimentador_peixes')} | bomba ${estadoAtuador('bomba_lago')} | inversor ${estadoAtuador('inversor_solar')}`,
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
      const solicitada = partes[0] === undefined ? 5 : Number(partes[0]);
      if (!Number.isFinite(solicitada) || solicitada < 1) return 'Informe uma duracao valida em minutos (minimo 1).';
      const duracao = Math.min(Math.round(solicitada), 5, config.seguranca.irrigacaoMaxMin);
      const resumo = `ligar a ${DISPOSITIVOS.irrigacao.rotulo} por ${duracao} minuto(s)`;
      seguranca.registrarPendente(numero, {
        resumo,
        executar: () => atuadores.ligar(DISPOSITIVOS.irrigacao, duracao),
      });
      return `Confirma ${resumo}? Responda SIM ou NAO em ate ${seguranca.ttlMinutos} min.`;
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

    case 'atuador': {
      const dispositivo = resolverDispositivo(partes[0]);
      const acao = String(partes[1] || '').toLowerCase();
      if (!dispositivo) return `Atuador desconhecido. Chaves: ${Object.keys(DISPOSITIVOS).join(', ')}.`;
      if (!['on', 'off', 'ligar', 'desligar'].includes(acao)) return 'Use /atuador <chave> on|off [min].';
      const ligar = ['on', 'ligar'].includes(acao);
      const duracaoSolicitada = partes[2] === undefined ? null : Number(partes[2]);
      if (duracaoSolicitada !== null && (!Number.isFinite(duracaoSolicitada) || duracaoSolicitada < 1)) {
        return 'A duracao deve ser um numero de minutos maior que zero.';
      }
      if (ligar && dispositivo.sensivel && duracaoSolicitada === null) {
        const limite = dispositivo.limiteDuracaoMin ?? config.seguranca.irrigacaoMaxMin;
        return `Informe a duracao de 1 a ${limite} minutos para ${dispositivo.rotulo}.`;
      }
      if (!ligar) {
        atuadores.desligar(dispositivo);
        return `${dispositivo.rotulo} desligado.`;
      }
      const duracao = dispositivo.sensivel
        ? Math.min(Math.round(duracaoSolicitada), dispositivo.limiteDuracaoMin ?? config.seguranca.irrigacaoMaxMin)
        : duracaoSolicitada;
      if (dispositivo.sensivel) {
        const resumo = `ligar a ${dispositivo.rotulo} por ${duracao} minuto(s)`;
        seguranca.registrarPendente(numero, {
          resumo,
          executar: () => atuadores.ligar(dispositivo, duracao),
        });
        return `Confirma ${resumo}? Responda SIM ou NAO em ate ${seguranca.ttlMinutos} min.`;
      }
      const resultado = atuadores.ligar(dispositivo, duracao);
      return `${dispositivo.rotulo} ligado${resultado.duracao ? ` por ${resultado.duracao} min` : ''}.`;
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

    case 'agendamentos': {
      const lista = agendamentos.listar(numero);
      if (!lista.length) return 'Voce nao tem agendamentos ativos.';
      return ['*Agendamentos:*', ...lista.map((r) => {
        const quando = r.condicoes.map((c) => `${c.rotulo} ${c.condicao} ${c.valor}${c.unidade}`).join(r.operador === 'todas' ? ' e ' : ' ou ');
        const tempo = r.duracaoMin ? ` por ${r.duracaoMin} min` : '';
        return `${r.id}: quando ${quando}, ${r.acao} ${r.dispositivoRotulo}${tempo}`;
      })].join('\n');
    }

    case 'cancelar_agendamento': {
      const removido = agendamentos.remover(argumentos.trim(), numero);
      return removido ? `Agendamento ${argumentos.trim()} removido.` : `Nao encontrei o agendamento "${argumentos.trim()}".`;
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
  const origem = evento.origin === 'whatsapp_voice' ? 'whatsapp_voice' : 'whatsapp_text';
  const textoParaAgente = origem === 'whatsapp_voice'
    ? `Transcricao de audio de voz (pode conter erros): ${texto}`
    : texto;
  const nome = evento.name || null;

  if (!texto) return;

  // 1. Allowlist de numeros
  if (!seguranca.numeroAutorizado(numero)) {
    log(`IGNORADO — numero nao autorizado: ${numero}`);
    await auditoria.registrar({
      numero,
      nome,
      origem,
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
    await auditoria.registrar({ numero, nome, origem, mensagem: texto, tipo: 'bloqueado', motivo: 'rate_limit' });
    return;
  }

  // 3. Confirmacao pendente de acao sensivel
  const pendente = seguranca.obterPendente(numero);
  if (pendente?.expirado) {
    seguranca.limparPendente(numero);
    responder(numero, `A confirmacao de "${pendente.resumo}" expirou. Se ainda quiser, peca de novo.`);
  } else if (pendente) {
    if (origem === 'whatsapp_voice') {
      responder(numero, 'Para confirmar ou cancelar uma acao sensivel, envie SIM ou NAO por texto.');
      return;
    }
    const intencao = seguranca.classificarResposta(texto);

    if (intencao === 'sim') {
      seguranca.limparPendente(numero);
      const resultado = pendente.executar();
      const complemento = resultado?.duracao ? ` Desliga automaticamente em ${resultado.duracao} min.` : '';
      responder(numero, `Confirmado: ${pendente.resumo}.${complemento}`);
      await auditoria.registrar({
        numero,
        nome,
        origem,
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
        origem,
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
  if (origem === 'whatsapp_voice' && texto.startsWith('/')) {
    responder(numero, 'Comandos iniciados por / devem ser enviados por texto. Diga o pedido naturalmente para eu interpretar sua voz.');
    await auditoria.registrar({ numero, nome, origem, mensagem: texto, tipo: 'comando_voz_recusado', motivo: 'comando_direto_requer_texto' });
    return;
  }
  const respostaDireta = await tratarComandoDireto(texto, numero);
  if (respostaDireta !== null) {
    responder(numero, respostaDireta);
    await auditoria.registrar({
      numero,
      nome,
      origem,
      mensagem: texto,
      tipo: 'comando_direto',
      resposta: respostaDireta.slice(0, 200),
    });
    return;
  }

  // 5. Agente LLM
  const historico = memorias.get(numero) || [];
  const mensagens = [...historico, { role: 'user', content: textoParaAgente }];

  const executarFerramenta = criarExecutor({
    estado,
    regras,
    seguranca,
    atuadores,
    agendamentos,
    numero,
    nomeUsuario: nome,
    ha: config.ha,
    irrigacaoMaxMin: config.seguranca.irrigacaoMaxMin,
    log,
  });

  let resultado;
  try {
    resultado = await conversar({
      mensagens,
      promptSistema,
      ferramentas: DEFINICOES,
      executarFerramenta,
      log,
    });
  } catch (erro) {
    // Somente erros da chamada ao modelo devem gerar o fallback de indisponibilidade.
    // Antes, falhas posteriores (por exemplo, ao gravar auditoria) também eram
    // classificadas incorretamente como falha do provedor.
    log('falha ao consultar o agente LLM:', {
      message: erro?.message,
      code: erro?.code,
      status: erro?.status ?? erro?.statusCode,
      cause: erro?.cause?.message,
    });

    if (client.connected) {
        client.publish(
          'fazenda/monitor/evento',
          JSON.stringify({
            tipo: 'agent_falha_llm',
            servico: 'Agent',
            mensagem: 'Falha ao consultar o provedor LLM; verificar o log local.',
            em: new Date().toISOString(),
          }),
          { qos: 1, retain: false },
        );
      }

    const aviso = 'Estou com dificuldade para falar com o modelo de IA agora.\n' +
      'As automacoes da estufa continuam funcionando e voce pode usar os comandos diretos:\n' +
      '/status, /regar, /ventilar, /luz on|off, /atuador <chave> on|off [min], /desligar';
    responder(numero, aviso);
    await auditoria.registrar({
      numero,
      nome,
      origem,
      mensagem: texto,
      tipo: 'fallback',
      motivo: erro.message,
    });
    return;
  }

  const resposta = resultado?.texto || 'Nao consegui formular uma resposta. Tente de novo.';
  memorias.set(
    numero,
    [...mensagens.slice(-6), { role: 'assistant', content: resposta }],
  );

  responder(numero, resposta);

  await auditoria.registrar({
    numero,
    nome,
    origem,
    mensagem: texto,
    tipo: 'agente_llm',
    modelo: config.llm.modelo,
    ferramentas: resultado?.chamadas,
    resposta,
  });
}

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
client.on('connect', () => {
  log(`conectado ao broker ${config.mqtt.url}`);
  client.subscribe(['fazenda/#', config.topicoEntrada], { qos: 1 });
  client.publish('fazenda/agente/status', 'ONLINE', { retain: true, qos: 1 });
  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(publicarHeartbeatAgent, 30_000);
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
      if (chaveSensor) {
        await regras.avaliar(chaveSensor, Number(payload.toString()));
        await agendamentos.avaliar(estado);
      }
    }
  } catch (erro) {
    log('erro ao processar mensagem:', erro.message);
  }
});

process.on('SIGINT', () => {
  clearInterval(heartbeatTimer);
  client.publish(
    'fazenda/agente/status',
    'OFFLINE',
    { retain: true, qos: 1 },
    () => client.end(false, () => process.exit(0)),
  );
});

process.on('SIGTERM', () => {
  clearInterval(heartbeatTimer);
  client.publish(
    'fazenda/agente/status',
    'OFFLINE',
    { retain: true, qos: 1 },
    () => client.end(false, () => process.exit(0)),
  );
});

await Promise.all([regras.carregar(), agendamentos.carregar()]);
log('agente iniciado');

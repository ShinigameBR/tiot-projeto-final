/**
 * Bot WhatsApp — APENAS PONTE entre WhatsApp e MQTT.
 *
 * WhatsApp -> publica em bot/entrada -> agente decide
 * bot/saida -> envia no WhatsApp
 *
 * Sessão salva em .wwebjs_auth/ (nunca versione esse diretório).
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mqtt from 'mqtt';
import qrcode from 'qrcode-terminal';
import wweb from 'whatsapp-web.js';
import { normalizarNumeroAutorizacao } from '../../shared/normalizacao-whatsapp.js';

const { Client, LocalAuth } = wweb;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const AUTH_DATA_PATH = path.join(RAIZ, '.wwebjs_auth');
const AUTH_SESSION_PATH = path.join(AUTH_DATA_PATH, 'session');
dotenv.config({ path: path.join(RAIZ, '.env'), quiet: true });
// Também aceita as credenciais usadas pela fazendinha quando elas estão apenas
// em farm3d/.env. As variáveis MQTT_* da raiz continuam tendo prioridade.
dotenv.config({ path: path.join(RAIZ, 'farm3d', '.env'), quiet: true });

const log = (...args) =>
  console.log(`[bot ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const TOPICO_ENTRADA = 'bot/entrada';
const TOPICO_SAIDA = 'bot/saida';
const TOPICO_STATUS_BOT = 'fazenda/sistema/bot_status';
const TOPICO_STATUS_DETALHE = 'fazenda/sistema/bot_status_detalhe';
const TOPICO_HEARTBEAT_BOT = 'fazenda/sistema/bot_heartbeat';
const TOPICO_STATUS_WHATSAPP_UI = 'fazenda/sistema/whatsapp_status';
const EVENTOS_CLIENTE_WHATSAPP = ['qr', 'authenticated', 'auth_failure', 'ready', 'disconnected', 'message'];
const TEMPO_LIMITE_QR_MS = 45_000;
const TEMPO_LIMITE_READY_MS = 60_000;

let whatsappPronto = false;
let statusWhatsApp = 'INICIANDO';
let heartbeatTimer;
let qrWhatsApp = null;
let timerReconexaoWhatsApp = null;
let timerProgressoWhatsApp = null;
let tentativaReconexaoWhatsApp = 0;
let encerrando = false;
let reinicializacaoEmAndamento = false;
let limparSessaoAoReconectar = false;
let geracaoReconexaoWhatsApp = 0;

/** Converte um número ou ID @c.us para o formato esperado pelo WhatsApp. */
function normalizarNumero(valor) {
  const soDigitos = String(valor || '').replace(/\D/g, '');
  return soDigitos ? `${soDigitos}@c.us` : null;
}

const permitidos = (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
  .split(',')
  .map((numero) => normalizarNumeroAutorizacao(numero))
  .filter(Boolean);

const AUDIO_TRANSCRIPTION_ENABLED = process.env.WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED === 'true';
const AUDIO_TRANSCRIPTION_MODEL = process.env.WHATSAPP_AUDIO_MODEL || 'whisper-large-v3-turbo';
const AUDIO_TRANSCRIPTION_DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const AUDIO_TRANSCRIPTION_REQUESTED_MAX_BYTES = Number(process.env.WHATSAPP_AUDIO_MAX_BYTES);
const AUDIO_TRANSCRIPTION_MAX_BYTES = Number.isFinite(AUDIO_TRANSCRIPTION_REQUESTED_MAX_BYTES)
  && AUDIO_TRANSCRIPTION_REQUESTED_MAX_BYTES >= 1024
  ? Math.min(Math.trunc(AUDIO_TRANSCRIPTION_REQUESTED_MAX_BYTES), AUDIO_TRANSCRIPTION_DEFAULT_MAX_BYTES)
  : AUDIO_TRANSCRIPTION_DEFAULT_MAX_BYTES;

async function transcreverAudio(mensagem) {
  if (!AUDIO_TRANSCRIPTION_ENABLED) throw new Error('transcricao de audio desativada na configuracao');
  const apiKey = process.env.LLM_API_KEY || '';
  if (!apiKey) throw new Error('LLM_API_KEY nao configurada');

  const media = await mensagem.downloadMedia();
  if (!media?.data) throw new Error('nao foi possivel baixar o audio recebido');
  if (media.data.length > Math.ceil(AUDIO_TRANSCRIPTION_MAX_BYTES * 4 / 3) + 8) {
    throw new Error(`audio excede o limite local de ${Math.round(AUDIO_TRANSCRIPTION_MAX_BYTES / 1024 / 1024)} MB`);
  }
  const tipo = String(media.mimetype || '').split(';')[0].trim().toLowerCase();
  const extensao = ({
    'audio/ogg': 'ogg',
    'audio/opus': 'ogg',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
    'audio/flac': 'flac',
  })[tipo];
  if (!extensao) throw new Error(`formato de audio nao suportado: ${tipo || 'desconhecido'}`);

  const bytes = Buffer.from(media.data, 'base64');
  if (bytes.length > AUDIO_TRANSCRIPTION_MAX_BYTES) {
    throw new Error(`audio excede o limite local de ${Math.round(AUDIO_TRANSCRIPTION_MAX_BYTES / 1024 / 1024)} MB`);
  }

  const form = new FormData();
  form.append('file', new Blob([bytes], { type: tipo }), `mensagem.${extensao}`);
  form.append('model', AUDIO_TRANSCRIPTION_MODEL);
  form.append('language', 'pt');
  form.append('response_format', 'json');

  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
  const resposta = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(45_000),
  });
  if (!resposta.ok) throw new Error(`servico de transcricao respondeu HTTP ${resposta.status}`);
  const dados = await resposta.json();
  const transcricao = String(dados?.text || '').trim();
  if (!transcricao) throw new Error('nenhum texto reconhecido no audio');
  return transcricao.slice(0, 4000);
}

function publicarFalhaAudio(numero, mensagem) {
  mqttClient.publish(TOPICO_SAIDA, JSON.stringify({ to: numero, body: mensagem }), { qos: 1 });
}

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
const mqttClient = mqtt.connect(
  process.env.MQTT_URL || process.env.VITE_MQTT_WS_URL || 'mqtt://localhost:1883',
  {
    username: process.env.MQTT_USER || process.env.VITE_MQTT_USER || 'fazenda',
    password: process.env.MQTT_PASS || process.env.VITE_MQTT_PASS || '',
    clientId: `fazenda-bot-${process.pid}`,
    will: {
      topic: TOPICO_STATUS_BOT,
      payload: 'OFFLINE',
      qos: 1,
      retain: true,
    },
  },
);

mqttClient.on('connect', () => {
  log('conectado ao broker');
  mqttClient.subscribe(TOPICO_SAIDA, { qos: 1 });

  atualizarStatusWhatsApp(statusWhatsApp);
  publicarHeartbeatBot();

  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(publicarHeartbeatBot, 30_000);
});

mqttClient.on('error', (erro) => log('erro MQTT:', erro.message));

// ---------------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------------
function criarClienteWhatsApp() {
  return new Client({
    authStrategy: new LocalAuth({ dataPath: AUTH_DATA_PATH }),
    puppeteer: {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    },
  });
}

let client = criarClienteWhatsApp();

client.on('qr', (qr) => {
  marcarProgressoWhatsApp('qr');
  tentativaReconexaoWhatsApp = 0;
  qrWhatsApp = null;
  atualizarStatusWhatsApp('AGUARDANDO_QR');
  log('escaneie o QR Code abaixo com o WhatsApp (Aparelhos conectados):');
  qrcode.generate(qr, { small: true }, (representacao) => {
    qrWhatsApp = representacao;
    publicarStatusWhatsAppUI();
    console.log(representacao);
  });
});

client.on('authenticated', () => {
  marcarProgressoWhatsApp('authenticated');
  qrWhatsApp = null;
  atualizarStatusWhatsApp('AUTENTICADO');
  armarWatchdogWhatsApp('ready');
  log('sessao autenticada');
});

client.on('auth_failure', (msg) => {
  marcarProgressoWhatsApp('auth_failure');
  qrWhatsApp = null;
  atualizarStatusWhatsApp('FALHA_AUTENTICACAO');
  log('FALHA DE AUTENTICACAO:', msg);
  agendarReconexaoWhatsApp('sessao local rejeitada', { limparSessao: true });
});

client.on('ready', () => {
  marcarProgressoWhatsApp('ready');
  qrWhatsApp = null;
  tentativaReconexaoWhatsApp = 0;
  atualizarStatusWhatsApp('PRONTO');
  log('pronto para enviar e receber mensagens');
});

client.on('disconnected', (motivo) => {
  marcarProgressoWhatsApp('disconnected');
  qrWhatsApp = null;
  atualizarStatusWhatsApp('DESCONECTADO');
  log('desconectado do WhatsApp:', motivo);
  const motivoNormalizado = String(motivo || '').toUpperCase();
  const sessaoRemovida = ['UNPAIRED', 'UNPAIRED_IDLE', 'LOGOUT'].includes(motivoNormalizado);
  agendarReconexaoWhatsApp(motivo, { limparSessao: sessaoRemovida });
});

// WhatsApp -> MQTT
client.on('message', async (mensagem) => {
  try {
    if (mensagem.fromMe) return;
    if (!mensagem.from || mensagem.from === 'status@broadcast') return;

    // Este bot atende conversas individuais, não grupos.
    if (mensagem.from.endsWith('@g.us')) return;

    const textoOriginal = String(mensagem.body || '').trim();
    const mensagemDeAudio = Boolean(mensagem.hasMedia && ['audio', 'ptt'].includes(mensagem.type));
    if (!textoOriginal && !mensagemDeAudio) return;

    let remetente = mensagem.from;

    // O WhatsApp pode entregar um ID LID em vez do telefone.
    if (remetente.endsWith('@lid')) {
      if (typeof client.getContactLidAndPhone !== 'function') {
        log(
          'não foi possível resolver o LID: atualize whatsapp-web.js para uma versão que tenha getContactLidAndPhone',
        );
        return;
      }

      try {
        const correspondencias =
          await client.getContactLidAndPhone([remetente]);

        const correspondencia =
          correspondencias?.find((item) => item.lid === remetente) ||
          correspondencias?.[0];

        remetente = correspondencia?.pn || '';

        log(
          `resolução do LID: telefone encontrado=${remetente.endsWith('@c.us')}`,
        );
      } catch (erro) {
        log('falha ao resolver LID:', erro?.message || erro);
        return;
      }
    }

    // Só aceita números de telefone resolvidos no formato @c.us.
    if (!remetente.endsWith('@c.us')) {
      log('mensagem ignorada: não foi possível identificar o telefone');
      return;
    }

    // Lista vazia também bloqueia: autorização é sempre obrigatória.
    if (!permitidos.includes(normalizarNumeroAutorizacao(remetente))) {
      log(`mensagem ignorada: número não autorizado (${remetente})`);
      return;
    }

    let texto = textoOriginal;
    if (!texto && mensagemDeAudio) {
      try {
        texto = await transcreverAudio(mensagem);
      } catch (erro) {
        log(`falha na transcricao de audio de ${remetente.replace('@c.us', '')}:`, erro.message);
        publicarFalhaAudio(
          remetente,
          'Nao consegui transcrever esse audio. Envie uma mensagem de voz curta ou use texto; a transcricao precisa estar habilitada e configurada.',
        );
        return;
      }
    }
    if (!texto) return;

    const contato = await mensagem.getContact().catch(() => null);

    const evento = {
      from: remetente,
      number: remetente.replace('@c.us', ''),
      body: texto,
      origin: mensagemDeAudio ? 'whatsapp_voice' : 'whatsapp_text',
      name: contato?.pushname || contato?.name || null,
      timestamp: mensagem.timestamp,
    };

    mqttClient.publish(
      TOPICO_ENTRADA,
      JSON.stringify(evento),
      { qos: 1 },
      (erro) => {
        if (erro) {
          log('falha ao publicar mensagem no MQTT:', erro.message);
          return;
        }

        log(mensagemDeAudio
          ? `audio transcrito de ${evento.number} (${texto.length} caracteres)`
          : `entrada de ${evento.number}: ${texto.slice(0, 80)}`);
      },
    );
  } catch (erro) {
    log('erro ao processar mensagem recebida:', erro?.message || erro);
  }
});

const listenersWhatsApp = new Map(
  EVENTOS_CLIENTE_WHATSAPP.map((evento) => [evento, client.listeners(evento)]),
);

// MQTT -> WhatsApp
mqttClient.on('message', async (topico, payload) => {
  if (topico !== TOPICO_SAIDA) return;

  let dados;
  try {
    dados = JSON.parse(payload.toString());
  } catch {
    log('payload invalido em bot/saida:', payload.toString().slice(0, 120));
    return;
  }

  const destino = normalizarNumero(dados.to ?? dados.para);
  const corpo = dados.body ?? dados.texto;

  if (!destino || !corpo) {
    log('bot/saida sem destino ou sem corpo:', dados);
    return;
  }

  try {
    await client.sendMessage(destino, String(corpo));
    log(`saida para ${destino}: ${String(corpo).slice(0, 80)}`);
  } catch (erro) {
    log(`falha ao enviar para ${destino}:`, erro.message);
  }
});

inicializarClienteWhatsApp();

const encerrar = async () => {
  if (encerrando) return;
  encerrando = true;
  geracaoReconexaoWhatsApp += 1;
  log('encerrando...');
  clearTimeout(timerReconexaoWhatsApp);
  clearTimeout(timerProgressoWhatsApp);
  timerReconexaoWhatsApp = null;
  timerProgressoWhatsApp = null;
  clearInterval(heartbeatTimer);
  atualizarStatusWhatsApp('DESCONECTADO');

  await client.destroy().catch(() => {});
  mqttClient.end(false, () => process.exit(0));
};

function publicarMonitoramento(topico, payload, retain = false) {
  if (!mqttClient.connected) return;

  mqttClient.publish(topico, payload, {
    qos: 1,
    retain,
  });
}

function atualizarStatusWhatsApp(status) {
  statusWhatsApp = status;
  whatsappPronto = status === 'PRONTO';

  if (status !== 'AGUARDANDO_QR') qrWhatsApp = null;

  publicarMonitoramento(
    TOPICO_STATUS_BOT,
    whatsappPronto ? 'ONLINE' : 'OFFLINE',
    true,
  );

  publicarMonitoramento(TOPICO_STATUS_DETALHE, status, true);
  publicarStatusWhatsAppUI();
}

function publicarStatusWhatsAppUI() {
  const estados = {
    INICIANDO: ['inicializando', 'Iniciando conexão com o WhatsApp.'],
    REINICIANDO: ['inicializando', 'Reconectando ao WhatsApp automaticamente.'],
    AGUARDANDO_QR: [
      'aguardando_qr',
      qrWhatsApp ? 'Escaneie o QR Code em WhatsApp > Aparelhos conectados.' : 'Aguardando geração do QR Code pelo WhatsApp.',
    ],
    AUTENTICADO: ['autenticando', 'Sessão autenticada; aguardando inicialização do WhatsApp.'],
    PRONTO: ['conectado', 'WhatsApp conectado e pronto para uso.'],
    DESCONECTADO: ['desconectado', 'WhatsApp desconectado. O bot tentará iniciar uma nova conexão.'],
    FALHA_AUTENTICACAO: ['falha', 'Falha ao restaurar a sessão do WhatsApp. Confira os logs do bot.'],
  };
  const [status, mensagem] = estados[statusWhatsApp] || estados.INICIANDO;

  publicarMonitoramento(
    TOPICO_STATUS_WHATSAPP_UI,
    JSON.stringify({
      status,
      mensagem,
      qr: status === 'aguardando_qr' ? qrWhatsApp : null,
    }),
    true,
  );
}

function marcarProgressoWhatsApp(etapa) {
  geracaoReconexaoWhatsApp += 1;
  reinicializacaoEmAndamento = false;
  clearTimeout(timerProgressoWhatsApp);
  timerProgressoWhatsApp = null;
  clearTimeout(timerReconexaoWhatsApp);
  timerReconexaoWhatsApp = null;

  if (['qr', 'authenticated', 'ready'].includes(etapa)) {
    limparSessaoAoReconectar = false;
  }
}

function armarWatchdogWhatsApp(etapa) {
  clearTimeout(timerProgressoWhatsApp);
  const geracao = geracaoReconexaoWhatsApp;
  const clienteMonitorado = client;
  const limiteMs = etapa === 'ready' ? TEMPO_LIMITE_READY_MS : TEMPO_LIMITE_QR_MS;

  timerProgressoWhatsApp = setTimeout(() => {
    timerProgressoWhatsApp = null;
    if (encerrando || geracao !== geracaoReconexaoWhatsApp || clienteMonitorado !== client) return;

    const statusEsperado = etapa === 'ready'
      ? statusWhatsApp === 'AUTENTICADO'
      : ['INICIANDO', 'REINICIANDO'].includes(statusWhatsApp);
    if (!statusEsperado) return;

    geracaoReconexaoWhatsApp += 1;
    reinicializacaoEmAndamento = false;
    const fase = etapa === 'ready' ? 'a conexão ficar pronta' : 'a geração do QR Code';
    log(`tempo limite aguardando ${fase}; preparando nova tentativa`);
    agendarReconexaoWhatsApp(`tempo limite aguardando ${fase}`);
  }, limiteMs);
}

function registrarListenersNoNovoCliente(novoCliente) {
  for (const [evento, listeners] of listenersWhatsApp) {
    for (const listener of listeners) {
      novoCliente.on(evento, (...argumentos) => {
        if (client !== novoCliente) return;
        return listener(...argumentos);
      });
    }
  }
}

function agendarReconexaoWhatsApp(motivo, opcoes = {}) {
  if (opcoes.limparSessao) limparSessaoAoReconectar = true;
  if (encerrando || timerReconexaoWhatsApp || reinicializacaoEmAndamento) return;

  tentativaReconexaoWhatsApp += 1;
  const atrasoMs = Math.min(3000 * (2 ** (tentativaReconexaoWhatsApp - 1)), 30_000);
  atualizarStatusWhatsApp('REINICIANDO');
  log(`nova tentativa de conexão em ${Math.ceil(atrasoMs / 1000)}s${motivo ? ` (motivo: ${motivo})` : ''}`);

  timerReconexaoWhatsApp = setTimeout(async () => {
    timerReconexaoWhatsApp = null;
    if (encerrando) return;

    reinicializacaoEmAndamento = true;
    const geracao = ++geracaoReconexaoWhatsApp;
    const clienteAnterior = client;
    try {
      await clienteAnterior.destroy().catch(() => {});
      if (encerrando || geracao !== geracaoReconexaoWhatsApp) return;

      if (limparSessaoAoReconectar) {
        await fs.rm(AUTH_SESSION_PATH, { recursive: true, force: true });
        limparSessaoAoReconectar = false;
        log('sessao local do WhatsApp removida; sera solicitado um novo QR Code');
      }

      const novoCliente = criarClienteWhatsApp();
      registrarListenersNoNovoCliente(novoCliente);
      client = novoCliente;
      reinicializacaoEmAndamento = false;
      inicializarClienteWhatsApp(novoCliente);
    } catch (erro) {
      if (geracao !== geracaoReconexaoWhatsApp) return;
      reinicializacaoEmAndamento = false;
      log('falha ao reiniciar a conexão do WhatsApp:', erro?.message || erro);
      agendarReconexaoWhatsApp(erro?.message || 'falha ao inicializar');
    }
  }, atrasoMs);
}

function inicializarClienteWhatsApp(cliente = client) {
  const geracao = ++geracaoReconexaoWhatsApp;
  reinicializacaoEmAndamento = true;
  armarWatchdogWhatsApp('qr');

  Promise.resolve()
    .then(() => cliente.initialize())
    .then(() => {
      if (geracao === geracaoReconexaoWhatsApp && cliente === client) {
        reinicializacaoEmAndamento = false;
      }
    })
    .catch((erro) => {
      if (geracao !== geracaoReconexaoWhatsApp || cliente !== client || encerrando) return;
      clearTimeout(timerProgressoWhatsApp);
      timerProgressoWhatsApp = null;
      reinicializacaoEmAndamento = false;
      log('falha ao inicializar o WhatsApp:', erro?.message || erro);
      agendarReconexaoWhatsApp(erro?.message || 'falha ao inicializar');
    });
}

function publicarHeartbeatBot() {
  publicarMonitoramento(
    TOPICO_HEARTBEAT_BOT,
    new Date().toISOString(),
  );
}

process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);

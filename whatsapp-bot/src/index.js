/**
 * Bot WhatsApp — APENAS PONTE entre WhatsApp e MQTT.
 *
 * WhatsApp -> publica em bot/entrada -> agente decide
 * bot/saida -> envia no WhatsApp
 *
 * Sessão salva em .wwebjs_auth/ (nunca versione esse diretório).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mqtt from 'mqtt';
import qrcode from 'qrcode-terminal';
import wweb from 'whatsapp-web.js';

const { Client, LocalAuth } = wweb;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(RAIZ, '.env'), quiet: true });

const log = (...args) =>
  console.log(`[bot ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const TOPICO_ENTRADA = 'bot/entrada';
const TOPICO_SAIDA = 'bot/saida';
const TOPICO_STATUS_BOT = 'fazenda/sistema/bot_status';
const TOPICO_STATUS_DETALHE = 'fazenda/sistema/bot_status_detalhe';
const TOPICO_HEARTBEAT_BOT = 'fazenda/sistema/bot_heartbeat';

let whatsappPronto = false;
let statusWhatsApp = 'INICIANDO';
let heartbeatTimer;

/** Converte um número ou ID @c.us para o formato esperado pelo WhatsApp. */
function normalizarNumero(valor) {
  const soDigitos = String(valor || '').replace(/\D/g, '');
  return soDigitos ? `${soDigitos}@c.us` : null;
}

const permitidos = (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
  .split(',')
  .map((numero) => normalizarNumero(numero))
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
  process.env.MQTT_URL || 'mqtt://localhost:1883',
  {
    username: process.env.MQTT_USER || 'fazenda',
    password: process.env.MQTT_PASS || '',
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
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(RAIZ, '.wwebjs_auth') }),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  },
});

client.on('qr', (qr) => {
  atualizarStatusWhatsApp('AGUARDANDO_QR');
  log('escaneie o QR Code abaixo com o WhatsApp (Aparelhos conectados):');
  qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => {
  atualizarStatusWhatsApp('AUTENTICADO');
  log('sessao autenticada');
});

client.on('auth_failure', (msg) => {
  atualizarStatusWhatsApp('FALHA_AUTENTICACAO');
  log('FALHA DE AUTENTICACAO:', msg);
});

client.on('ready', () => {
  atualizarStatusWhatsApp('PRONTO');
  log('pronto para enviar e receber mensagens');
});

client.on('disconnected', (motivo) => {
  atualizarStatusWhatsApp('DESCONECTADO');
  log('desconectado do WhatsApp:', motivo);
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
    if (!permitidos.includes(remetente)) {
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

client.initialize();

const encerrar = async () => {
  log('encerrando...');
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

  publicarMonitoramento(
    TOPICO_STATUS_BOT,
    whatsappPronto ? 'ONLINE' : 'OFFLINE',
    true,
  );

  publicarMonitoramento(TOPICO_STATUS_DETALHE, status, true);
}

function publicarHeartbeatBot() {
  publicarMonitoramento(
    TOPICO_HEARTBEAT_BOT,
    new Date().toISOString(),
  );
}

process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);

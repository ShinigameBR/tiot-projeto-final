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

/** Converte um número ou ID @c.us para o formato esperado pelo WhatsApp. */
function normalizarNumero(valor) {
  const soDigitos = String(valor || '').replace(/\D/g, '');
  return soDigitos ? `${soDigitos}@c.us` : null;
}

const permitidos = (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
  .split(',')
  .map((numero) => normalizarNumero(numero))
  .filter(Boolean);

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
const mqttClient = mqtt.connect(
  process.env.MQTT_URL || 'mqtt://localhost:1883',
  {
    username: process.env.MQTT_USER || 'fazenda',
    password: process.env.MQTT_PASS || '',
    clientId: `fazenda-bot-${process.pid}`,
  },
);

mqttClient.on('connect', () => {
  log('conectado ao broker');
  mqttClient.subscribe(TOPICO_SAIDA, { qos: 1 });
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
  log('escaneie o QR Code abaixo com o WhatsApp (Aparelhos conectados):');
  qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => log('sessao autenticada'));
client.on('auth_failure', (msg) => log('FALHA DE AUTENTICACAO:', msg));

client.on('ready', () => {
  log('pronto para enviar e receber mensagens');
  mqttClient.publish('fazenda/sistema/bot_status', 'ONLINE', { retain: true });
});

client.on('disconnected', (motivo) => {
  log('desconectado do WhatsApp:', motivo);
  mqttClient.publish('fazenda/sistema/bot_status', 'OFFLINE', { retain: true });
});

// WhatsApp -> MQTT
client.on('message', async (mensagem) => {
  try {
    if (mensagem.fromMe) return;
    if (!mensagem.from || mensagem.from === 'status@broadcast') return;

    // Este bot atende conversas individuais, não grupos.
    if (mensagem.from.endsWith('@g.us')) return;

    const texto = String(mensagem.body || '').trim();
    if (!texto) return;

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

    const contato = await mensagem.getContact().catch(() => null);

    const evento = {
      from: remetente,
      number: remetente.replace('@c.us', ''),
      body: texto,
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

        log(`entrada de ${evento.number}: ${texto.slice(0, 80)}`);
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
  mqttClient.publish('fazenda/sistema/bot_status', 'OFFLINE', { retain: true });
  await client.destroy().catch(() => {});
  mqttClient.end(true, () => process.exit(0));
};

process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
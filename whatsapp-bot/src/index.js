/**
 * Bot WhatsApp — APENAS PONTE entre WhatsApp e MQTT.
 *
 * Requisito do projeto: este processo nao decide nada.
 *   WhatsApp -> publica em  bot/entrada  -> (agente LLM decide)
 *   bot/saida -> envia no WhatsApp
 *
 * Sessao salva em .wwebjs_auth/ (nunca versione esse diretorio).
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

const log = (...args) => console.log(`[bot ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const TOPICO_ENTRADA = 'bot/entrada';
const TOPICO_SAIDA = 'bot/saida';

/** Aceita "5511999999999", "5511999999999@c.us" e "+55 11 99999-9999". */
function normalizarNumero(valor) {
  const soDigitos = String(valor || '').replace(/\D/g, '');
  return soDigitos ? `${soDigitos}@c.us` : null;
}

const permitidos = (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
  .split(',')
  .map((n) => normalizarNumero(n))
  .filter(Boolean);

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
const mqttClient = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USER || 'fazenda',
  password: process.env.MQTT_PASS || '',
  clientId: `fazenda-bot-${process.pid}`,
});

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
  if (mensagem.fromMe) return;
  if (mensagem.from === 'status@broadcast') return;

  const texto = (mensagem.body || '').trim();
  if (!texto) return;

  // Camada 1 de seguranca (a camada 2 esta no agente): nem publica numero desconhecido.
  if (permitidos.length > 0 && !permitidos.includes(mensagem.from)) {
    log(`mensagem IGNORADA de numero nao autorizado: ${mensagem.from}`);
    return;
  }

  const contato = await mensagem.getContact().catch(() => null);

  const evento = {
    from: mensagem.from,
    number: mensagem.from.replace('@c.us', ''),
    body: texto,
    name: contato?.pushname || contato?.name || null,
    timestamp: mensagem.timestamp,
  };

  mqttClient.publish(TOPICO_ENTRADA, JSON.stringify(evento), { qos: 1 });
  log(`entrada de ${evento.number}: ${texto.slice(0, 80)}`);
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

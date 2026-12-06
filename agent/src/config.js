import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIR_DADOS = path.join(RAIZ, 'agent', 'data');

dotenv.config({ path: path.join(RAIZ, '.env'), quiet: true });

function numeroInteiroLimitado(valor, padrao, minimo, maximo) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return padrao;
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return padrao;
  return Math.min(maximo, Math.max(minimo, Math.round(numero)));
}

export const config = {
  mqtt: {
    url: process.env.MQTT_URL || 'mqtt://localhost:1883',
    username: process.env.MQTT_USER || 'fazenda',
    password: process.env.MQTT_PASS || '',
  },
  llm: {
    baseUrl: process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1',
    apiKey: process.env.LLM_API_KEY || '',
    modelo: process.env.LLM_MODEL || 'openai/gpt-oss-20b',
    maxRodadas: 5,
  },
  ha: {
    url: (process.env.HA_URL || 'http://localhost:8123').replace(/\/$/, ''),
    token: process.env.HA_TOKEN || '',
  },
  seguranca: {
    numerosPermitidos: (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
      .split(',')
      .map((n) => n.replace(/\D/g, ''))
      .filter(Boolean),
    rateLimitPorMinuto: numeroInteiroLimitado(process.env.BOT_RATE_LIMIT_PER_MIN, 10, 1, 100),
    irrigacaoMaxMin: numeroInteiroLimitado(process.env.IRRIGACAO_MAX_MIN, 15, 1, 60),
    ttlConfirmacaoMs: 5 * 60 * 1000,
  },
  topicoEntrada: 'bot/entrada',
  topicoSaida: 'bot/saida',
  arquivoAuditoria: path.join(DIR_DADOS, 'auditoria.jsonl'),
  arquivoAlertas: path.join(DIR_DADOS, 'alertas.json'),
  arquivoAgendamentos: path.join(DIR_DADOS, 'agendamentos.json'),
};

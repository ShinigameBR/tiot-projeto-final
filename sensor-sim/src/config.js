import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/** Raiz do repositorio (sensor-sim/src/config.js -> ../..) */
export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

dotenv.config({ path: path.join(RAIZ, '.env'), quiet: true });

const duracaoIrrigacaoConfigurada = process.env.IRRIGACAO_MAX_MIN?.trim()
  ? Number(process.env.IRRIGACAO_MAX_MIN)
  : Number.NaN;
const irrigacaoMaxMin = Number.isFinite(duracaoIrrigacaoConfigurada)
  ? Math.min(60, Math.max(1, Math.round(duracaoIrrigacaoConfigurada)))
  : 15;

export const config = {
  mqtt: {
    url: process.env.MQTT_URL || 'mqtt://localhost:1883',
    username: process.env.MQTT_USER || 'fazenda',
    password: process.env.MQTT_PASS || '',
  },
  irrigacaoMaxMin,
  /** Intervalo entre publicacoes de telemetria (segundos). */
  intervaloPublicacao: 3,
  /** Passo interno da simulacao (segundos). */
  passoSegundos: 1,
};

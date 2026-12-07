import mqtt from 'mqtt';
import {
  ATUADORES,
  CAMPOS_AJUSTE,
  COMANDOS,
  TOPICOS_SISTEMA,
  criarMapaTopicosTelemetria,
  interpretarPayload,
} from './domain/farm-model.js';

// Compatibilidade para consumidores existentes; as definições vêm do domínio.
export { COMANDOS };

export const TOPICOS = Object.freeze({
  ...Object.fromEntries(CAMPOS_AJUSTE.map((campo) => [campo.stateKey, campo.topic])),
  ...TOPICOS_SISTEMA,
  ...Object.fromEntries(ATUADORES.map((atuador) => [atuador.key, atuador.stateTopic])),
});

const MAPA_TOPICOS = criarMapaTopicosTelemetria();
const TOPICO_STATUS_WHATSAPP = 'fazenda/sistema/whatsapp_status';

function decodificarTexto(payload) {
  if (typeof payload === 'string') return payload;
  if (payload instanceof Uint8Array) return new TextDecoder().decode(payload);
  return String(payload ?? '');
}

/**
 * Adaptador MQTT de infraestrutura. Traduz tópicos e payloads externos para
 * eventos do domínio e mantém o contrato atual do simulador/Home Assistant.
 */
export function conectarMQTT({ onEstado, onConexao, onWhatsAppStatus } = {}) {
  const url = import.meta.env.VITE_MQTT_WS_URL || 'ws://localhost:9001';
  const cliente = mqtt.connect(url, {
    username: import.meta.env.VITE_MQTT_USER || 'fazenda',
    password: import.meta.env.VITE_MQTT_PASS || '',
    clientId: `fazenda-3d-${globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 2500,
    connectTimeout: 8000,
  });

  cliente.on('connect', () => {
    cliente.subscribe([...MAPA_TOPICOS.keys(), TOPICO_STATUS_WHATSAPP], { qos: 1 }, (erro) => {
      if (erro) {
        console.error('[mqtt] falha ao assinar tópicos:', erro.message);
        onConexao?.('offline', { mensagem: `Falha ao assinar os tópicos MQTT: ${erro.message}` });
        return;
      }
      onConexao?.('online');
    });
  });
  cliente.on('reconnect', () => onConexao?.('reconectando'));
  cliente.on('close', () => onConexao?.('offline', { mensagem: 'Conexão WebSocket com o broker encerrada.' }));
  cliente.on('error', (erro) => {
    console.error('[mqtt]', erro.message);
    onConexao?.('offline', { mensagem: erro.message });
  });
  cliente.on('message', (topico, payload) => {
    if (topico === TOPICO_STATUS_WHATSAPP) {
      try {
        onWhatsAppStatus?.(JSON.parse(decodificarTexto(payload)));
      } catch {
        onWhatsAppStatus?.({ status: 'desconhecido', mensagem: 'Status do WhatsApp inválido.' });
      }
      return;
    }
    const stateKey = MAPA_TOPICOS.get(topico);
    if (!stateKey) return;
    const valor = interpretarPayload(stateKey, decodificarTexto(payload));
    if (valor === undefined) {
      console.warn(`[mqtt] payload inválido ignorado em ${topico}`);
      return;
    }
    onEstado?.({ [stateKey]: valor });
  });

  const publicar = (topico, valor) => {
    if (!cliente.connected) return false;
    cliente.publish(topico, String(valor), { qos: 1, retain: false }, (erro) => {
      if (erro) console.error(`[mqtt] falha ao publicar em ${topico}:`, erro.message);
    });
    return true;
  };

  return {
    cliente,
    publicar,
    fechar: () => cliente.end(true),
  };
}

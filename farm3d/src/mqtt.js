import mqtt from 'mqtt';

export const TOPICOS = {
  temperatura: 'fazenda/estufa/temperatura',
  umidade: 'fazenda/estufa/umidade',
  umidadeSolo: 'fazenda/canteiro1/umidade_solo',
  luminosidade: 'fazenda/estufa/luminosidade',
  cenario: 'fazenda/sistema/cenario',
  online: 'fazenda/sistema/estacao_online',
  exaustor: 'fazenda/exaustor/state',
  irrigacao: 'fazenda/irrigacao/state',
  iluminacao: 'fazenda/iluminacao/state',
};

export const COMANDOS = {
  exaustor: 'fazenda/exaustor/set',
  irrigacao: 'fazenda/irrigacao/set',
  iluminacao: 'fazenda/iluminacao/set',
  cenario: 'fazenda/sistema/cenario/set',
};

/** topico -> chave do estado local */
const MAPA = {
  [TOPICOS.temperatura]: 'temperatura',
  [TOPICOS.umidade]: 'umidade',
  [TOPICOS.umidadeSolo]: 'umidadeSolo',
  [TOPICOS.luminosidade]: 'luminosidade',
  [TOPICOS.cenario]: 'cenario',
  [TOPICOS.online]: 'online',
  [TOPICOS.exaustor]: 'exaustor',
  [TOPICOS.irrigacao]: 'irrigacao',
  [TOPICOS.iluminacao]: 'iluminacao',
};

const NUMERICOS = new Set(['temperatura', 'umidade', 'umidadeSolo', 'luminosidade']);
const BOOLEANOS = new Set(['exaustor', 'irrigacao', 'iluminacao']);

function interpretar(chave, payload) {
  const texto = payload.toString();
  if (NUMERICOS.has(chave)) {
    const numero = Number(texto);
    return Number.isFinite(numero) ? numero : null;
  }
  if (BOOLEANOS.has(chave)) return texto === 'ON';
  if (chave === 'online') return texto === 'ON';
  return texto;
}

export function conectarMQTT({ onEstado, onConexao }) {
  const url = import.meta.env.VITE_MQTT_WS_URL || 'ws://localhost:9001';

  const cliente = mqtt.connect(url, {
    username: import.meta.env.VITE_MQTT_USER || 'fazenda',
    password: import.meta.env.VITE_MQTT_PASS || '',
    clientId: `fazenda-3d-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 2500,
    connectTimeout: 8000,
  });

  cliente.on('connect', () => {
    onConexao?.('online');
    cliente.subscribe(Object.keys(MAPA), { qos: 1 });
  });
  cliente.on('reconnect', () => onConexao?.('reconectando'));
  cliente.on('close', () => onConexao?.('offline'));
  cliente.on('error', (erro) => {
    console.error('[mqtt]', erro.message);
    onConexao?.('offline');
  });

  cliente.on('message', (topico, payload) => {
    const chave = MAPA[topico];
    if (!chave) return;
    const valor = interpretar(chave, payload);
    if (valor === null) return;
    onEstado?.({ [chave]: valor });
  });

  const publicar = (topico, valor) => {
    if (!cliente.connected) return false;
    cliente.publish(topico, String(valor), { qos: 1 });
    return true;
  };

  return { cliente, publicar };
}

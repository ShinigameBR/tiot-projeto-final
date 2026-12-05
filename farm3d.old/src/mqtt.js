import mqtt from 'mqtt';

export const TOPICOS = {
  temperatura: 'fazenda/estufa/temperatura',
  umidade: 'fazenda/estufa/umidade',
  umidadeSolo: 'fazenda/canteiro1/umidade_solo',
  luminosidade: 'fazenda/estufa/luminosidade',
  cenario: 'fazenda/sistema/cenario',
  online: 'fazenda/sistema/estacao_online',
  bovinos_total: 'fazenda/rebanho/bovinos_total',
  bezerros: 'fazenda/rebanho/bezerros',
  nascimentos_ano: 'fazenda/rebanho/nascimentos_ano',
  vacinas_pendentes: 'fazenda/rebanho/vacinas_pendentes',
  vida_util_media_anos: 'fazenda/rebanho/vida_util_media_anos',
  peixes_estimados: 'fazenda/lago/peixes_estimados',
  oxigenioDissolvido: 'fazenda/lago/oxigenio_dissolvido',
  temperaturaAgua: 'fazenda/lago/temperatura_agua',
  ph_agua: 'fazenda/lago/ph',
  amonia: 'fazenda/lago/amonia',
  turbidez: 'fazenda/lago/turbidez',
  algas: 'fazenda/lago/algas',
  nivelAgua: 'fazenda/lago/nivel_agua',
  racao_disponivel: 'fazenda/lago/racao_disponivel',
  consumo_potencia: 'fazenda/energia/consumo_potencia',
  consumo_diario: 'fazenda/energia/consumo_diario',
  geracaoSolar: 'fazenda/energia/geracao_solar',
  geracao_solar_diaria: 'fazenda/energia/geracao_solar_diaria',
  bateria_percentual: 'fazenda/energia/bateria_percentual',
  ajustesAtivos: 'fazenda/simulador/ajustes/state',
  exaustor: 'fazenda/exaustor/state',
  irrigacao: 'fazenda/irrigacao/state',
  iluminacao: 'fazenda/iluminacao/state',
  aerador_lago: 'fazenda/lago/aerador/state',
  alimentador_peixes: 'fazenda/lago/alimentador/state',
  bomba_lago: 'fazenda/lago/bomba/state',
  inversor_solar: 'fazenda/energia/inversor/state',
};

export const COMANDOS = {
  exaustor: 'fazenda/exaustor/set',
  irrigacao: 'fazenda/irrigacao/set',
  iluminacao: 'fazenda/iluminacao/set',
  aerador_lago: 'fazenda/lago/aerador/set',
  alimentador_peixes: 'fazenda/lago/alimentador/set',
  bomba_lago: 'fazenda/lago/bomba/set',
  inversor_solar: 'fazenda/energia/inversor/set',
  cenario: 'fazenda/sistema/cenario/set',
  ajustes: 'fazenda/simulador/ajustes/set',
  voz: 'fazenda/sistema/voz',
};

const MAPA = {
  [TOPICOS.temperatura]: 'temperatura',
  [TOPICOS.umidade]: 'umidade',
  [TOPICOS.umidadeSolo]: 'umidadeSolo',
  [TOPICOS.luminosidade]: 'luminosidade',
  [TOPICOS.cenario]: 'cenario',
  [TOPICOS.online]: 'online',
  [TOPICOS.bovinos_total]: 'bovinos_total',
  [TOPICOS.bezerros]: 'bezerros',
  [TOPICOS.nascimentos_ano]: 'nascimentos_ano',
  [TOPICOS.vacinas_pendentes]: 'vacinas_pendentes',
  [TOPICOS.vida_util_media_anos]: 'vida_util_media_anos',
  [TOPICOS.peixes_estimados]: 'peixes_estimados',
  [TOPICOS.oxigenioDissolvido]: 'oxigenioDissolvido',
  [TOPICOS.temperaturaAgua]: 'temperaturaAgua',
  [TOPICOS.ph_agua]: 'ph_agua',
  [TOPICOS.amonia]: 'amonia',
  [TOPICOS.turbidez]: 'turbidez',
  [TOPICOS.algas]: 'algas',
  [TOPICOS.nivelAgua]: 'nivelAgua',
  [TOPICOS.racao_disponivel]: 'racao_disponivel',
  [TOPICOS.consumo_potencia]: 'consumo_potencia',
  [TOPICOS.consumo_diario]: 'consumo_diario',
  [TOPICOS.geracaoSolar]: 'geracaoSolar',
  [TOPICOS.geracao_solar_diaria]: 'geracao_solar_diaria',
  [TOPICOS.bateria_percentual]: 'bateria_percentual',
  [TOPICOS.ajustesAtivos]: 'ajustesAtivos',
  [TOPICOS.exaustor]: 'exaustor',
  [TOPICOS.irrigacao]: 'irrigacao',
  [TOPICOS.iluminacao]: 'iluminacao',
  [TOPICOS.aerador_lago]: 'aerador_lago',
  [TOPICOS.alimentador_peixes]: 'alimentador_peixes',
  [TOPICOS.bomba_lago]: 'bomba_lago',
  [TOPICOS.inversor_solar]: 'inversor_solar',
};

const NUMERICOS = new Set([
  'temperatura', 'umidade', 'umidadeSolo', 'luminosidade',
  'bovinos_total', 'bezerros', 'nascimentos_ano', 'vacinas_pendentes', 'vida_util_media_anos',
  'peixes_estimados', 'oxigenioDissolvido', 'temperaturaAgua', 'ph_agua', 'amonia', 'turbidez', 'algas', 'nivelAgua', 'racao_disponivel',
  'consumo_potencia', 'consumo_diario', 'geracaoSolar', 'geracao_solar_diaria', 'bateria_percentual',
]);
const BOOLEANOS = new Set(['exaustor', 'irrigacao', 'iluminacao', 'aerador_lago', 'alimentador_peixes', 'bomba_lago', 'inversor_solar', 'online']);

function interpretar(chave, payload) {
  const texto = payload.toString();
  if (chave === 'ajustesAtivos') {
    try { return JSON.parse(texto); } catch { return {}; }
  }
  if (NUMERICOS.has(chave)) {
    const numero = Number(texto);
    return Number.isFinite(numero) ? numero : null;
  }
  if (BOOLEANOS.has(chave)) return texto === 'ON';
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

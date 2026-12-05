/**
 * Catálogo do domínio da fazenda. Esta é a fonte única dos metadados usados
 * pela interface, pelo simulador e pelo adaptador MQTT.
 *
 * As chaves stateKey representam o estado interno; as chaves key representam
 * o contrato de ajustes já utilizado pelo simulador MQTT.
 */

const congelarCampos = (campos, zoneId) => Object.freeze(campos.map((campo) => Object.freeze({
  ...campo,
  zoneId: campo.zoneId || zoneId,
  assetId: campo.assetId || `sensor-${campo.key.replaceAll('_', '-')}`,
  ...(campo.alertas ? { alertas: Object.freeze({ ...campo.alertas }) } : {}),
})));

export const FAZENDA = Object.freeze({
  id: 'fazenda-demo-01',
  nome: 'Fazenda Inteligente',
  fusoHorario: 'America/Sao_Paulo',
  unidadeEspacial: 'm',
});

export const ESTUFA_FIELDS = congelarCampos([
  { key: 'temperatura', stateKey: 'temperatura', label: 'Temperatura', unit: '°C', min: -5, max: 60, step: 0.1, decimais: 1, topic: 'fazenda/estufa/temperatura', valorInicial: 24.5, alertas: { alertaAcima: 28, criticoAcima: 32 } },
  { key: 'umidade', stateKey: 'umidade', label: 'Umidade do ar', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1, topic: 'fazenda/estufa/umidade', valorInicial: 66 },
  { key: 'umidade_solo', stateKey: 'umidadeSolo', label: 'Umidade do solo', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1, topic: 'fazenda/canteiro1/umidade_solo', valorInicial: 58, zoneId: 'canteiro-1', alertas: { alertaAbaixo: 40, criticoAbaixo: 30 } },
  { key: 'luminosidade', stateKey: 'luminosidade', label: 'Luminosidade', unit: 'lx', min: 0, max: 120000, step: 1000, decimais: 0, topic: 'fazenda/estufa/luminosidade', valorInicial: 14000 },
], 'estufa-01');

export const DOMINIOS = Object.freeze([
  Object.freeze({ id: 'piquete-01', zoneId: 'piquete-01', nome: 'Rebanho', itens: congelarCampos([
    { key: 'bovinos_total', stateKey: 'bovinos_total', label: 'Bovinos', unit: 'animais', min: 0, max: 2000, step: 1, decimais: 0, topic: 'fazenda/rebanho/bovinos_total', valorInicial: 24 },
    { key: 'bezerros', stateKey: 'bezerros', label: 'Bezerros', unit: 'animais', min: 0, max: 500, step: 1, decimais: 0, topic: 'fazenda/rebanho/bezerros', valorInicial: 4 },
    { key: 'nascimentos_ano', stateKey: 'nascimentos_ano', label: 'Nascimentos no ano', unit: 'animais', min: 0, max: 1000, step: 1, decimais: 0, topic: 'fazenda/rebanho/nascimentos_ano', valorInicial: 7 },
    { key: 'vacinas_pendentes', stateKey: 'vacinas_pendentes', label: 'Vacinas pendentes', unit: 'doses', min: 0, max: 5000, step: 1, decimais: 0, topic: 'fazenda/rebanho/vacinas_pendentes', valorInicial: 2 },
    { key: 'vida_util_media_anos', stateKey: 'vida_util_media_anos', label: 'Vida útil média estimada', unit: 'anos', min: 0, max: 30, step: 0.1, decimais: 1, topic: 'fazenda/rebanho/vida_util_media_anos', valorInicial: 8.4 },
  ], 'piquete-01') }),
  Object.freeze({ id: 'lago-01', zoneId: 'lago-01', nome: 'Lago e peixes', itens: congelarCampos([
    { key: 'peixes_estimados', stateKey: 'peixes_estimados', label: 'Peixes estimados', unit: 'peixes', min: 0, max: 50000, step: 10, decimais: 0, topic: 'fazenda/lago/peixes_estimados', valorInicial: 180 },
    { key: 'oxigenio_dissolvido', stateKey: 'oxigenioDissolvido', label: 'Oxigênio dissolvido', unit: 'mg/L', min: 0, max: 20, step: 0.1, decimais: 2, topic: 'fazenda/lago/oxigenio_dissolvido', valorInicial: 7.4 },
    { key: 'temperatura_agua', stateKey: 'temperaturaAgua', label: 'Temperatura da água', unit: '°C', min: 0, max: 45, step: 0.1, decimais: 1, topic: 'fazenda/lago/temperatura_agua', valorInicial: 23.5 },
    { key: 'ph_agua', stateKey: 'ph_agua', label: 'pH', unit: 'pH', min: 0, max: 14, step: 0.1, decimais: 2, topic: 'fazenda/lago/ph', valorInicial: 7.2 },
    { key: 'amonia', stateKey: 'amonia', label: 'Amônia', unit: 'mg/L', min: 0, max: 20, step: 0.01, decimais: 2, topic: 'fazenda/lago/amonia', valorInicial: 0.12 },
    { key: 'turbidez', stateKey: 'turbidez', label: 'Turbidez', unit: 'NTU', min: 0, max: 1000, step: 1, decimais: 0, topic: 'fazenda/lago/turbidez', valorInicial: 18 },
    { key: 'algas', stateKey: 'algas', label: 'Índice de algas', unit: '%', min: 0, max: 100, step: 1, decimais: 0, topic: 'fazenda/lago/algas', valorInicial: 16 },
    { key: 'nivel_agua', stateKey: 'nivelAgua', label: 'Nível da água', unit: 'cm', min: 0, max: 500, step: 1, decimais: 0, topic: 'fazenda/lago/nivel_agua', valorInicial: 142 },
    { key: 'racao_disponivel', stateKey: 'racao_disponivel', label: 'Ração disponível', unit: 'kg', min: 0, max: 1000, step: 0.5, decimais: 1, topic: 'fazenda/lago/racao_disponivel', valorInicial: 24 },
  ], 'lago-01') }),
  Object.freeze({ id: 'sistema-solar-01', zoneId: 'sistema-solar-01', nome: 'Energia', itens: congelarCampos([
    { key: 'consumo_potencia', stateKey: 'consumo_potencia', label: 'Consumo instantâneo', unit: 'W', min: 0, max: 100000, step: 100, decimais: 0, topic: 'fazenda/energia/consumo_potencia', valorInicial: 1650 },
    { key: 'consumo_diario', stateKey: 'consumo_diario', label: 'Consumo diário', unit: 'kWh', min: 0, max: 10000, step: 0.1, decimais: 1, topic: 'fazenda/energia/consumo_diario', valorInicial: 18.4 },
    { key: 'geracao_solar', stateKey: 'geracaoSolar', label: 'Geração solar', unit: 'W', min: 0, max: 100000, step: 100, decimais: 0, topic: 'fazenda/energia/geracao_solar', valorInicial: 0 },
    { key: 'geracao_solar_diaria', stateKey: 'geracao_solar_diaria', label: 'Geração solar diária', unit: 'kWh', min: 0, max: 10000, step: 0.1, decimais: 1, topic: 'fazenda/energia/geracao_solar_diaria', valorInicial: 8.1 },
    { key: 'bateria_percentual', stateKey: 'bateria_percentual', label: 'Carga da bateria', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1, topic: 'fazenda/energia/bateria_percentual', valorInicial: 74 },
  ], 'sistema-solar-01') }),
]);

export const SENSOR_GROUPS = Object.freeze([
  Object.freeze({ id: 'estufa-01', zoneId: 'estufa-01', nome: 'Estufa', itens: ESTUFA_FIELDS }),
  ...DOMINIOS,
]);

export const CAMPOS_AJUSTE = Object.freeze(SENSOR_GROUPS.flatMap((grupo) => grupo.itens));
export const AJUSTES_INICIAIS = Object.freeze(Object.fromEntries(CAMPOS_AJUSTE.map((campo) => [campo.key, campo.valorInicial])));

export const ATUADORES = Object.freeze([
  { key: 'exaustor', assetId: 'exaustor-principal', zoneId: 'estufa-01', nome: 'Exaustor', grupo: 'estufa', alias: ['exaustor', 'ventilador', 'ventilacao'], sensivel: false, stateTopic: 'fazenda/exaustor/state', commandTopic: 'fazenda/exaustor/set' },
  { key: 'irrigacao', assetId: 'sistema-irrigacao-01', zoneId: 'estufa-01', nome: 'Irrigação', grupo: 'estufa', alias: ['irrigacao', 'bomba de irrigacao', 'regar'], sensivel: true, stateTopic: 'fazenda/irrigacao/state', commandTopic: 'fazenda/irrigacao/set' },
  { key: 'iluminacao', assetId: 'sistema-iluminacao-01', zoneId: 'estufa-01', nome: 'Luz de cultivo', grupo: 'estufa', alias: ['iluminacao', 'luz de cultivo', 'lampada'], sensivel: false, stateTopic: 'fazenda/iluminacao/state', commandTopic: 'fazenda/iluminacao/set' },
  { key: 'aerador_lago', assetId: 'aerador-lago-01', zoneId: 'lago-01', nome: 'Aerador', grupo: 'lago', alias: ['aerador', 'aerador do lago', 'oxigenador'], sensivel: true, stateTopic: 'fazenda/lago/aerador/state', commandTopic: 'fazenda/lago/aerador/set' },
  { key: 'alimentador_peixes', assetId: 'alimentador-lago-01', zoneId: 'lago-01', nome: 'Alimentador de peixes', grupo: 'lago', alias: ['alimentador', 'alimentador de peixes', 'comida dos peixes'], sensivel: true, stateTopic: 'fazenda/lago/alimentador/state', commandTopic: 'fazenda/lago/alimentador/set' },
  { key: 'bomba_lago', assetId: 'bomba-lago-01', zoneId: 'lago-01', nome: 'Bomba de recirculação', grupo: 'lago', alias: ['bomba do lago', 'bomba de recirculacao', 'recircular agua'], sensivel: true, stateTopic: 'fazenda/lago/bomba/state', commandTopic: 'fazenda/lago/bomba/set' },
  { key: 'inversor_solar', assetId: 'inversor-solar-01', zoneId: 'sistema-solar-01', nome: 'Inversor solar', grupo: 'energia', alias: ['inversor solar', 'inversor'], sensivel: false, stateTopic: 'fazenda/energia/inversor/state', commandTopic: 'fazenda/energia/inversor/set' },
].map((atuador) => Object.freeze({ ...atuador, alias: Object.freeze(atuador.alias) })));

export const CENARIOS = Object.freeze([
  { key: 'normal', label: 'Normal', aliases: ['normal', 'cenario normal'] },
  { key: 'onda_calor', label: 'Onda de calor', aliases: ['onda de calor', 'calor extremo'] },
  { key: 'seca', label: 'Seca', aliases: ['seca', 'falta de chuva'] },
  { key: 'falha_sensor', label: 'Falha', aliases: ['falha de sensor', 'sensor offline'] },
].map((cenario) => Object.freeze({ ...cenario, aliases: Object.freeze(cenario.aliases) })));

export const TOPICOS_SISTEMA = Object.freeze({
  cenario: 'fazenda/sistema/cenario',
  online: 'fazenda/sistema/estacao_online',
  ajustesAtivos: 'fazenda/simulador/ajustes/state',
});

export const COMANDOS_SISTEMA = Object.freeze({
  cenario: 'fazenda/sistema/cenario/set',
  ajustes: 'fazenda/simulador/ajustes/set',
  voz: 'fazenda/sistema/voz',
});

const CAMPOS_POR_STATE_KEY = new Map(CAMPOS_AJUSTE.map((campo) => [campo.stateKey, campo]));
const CAMPOS_POR_KEY = new Map(CAMPOS_AJUSTE.map((campo) => [campo.key, campo]));
const CHAVES_BOOLEANAS = new Set(['online', ...ATUADORES.map((atuador) => atuador.key)]);
const CHAVES_VALIDAS = new Set([
  ...CAMPOS_AJUSTE.map((campo) => campo.stateKey),
  ...CHAVES_BOOLEANAS,
  'cenario',
  'ajustesAtivos',
]);

export function criarEstadoInicial() {
  return {
    ...Object.fromEntries(CAMPOS_AJUSTE.map((campo) => [campo.stateKey, null])),
    ...Object.fromEntries(ATUADORES.map((atuador) => [atuador.key, null])),
    online: false,
    cenario: null,
    ajustesAtivos: {},
  };
}

export function valorAtualDoCampo(estado, campo) {
  if (Object.hasOwn(estado.ajustesAtivos || {}, campo.key)) return estado.ajustesAtivos[campo.key];
  return estado[campo.stateKey] ?? null;
}

function normalizarBooleano(valor) {
  if (typeof valor === 'boolean') return valor;
  const texto = typeof valor === 'string' ? valor.trim().toLowerCase() : valor;
  if (texto === 1 || texto === '1' || texto === 'on' || texto === 'online' || texto === 'true') return true;
  if (texto === 0 || texto === '0' || texto === 'off' || texto === 'offline' || texto === 'false') return false;
  return undefined;
}

function normalizarAjustes(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return undefined;
  if (valor.limpar === true) return {};
  const ajustes = {};
  for (const [key, rawValue] of Object.entries(valor)) {
    const campo = CAMPOS_POR_KEY.get(key);
    if (typeof rawValue !== 'number' && typeof rawValue !== 'string') continue;
    if (typeof rawValue === 'string' && rawValue.trim() === '') continue;
    const number = Number(rawValue);
    if (!campo || !Number.isFinite(number)) continue;
    if (number < campo.min || number > campo.max) continue;
    ajustes[key] = number;
  }
  return ajustes;
}

/**
 * Valida e normaliza um lote de telemetria para o vocabulário do domínio.
 * Chaves e valores desconhecidos ou inválidos são descartados.
 */
export function normalizarTelemetria(parcial) {
  if (!parcial || typeof parcial !== 'object' || Array.isArray(parcial)) return {};
  const resultado = {};
  for (const [key, rawValue] of Object.entries(parcial)) {
    if (!CHAVES_VALIDAS.has(key)) continue;
    if (key === 'ajustesAtivos') {
      const ajustes = normalizarAjustes(rawValue);
      if (ajustes !== undefined) resultado.ajustesAtivos = ajustes;
      continue;
    }
    if (CHAVES_BOOLEANAS.has(key)) {
      const booleano = normalizarBooleano(rawValue);
      if (booleano !== undefined) resultado[key] = booleano;
      continue;
    }
    if (key === 'cenario') {
      if (CENARIOS.some((cenario) => cenario.key === rawValue)) resultado.cenario = rawValue;
      continue;
    }
    const campo = CAMPOS_POR_STATE_KEY.get(key);
    if (typeof rawValue !== 'number' && typeof rawValue !== 'string') continue;
    if (typeof rawValue === 'string' && rawValue.trim() === '') continue;
    const number = Number(rawValue);
    if (campo && Number.isFinite(number)) resultado[key] = number;
  }
  return resultado;
}

/** Decodifica um payload MQTT textual usando o tipo definido pelo domínio. */
export function interpretarPayload(stateKey, texto) {
  if (!CHAVES_VALIDAS.has(stateKey)) return undefined;
  if (stateKey === 'ajustesAtivos') {
    try {
      return normalizarAjustes(JSON.parse(texto));
    } catch {
      return undefined;
    }
  }
  if (CHAVES_BOOLEANAS.has(stateKey)) return normalizarBooleano(texto);
  if (stateKey === 'cenario') return CENARIOS.some((cenario) => cenario.key === texto) ? texto : undefined;
  if (texto.trim() === '') return undefined;
  const number = Number(texto);
  return Number.isFinite(number) ? number : undefined;
}

export function criarMapaTopicosTelemetria() {
  const mapa = new Map(CAMPOS_AJUSTE.map((campo) => [campo.topic, campo.stateKey]));
  mapa.set(TOPICOS_SISTEMA.cenario, 'cenario');
  mapa.set(TOPICOS_SISTEMA.online, 'online');
  mapa.set(TOPICOS_SISTEMA.ajustesAtivos, 'ajustesAtivos');
  for (const atuador of ATUADORES) mapa.set(atuador.stateTopic, atuador.key);
  return mapa;
}

export const COMANDOS = Object.freeze({
  ...Object.fromEntries(ATUADORES.map((atuador) => [atuador.key, atuador.commandTopic])),
  ...COMANDOS_SISTEMA,
});

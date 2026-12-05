/**
 * Catalogo de telemetria e atuadores da fazenda.
 *
 * Os topicos existentes da estufa sao mantidos. Os novos dominios publicam
 * telemetria em `fazenda/<dominio>/<grandeza>` e sao descobertos pelo HA.
 * Os dados de rebanho sao indicadores sinteticos para simulacao; nao substituem
 * prontuario veterinario nem cadastro individual de animais.
 */
const base = (nome, objectId, extras = {}) => ({ name: nome, object_id: objectId, ...extras });

export const DISPOSITIVOS = {
  estufa: {
    identifiers: ['fazenda_estufa_01'],
    name: 'Estufa Inteligente',
    manufacturer: 'Projeto TIOT',
    model: 'Estacao simulada',
    sw_version: '2.0.0',
  },
  rebanho: {
    identifiers: ['fazenda_rebanho_01'],
    name: 'Rebanho',
    manufacturer: 'Projeto TIOT',
    model: 'Indicadores sinteticos',
    sw_version: '2.0.0',
  },
  lago: {
    identifiers: ['fazenda_lago_01'],
    name: 'Lago de Peixes',
    manufacturer: 'Projeto TIOT',
    model: 'Sondas multiparametros simuladas',
    sw_version: '2.0.0',
  },
  energia: {
    identifiers: ['fazenda_energia_01'],
    name: 'Energia da Fazenda',
    manufacturer: 'Projeto TIOT',
    model: 'Medidor e sistema solar simulados',
    sw_version: '2.0.0',
  },
};

function sensor(chave, nome, objectId, topico, unidade, icone, extras = {}, dominio = 'estufa') {
  return {
    chave,
    componente: 'sensor',
    topico,
    dispositivo: DISPOSITIVOS[dominio],
    config: base(nome, objectId, {
      ...(unidade ? { unit_of_measurement: unidade, state_class: 'measurement' } : {}),
      ...(unidade ? { suggested_display_precision: unidade === 'lx' || unidade === 'NTU' || unidade === 'animais' || unidade === 'doses' || unidade === 'peixes' ? 0 : 1 } : {}),
      icon: icone,
      ...extras,
    }),
  };
}

/** Entidades MQTT Discovery e canais usados tambem pelo simulador visual. */
export const SENSORES = [
  sensor('temperatura', 'Temperatura da Estufa', 'fazenda_temperatura', 'fazenda/estufa/temperatura', '°C', 'mdi:thermometer', { device_class: 'temperature' }),
  sensor('umidade', 'Umidade Relativa do Ar', 'fazenda_umidade', 'fazenda/estufa/umidade', '%', 'mdi:water-percent', { device_class: 'humidity' }),
  sensor('umidade_solo', 'Umidade do Solo', 'fazenda_umidade_solo', 'fazenda/canteiro1/umidade_solo', '%', 'mdi:water-opacity', { device_class: 'moisture' }),
  sensor('luminosidade', 'Luminosidade', 'fazenda_luminosidade', 'fazenda/estufa/luminosidade', 'lx', 'mdi:white-balance-sunny', { device_class: 'illuminance' }),
  sensor('cenario', 'Cenario de Simulacao', 'fazenda_cenario', 'fazenda/sistema/cenario', null, 'mdi:weather-partly-cloudy', {}, 'estufa'),

  sensor('bovinos_total', 'Bovinos no Rebanho', 'fazenda_bovinos_total', 'fazenda/rebanho/bovinos_total', 'animais', 'mdi:cow', { state_class: 'measurement' }, 'rebanho'),
  sensor('bezerros', 'Bezerros', 'fazenda_bezerros', 'fazenda/rebanho/bezerros', 'animais', 'mdi:baby-face-outline', { state_class: 'measurement' }, 'rebanho'),
  sensor('nascimentos_ano', 'Nascimentos no Ano', 'fazenda_nascimentos_ano', 'fazenda/rebanho/nascimentos_ano', 'animais', 'mdi:calendar-heart', { state_class: 'measurement' }, 'rebanho'),
  sensor('vacinas_pendentes', 'Vacinas Pendentes', 'fazenda_vacinas_pendentes', 'fazenda/rebanho/vacinas_pendentes', 'doses', 'mdi:needle', { state_class: 'measurement' }, 'rebanho'),
  sensor('vida_util_media_anos', 'Vida Util Media Estimada', 'fazenda_vida_util_media_anos', 'fazenda/rebanho/vida_util_media_anos', 'anos', 'mdi:timeline-clock-outline', { state_class: 'measurement', suggested_display_precision: 1 }, 'rebanho'),

  sensor('peixes_estimados', 'Peixes Estimados', 'fazenda_peixes_estimados', 'fazenda/lago/peixes_estimados', 'peixes', 'mdi:fish', { state_class: 'measurement' }, 'lago'),
  sensor('oxigenio_dissolvido', 'Oxigenio Dissolvido', 'fazenda_oxigenio_dissolvido', 'fazenda/lago/oxigenio_dissolvido', 'mg/L', 'mdi:air-filter', { state_class: 'measurement', suggested_display_precision: 2 }, 'lago'),
  sensor('temperatura_agua', 'Temperatura da Agua', 'fazenda_temperatura_agua', 'fazenda/lago/temperatura_agua', '°C', 'mdi:coolant-temperature', { device_class: 'temperature' }, 'lago'),
  sensor('ph_agua', 'pH da Agua', 'fazenda_ph_agua', 'fazenda/lago/ph', 'pH', 'mdi:ph', { state_class: 'measurement', suggested_display_precision: 2 }, 'lago'),
  sensor('amonia', 'Amonia', 'fazenda_amonia', 'fazenda/lago/amonia', 'mg/L', 'mdi:chemical-weapon', { state_class: 'measurement', suggested_display_precision: 2 }, 'lago'),
  sensor('turbidez', 'Turbidez', 'fazenda_turbidez', 'fazenda/lago/turbidez', 'NTU', 'mdi:blur', { state_class: 'measurement' }, 'lago'),
  sensor('algas', 'Indice de Algas', 'fazenda_algas', 'fazenda/lago/algas', '%', 'mdi:algae', { state_class: 'measurement' }, 'lago'),
  sensor('nivel_agua', 'Nivel do Lago', 'fazenda_nivel_agua', 'fazenda/lago/nivel_agua', 'cm', 'mdi:waves', { state_class: 'measurement' }, 'lago'),
  sensor('racao_disponivel', 'Racao Disponivel', 'fazenda_racao_disponivel', 'fazenda/lago/racao_disponivel', 'kg', 'mdi:food-drumstick', { state_class: 'measurement' }, 'lago'),

  sensor('consumo_potencia', 'Consumo Instantaneo', 'fazenda_consumo_potencia', 'fazenda/energia/consumo_potencia', 'W', 'mdi:flash', { device_class: 'power', state_class: 'measurement' }, 'energia'),
  sensor('consumo_diario', 'Consumo Diario', 'fazenda_consumo_diario', 'fazenda/energia/consumo_diario', 'kWh', 'mdi:counter', { device_class: 'energy', state_class: 'total_increasing' }, 'energia'),
  sensor('geracao_solar', 'Geracao Solar Instantanea', 'fazenda_geracao_solar', 'fazenda/energia/geracao_solar', 'W', 'mdi:solar-power', { device_class: 'power', state_class: 'measurement' }, 'energia'),
  sensor('geracao_solar_diaria', 'Geracao Solar Diaria', 'fazenda_geracao_solar_diaria', 'fazenda/energia/geracao_solar_diaria', 'kWh', 'mdi:solar-panel-large', { device_class: 'energy', state_class: 'total_increasing' }, 'energia'),
  sensor('bateria_percentual', 'Carga da Bateria', 'fazenda_bateria_percentual', 'fazenda/energia/bateria_percentual', '%', 'mdi:battery', { device_class: 'battery', state_class: 'measurement' }, 'energia'),
];

export const BINARIO = {
  chave: 'estacao_online',
  componente: 'binary_sensor',
  topico: 'fazenda/sistema/estacao_online',
  dispositivo: DISPOSITIVOS.estufa,
  config: base('Estacao Online', 'fazenda_estacao_online', {
    device_class: 'connectivity',
    payload_on: 'ON',
    payload_off: 'OFF',
    expire_after: 45,
    icon: 'mdi:access-point-network',
  }),
};

export const ATUADORES = [
  { chave: 'exaustor', componente: 'switch', nome: 'Exaustor da Estufa', object_id: 'fazenda_exaustor', base: 'fazenda/exaustor', icone: 'mdi:fan', dispositivo: DISPOSITIVOS.estufa, sensivel: false },
  { chave: 'irrigacao', componente: 'switch', nome: 'Bomba de Irrigacao', object_id: 'fazenda_irrigacao', base: 'fazenda/irrigacao', icone: 'mdi:water-pump', dispositivo: DISPOSITIVOS.estufa, sensivel: true },
  { chave: 'iluminacao', componente: 'switch', nome: 'Iluminacao de Cultivo', object_id: 'fazenda_iluminacao', base: 'fazenda/iluminacao', icone: 'mdi:ceiling-light', dispositivo: DISPOSITIVOS.estufa, sensivel: false },
  { chave: 'aerador_lago', componente: 'switch', nome: 'Aerador do Lago', object_id: 'fazenda_aerador_lago', base: 'fazenda/lago/aerador', icone: 'mdi:air-filter', dispositivo: DISPOSITIVOS.lago, sensivel: true },
  { chave: 'alimentador_peixes', componente: 'switch', nome: 'Alimentador de Peixes', object_id: 'fazenda_alimentador_peixes', base: 'fazenda/lago/alimentador', icone: 'mdi:fish-food', dispositivo: DISPOSITIVOS.lago, sensivel: true },
  { chave: 'bomba_lago', componente: 'switch', nome: 'Bomba de Recirculacao do Lago', object_id: 'fazenda_bomba_lago', base: 'fazenda/lago/bomba', icone: 'mdi:pump', dispositivo: DISPOSITIVOS.lago, sensivel: true },
  { chave: 'inversor_solar', componente: 'switch', nome: 'Inversor Solar', object_id: 'fazenda_inversor_solar', base: 'fazenda/energia/inversor', icone: 'mdi:solar-power-variant', dispositivo: DISPOSITIVOS.energia, sensivel: false },
];

export const CENARIOS_DISPONIVEIS = ['normal', 'onda_calor', 'seca', 'falha_sensor'];

export const SELECT_CENARIO = {
  chave: 'cenario',
  componente: 'select',
  topico: 'fazenda/sistema/cenario',
  comando: 'fazenda/sistema/cenario/set',
  dispositivo: DISPOSITIVOS.estufa,
  config: base('Cenario de Simulacao', 'fazenda_cenario', {
    options: CENARIOS_DISPONIVEIS,
    icon: 'mdi:weather-partly-cloudy',
  }),
};

/** Ajustes visuais sao enviados ao simulador e validados contra esta allowlist. */
export const FAIXAS_AJUSTE = {
  temperatura: [-5, 60], umidade: [0, 100], umidade_solo: [0, 100], luminosidade: [0, 120000],
  bovinos_total: [0, 2000], bezerros: [0, 500], nascimentos_ano: [0, 1000], vacinas_pendentes: [0, 5000], vida_util_media_anos: [0, 30],
  peixes_estimados: [0, 50000], oxigenio_dissolvido: [0, 20], temperatura_agua: [0, 45], ph_agua: [0, 14], amonia: [0, 20], turbidez: [0, 1000], algas: [0, 100], nivel_agua: [0, 500], racao_disponivel: [0, 1000],
  consumo_potencia: [0, 100000], consumo_diario: [0, 10000], geracao_solar: [0, 100000], geracao_solar_diaria: [0, 10000], bateria_percentual: [0, 100],
};

export const topicoDiscovery = (entidade) =>
  `homeassistant/${entidade.componente}/fazenda_${entidade.chave}/config`;

export const topicoEstadoAtuador = (atuador) => `${atuador.base}/state`;
export const topicoComandoAtuador = (atuador) => `${atuador.base}/set`;

/**
 * Registro de entidades da fazenda.
 *
 * Cada entrada vira uma mensagem de MQTT Discovery em
 * homeassistant/<componente>/fazenda_<chave>/config
 * Portanto basta o broker estar configurado no HA para as entidades aparecerem.
 */

export const DISPOSITIVO = {
  identifiers: ['fazenda_estufa_01'],
  name: 'Estufa Inteligente',
  manufacturer: 'Projeto TIOT - Unidade III',
  model: 'Estacao virtual (simulador)',
  sw_version: '1.0.0',
};

const base = (nome, objectId, extras = {}) => ({
  name: nome,
  object_id: objectId,
  ...extras,
});

/** Sensores de leitura (estado publicado pelo simulador). */
export const SENSORES = [
  {
    chave: 'temperatura',
    componente: 'sensor',
    topico: 'fazenda/estufa/temperatura',
    config: base('Temperatura da Estufa', 'fazenda_temperatura', {
      device_class: 'temperature',
      unit_of_measurement: '°C',
      state_class: 'measurement',
      suggested_display_precision: 1,
      icon: 'mdi:thermometer',
    }),
  },
  {
    chave: 'umidade',
    componente: 'sensor',
    topico: 'fazenda/estufa/umidade',
    config: base('Umidade Relativa', 'fazenda_umidade', {
      device_class: 'humidity',
      unit_of_measurement: '%',
      state_class: 'measurement',
      suggested_display_precision: 1,
      icon: 'mdi:water-percent',
    }),
  },
  {
    chave: 'umidade_solo',
    componente: 'sensor',
    topico: 'fazenda/canteiro1/umidade_solo',
    config: base('Umidade do Solo', 'fazenda_umidade_solo', {
      device_class: 'moisture',
      unit_of_measurement: '%',
      state_class: 'measurement',
      suggested_display_precision: 1,
      icon: 'mdi:water-opacity',
    }),
  },
  {
    chave: 'luminosidade',
    componente: 'sensor',
    topico: 'fazenda/estufa/luminosidade',
    config: base('Luminosidade', 'fazenda_luminosidade', {
      device_class: 'illuminance',
      unit_of_measurement: 'lx',
      state_class: 'measurement',
      suggested_display_precision: 0,
      icon: 'mdi:white-balance-sunny',
    }),
  },
  {
    chave: 'cenario',
    componente: 'sensor',
    topico: 'fazenda/sistema/cenario',
    config: base('Cenario de Simulacao', 'fazenda_cenario', {
      icon: 'mdi:weather-partly-cloudy',
    }),
  },
];

/** Sensor binario de conectividade, com expiracao automatica. */
export const BINARIO = {
  chave: 'estacao_online',
  componente: 'binary_sensor',
  topico: 'fazenda/sistema/estacao_online',
  config: base('Estacao Online', 'fazenda_estacao_online', {
    device_class: 'connectivity',
    payload_on: 'ON',
    payload_off: 'OFF',
    // Se a estacao parar de publicar por 45 s, o HA marca como indisponivel.
    expire_after: 45,
    icon: 'mdi:access-point-network',
  }),
};

/** Atuadores: estado + comando (o HA publica em /set, o simulador em /state). */
export const ATUADORES = [
  {
    chave: 'exaustor',
    componente: 'switch',
    nome: 'Exaustor da Estufa',
    object_id: 'fazenda_exaustor',
    base: 'fazenda/exaustor',
    icone: 'mdi:fan',
  },
  {
    chave: 'irrigacao',
    componente: 'switch',
    nome: 'Bomba de Irrigacao',
    object_id: 'fazenda_irrigacao',
    base: 'fazenda/irrigacao',
    icone: 'mdi:water-pump',
  },
  {
    chave: 'iluminacao',
    componente: 'switch',
    nome: 'Iluminacao de Cultivo',
    object_id: 'fazenda_iluminacao',
    base: 'fazenda/iluminacao',
    icone: 'mdi:ceiling-light',
  },
];

/** Seletor de cenario (usado nas demos: onda de calor, seca, falha de sensor). */
export const CENARIOS_DISPONIVEIS = ['normal', 'onda_calor', 'seca', 'falha_sensor'];

export const SELECT_CENARIO = {
  chave: 'cenario',
  componente: 'select',
  topico: 'fazenda/sistema/cenario',
  comando: 'fazenda/sistema/cenario/set',
  config: base('Cenario de Simulacao', 'fazenda_cenario', {
    options: CENARIOS_DISPONIVEIS,
    icon: 'mdi:weather-partly-cloudy',
  }),
};

export const topicoDiscovery = (entidade) =>
  `homeassistant/${entidade.componente}/fazenda_${entidade.chave}/config`;

export const topicoEstadoAtuador = (atuador) => `${atuador.base}/state`;
export const topicoComandoAtuador = (atuador) => `${atuador.base}/set`;

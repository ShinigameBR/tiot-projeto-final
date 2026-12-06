/**
 * Catalogo fixo de sensores e atuadores.
 *
 * Esta e a raiz da seguranca "allowlist de acoes": o agente so conhece estes
 * topicos. Nao existe ferramenta que publique em topico arbitrario, e o LLM
 * nao escolhe strings de topico — ele escolhe um nome deste catalogo.
 */

export const SENSORES = {
  temperatura: {
    topico: 'fazenda/estufa/temperatura',
    entidade: 'sensor.fazenda_temperatura',
    rotulo: 'temperatura da estufa',
    unidade: '°C',
    apelidos: ['temperatura', 'temp', 'calor', 'temperatura da estufa'],
  },
  umidade: {
    topico: 'fazenda/estufa/umidade',
    entidade: 'sensor.fazenda_umidade',
    rotulo: 'umidade relativa do ar',
    unidade: '%',
    apelidos: ['umidade', 'umidade do ar', 'umidade relativa', 'umidade relativa do ar', 'ar'],
  },
  umidade_solo: {
    topico: 'fazenda/canteiro1/umidade_solo',
    entidade: 'sensor.fazenda_umidade_solo',
    rotulo: 'umidade do solo do canteiro 1',
    unidade: '%',
    apelidos: ['umidade do solo', 'solo', 'terra', 'umidade da terra', 'canteiro', 'canteiro 1'],
  },
  luminosidade: {
    topico: 'fazenda/estufa/luminosidade',
    entidade: 'sensor.fazenda_luminosidade',
    rotulo: 'luminosidade',
    unidade: 'lx',
    apelidos: ['luminosidade', 'luz', 'luminosidade da estufa'],
  },
  bovinos_total: {
    topico: 'fazenda/rebanho/bovinos_total', entidade: 'sensor.fazenda_bovinos_total', rotulo: 'quantidade de bovinos', unidade: 'animais',
    apelidos: ['bovinos', 'rebanho', 'quantidade de bovinos', 'populacao do rebanho'],
  },
  bezerros: {
    topico: 'fazenda/rebanho/bezerros', entidade: 'sensor.fazenda_bezerros', rotulo: 'quantidade de bezerros', unidade: 'animais',
    apelidos: ['bezerros', 'bezerro', 'nascimentos recentes'],
  },
  nascimentos_ano: {
    topico: 'fazenda/rebanho/nascimentos_ano', entidade: 'sensor.fazenda_nascimentos_ano', rotulo: 'nascimentos no ano', unidade: 'animais',
    apelidos: ['nascimentos no ano', 'nascimentos', 'partos no ano'],
  },
  vacinas_pendentes: {
    topico: 'fazenda/rebanho/vacinas_pendentes', entidade: 'sensor.fazenda_vacinas_pendentes', rotulo: 'vacinas pendentes', unidade: 'doses',
    apelidos: ['vacinas', 'vacinas pendentes', 'doses pendentes'],
  },
  vida_util_media_anos: {
    topico: 'fazenda/rebanho/vida_util_media_anos', entidade: 'sensor.fazenda_vida_util_media_anos', rotulo: 'vida util media estimada do rebanho', unidade: 'anos',
    apelidos: ['vida util', 'vida util media', 'longevidade do rebanho'],
  },
  peixes_estimados: {
    topico: 'fazenda/lago/peixes_estimados', entidade: 'sensor.fazenda_peixes_estimados', rotulo: 'quantidade estimada de peixes', unidade: 'peixes',
    apelidos: ['peixes', 'populacao de peixes', 'quantidade de peixes'],
  },
  oxigenio_dissolvido: {
    topico: 'fazenda/lago/oxigenio_dissolvido', entidade: 'sensor.fazenda_oxigenio_dissolvido', rotulo: 'oxigenio dissolvido da agua', unidade: 'mg/L',
    apelidos: ['oxigenio', 'oxigenio dissolvido', 'oxigenacao do lago'],
  },
  temperatura_agua: {
    topico: 'fazenda/lago/temperatura_agua', entidade: 'sensor.fazenda_temperatura_agua', rotulo: 'temperatura da agua', unidade: '°C',
    apelidos: ['temperatura da agua', 'agua do lago'],
  },
  ph_agua: {
    topico: 'fazenda/lago/ph', entidade: 'sensor.fazenda_ph_agua', rotulo: 'pH da agua', unidade: 'pH',
    apelidos: ['ph', 'ph da agua', 'acidez da agua'],
  },
  amonia: {
    topico: 'fazenda/lago/amonia', entidade: 'sensor.fazenda_amonia', rotulo: 'amonia da agua', unidade: 'mg/L',
    apelidos: ['amonia', 'amonia da agua'],
  },
  turbidez: {
    topico: 'fazenda/lago/turbidez', entidade: 'sensor.fazenda_turbidez', rotulo: 'turbidez da agua', unidade: 'NTU',
    apelidos: ['turbidez', 'agua turva'],
  },
  algas: {
    topico: 'fazenda/lago/algas', entidade: 'sensor.fazenda_algas', rotulo: 'indice de algas no lago', unidade: '%',
    apelidos: ['algas', 'algas no lago', 'proliferacao de algas'],
  },
  nivel_agua: {
    topico: 'fazenda/lago/nivel_agua', entidade: 'sensor.fazenda_nivel_agua', rotulo: 'nivel de agua do lago', unidade: 'cm',
    apelidos: ['nivel do lago', 'nivel de agua', 'nivel da agua'],
  },
  racao_disponivel: {
    topico: 'fazenda/lago/racao_disponivel', entidade: 'sensor.fazenda_racao_disponivel', rotulo: 'racao disponivel para peixes', unidade: 'kg',
    apelidos: ['racao', 'racao disponivel', 'comida dos peixes'],
  },
  consumo_potencia: {
    topico: 'fazenda/energia/consumo_potencia', entidade: 'sensor.fazenda_consumo_potencia', rotulo: 'consumo instantaneo de energia', unidade: 'W',
    apelidos: ['consumo de energia', 'consumo instantaneo', 'potencia consumida'],
  },
  consumo_diario: {
    topico: 'fazenda/energia/consumo_diario', entidade: 'sensor.fazenda_consumo_diario', rotulo: 'consumo diario de energia', unidade: 'kWh',
    apelidos: ['consumo diario', 'energia consumida hoje'],
  },
  geracao_solar: {
    topico: 'fazenda/energia/geracao_solar', entidade: 'sensor.fazenda_geracao_solar', rotulo: 'geracao solar instantanea', unidade: 'W',
    apelidos: ['geracao solar', 'energia solar agora', 'potencia solar'],
  },
  geracao_solar_diaria: {
    topico: 'fazenda/energia/geracao_solar_diaria', entidade: 'sensor.fazenda_geracao_solar_diaria', rotulo: 'geracao solar diaria', unidade: 'kWh',
    apelidos: ['geracao solar diaria', 'energia solar hoje'],
  },
  bateria_percentual: {
    topico: 'fazenda/energia/bateria_percentual', entidade: 'sensor.fazenda_bateria_percentual', rotulo: 'carga da bateria', unidade: '%',
    apelidos: ['bateria', 'carga da bateria', 'nivel da bateria'],
  },
};

export const DISPOSITIVOS = {
  exaustor: {
    rotulo: 'exaustor da estufa',
    base: 'fazenda/exaustor',
    entidade: 'switch.fazenda_exaustor',
    sensivel: false,
    apelidos: ['exaustor', 'ventilador', 'ventilacao', 'ventoinha'],
  },
  irrigacao: {
    rotulo: 'bomba de irrigacao',
    base: 'fazenda/irrigacao',
    entidade: 'switch.fazenda_irrigacao',
    sensivel: true, // exige confirmacao e tem limite de tempo
    apelidos: ['irrigacao', 'bomba', 'bomba de irrigacao', 'bomba dagua', 'agua', 'regar', 'molhar'],
  },
  iluminacao: {
    rotulo: 'iluminacao de cultivo',
    base: 'fazenda/iluminacao',
    entidade: 'switch.fazenda_iluminacao',
    sensivel: false,
    apelidos: ['iluminacao', 'luz artificial', 'lampada', 'lampada de cultivo', 'luz de cultivo'],
  },
  aerador_lago: {
    rotulo: 'aerador do lago', base: 'fazenda/lago/aerador', entidade: 'switch.fazenda_aerador_lago', sensivel: true, limiteDuracaoMin: 30,
    apelidos: ['aerador', 'aerador do lago', 'oxigenador'],
  },
  alimentador_peixes: {
    rotulo: 'alimentador de peixes', base: 'fazenda/lago/alimentador', entidade: 'switch.fazenda_alimentador_peixes', sensivel: true, limiteDuracaoMin: 1,
    apelidos: ['alimentador', 'alimentador de peixes', 'comida dos peixes', 'dar comida aos peixes'],
  },
  bomba_lago: {
    rotulo: 'bomba de recirculacao do lago', base: 'fazenda/lago/bomba', entidade: 'switch.fazenda_bomba_lago', sensivel: true, limiteDuracaoMin: 10,
    apelidos: ['bomba do lago', 'bomba de recirculacao', 'recircular agua'],
  },
  inversor_solar: {
    rotulo: 'inversor solar', base: 'fazenda/energia/inversor', entidade: 'switch.fazenda_inversor_solar', sensivel: false,
    apelidos: ['inversor', 'inversor solar', 'sistema solar'],
  },
};

const normalizar = (texto) =>
  String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function resolver(catalogo, nome) {
  const alvo = normalizar(nome);
  if (!alvo) return null;

  const candidatos = [];
  for (const [chave, def] of Object.entries(catalogo)) {
    for (const apelido of [chave, ...def.apelidos]) {
      candidatos.push({ chave, apelido });
    }
  }
  // Mais especifico primeiro: "umidade do solo" ganha de "umidade".
  candidatos.sort((a, b) => b.apelido.length - a.apelido.length);

  const exato = candidatos.find((c) => c.apelido === alvo);
  if (exato) return { chave: exato.chave, ...catalogo[exato.chave] };

  const parcial = candidatos.find((c) => alvo.includes(c.apelido));
  if (parcial) return { chave: parcial.chave, ...catalogo[parcial.chave] };

  return null;
}

export const resolverSensor = (nome) => resolver(SENSORES, nome);
export const resolverDispositivo = (nome) => resolver(DISPOSITIVOS, nome);

export const nomesSensores = () => Object.keys(SENSORES);
export const nomesDispositivos = () => Object.keys(DISPOSITIVOS);

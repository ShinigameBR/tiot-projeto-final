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

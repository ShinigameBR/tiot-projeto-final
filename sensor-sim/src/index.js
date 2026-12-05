import mqtt from 'mqtt';
import { config } from './config.js';
import { Simulacao } from './simulacao.js';
import {
  ATUADORES,
  BINARIO,
  CENARIOS_DISPONIVEIS,
  DISPOSITIVOS,
  FAIXAS_AJUSTE,
  SELECT_CENARIO,
  SENSORES,
  topicoComandoAtuador,
  topicoDiscovery,
  topicoEstadoAtuador,
} from './entidades.js';

const log = (...args) => console.log(`[sim ${new Date().toLocaleTimeString('pt-BR')}]`, ...args);

const sim = new Simulacao({ irrigacaoMaxMin: config.irrigacaoMaxMin });

const client = mqtt.connect(config.mqtt.url, {
  username: config.mqtt.username,
  password: config.mqtt.password,
  clientId: `fazenda-sim-${process.pid}`,
  clean: true,
  reconnectPeriod: 3000,
});

// ---------------------------------------------------------------------------
// MQTT Discovery: cria/atualiza as entidades no Home Assistant
// ---------------------------------------------------------------------------
function publicarDiscovery() {
  const entidades = [...SENSORES, BINARIO, SELECT_CENARIO];

  for (const entidade of entidades) {
    const payload = {
      ...entidade.config,
      unique_id: `fazenda_${entidade.componente}_${entidade.chave}`,
      device: entidade.dispositivo || DISPOSITIVOS.estufa,
      state_topic: entidade.topico,
      ...(entidade.comando ? { command_topic: entidade.comando } : {}),
    };
    client.publish(topicoDiscovery(entidade), JSON.stringify(payload), { retain: true });
  }

  for (const atuador of ATUADORES) {
    const payload = {
      name: atuador.nome,
      object_id: atuador.object_id,
      unique_id: `fazenda_switch_${atuador.chave}`,
      state_topic: topicoEstadoAtuador(atuador),
      command_topic: topicoComandoAtuador(atuador),
      payload_on: 'ON',
      payload_off: 'OFF',
      state_on: 'ON',
      state_off: 'OFF',
      icon: atuador.icone,
      device: atuador.dispositivo || DISPOSITIVOS.estufa,
    };
    client.publish(topicoDiscovery(atuador), JSON.stringify(payload), { retain: true });
  }

  log(`${entidades.length + ATUADORES.length} entidades anunciadas via MQTT Discovery`);
}

// ---------------------------------------------------------------------------
// Publicacao de telemetria
// ---------------------------------------------------------------------------
function publicarTelemetria() {
  const valores = sim.valores();
  const publicando = sim.publicando;

  client.publish('fazenda/sistema/estacao_online', publicando ? 'ON' : 'OFF', { retain: true });
  client.publish('fazenda/sistema/cenario', sim.cenario, { retain: true });

  for (const atuador of ATUADORES) {
    client.publish(topicoEstadoAtuador(atuador), sim.atuadores[atuador.chave] ? 'ON' : 'OFF', {
      retain: true,
    });
  }

  if (!publicando) {
    log('cenario de FALHA: telemetria suspensa (estacao marcada como offline)');
    return;
  }

  for (const sensor of SENSORES) {
    if (sensor.chave === 'cenario') continue;
    const valor = valores[sensor.chave];
    if (valor === undefined) continue;
    client.publish(sensor.topico, String(valor), { retain: true });
  }
}

// ---------------------------------------------------------------------------
// Comandos recebidos (HA, dashboard, fazenda 3D, agente)
// ---------------------------------------------------------------------------
const topicosComando = new Map(ATUADORES.map((a) => [topicoComandoAtuador(a), a]));

client.on('message', (topico, payload) => {
    const valor = payload.toString();

    if (topico === SELECT_CENARIO.comando) {
      if (!CENARIOS_DISPONIVEIS.includes(valor)) {
        log(`cenario ignorado (invalido): ${valor}`);
        return;
      }
      sim.definirCenario(valor);
      log(`cenario alterado para "${valor}" pelo broker`);
      publicarTelemetria();
      return;
    }

    if (topico === 'fazenda/simulador/ajustes/set') {
      try {
        const ajustes = JSON.parse(valor);
        if (ajustes.limpar === true) sim.limparAjustes();
        const aplicados = sim.definirAjustes(Object.fromEntries(
          Object.entries(ajustes).filter(([chave]) => FAIXAS_AJUSTE[chave]),
        ));
        client.publish('fazenda/simulador/ajustes/state', JSON.stringify(aplicados), { retain: true });
        log(`ajustes do simulador aplicados: ${Object.keys(aplicados).join(', ') || 'nenhum'}`);
        publicarTelemetria();
      } catch (erro) {
        log('ajuste do simulador ignorado:', erro.message);
      }
      return;
    }

    const atuador = topicosComando.get(topico);
    if (!atuador) return;

    const ligado = valor === 'ON';
    sim.definirAtuador(atuador.chave, ligado);
    log(`${atuador.nome} -> ${ligado ? 'LIGADO' : 'DESLIGADO'}`);
    client.publish(topicoEstadoAtuador(atuador), ligado ? 'ON' : 'OFF', { retain: true });
  });

// ---------------------------------------------------------------------------
// Limites locais mantidos no simulador, independentemente do agente ou HA.
// ---------------------------------------------------------------------------
sim.aoDesligarAtuador = ({ atuador: chave, motivo, minutos }) => {
  const atuador = ATUADORES.find((a) => a.chave === chave);
  if (!atuador) return;
  client.publish(topicoEstadoAtuador(atuador), 'OFF', { retain: true });
  client.publish('fazenda/sistema/evento', `${chave}_desligado:${motivo}`, { retain: false });

  const numero = process.env.WHATSAPP_ALERT_NUMBER;
  if (numero) {
    client.publish(
      'bot/saida',
      JSON.stringify({
        to: numero,
        body: `LIMITE DE SEGURANCA - ${atuador.nome} foi desligado automaticamente apos ${minutos} min.`,
      }),
      { qos: 1 },
    );
  }
  log(`${atuador.nome.toUpperCase()} DESLIGADO PELO LIMITE DE SEGURANCA (${minutos} min)`);
};

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------
client.on('connect', () => {
  log(`conectado ao broker ${config.mqtt.url}`);
  client.subscribe([
    ...topicosComando.keys(),
    SELECT_CENARIO.comando,
    'fazenda/simulador/ajustes/set',
  ], { qos: 1 });
  publicarDiscovery();
  client.publish('fazenda/simulador/ajustes/state', JSON.stringify(sim.ajustes), { retain: true });
  publicarTelemetria();
});

client.on('error', (erro) => log('erro MQTT:', erro.message));

let acumulado = 0;
const timer = setInterval(() => {
  sim.tick(config.passoSegundos);
  acumulado += config.passoSegundos;
  if (acumulado >= config.intervaloPublicacao) {
    acumulado = 0;
    publicarTelemetria();
  }
}, config.passoSegundos * 1000);

function encerrar() {
  log('encerrando...');
  clearInterval(timer);
  client.publish('fazenda/sistema/estacao_online', 'OFF', { retain: true });
  client.end(true, () => process.exit(0));
}

process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);

log(`simulador iniciado | irrigacao maxima: ${config.irrigacaoMaxMin} min`);
log(`cenarios: ${CENARIOS_DISPONIVEIS.join(', ')}`);

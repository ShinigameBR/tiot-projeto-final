/**
 * Ferramentas do agente (function calling).
 *
 * Nenhuma ferramenta aceita topico MQTT como parametro: o modelo escolhe um
 * nome do catalogo e o codigo traduz para o topico correto. E assim que a
 * allowlist de acoes e garantida na pratica.
 */
import {
  DISPOSITIVOS,
  SENSORES,
  nomesDispositivos,
  nomesSensores,
  resolverDispositivo,
  resolverSensor,
} from './catalogo.js';

const CHAVES_SENSOR = nomesSensores();
const CHAVES_DISPOSITIVO = nomesDispositivos();

export const DEFINICOES = [
  {
    type: 'function',
    function: {
      name: 'ler_sensor',
      description:
        'Retorna a leitura ATUAL (agora) de qualquer sensor da fazenda. Use antes de responder perguntas sobre telemetria.',
      parameters: {
        type: 'object',
        properties: {
          nome: {
            type: 'string',
            enum: CHAVES_SENSOR,
            description: 'Sensor a consultar.',
          },
        },
        required: ['nome'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'consultar_historico',
      description:
        'Retorna media, minimo, maximo e tendencia de um sensor nas ultimas N horas. Use para perguntas do tipo "como foi a temperatura nas ultimas 3 horas".',
      parameters: {
        type: 'object',
        properties: {
          sensor: { type: 'string', enum: CHAVES_SENSOR },
          horas: {
            type: 'number',
            minimum: 1,
            maximum: 72,
            description: 'Janela de analise em horas.',
          },
        },
        required: ['sensor', 'horas'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'controlar_dispositivo',
      description:
        'Liga ou desliga um atuador do catalogo. Irrigacao, aerador, alimentador e bomba do lago exigem confirmacao e duracao limitada.',
      parameters: {
        type: 'object',
        properties: {
          dispositivo: { type: 'string', enum: CHAVES_DISPOSITIVO },
          acao: { type: 'string', enum: ['ligar', 'desligar'] },
          duracao_min: {
            type: 'number',
            minimum: 1,
            maximum: 60,
            description: 'Opcional. Minutos ate desligar automaticamente.',
          },
        },
        required: ['dispositivo', 'acao'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'criar_alerta',
      description:
        'Cria um alerta personalizado e persistente. O usuario recebe uma mensagem no WhatsApp quando o sensor cruzar o limiar.',
      parameters: {
        type: 'object',
        properties: {
          sensor: { type: 'string', enum: CHAVES_SENSOR },
          condicao: { type: 'string', enum: ['acima', 'abaixo'] },
          valor: { type: 'number', description: 'Limiar numerico na unidade do sensor.' },
        },
        required: ['sensor', 'condicao', 'valor'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'listar_dispositivos',
      description: 'Lista os atuadores existentes e o estado atual (ligado/desligado).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'listar_alertas',
      description: 'Lista os alertas personalizados que este usuario ja criou.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'criar_agendamento',
      description:
        'Cria uma regra persistente que executa uma acao quando uma ou mais leituras MQTT cruzarem limites. Use operador=todas para AND ou qualquer para OR. A regra rearma quando as condicoes deixam de ser verdadeiras. Atue apenas em dispositivos do catalogo.',
      parameters: {
        type: 'object',
        properties: {
          condicoes: {
            type: 'array',
            minItems: 1,
            maxItems: 8,
            items: {
              type: 'object',
              properties: {
                sensor: { type: 'string', enum: CHAVES_SENSOR },
                condicao: { type: 'string', enum: ['acima', 'abaixo', 'igual'] },
                valor: { type: 'number' },
              },
              required: ['sensor', 'condicao', 'valor'],
              additionalProperties: false,
            },
          },
          operador: { type: 'string', enum: ['todas', 'qualquer'] },
          dispositivo: { type: 'string', enum: CHAVES_DISPOSITIVO },
          acao: { type: 'string', enum: ['ligar', 'desligar'] },
          duracao_min: { type: 'integer', minimum: 1, maximum: 60 },
        },
        required: ['condicoes', 'operador', 'dispositivo', 'acao'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'listar_agendamentos',
      description: 'Lista os agendamentos de automacao criados por este usuario e seus IDs.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'excluir_agendamento',
      description: 'Exclui um agendamento deste usuario pelo ID exato retornado pela lista.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', minLength: 3, maxLength: 80 } },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Controle dos atuadores (com timer de desligamento automatico)
// ---------------------------------------------------------------------------
export function criarControleAtuadores({ publicar, irrigacaoMaxMin, log = console.log }) {
  const timers = new Map();

  function cancelar(base) {
    const timer = timers.get(base);
    if (timer) {
      clearTimeout(timer);
      timers.delete(base);
    }
  }

  function ligar(dispositivo, minutos) {
    cancelar(dispositivo.base);
    publicar(`${dispositivo.base}/set`, 'ON');

    const limite = dispositivo.sensivel
      ? (dispositivo.limiteDuracaoMin ?? irrigacaoMaxMin)
      : 60;
    const duracao = minutos ? Math.min(Math.round(minutos), limite) : null;

    if (duracao) {
      timers.set(
        dispositivo.base,
        setTimeout(() => {
          publicar(`${dispositivo.base}/set`, 'OFF');
          timers.delete(dispositivo.base);
          log(`desligamento programado: ${dispositivo.rotulo} apos ${duracao} min`);
        }, duracao * 60_000),
      );
    }
    return { duracao };
  }

  function desligar(dispositivo) {
    cancelar(dispositivo.base);
    publicar(`${dispositivo.base}/set`, 'OFF');
  }

  return { ligar, desligar, cancelar };
}

// ---------------------------------------------------------------------------
// Executor
// ---------------------------------------------------------------------------
export function criarExecutor(ctx) {
  const {
    estado,
    regras,
    seguranca,
    atuadores,
    agendamentos,
    numero,
    nomeUsuario,
    ha,
    irrigacaoMaxMin,
    log = console.log,
  } = ctx;

  const texto = (valor) =>
    valor === null || valor === undefined ? 'indisponivel' : String(valor);

  function lerSensor(nome) {
    const sensor = resolverSensor(nome);
    if (!sensor) {
      return { erro: `Sensor desconhecido. Use um destes: ${CHAVES_SENSOR.join(', ')}` };
    }
    const leitura = estado.obter(sensor.topico);
    if (!leitura) {
      return {
        erro: `Nenhuma leitura recebida de ${sensor.rotulo}. A estacao pode estar offline.`,
        dica: 'Avise o usuario e sugira verificar a estacao em vez de estimar valores.',
      };
    }
    return {
      sensor: sensor.rotulo,
      valor: leitura.valor,
      unidade: sensor.unidade,
      ha_segundos: leitura.idadeSegundos,
      obsoleto: leitura.obsoleto,
      ...(leitura.obsoleto
        ? { aviso: 'A ultima leitura tem mais de 90 s. Trate como possivel falha de comunicacao.' }
        : {}),
    };
  }

  async function consultarHistorico(nome, horas) {
    const sensor = resolverSensor(nome);
    if (!sensor) {
      return { erro: `Sensor desconhecido. Use um destes: ${CHAVES_SENSOR.join(', ')}` };
    }
    if (!ha.token) {
      return { erro: 'Historico indisponivel: configure HA_TOKEN no .env.' };
    }

    const janela = Math.min(72, Math.max(1, Number(horas) || 3));
    const inicio = new Date(Date.now() - janela * 3600_000).toISOString();
    const url =
      `${ha.url}/api/history/period/${inicio}` +
      `?filter_entity_id=${encodeURIComponent(sensor.entidade)}&minimal_response&no_attributes`;

    try {
      const resposta = await fetch(url, {
        headers: { Authorization: `Bearer ${ha.token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!resposta.ok) {
        return { erro: `Home Assistant respondeu HTTP ${resposta.status}.` };
      }

      const dados = await resposta.json();
      const serie = (dados?.[0] || [])
        .map((ponto) => Number(ponto.state))
        .filter((n) => Number.isFinite(n));

      if (serie.length < 2) {
        return { erro: 'Historico insuficiente nesse periodo (sem dados no recorder).' };
      }

      const media = serie.reduce((a, b) => a + b, 0) / serie.length;
      const minimo = Math.min(...serie);
      const maximo = Math.max(...serie);
      const tercoInicial = serie.slice(0, Math.max(1, Math.floor(serie.length / 3)));
      const tercoFinal = serie.slice(-Math.max(1, Math.floor(serie.length / 3)));
      const delta = mediaDe(tercoFinal) - mediaDe(tercoInicial);
      const variacao = Math.abs(delta) < 0.5 ? 'estavel' : delta > 0 ? 'subindo' : 'caindo';

      return {
        sensor: sensor.rotulo,
        unidade: sensor.unidade,
        periodo_horas: janela,
        amostras: serie.length,
        atual: Number(serie.at(-1).toFixed(1)),
        media: Number(media.toFixed(1)),
        minimo: Number(minimo.toFixed(1)),
        maximo: Number(maximo.toFixed(1)),
        tendencia: variacao,
        variacao: Number(delta.toFixed(1)),
      };
    } catch (erro) {
      return { erro: `Nao foi possivel consultar o Home Assistant: ${erro.message}` };
    }
  }

  function controlarDispositivo(nome, acao, duracaoMin) {
    const dispositivo = resolverDispositivo(nome);
    if (!dispositivo) {
      return { erro: `Dispositivo desconhecido. Use um destes: ${CHAVES_DISPOSITIVO.join(', ')}` };
    }

    const normalizada = String(acao || '').toLowerCase();
    const ligar = ['ligar', 'liga', 'ligue', 'on', 'true', 'ativar'].includes(normalizada);
    const desligar = ['desligar', 'desliga', 'desligue', 'off', 'false'].includes(normalizada);
    if (!ligar && !desligar) {
      return { erro: 'Acao invalida: use "ligar" ou "desligar".' };
    }

    if (desligar) {
      atuadores.desligar(dispositivo);
      return { executado: true, dispositivo: dispositivo.rotulo, acao: 'desligado' };
    }

    // Acao sensivel -> confirmacao explicita antes de qualquer publicacao MQTT.
    if (dispositivo.sensivel) {
      const limite = dispositivo.limiteDuracaoMin ?? irrigacaoMaxMin;
      const pedido = duracaoMin ? Math.min(Math.round(duracaoMin), limite) : Math.min(5, limite);
      const resumo = `ligar a ${dispositivo.rotulo} por ${pedido} minuto(s)`;
      seguranca.registrarPendente(numero, {
        resumo,
        executar: () => atuadores.ligar(dispositivo, pedido),
      });
      return {
        status: 'aguardando_confirmacao',
        acao_pendente: resumo,
        limite_maximo_min: limite,
        instrucao:
          'Peca ao usuario responder SIM para confirmar (vale por ' +
          `${seguranca.ttlMinutos} min). NAO afirme que ja ligou.`,
      };
    }

    const { duracao } = atuadores.ligar(dispositivo, duracaoMin);
    return {
      executado: true,
      dispositivo: dispositivo.rotulo,
      acao: 'ligado',
      desliga_em_min: duracao,
    };
  }

  function criarAlerta(nome, condicao, valor) {
    const sensor = resolverSensor(nome);
    if (!sensor) {
      return { erro: `Sensor desconhecido. Use um destes: ${CHAVES_SENSOR.join(', ')}` };
    }
    const limiar = Number(valor);
    if (!Number.isFinite(limiar)) {
      return { erro: 'Valor de limiar invalido.' };
    }
    const regra = regras.adicionar({
      sensorChave: sensor.chave,
      condicao,
      valor: limiar,
      numero,
      nome: nomeUsuario,
    });
    return {
      criado: true,
      id: regra.id,
      regra: `${regra.rotulo} ${condicao} ${limiar}${regra.unidade}`,
      observacao: 'O alerta e avaliado a cada nova leitura do sensor.',
    };
  }

  function listarDispositivos() {
    return {
      dispositivos: Object.entries(DISPOSITIVOS).map(([chave, def]) => {
        const leitura = estado.obter(`${def.base}/state`);
        return {
          nome: chave,
          descricao: def.rotulo,
          estado: texto(leitura?.valor === 'ON' ? 'ligado' : leitura?.valor === 'OFF' ? 'desligado' : null),
          acao_sensivel: def.sensivel,
        };
      }),
    };
  }

  function listarAlertas() {
    const lista = regras.listar(numero);
    return {
      total: lista.length,
      alertas: lista.map((r) => ({
        id: r.id,
        regra: `${r.rotulo} ${r.condicao} ${r.valor}${r.unidade}`,
        criado_em: r.criadoEm,
      })),
    };
  }

  function criarAgendamento({ condicoes, operador, dispositivo, acao, duracao_min }) {
    const regra = agendamentos.adicionar({
      condicoes,
      operador,
      dispositivo,
      acao,
      duracaoMin: duracao_min,
      numero,
      nome: nomeUsuario,
    });
    return {
      criado: true,
      id: regra.id,
      condicoes: regra.condicoes.map((c) => `${c.rotulo} ${c.condicao} ${c.valor}${c.unidade}`).join(regra.operador === 'todas' ? ' e ' : ' ou '),
      acao: `${regra.acao} ${regra.dispositivoRotulo}${regra.duracaoMin ? ` por ${regra.duracaoMin} min` : ''}`,
      observacao: 'Dispara na transicao de falso para verdadeiro e rearma quando a regra deixa de ser satisfeita. O primeiro estado apos iniciar o agente serve como linha de base.',
    };
  }

  function listarAgendamentos() {
    const lista = agendamentos.listar(numero);
    return {
      total: lista.length,
      agendamentos: lista.map((r) => ({
        id: r.id,
        quando: r.condicoes.map((c) => `${c.rotulo} ${c.condicao} ${c.valor}${c.unidade}`).join(r.operador === 'todas' ? ' e ' : ' ou '),
        acao: `${r.acao} ${r.dispositivoRotulo}${r.duracaoMin ? ` por ${r.duracaoMin} min` : ''}`,
        ultima_execucao: r.ultimaExecucao,
      })),
    };
  }

  function excluirAgendamento({ id }) {
    const removido = agendamentos.remover(id, numero);
    return removido ? { excluido: true, id } : { excluido: false, erro: 'Agendamento nao encontrado para este usuario.' };
  }

  const implementacoes = {
    ler_sensor: ({ nome }) => lerSensor(nome),
    consultar_historico: ({ sensor, horas }) => consultarHistorico(sensor, horas),
    controlar_dispositivo: ({ dispositivo, acao, duracao_min }) =>
      controlarDispositivo(dispositivo, acao, duracao_min),
    criar_alerta: ({ sensor, condicao, valor }) => criarAlerta(sensor, condicao, valor),
    listar_dispositivos: () => listarDispositivos(),
    listar_alertas: () => listarAlertas(),
    criar_agendamento: (args) => criarAgendamento(args),
    listar_agendamentos: () => listarAgendamentos(),
    excluir_agendamento: (args) => excluirAgendamento(args),
  };

  return async function executar(nomeFerramenta, argumentos = {}) {
    const implementacao = implementacoes[nomeFerramenta];
    if (!implementacao) {
      return { erro: `Ferramenta nao permitida: ${nomeFerramenta}` };
    }
    try {
      const resultado = await implementacao(argumentos);
      log(`tool ${nomeFerramenta}(${JSON.stringify(argumentos)}) -> ${JSON.stringify(resultado).slice(0, 220)}`);
      return resultado;
    } catch (erro) {
      log(`tool ${nomeFerramenta} falhou:`, erro.message);
      return { erro: `Falha ao executar ${nomeFerramenta}: ${erro.message}` };
    }
  };
}

function mediaDe(lista) {
  return lista.reduce((a, b) => a + b, 0) / Math.max(1, lista.length);
}

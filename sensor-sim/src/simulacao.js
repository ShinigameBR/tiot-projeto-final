/**
 * Motor de simulacao da estufa.
 *
 * Nao depende de MQTT: recebe ticks e devolve valores. Isso permite testar
 * a logica (e os cenarios de falha) sem subir o broker.
 */

/** Alvos de cada cenario simulado. */
export const CENARIOS = {
  normal: { temperatura: 24.5, umidade: 66, umidade_solo: 58, luminosidade: 14000 },
  onda_calor: { temperatura: 36.5, umidade: 29, umidade_solo: 24, luminosidade: 55000 },
  seca: { temperatura: 29, umidade: 41, umidade_solo: 14, luminosidade: 38000 },
  // Neste cenario a estacao para de publicar (falha de comunicacao).
  falha_sensor: { temperatura: 24.5, umidade: 66, umidade_solo: 58, luminosidade: 14000 },
};

const limite = (valor, min, max) => Math.min(max, Math.max(min, valor));
const ruido = (amplitude) => (Math.random() - 0.5) * 2 * amplitude;
const aproximar = (atual, alvo, dt, taxa) => atual + (alvo - atual) * Math.min(1, taxa * dt);

export class Simulacao {
  constructor({ irrigacaoMaxMin = 15 } = {}) {
    this.cenario = 'normal';
    this.relogio = 0; // segundos simulados
    this.estado = {
      temperatura: CENARIOS.normal.temperatura,
      umidade: CENARIOS.normal.umidade,
      umidade_solo: CENARIOS.normal.umidade_solo,
      luminosidade: CENARIOS.normal.luminosidade,
    };
    this.atuadores = { exaustor: false, irrigacao: false, iluminacao: false };
    this.irrigacaoMaxMin = irrigacaoMaxMin;
    this.irrigacaoInicio = null;
    /** Chamado quando a irrigacao e desligada pelo limite de seguranca. */
    this.aoDesligarIrrigacao = null;
  }

  definirCenario(nome) {
    if (!CENARIOS[nome]) throw new Error(`Cenario desconhecido: ${nome}`);
    this.cenario = nome;
    return this.cenario;
  }

  definirAtuador(nome, ligado) {
    if (!(nome in this.atuadores)) throw new Error(`Atuador desconhecido: ${nome}`);
    this.atuadores[nome] = Boolean(ligado);
    if (nome === 'irrigacao') {
      this.irrigacaoInicio = ligado ? this.relogio : null;
    }
    return this.atuadores[nome];
  }

  /** Estacao publicando? No cenario de falha, nao. */
  get publicando() {
    return this.cenario !== 'falha_sensor';
  }

  /**
   * Avanca a simulacao.
   * @param {number} dt segundos desde o ultimo tick
   */
  tick(dt = 1) {
    this.relogio += dt;

    const alvo = CENARIOS[this.cenario];
    const ciclo = Math.sin((this.relogio / 600) * Math.PI * 2); // ciclo de 10 min

    // Atuadores interferem no ambiente: exaustor resfria, luz aquece/ilumina.
    const alvoTemperatura = alvo.temperatura + ciclo * 1.2 + (this.atuadores.exaustor ? -3.5 : 0);
    const alvoUmidade = alvo.umidade - ciclo * 2.5 + (this.atuadores.exaustor ? -2 : 0);
    const alvoLuminosidade = alvo.luminosidade + (this.atuadores.iluminacao ? 18000 : 0);

    this.estado.temperatura = limite(
      aproximar(this.estado.temperatura, alvoTemperatura, dt, 0.015) + ruido(0.08),
      -5,
      60,
    );
    this.estado.umidade = limite(
      aproximar(this.estado.umidade, alvoUmidade, dt, 0.012) + ruido(0.25),
      5,
      100,
    );
    this.estado.luminosidade = limite(
      aproximar(this.estado.luminosidade, alvoLuminosidade, dt, 0.05) + ruido(120),
      0,
      120000,
    );

    this.atualizarSolo(dt);
    this.aplicarLimiteIrrigacao();

    return this.valores();
  }

  atualizarSolo(dt) {
    const solo = this.estado.umidade_solo;

    if (this.atuadores.irrigacao) {
      // Irrigacao vence o cenario: enche o solo rapidamente.
      this.estado.umidade_solo = limite(solo + 0.30 * dt, 0, 88);
      return;
    }

    // Sem irrigacao: tende ao alvo do cenario e seca mais rapido quando quente.
    const alvo = CENARIOS[this.cenario].umidade_solo;
    const secagem = 0.035 + Math.max(0, this.estado.temperatura - 26) * 0.005;
    this.estado.umidade_solo = limite(
      aproximar(solo, alvo, dt, 0.008) - secagem * dt,
      0,
      100,
    );
  }

  aplicarLimiteIrrigacao() {
    if (!this.atuadores.irrigacao) {
      this.irrigacaoInicio = null;
      return;
    }
    if (this.irrigacaoInicio === null) {
      this.irrigacaoInicio = this.relogio;
      return;
    }
    const minutos = (this.relogio - this.irrigacaoInicio) / 60;
    if (minutos >= this.irrigacaoMaxMin) {
      this.atuadores.irrigacao = false;
      this.irrigacaoInicio = null;
      this.aoDesligarIrrigacao?.({
        motivo: 'limite_maximo',
        minutos: this.irrigacaoMaxMin,
      });
    }
  }

  valores() {
    return {
      temperatura: Number(this.estado.temperatura.toFixed(1)),
      umidade: Number(this.estado.umidade.toFixed(1)),
      umidade_solo: Number(this.estado.umidade_solo.toFixed(1)),
      luminosidade: Math.round(this.estado.luminosidade),
    };
  }

  /** Minutos restantes antes do desligamento automatico. */
  minutosRestantesIrrigacao() {
    if (!this.atuadores.irrigacao || this.irrigacaoInicio === null) return null;
    const decorridos = (this.relogio - this.irrigacaoInicio) / 60;
    return Math.max(0, Math.round((this.irrigacaoMaxMin - decorridos) * 10) / 10);
  }
}

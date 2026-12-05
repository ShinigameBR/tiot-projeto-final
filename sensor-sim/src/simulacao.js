/**
 * Motor deterministico/sintetico da fazenda. Nao depende do MQTT.
 * Os valores representam demonstracao e nao substituem sensores calibrados,
 * registros veterinarios ou telemetria de equipamento real.
 */
import { FAIXAS_AJUSTE } from './entidades.js';

export const CENARIOS = {
  normal: { temperatura: 24.5, umidade: 66, umidade_solo: 58, luminosidade: 14000 },
  onda_calor: { temperatura: 36.5, umidade: 29, umidade_solo: 24, luminosidade: 55000 },
  seca: { temperatura: 29, umidade: 41, umidade_solo: 14, luminosidade: 38000 },
  falha_sensor: { temperatura: 24.5, umidade: 66, umidade_solo: 58, luminosidade: 14000 },
};

const LIMITES = Object.fromEntries(Object.entries(FAIXAS_AJUSTE).map(([k, [min, max]]) => [k, [min, max]]));
const INICIAIS = {
  bovinos_total: 24,
  bezerros: 4,
  nascimentos_ano: 7,
  vacinas_pendentes: 2,
  vida_util_media_anos: 8.4,
  peixes_estimados: 180,
  oxigenio_dissolvido: 7.4,
  temperatura_agua: 23.5,
  ph_agua: 7.2,
  amonia: 0.12,
  turbidez: 18,
  algas: 16,
  nivel_agua: 142,
  racao_disponivel: 24,
  consumo_potencia: 1650,
  consumo_diario: 18.4,
  geracao_solar: 0,
  geracao_solar_diaria: 8.1,
  bateria_percentual: 74,
};

const limitar = (valor, min, max) => Math.min(max, Math.max(min, valor));
const ruido = (amplitude) => (Math.random() - 0.5) * 2 * amplitude;
const aproximar = (atual, alvo, dt, taxa) => atual + (alvo - atual) * Math.min(1, taxa * dt);

export class Simulacao {
  constructor({ irrigacaoMaxMin = 15 } = {}) {
    this.cenario = 'normal';
    this.relogio = 0;
    this.estado = { ...CENARIOS.normal, ...INICIAIS };
    this.ajustes = {};
    this.atuadores = {
      exaustor: false,
      irrigacao: false,
      iluminacao: false,
      aerador_lago: false,
      alimentador_peixes: false,
      bomba_lago: false,
      inversor_solar: true,
    };
    this.atuadoresInicio = Object.fromEntries(Object.keys(this.atuadores).map((chave) => [chave, null]));
    this.limitesAtuadoresMin = {
      irrigacao: irrigacaoMaxMin,
      aerador_lago: 30,
      alimentador_peixes: 1,
      bomba_lago: 10,
    };
    this.irrigacaoMaxMin = irrigacaoMaxMin;
    this.irrigacaoInicio = null;
    this.aoDesligarIrrigacao = null;
    this.aoDesligarAtuador = null;
  }

  definirCenario(nome) {
    if (!CENARIOS[nome]) throw new Error(`Cenario desconhecido: ${nome}`);
    this.cenario = nome;
    return this.cenario;
  }

  definirAjustes(ajustes) {
    if (!ajustes || typeof ajustes !== 'object' || Array.isArray(ajustes)) {
      throw new Error('Ajustes devem ser enviados como objeto JSON.');
    }
    const aceitos = {};
    for (const [chave, valor] of Object.entries(ajustes)) {
      const faixa = LIMITES[chave];
      const numero = Number(valor);
      if (!faixa || !Number.isFinite(numero)) continue;
      aceitos[chave] = limitar(numero, faixa[0], faixa[1]);
    }
    this.ajustes = { ...this.ajustes, ...aceitos };
    return { ...this.ajustes };
  }

  limparAjustes() {
    this.ajustes = {};
  }

  definirAtuador(nome, ligado) {
    if (!(nome in this.atuadores)) throw new Error(`Atuador desconhecido: ${nome}`);
    const proximoEstado = Boolean(ligado);
    const estadoAnterior = this.atuadores[nome];
    this.atuadores[nome] = proximoEstado;
    // Repetir ON enquanto ja esta ligado nao reinicia o prazo de seguranca.
    if (!proximoEstado) this.atuadoresInicio[nome] = null;
    else if (!estadoAnterior) this.atuadoresInicio[nome] = this.relogio;
    if (nome === 'irrigacao') {
      if (!proximoEstado) this.irrigacaoInicio = null;
      else if (!estadoAnterior) this.irrigacaoInicio = this.relogio;
    }
    return this.atuadores[nome];
  }

  get publicando() {
    return this.cenario !== 'falha_sensor';
  }

  tick(dt = 1) {
    this.relogio += dt;
    const alvo = CENARIOS[this.cenario];
    const ciclo = Math.sin((this.relogio / 600) * Math.PI * 2);
    const temperaturaAlvo = alvo.temperatura + ciclo * 1.2 + (this.atuadores.exaustor ? -3.5 : 0);
    const umidadeAlvo = alvo.umidade - ciclo * 2.5 + (this.atuadores.exaustor ? -2 : 0);
    const luzAlvo = alvo.luminosidade + (this.atuadores.iluminacao ? 18000 : 0);

    this.estado.temperatura = limitar(aproximar(this.estado.temperatura, temperaturaAlvo, dt, 0.015) + ruido(0.08), -5, 60);
    this.estado.umidade = limitar(aproximar(this.estado.umidade, umidadeAlvo, dt, 0.012) + ruido(0.25), 5, 100);
    this.estado.luminosidade = limitar(aproximar(this.estado.luminosidade, luzAlvo, dt, 0.05) + ruido(120), 0, 120000);

    this.atualizarSolo(dt);
    this.atualizarLago(dt);
    this.atualizarEnergia(dt);
    this.aplicarLimitesAtuadores();
    return this.valores();
  }

  atualizarSolo(dt) {
    const solo = this.estado.umidade_solo;
    if (this.atuadores.irrigacao) {
      this.estado.umidade_solo = limitar(solo + 0.3 * dt, 0, 88);
      return;
    }
    const alvo = CENARIOS[this.cenario].umidade_solo;
    const secagem = 0.035 + Math.max(0, this.estado.temperatura - 26) * 0.005;
    this.estado.umidade_solo = limitar(aproximar(solo, alvo, dt, 0.008) - secagem * dt, 0, 100);
  }

  atualizarLago(dt) {
    const ligado = this.atuadores.aerador_lago;
    this.estado.temperatura_agua = limitar(
      aproximar(this.estado.temperatura_agua, 18 + this.estado.temperatura * 0.22, dt, 0.002) + ruido(0.015),
      0, 45,
    );
    this.estado.oxigenio_dissolvido = limitar(
      aproximar(this.estado.oxigenio_dissolvido, ligado ? 8.2 : 6.7 - Math.max(0, this.estado.temperatura_agua - 24) * 0.12, dt, 0.004) + ruido(0.025),
      0, 20,
    );
    this.estado.amonia = limitar(
      this.estado.amonia + (this.atuadores.alimentador_peixes ? 0.0008 : -0.00015) * dt + ruido(0.0008),
      0, 20,
    );
    this.estado.turbidez = limitar(
      aproximar(this.estado.turbidez, 18 + this.estado.algas * 0.18 + (this.atuadores.bomba_lago ? -5 : 0), dt, 0.002) + ruido(0.12),
      0, 1000,
    );
    this.estado.algas = limitar(
      aproximar(this.estado.algas, 16 + Math.max(0, this.estado.temperatura_agua - 20) * 1.4, dt, 0.0015) + ruido(0.04),
      0, 100,
    );
    if (this.atuadores.alimentador_peixes) this.estado.racao_disponivel = limitar(this.estado.racao_disponivel - 0.0005 * dt, 0, 1000);
    if (this.atuadores.bomba_lago) this.estado.nivel_agua = limitar(this.estado.nivel_agua + 0.002 * dt, 0, 500);
    else this.estado.nivel_agua = limitar(this.estado.nivel_agua - 0.0002 * dt, 0, 500);
    this.estado.ph_agua = limitar(aproximar(this.estado.ph_agua, 7.2 + (this.estado.algas - 16) * 0.006, dt, 0.001) + ruido(0.004), 0, 14);
  }

  atualizarEnergia(dt) {
    const potenciaSolar = this.atuadores.inversor_solar
      ? limitar(this.estado.luminosidade / 120000 * 7000, 0, 7000)
      : 0;
    const cargas = 700 + (this.atuadores.exaustor ? 180 : 0) + (this.atuadores.irrigacao ? 650 : 0)
      + (this.atuadores.iluminacao ? 420 : 0) + (this.atuadores.aerador_lago ? 75 : 0)
      + (this.atuadores.bomba_lago ? 120 : 0);
    this.estado.geracao_solar = limitar(potenciaSolar + ruido(30), 0, 100000);
    this.estado.consumo_potencia = limitar(cargas + ruido(20), 0, 100000);
    this.estado.consumo_diario = Math.max(0, this.estado.consumo_diario + this.estado.consumo_potencia * dt / 3_600_000);
    this.estado.geracao_solar_diaria = Math.max(0, this.estado.geracao_solar_diaria + this.estado.geracao_solar * dt / 3_600_000);
    this.estado.bateria_percentual = limitar(
      this.estado.bateria_percentual + (this.estado.geracao_solar - this.estado.consumo_potencia) * dt / 3_600_000 / 24 * 100,
      0, 100,
    );
  }

  aplicarLimitesAtuadores() {
    for (const [chave, limiteMin] of Object.entries(this.limitesAtuadoresMin)) {
      if (!this.atuadores[chave]) {
        this.atuadoresInicio[chave] = null;
        continue;
      }
      const inicio = this.atuadoresInicio[chave] ?? this.relogio;
      this.atuadoresInicio[chave] = inicio;
      if ((this.relogio - inicio) / 60 < limiteMin) continue;
      this.atuadores[chave] = false;
      this.atuadoresInicio[chave] = null;
      if (chave === 'irrigacao') this.irrigacaoInicio = null;
      const evento = { atuador: chave, motivo: 'limite_maximo', minutos: limiteMin };
      if (chave === 'irrigacao') this.aoDesligarIrrigacao?.(evento);
      this.aoDesligarAtuador?.(evento);
    }
  }

  valores() {
    const saida = {};
    for (const [chave, valor] of Object.entries(this.estado)) {
      const final = this.ajustes[chave] ?? valor;
      saida[chave] = Number.isInteger(INICIAIS[chave]) ? Math.round(final) : Number(final.toFixed(2));
    }
    return saida;
  }

  minutosRestantesIrrigacao() {
    if (!this.atuadores.irrigacao || this.irrigacaoInicio === null) return null;
    const decorridos = (this.relogio - this.irrigacaoInicio) / 60;
    return Math.max(0, Math.round((this.irrigacaoMaxMin - decorridos) * 10) / 10);
  }
}

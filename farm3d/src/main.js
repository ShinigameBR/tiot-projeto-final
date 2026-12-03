import { Fazenda3D } from './cena.js';
import { COMANDOS, conectarMQTT } from './mqtt.js';

const fazenda = new Fazenda3D(document.getElementById('app'));
fazenda.iniciar();

const estado = {
  temperatura: null,
  umidade: null,
  umidadeSolo: null,
  luminosidade: null,
  exaustor: false,
  irrigacao: false,
  iluminacao: false,
  online: false,
  cenario: null,
};

const el = {
  temperatura: document.getElementById('temperatura'),
  umidade: document.getElementById('umidade'),
  umidadeSolo: document.getElementById('umidade-solo'),
  luminosidade: document.getElementById('luminosidade'),
  barraTemperatura: document.getElementById('barra-temperatura'),
  barraUmidade: document.getElementById('barra-umidade'),
  barraSolo: document.getElementById('barra-solo'),
  pontoBroker: document.getElementById('ponto-broker'),
  textoBroker: document.getElementById('texto-broker'),
};

const formatar = (valor, casas = 1) =>
  valor === null || valor === undefined || Number.isNaN(valor) ? '--' : valor.toFixed(casas);

function classeTemperatura(valor) {
  if (valor === null) return '';
  if (valor >= 32) return 'critico';
  if (valor >= 28) return 'alerta';
  return '';
}

function atualizarLeituras() {
  el.temperatura.textContent = formatar(estado.temperatura);
  el.temperatura.className = `valor ${classeTemperatura(estado.temperatura)}`;
  el.umidade.textContent = formatar(estado.umidade);
  el.umidadeSolo.textContent = formatar(estado.umidadeSolo);
  el.umidadeSolo.className = `valor ${estado.umidadeSolo !== null && estado.umidadeSolo < 30 ? 'critico' : estado.umidadeSolo !== null && estado.umidadeSolo < 40 ? 'alerta' : ''}`;
  el.luminosidade.textContent = estado.luminosidade === null ? '--' : Math.round(estado.luminosidade).toLocaleString('pt-BR');

  el.barraTemperatura.style.width = `${clampPercentual(estado.temperatura, 0, 50)}%`;
  el.barraUmidade.style.width = `${clampPercentual(estado.umidade, 0, 100)}%`;
  el.barraSolo.style.width = `${clampPercentual(estado.umidadeSolo, 0, 100)}%`;
}

const clampPercentual = (valor, min, max) => {
  if (valor === null || valor === undefined) return 0;
  return Math.min(100, Math.max(0, ((valor - min) / (max - min)) * 100));
};

function atualizarBotoes() {
  document.querySelectorAll('[data-atuador]').forEach((botao) => {
    botao.classList.toggle('ativo', Boolean(estado[botao.dataset.atuador]));
  });
  document.querySelectorAll('[data-cenario]').forEach((botao) => {
    botao.classList.toggle('ativo', estado.cenario === botao.dataset.cenario);
  });
}

function atualizarConexao(situacao) {
  el.pontoBroker.className = 'ponto';
  if (situacao === 'online') {
    el.pontoBroker.classList.add('online');
    el.textoBroker.textContent = 'broker conectado · dados ao vivo';
  } else if (situacao === 'reconectando') {
    el.pontoBroker.classList.add('instavel');
    el.textoBroker.textContent = 'reconectando ao broker…';
  } else {
    el.textoBroker.textContent = 'sem conexão com o broker';
  }
}

const { publicar } = conectarMQTT({
  onConexao: atualizarConexao,
  onEstado: (parcial) => {
    Object.assign(estado, parcial);
    fazenda.aplicarEstado(parcial);
    atualizarLeituras();
    atualizarBotoes();
  },
});

document.querySelectorAll('[data-atuador]').forEach((botao) => {
  botao.addEventListener('click', () => {
    const nome = botao.dataset.atuador;
    const ligar = !estado[nome];
    const enviado = publicar(COMANDOS[nome], ligar ? 'ON' : 'OFF');
    if (!enviado) {
      el.textoBroker.textContent = 'sem conexão — comando não enviado';
      return;
    }
    // Feedback otimista: o estado real volta pelo broker em instantes.
    estado[nome] = ligar;
    fazenda.aplicarEstado({ [nome]: ligar });
    atualizarBotoes();
  });
});

document.querySelectorAll('[data-cenario]').forEach((botao) => {
  botao.addEventListener('click', () => publicar(COMANDOS.cenario, botao.dataset.cenario));
});

atualizarLeituras();
atualizarBotoes();
atualizarConexao('offline');

import { Fazenda3D } from './cena.js';
import { COMANDOS, conectarMQTT } from './mqtt.js';
import {
  AJUSTES_INICIAIS,
  ATUADORES,
  CAMPOS_AJUSTE,
  CENARIOS,
  DOMINIOS,
  ESTUFA_FIELDS,
  valorAtualDoCampo,
} from './domain/farm-model.js';
import { criarServicoComandosAtuadores } from './application/actuator-command-service.js';
import { criarFarmStore } from './application/farm-store.js';
import { criarControladorDeVoz } from './presentation/voice-controller.js';

const fazenda = new Fazenda3D(document.getElementById('app'));
fazenda.aplicarEstado({ online: false });
fazenda.iniciar();
const store = criarFarmStore();
let estado = store.getSnapshot();

let servicoComandos;
const CAMPO_TEMPERATURA = ESTUFA_FIELDS.find((campo) => campo.key === 'temperatura');
const CAMPO_SOLO = ESTUFA_FIELDS.find((campo) => campo.key === 'umidade_solo');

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
  resumoAcoes: document.getElementById('resumo-acoes'),
  dominios: document.getElementById('telemetria-dominios'),
  ajustes: document.getElementById('ajustes-simulador'),
  ajusteStatus: document.getElementById('ajuste-status'),
  logs: document.getElementById('painel-logs'),
  logsVazio: document.getElementById('logs-vazio'),
};

const LOG_MAX = 80;
const logs = [];
function registrarLog(mensagem, tipo = 'info') {
  const hora = new Date().toLocaleTimeString('pt-BR', { hour12: false });
  logs.unshift({ hora, mensagem, tipo });
  if (logs.length > LOG_MAX) logs.length = LOG_MAX;
  if (!el.logs) return;
  if (el.logsVazio) el.logsVazio.hidden = true;
  const item = document.createElement('div');
  item.className = `log-item ${tipo}`.trim();
  const h = document.createElement('span');
  h.className = 'log-hora';
  h.textContent = hora;
  item.append(h, document.createTextNode(mensagem));
  el.logs.prepend(item);
  while (el.logs.querySelectorAll('.log-item').length > LOG_MAX) {
    el.logs.querySelector('.log-item:last-child')?.remove();
  }
}

const formatar = (valor, casas = 1) => {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '--';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas }).format(Number(valor));
};
const clampPercentual = (valor, min, max) => valor === null || valor === undefined ? 0 : Math.min(100, Math.max(0, ((valor - min) / (max - min)) * 100));
function campoAtual(campo) {
  return valorAtualDoCampo(estado, campo);
}

function classeAlerta(campo, valor) {
  if (valor === null || valor === undefined) return '';
  const alertas = campo.alertas || {};
  if (alertas.criticoAcima !== undefined && valor >= alertas.criticoAcima) return 'critico';
  if (alertas.criticoAbaixo !== undefined && valor < alertas.criticoAbaixo) return 'critico';
  if (alertas.alertaAcima !== undefined && valor >= alertas.alertaAcima) return 'alerta';
  if (alertas.alertaAbaixo !== undefined && valor < alertas.alertaAbaixo) return 'alerta';
  return '';
}

function valorInicialAjuste(campo) {
  return campoAtual(campo) ?? AJUSTES_INICIAIS[campo.key];
}

function construirMetricas() {
  for (const grupo of DOMINIOS) {
    const section = document.createElement('section');
    section.className = 'grupo-metricas';
    const titulo = document.createElement('h3');
    titulo.textContent = grupo.nome;
    section.appendChild(titulo);
    for (const campo of grupo.itens) {
      const row = document.createElement('div');
      row.className = 'leitura';
      row.dataset.leitura = campo.key;
      const label = document.createElement('span');
      label.textContent = campo.label;
      const valueWrap = document.createElement('span');
      const value = document.createElement('span');
      value.className = 'valor';
      value.id = `valor-${campo.key}`;
      value.textContent = '--';
      const unit = document.createElement('span');
      unit.className = 'unidade';
      unit.textContent = campo.unit;
      valueWrap.append(value, unit);
      row.append(label, valueWrap);
      section.appendChild(row);
    }
    el.dominios.appendChild(section);
  }
}

function construirAjustes() {
  for (const grupo of [{ nome: 'Estufa', itens: ESTUFA_FIELDS }, ...DOMINIOS]) {
    const titulo = document.createElement('p');
    titulo.className = 'titulo';
    titulo.style.marginTop = '12px';
    titulo.textContent = grupo.nome;
    el.ajustes.appendChild(titulo);
    for (const campo of grupo.itens) {
      const linha = document.createElement('label');
      linha.className = 'ajuste-item';
      const texto = document.createElement('span');
      texto.textContent = `${campo.label} (${campo.unit})`;
      const output = document.createElement('output');
      output.id = `ajuste-output-${campo.key}`;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(campo.min);
      input.max = String(campo.max);
      input.step = String(campo.step);
      input.value = String(valorInicialAjuste(campo));
      input.dataset.ajuste = campo.key;
      input.setAttribute('aria-label', `Ajustar ${campo.label}`);
      input.addEventListener('input', () => {
        input.dataset.alterado = 'true';
        output.textContent = `${formatar(input.value, campo.decimais)} ${campo.unit}`;
      });
      linha.append(texto, output, input);
      el.ajustes.appendChild(linha);
    }
  }
}

function construirBotoesAtuadores() {
  for (const atuador of ATUADORES) {
    const container = document.getElementById(`atuadores-${atuador.grupo}`);
    const item = document.createElement('div');
    item.className = 'atuador-item';
    item.dataset.atuador = atuador.key;

    const nome = document.createElement('span');
    nome.className = 'atuador-nome';
    nome.textContent = atuador.nome;
    const status = document.createElement('span');
    status.className = 'atuador-status';
    status.dataset.status = atuador.key;
    status.dataset.state = 'unknown';
    status.textContent = 'Aguardando MQTT';

    const botoes = document.createElement('div');
    botoes.className = 'atuador-botoes';
    for (const [acao, rotulo] of [['on', 'Ligar'], ['off', 'Desligar']]) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.dataset.acao = acao;
      botao.dataset.chave = atuador.key;
      botao.textContent = rotulo;
      botao.addEventListener('click', () => enviarAtuador(atuador, acao === 'on'));
      botoes.appendChild(botao);
    }
    item.append(nome, status, botoes);
    container.appendChild(item);
  }
}

function construirBotoesCenarios() {
  const container = document.getElementById('cenarios');
  for (const cenario of CENARIOS) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.dataset.cenario = cenario.key;
    botao.textContent = cenario.label;
    if (cenario.key === 'falha_sensor') botao.classList.add('perigo');
    container.appendChild(botao);
  }
}

function atualizarLeituras() {
  el.temperatura.textContent = formatar(estado.temperatura);
  el.temperatura.className = `valor ${classeAlerta(CAMPO_TEMPERATURA, estado.temperatura)}`;
  el.umidade.textContent = formatar(estado.umidade);
  el.umidadeSolo.textContent = formatar(estado.umidadeSolo);
  el.umidadeSolo.className = `valor ${classeAlerta(CAMPO_SOLO, estado.umidadeSolo)}`;
  el.luminosidade.textContent = formatar(estado.luminosidade, 0);
  el.barraTemperatura.style.width = `${clampPercentual(estado.temperatura, 0, 50)}%`;
  el.barraUmidade.style.width = `${clampPercentual(estado.umidade, 0, 100)}%`;
  el.barraSolo.style.width = `${clampPercentual(estado.umidadeSolo, 0, 100)}%`;

  for (const campo of DOMINIOS.flatMap((grupo) => grupo.itens)) {
    const value = document.getElementById(`valor-${campo.key}`);
    const row = document.querySelector(`[data-leitura="${campo.key}"]`);
    if (!value) continue;
    value.textContent = formatar(campoAtual(campo), campo.decimais);
    row?.classList.toggle('ajustado', Object.hasOwn(estado.ajustesAtivos || {}, campo.key));
  }

  for (const campo of CAMPOS_AJUSTE) {
    const input = document.querySelector(`[data-ajuste="${campo.key}"]`);
    const output = document.getElementById(`ajuste-output-${campo.key}`);
    if (!input || !output) continue;
    if (!input.dataset.alterado && document.activeElement !== input) input.value = String(valorInicialAjuste(campo));
    output.textContent = `${formatar(input.value, campo.decimais)} ${campo.unit}`;
  }
}

function atualizarBotoes() {
  let ligados = 0;
  let desligados = 0;
  let conhecidos = 0;
  const pendencias = servicoComandos?.obterPendencias() || new Map();
  for (const atuador of ATUADORES) {
    const atual = estado[atuador.key];
    const pendente = pendencias.get(atuador.key);
    const linha = document.querySelector(`.atuador-item[data-atuador="${atuador.key}"]`);
    const etiqueta = document.querySelector(`[data-status="${atuador.key}"]`);
    if (atual !== null) {
      conhecidos += 1;
      if (atual) ligados += 1;
      else desligados += 1;
    }
    if (linha) linha.classList.toggle('pendente', Boolean(pendente));
    if (etiqueta) {
      etiqueta.dataset.state = pendente ? 'pending' : atual === null ? 'unknown' : atual ? 'on' : 'off';
      etiqueta.textContent = pendente ? 'Comando enviado' : atual === null ? 'Aguardando MQTT' : atual ? 'Ligado' : 'Desligado';
    }
    linha?.querySelectorAll('button[data-acao]').forEach((botao) => {
      const desejaLigar = botao.dataset.acao === 'on';
      botao.disabled = Boolean(pendente) || atual === desejaLigar;
      botao.setAttribute('aria-label', `${botao.textContent} ${atuador.nome}`);
    });
  }
  if (conhecidos === 0) el.resumoAcoes.textContent = 'Sem estados recebidos do simulador MQTT.';
  else el.resumoAcoes.textContent = `${ligados} ligado(s) · ${desligados} desligado(s)${conhecidos < ATUADORES.length ? ` · ${ATUADORES.length - conhecidos} sem estado` : ''}${pendencias.size > 0 ? ' · aguardando MQTT' : ''}`;
  document.querySelectorAll('[data-cenario]').forEach((botao) => {
    botao.classList.toggle('ativo', estado.cenario === botao.dataset.cenario);
  });
}

function atualizarConexao(situacao) {
  el.pontoBroker.className = 'ponto';
  if (situacao === 'online') {
    el.pontoBroker.classList.add('online');
    el.textoBroker.textContent = 'broker conectado · dados ao vivo';
    if (estado.exaustor === null) el.resumoAcoes.textContent = 'Broker conectado; aguardando o estado dos equipamentos...';
    registrarLog('Conectado ao broker MQTT.', 'ok');
  } else if (situacao === 'reconectando') {
    el.pontoBroker.classList.add('instavel');
    el.textoBroker.textContent = 'reconectando ao broker...';
    registrarLog('Reconectando ao broker MQTT...', 'warn');
  } else {
    el.textoBroker.textContent = 'sem conexão com o broker';
    el.resumoAcoes.textContent = 'Broker offline. Os estados exibidos podem estar desatualizados.';
    registrarLog('Conexão com broker perdida.', 'erro');
  }
}

function confirmarAcaoSensivel(atuador, ligar) {
  if (!ligar || !atuador.sensivel) return true;
  const duracao = atuador.key === 'alimentador_peixes' ? 'até 1 minuto' : 'até o limite de segurança configurado';
  return window.confirm(`Confirma ligar ${atuador.nome.toLowerCase()} ${duracao}?`);
}

function enviarAtuador(atuador, ligar) {
  if (estado[atuador.key] === ligar) {
    const msg = `${atuador.nome} já está ${ligar ? 'ligado' : 'desligado'}.`;
    el.resumoAcoes.textContent = msg;
    registrarLog(msg, 'warn');
    return false;
  }
  if (servicoComandos.obterPendencias().has(atuador.key)) {
    const msg = `Aguarde a confirmação MQTT de ${atuador.nome.toLowerCase()} antes de enviar outro comando.`;
    el.resumoAcoes.textContent = msg;
    registrarLog(msg, 'warn');
    return false;
  }
  if (!confirmarAcaoSensivel(atuador, ligar)) {
    registrarLog(`Ação cancelada: ${ligar ? 'ligar' : 'desligar'} ${atuador.nome.toLowerCase()}.`, 'warn');
    return false;
  }
  const resultado = servicoComandos.solicitar(atuador, ligar);
  if (!resultado.sucesso && resultado.motivo === 'broker_offline') {
    el.textoBroker.textContent = 'sem conexão - comando não enviado';
    registrarLog(`Falha ao enviar comando para ${atuador.nome}: broker offline.`, 'erro');
    return false;
  }
  if (!resultado.sucesso && resultado.motivo === 'comando_pendente') {
    el.resumoAcoes.textContent = `Aguarde a confirmação MQTT de ${atuador.nome.toLowerCase()} antes de enviar outro comando.`;
    return false;
  }
  if (resultado.sucesso) registrarLog(`Comando enviado: ${ligar ? 'ligar' : 'desligar'} ${atuador.nome.toLowerCase()}.`, 'info');
  return resultado.sucesso;
}

const rotulosEstado = {
  temperatura: 'Temperatura', umidade: 'Umidade do ar', umidadeSolo: 'Umidade do solo',
  luminosidade: 'Luminosidade', cenario: 'Cenário', online: 'Estação',
  exaustor: 'Exaustor', irrigacao: 'Irrigação', iluminacao: 'Iluminação',
  aerador_lago: 'Aerador do lago', alimentador_peixes: 'Alimentador de peixes', bomba_lago: 'Bomba do lago',
  inversor_solar: 'Inversor solar',
};
const { publicar, fechar } = conectarMQTT({
  onConexao: atualizarConexao,
  onEstado: (parcial) => {
    const alteracoes = store.dispatch(parcial);
    if (Object.keys(alteracoes).length === 0) return;
    estado = store.getSnapshot();
    servicoComandos?.confirmar(alteracoes);

    for (const [chave, valor] of Object.entries(alteracoes)) {
      if (chave === 'ajustesAtivos') continue;
      const nome = rotulosEstado[chave] || null;
      if (!nome) continue;
      if (typeof valor === 'boolean') registrarLog(`${nome}: ${valor ? 'ligado' : 'desligado'}.`, 'ok');
      else if (chave === 'cenario') registrarLog(`Cenário alterado para "${valor}".`, 'info');
      else if (chave === 'online') registrarLog(`Estação ${valor ? 'online' : 'offline'}.`, valor ? 'ok' : 'erro');
    }

    if (Object.hasOwn(alteracoes, 'ajustesAtivos')) {
      document.querySelectorAll('[data-ajuste]').forEach((input) => { delete input.dataset.alterado; });
      const ativos = Object.keys(estado.ajustesAtivos || {}).length;
      el.ajusteStatus.textContent = ativos ? 'Ajustes ativos no simulador.' : 'Simulação restaurada aos valores dinâmicos.';
      registrarLog(ativos ? `Ajustes do simulador ativos (${ativos}).` : 'Simulação restaurada aos valores dinâmicos.', 'info');
    }
    fazenda.aplicarEstado(alteracoes);
    atualizarLeituras();
    atualizarBotoes();
  },
});

servicoComandos = criarServicoComandosAtuadores({
  publicar,
  obterEstado: () => estado,
  aoMudarPendencias: () => atualizarBotoes(),
  aoExpirar: (atuador) => {
    el.resumoAcoes.textContent = `Sem retorno MQTT para ${atuador.nome}. Confira o simulador e tente novamente.`;
  },
});

construirBotoesCenarios();
const voz = criarControladorDeVoz({
  obterEstado: () => estado,
  campos: CAMPOS_AJUSTE,
  cenarios: CENARIOS,
  atuadores: ATUADORES,
  comandos: COMANDOS,
  publicar,
  solicitarAtuador: enviarAtuador,
});

document.querySelectorAll('[data-cenario]').forEach((botao) => {
  botao.addEventListener('click', () => {
    if (!publicar(COMANDOS.cenario, botao.dataset.cenario)) el.textoBroker.textContent = 'sem conexão — cenário não enviado';
  });
});

document.getElementById('aplicar-ajustes').addEventListener('click', () => {
  const ajustes = {};
  document.querySelectorAll('[data-ajuste][data-alterado="true"]').forEach((input) => {
    ajustes[input.dataset.ajuste] = Number(input.value);
  });
  if (!Object.keys(ajustes).length) {
    el.ajusteStatus.textContent = 'Mova ao menos um controle antes de aplicar.';
    return;
  }
  if (publicar(COMANDOS.ajustes, JSON.stringify(ajustes))) {
    el.ajusteStatus.textContent = `${Object.keys(ajustes).length} ajuste(s) enviado(s) ao simulador MQTT.`;
  } else el.ajusteStatus.textContent = 'Sem conexão com o broker; ajustes não enviados.';
});

document.getElementById('limpar-ajustes').addEventListener('click', () => {
  if (!publicar(COMANDOS.ajustes, JSON.stringify({ limpar: true }))) {
    el.ajusteStatus.textContent = 'Sem conexão com o broker; solicitação não enviada.';
    return;
  }
  el.ajusteStatus.textContent = 'Solicitando restauração dos valores dinâmicos…';
});

document.querySelectorAll('[data-alternar-painel]').forEach((botao) => {
  const painel = botao.closest('.painel-lateral');
  const nome = botao.dataset.alternarPainel;
  const titulo = nome === 'leituras' ? 'Estufa e canteiro' : nome === 'dominios' ? 'Outros domínios' : 'Ações e estado dos equipamentos';
  botao.addEventListener('click', () => {
    const ocultar = !painel.classList.contains('oculto');
    painel.classList.toggle('oculto', ocultar);
    botao.textContent = ocultar ? 'Exibir' : 'Ocultar';
    botao.setAttribute('aria-expanded', String(!ocultar));
    botao.setAttribute('aria-label', `${ocultar ? 'Exibir' : 'Ocultar'} ${titulo}`);
  });
});

construirMetricas();
construirAjustes();
construirBotoesAtuadores();
atualizarLeituras();
atualizarBotoes();
atualizarConexao('offline');

window.addEventListener('pagehide', () => {
  voz.destruir();
  servicoComandos.limpar();
  fechar();
  fazenda.destruir();
}, { once: true });

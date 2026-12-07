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
  hud: document.querySelector('.hud'),
  temperatura: document.getElementById('temperatura'),
  umidade: document.getElementById('umidade'),
  umidadeSolo: document.getElementById('umidade-solo'),
  luminosidade: document.getElementById('luminosidade'),
  barraTemperatura: document.getElementById('barra-temperatura'),
  barraUmidade: document.getElementById('barra-umidade'),
  barraSolo: document.getElementById('barra-solo'),
  barraLuminosidade: document.getElementById('barra-luminosidade'),
  graficoConteudo: document.getElementById('grafico-conteudo'),
  graficoVazio: document.getElementById('grafico-vazio'),
  graficoMetrica: document.getElementById('grafico-metrica'),
  graficoTitulo: document.getElementById('grafico-titulo'),
  graficoValor: document.getElementById('grafico-valor'),
  graficoUnidade: document.getElementById('grafico-unidade'),
  graficoLegendaNome: document.getElementById('grafico-legenda-nome'),
  pontoBroker: document.getElementById('ponto-broker'),
  textoBroker: document.getElementById('texto-broker'),
  resumoAcoes: document.getElementById('resumo-acoes'),
  dominios: document.getElementById('telemetria-dominios'),
  ajustes: document.getElementById('ajustes-simulador'),
  ajusteStatus: document.getElementById('ajuste-status'),
  logs: document.getElementById('painel-logs'),
  logsVazio: document.getElementById('logs-vazio'),
  statusWhatsApp: document.getElementById('whatsapp-status'),
  pontoWhatsApp: document.getElementById('ponto-whatsapp'),
  textoWhatsApp: document.getElementById('texto-whatsapp'),
  dialogWhatsApp: document.getElementById('whatsapp-dialog'),
  mensagemWhatsApp: document.getElementById('whatsapp-mensagem'),
  qrWhatsApp: document.getElementById('whatsapp-qr'),
  ajudaWhatsApp: document.getElementById('whatsapp-ajuda'),
  painelLogs: document.querySelector('[data-painel="logs"]'),
  alternarArraste: document.getElementById('alternar-arraste'),
  alternarLogs: document.getElementById('alternar-logs'),
};

const LOG_MAX = 80;
const PREFERENCIAS_LAYOUT = 'fazenda3d:preferencias-paineis:v1';
const nomesPaineis = ['leituras', 'graficos', 'dominios', 'acoes', 'logs'];
const paineis = new Map(nomesPaineis.map((nome) => [nome, document.querySelector(`[data-painel="${nome}"]`)]));
const CAMPOS_GRAFICO = CAMPOS_AJUSTE.filter((campo) => ['temperatura', 'umidade', 'umidade_solo', 'luminosidade'].includes(campo.key));
const historicoLeituras = new Map(CAMPOS_GRAFICO.map((campo) => [campo.key, []]));
const HISTORICO_MAX = 1200;
let campoGraficoAtual = 'temperatura';
let intervaloGraficoMs = 15 * 60 * 1000;
let preferenciasLayout = lerPreferenciasLayout();
let arrasteAtual = null;
let maiorZIndexPainel = 4;
const logs = [];

function lerPreferenciasLayout() {
  try {
    const salvas = JSON.parse(localStorage.getItem(PREFERENCIAS_LAYOUT) || '{}');
    return {
      flutuante: salvas.flutuante === true,
      logs: salvas.logs === true,
      posicoes: salvas.posicoes && typeof salvas.posicoes === 'object' ? salvas.posicoes : {},
    };
  } catch {
    return { flutuante: false, logs: false, posicoes: {} };
  }
}

function salvarPreferenciasLayout() {
  try { localStorage.setItem(PREFERENCIAS_LAYOUT, JSON.stringify(preferenciasLayout)); } catch { /* armazenamento opcional */ }
}

function renderizarQrTerminal(representacao) {
  el.qrWhatsApp.replaceChildren();
  if (!representacao) return;

  const pre = document.createElement('pre');
  const fragmento = document.createDocumentFragment();
  let fundo = '#fff';
  let fundoTrecho = fundo;
  let texto = '';
  const descarregarTexto = () => {
    if (!texto) return;
    const trecho = document.createElement('span');
    trecho.style.backgroundColor = fundoTrecho;
    trecho.textContent = texto;
    fragmento.append(trecho);
    texto = '';
  };

  for (let i = 0; i < representacao.length;) {
    if (representacao[i] === '\u001b') {
      const codigo = representacao.slice(i).match(/^\u001b\[([\d;]*)m/);
      if (codigo) {
        descarregarTexto();
        for (const valor of codigo[1].split(';').map(Number)) {
          if (valor === 0) fundo = '#fff';
          if (valor === 40 || valor === 100) fundo = '#111';
          if (valor === 47 || valor === 107) fundo = '#fff';
        }
        fundoTrecho = fundo;
        i += codigo[0].length;
        continue;
      }
    }
    texto += representacao[i];
    i += 1;
  }
  descarregarTexto();
  pre.append(fragmento);
  el.qrWhatsApp.append(pre);
}

function abrirDialogWhatsApp(aberto) {
  el.dialogWhatsApp.hidden = !aberto;
  el.statusWhatsApp.setAttribute('aria-expanded', String(aberto));
  if (aberto) document.getElementById('fechar-whatsapp').focus();
  else el.statusWhatsApp.focus();
}

let dialogWhatsAppDispensado = false;
let ultimoStatusWhatsApp = null;

function atualizarStatusWhatsApp(dados = {}) {
  const status = dados.status || 'desconhecido';
  const rotulos = {
    conectado: 'WhatsApp conectado', aguardando_qr: 'WhatsApp: ler QR Code',
    autenticando: 'WhatsApp: autenticando', inicializando: 'WhatsApp: iniciando',
    offline: 'WhatsApp: bot offline', desconectado: 'WhatsApp desconectado',
    falha: 'WhatsApp: falha de autenticação',
  };
  el.textoWhatsApp.textContent = rotulos[status] || 'WhatsApp: sem status';
  el.pontoWhatsApp.className = `ponto ${status === 'conectado' ? 'online' : ['aguardando_qr', 'autenticando', 'inicializando'].includes(status) ? 'instavel' : ''}`;
  el.mensagemWhatsApp.textContent = dados.mensagem || 'Status do bot ainda não recebido.';
  renderizarQrTerminal(status === 'aguardando_qr' && typeof dados.qr === 'string' ? dados.qr : null);
  el.ajudaWhatsApp.hidden = Boolean(dados.qr) || status === 'conectado';
  if (!dados.qr && status !== 'conectado') {
    el.ajudaWhatsApp.textContent = 'Inicie o bot WhatsApp. Quando ele publicar o QR pelo MQTT, o código aparecerá aqui.';
  }
  if (status !== ultimoStatusWhatsApp) {
    if (status === 'conectado') registrarLog('WhatsApp conectado.', 'ok');
    else if (status === 'aguardando_qr') registrarLog('WhatsApp aguardando leitura do QR Code.', 'warn');
    else if (['offline', 'desconectado', 'falha'].includes(status)) registrarLog(`WhatsApp: ${dados.mensagem || status}.`, 'erro');
    ultimoStatusWhatsApp = status;
  }

  if (!dialogWhatsAppDispensado && (status === 'aguardando_qr' || ['offline', 'desconectado', 'falha'].includes(status))) {
    abrirDialogWhatsApp(true);
  } else if (status === 'conectado') {
    dialogWhatsAppDispensado = false;
    abrirDialogWhatsApp(false);
  }
}

el.statusWhatsApp.addEventListener('click', () => {
  dialogWhatsAppDispensado = false;
  abrirDialogWhatsApp(true);
});
const dispensarDialogWhatsApp = () => {
  dialogWhatsAppDispensado = true;
  abrirDialogWhatsApp(false);
};
document.getElementById('fechar-whatsapp').addEventListener('click', dispensarDialogWhatsApp);
el.dialogWhatsApp.addEventListener('click', (evento) => {
  if (evento.target === el.dialogWhatsApp) dispensarDialogWhatsApp();
});
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !el.dialogWhatsApp.hidden) dispensarDialogWhatsApp();
});

function limitarPosicao(x, y, painel) {
  const largura = painel.getBoundingClientRect().width || Math.min(370, window.innerWidth - 20);
  const altura = painel.getBoundingClientRect().height || 220;
  return {
    x: Math.max(10, Math.min(x, window.innerWidth - largura - 10)),
    y: Math.max(10, Math.min(y, window.innerHeight - Math.min(altura, window.innerHeight - 20) - 10)),
  };
}

function definirPosicaoPainel(painel, x, y) {
  const posicao = limitarPosicao(x, y, painel);
  painel.style.left = `${posicao.x}px`;
  painel.style.top = `${posicao.y}px`;
  painel.style.right = 'auto';
  painel.style.bottom = 'auto';
  return posicao;
}

function ativarModoFlutuante(ativar) {
  if (ativar) {
    const geometriaInicial = new Map([...paineis].map(([nome, painel]) => [nome, painel.getBoundingClientRect()]));
    el.hud.classList.add('modo-flutuante');
    for (const [indice, [nome, painel]] of [...paineis].entries()) {
      if (!painel || painel.hidden) continue;
      const retangulo = geometriaInicial.get(nome);
      const salva = preferenciasLayout.posicoes[nome];
      const xPadrao = nome === 'acoes' || nome === 'logs' ? window.innerWidth - Math.min(retangulo.width || 370, 390) - 18 : retangulo.left;
      const yPadrao = retangulo.height ? retangulo.top : 92 + indice * 28;
      const posicao = definirPosicaoPainel(painel, Number(salva?.x ?? xPadrao), Number(salva?.y ?? yPadrao));
      painel.style.width = `${Math.min(retangulo.width || 370, window.innerWidth - 20)}px`;
      preferenciasLayout.posicoes[nome] = posicao;
    }
  } else {
    el.hud.classList.remove('modo-flutuante');
    for (const painel of paineis.values()) {
      if (!painel) continue;
      painel.classList.remove('arrastando');
      painel.style.removeProperty('left');
      painel.style.removeProperty('top');
      painel.style.removeProperty('right');
      painel.style.removeProperty('bottom');
      painel.style.removeProperty('width');
      painel.style.removeProperty('z-index');
    }
    arrasteAtual = null;
  }
  preferenciasLayout.flutuante = ativar;
  el.alternarArraste.setAttribute('aria-pressed', String(ativar));
  el.alternarArraste.textContent = ativar ? 'Modo flutuante ativo · arraste pelos títulos' : 'Permitir arrastar painéis';
  salvarPreferenciasLayout();
}

function definirVisibilidadeLogs(mostrar) {
  el.painelLogs.hidden = !mostrar;
  preferenciasLayout.logs = mostrar;
  el.alternarLogs.setAttribute('aria-pressed', String(mostrar));
  el.alternarLogs.textContent = mostrar ? 'Ocultar logs' : 'Mostrar logs';
  if (mostrar && el.hud.classList.contains('modo-flutuante') && !preferenciasLayout.posicoes.logs) {
    const painel = el.painelLogs;
    const posicao = definirPosicaoPainel(painel, window.innerWidth - Math.min(370, window.innerWidth - 20) - 18, Math.max(90, window.innerHeight * 0.48));
    painel.style.width = `${Math.min(370, window.innerWidth - 20)}px`;
    preferenciasLayout.posicoes.logs = posicao;
  }
  salvarPreferenciasLayout();
}

function restaurarLayoutPadrao() {
  ativarModoFlutuante(false);
  preferenciasLayout.posicoes = {};
  definirVisibilidadeLogs(false);
  for (const painel of paineis.values()) {
    painel?.classList.remove('oculto');
    painel?.querySelectorAll('[data-alternar-painel]').forEach((botao) => {
      botao.textContent = 'Ocultar';
      botao.setAttribute('aria-expanded', 'true');
    });
  }
  document.querySelectorAll('.intervalos [data-intervalo]').forEach((botao) => {
    botao.setAttribute('aria-pressed', String(Number(botao.dataset.intervalo) === intervaloGraficoMs));
  });
  salvarPreferenciasLayout();
}

function configurarArrastePaineis() {
  for (const painel of paineis.values()) {
    const alca = painel?.querySelector('.cabecalho-acoes .titulo');
    if (!alca) continue;
    alca.tabIndex = 0;
    alca.setAttribute('aria-label', `${alca.textContent.trim()}. No modo flutuante, arraste para mover.`);
    alca.addEventListener('pointerdown', (evento) => {
      if (!el.hud.classList.contains('modo-flutuante') || evento.button !== 0) return;
      const retangulo = painel.getBoundingClientRect();
      arrasteAtual = { painel, alca, pointerId: evento.pointerId, offsetX: evento.clientX - retangulo.left, offsetY: evento.clientY - retangulo.top };
      painel.style.zIndex = String(++maiorZIndexPainel);
      painel.classList.add('arrastando');
      alca.setPointerCapture(evento.pointerId);
      evento.preventDefault();
    });
    alca.addEventListener('keydown', (evento) => {
      if (!el.hud.classList.contains('modo-flutuante') || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(evento.key)) return;
      evento.preventDefault();
      const retangulo = painel.getBoundingClientRect();
      const passo = evento.shiftKey ? 30 : 10;
      const dx = evento.key === 'ArrowLeft' ? -passo : evento.key === 'ArrowRight' ? passo : 0;
      const dy = evento.key === 'ArrowUp' ? -passo : evento.key === 'ArrowDown' ? passo : 0;
      preferenciasLayout.posicoes[painel.dataset.painel] = definirPosicaoPainel(painel, retangulo.left + dx, retangulo.top + dy);
      salvarPreferenciasLayout();
    });
  }

  window.addEventListener('pointermove', (evento) => {
    if (!arrasteAtual || evento.pointerId !== arrasteAtual.pointerId) return;
    const { painel, offsetX, offsetY } = arrasteAtual;
    preferenciasLayout.posicoes[painel.dataset.painel] = definirPosicaoPainel(painel, evento.clientX - offsetX, evento.clientY - offsetY);
  });
  window.addEventListener('pointerup', (evento) => {
    if (!arrasteAtual || evento.pointerId !== arrasteAtual.pointerId) return;
    arrasteAtual.painel.classList.remove('arrastando');
    arrasteAtual = null;
    salvarPreferenciasLayout();
  });
  window.addEventListener('resize', () => {
    if (!el.hud.classList.contains('modo-flutuante')) return;
    for (const painel of paineis.values()) {
      if (!painel || painel.hidden) continue;
      const retangulo = painel.getBoundingClientRect();
      preferenciasLayout.posicoes[painel.dataset.painel] = definirPosicaoPainel(painel, retangulo.left, retangulo.top);
    }
    salvarPreferenciasLayout();
  });
}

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

function registrarAmostrasGrafico(parcial) {
  const agora = Date.now();
  for (const campo of CAMPOS_GRAFICO) {
    if (!Object.hasOwn(parcial, campo.stateKey) && !Object.hasOwn(parcial, 'ajustesAtivos')) continue;
    const valor = campoAtual(campo);
    if (valor === null || valor === undefined || !Number.isFinite(Number(valor))) continue;
    const pontos = historicoLeituras.get(campo.key);
    pontos.push({ tempo: agora, valor: Number(valor) });
    if (pontos.length > HISTORICO_MAX) pontos.splice(0, pontos.length - HISTORICO_MAX);
  }
}

function criarNoGrafico(nome, atributos = {}, texto = null) {
  const no = document.createElementNS('http://www.w3.org/2000/svg', nome);
  for (const [chave, valor] of Object.entries(atributos)) no.setAttribute(chave, String(valor));
  if (texto !== null) no.textContent = texto;
  return no;
}

function rotuloHorario(tempo, incluirData = false) {
  return new Date(tempo).toLocaleString('pt-BR', incluirData
    ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
}

function renderizarGrafico() {
  if (!el.graficoConteudo) return;
  const campo = CAMPOS_GRAFICO.find((item) => item.key === campoGraficoAtual) || CAMPOS_GRAFICO[0];
  const valorAtual = campoAtual(campo);
  const nomeZona = campo.zoneId === 'canteiro-1' ? 'Canteiro 01' : 'Estufa';
  el.graficoTitulo.textContent = `${campo.label} · ${nomeZona}`;
  el.graficoValor.textContent = formatar(valorAtual, campo.decimais);
  el.graficoUnidade.textContent = campo.unit;
  el.graficoLegendaNome.textContent = campo.label;
  document.getElementById('grafico-svg')?.setAttribute('aria-label', `Gráfico de ${campo.label.toLowerCase()} nos últimos ${intervaloGraficoMs >= 24 * 60 * 60 * 1000 ? '24 horas' : intervaloGraficoMs >= 60 * 60 * 1000 ? '60 minutos' : '15 minutos'}`);

  const limite = Date.now() - intervaloGraficoMs;
  const amostras = (historicoLeituras.get(campo.key) || []).filter((ponto) => ponto.tempo >= limite);
  const passoAmostragem = Math.max(1, Math.ceil(amostras.length / 160));
  const pontos = amostras.filter((ponto, indice) => indice === 0 || indice === amostras.length - 1 || indice % passoAmostragem === 0);
  el.graficoVazio.hidden = pontos.length > 0;
  el.graficoConteudo.replaceChildren();

  const largura = 640;
  const altura = 190;
  const margem = { esquerda: 58, direita: 18, topo: 13, base: 27 };
  const larguraPlot = largura - margem.esquerda - margem.direita;
  const alturaPlot = altura - margem.topo - margem.base;
  let minimo = pontos.length ? Math.min(...pontos.map((ponto) => ponto.valor)) : 0;
  let maximo = pontos.length ? Math.max(...pontos.map((ponto) => ponto.valor)) : 100;
  const amplitude = maximo - minimo;
  const folga = amplitude > 0 ? amplitude * 0.14 : Math.max(Math.abs(maximo) * 0.12, 1);
  minimo -= folga;
  maximo += folga;
  if (minimo < 0 && campo.min >= 0) minimo = 0;
  if (minimo === maximo) maximo = minimo + 1;

  for (let indice = 0; indice <= 3; indice += 1) {
    const fracao = indice / 3;
    const y = margem.topo + alturaPlot * fracao;
    const valorEixo = maximo - (maximo - minimo) * fracao;
    el.graficoConteudo.append(
      criarNoGrafico('line', { x1: margem.esquerda, x2: largura - margem.direita, y1: y, y2: y, class: 'grid-line' }),
      criarNoGrafico('text', { x: margem.esquerda - 9, y: y + 3, 'text-anchor': 'end' }, formatar(valorEixo, campo.decimais)),
    );
  }
  el.graficoConteudo.append(criarNoGrafico('line', {
    x1: margem.esquerda, x2: largura - margem.direita,
    y1: altura - margem.base, y2: altura - margem.base, class: 'axis-line',
  }));

  if (!pontos.length) return;
  const primeiroTempo = pontos[0].tempo;
  const ultimoTempo = pontos[pontos.length - 1].tempo;
  const duracao = Math.max(1, ultimoTempo - primeiroTempo);
  const coordenadas = pontos.map((ponto, indice) => ({
    ...ponto,
    x: pontos.length === 1 ? margem.esquerda + larguraPlot / 2 : margem.esquerda + ((ponto.tempo - primeiroTempo) / duracao) * larguraPlot,
    y: margem.topo + ((maximo - ponto.valor) / (maximo - minimo)) * alturaPlot,
    indice,
  }));
  const trilha = coordenadas.map((ponto, indice) => `${indice ? 'L' : 'M'}${ponto.x.toFixed(2)},${ponto.y.toFixed(2)}`).join(' ');
  const baseY = altura - margem.base;
  const area = `${trilha} L${coordenadas[coordenadas.length - 1].x.toFixed(2)},${baseY} L${coordenadas[0].x.toFixed(2)},${baseY} Z`;
  el.graficoConteudo.append(
    criarNoGrafico('path', { d: area, class: 'chart-area' }),
    criarNoGrafico('path', { d: trilha, class: 'chart-line' }),
  );
  for (const ponto of coordenadas) {
    const circulo = criarNoGrafico('circle', { cx: ponto.x, cy: ponto.y, r: pontos.length === 1 ? 4.5 : 3.2, class: 'chart-point' });
    circulo.append(criarNoGrafico('title', {}, `${rotuloHorario(ponto.tempo, intervaloGraficoMs >= 60 * 60 * 1000)} · ${formatar(ponto.valor, campo.decimais)} ${campo.unit}`));
    el.graficoConteudo.append(circulo);
  }
  el.graficoConteudo.append(
    criarNoGrafico('text', { x: margem.esquerda, y: altura - 7, 'text-anchor': 'start' }, rotuloHorario(primeiroTempo, intervaloGraficoMs >= 24 * 60 * 60 * 1000)),
    criarNoGrafico('text', { x: largura - margem.direita, y: altura - 7, 'text-anchor': 'end' }, rotuloHorario(ultimoTempo, intervaloGraficoMs >= 24 * 60 * 60 * 1000)),
  );
}

function selecionarMetricaGrafico(chave) {
  if (!CAMPOS_GRAFICO.some((campo) => campo.key === chave)) return;
  campoGraficoAtual = chave;
  el.graficoMetrica.value = chave;
  document.querySelectorAll('[data-chart-metric]').forEach((botao) => {
    botao.setAttribute('aria-pressed', String(botao.dataset.chartMetric === chave));
  });
  renderizarGrafico();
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
  el.barraLuminosidade.style.width = `${clampPercentual(estado.luminosidade, 0, 120000)}%`;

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
  renderizarGrafico();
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

function atualizarConexao(situacao, detalhe = {}) {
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
    el.pontoWhatsApp.className = 'ponto instavel';
    el.textoWhatsApp.textContent = 'WhatsApp: aguardando MQTT';
    el.mensagemWhatsApp.textContent = 'Tentando reconectar ao broker. O QR ficará disponível quando a conexão MQTT voltar.';
    renderizarQrTerminal(null);
  } else {
    el.textoBroker.textContent = 'sem conexão com o broker';
    el.resumoAcoes.textContent = 'Broker offline. Os estados exibidos podem estar desatualizados.';
    registrarLog('Conexão com broker perdida.', 'erro');
    el.pontoWhatsApp.className = 'ponto';
    el.textoWhatsApp.textContent = 'WhatsApp: MQTT offline';
    el.mensagemWhatsApp.textContent = `Sem conexão com o broker; status e QR não podem ser atualizados. ${detalhe.mensagem || ''}`.trim();
    el.ajudaWhatsApp.hidden = false;
    el.ajudaWhatsApp.textContent = 'Confira no .env do farm3d se VITE_MQTT_WS_URL aponta para o broker acessível pelo navegador (padrão ws://localhost:9001) e se usuário/senha coincidem com o Mosquitto. Depois reinicie o Vite.';
    renderizarQrTerminal(null);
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
  onWhatsAppStatus: atualizarStatusWhatsApp,
  onEstado: (parcial) => {
    const alteracoes = store.dispatch(parcial);
    if (Object.keys(alteracoes).length > 0) estado = store.getSnapshot();
    registrarAmostrasGrafico(parcial);
    if (Object.keys(alteracoes).length === 0) {
      renderizarGrafico();
      return;
    }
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
  const titulo = nome === 'leituras' ? 'Estufa e canteiro'
    : nome === 'graficos' ? 'Tendência dos sensores'
    : nome === 'dominios' ? 'Outros domínios'
      : nome === 'logs' ? 'Logs'
        : 'Ações e estado dos equipamentos';
  botao.addEventListener('click', () => {
    const ocultar = !painel.classList.contains('oculto');
    painel.classList.toggle('oculto', ocultar);
    botao.textContent = ocultar ? 'Exibir' : 'Ocultar';
    botao.setAttribute('aria-expanded', String(!ocultar));
    botao.setAttribute('aria-label', `${ocultar ? 'Exibir' : 'Ocultar'} ${titulo}`);
  });
});

el.graficoMetrica.addEventListener('change', () => selecionarMetricaGrafico(el.graficoMetrica.value));
document.querySelectorAll('[data-chart-metric]').forEach((botao) => {
  botao.addEventListener('click', () => selecionarMetricaGrafico(botao.dataset.chartMetric));
});
document.querySelectorAll('[data-intervalo]').forEach((botao) => {
  botao.addEventListener('click', () => {
    intervaloGraficoMs = Number(botao.dataset.intervalo);
    document.querySelectorAll('[data-intervalo]').forEach((opcao) => {
      opcao.setAttribute('aria-pressed', String(opcao === botao));
    });
    renderizarGrafico();
  });
});

el.alternarArraste.addEventListener('click', () => {
  ativarModoFlutuante(!el.hud.classList.contains('modo-flutuante'));
  if (el.hud.classList.contains('modo-flutuante')) registrarLog('Modo flutuante ativado. Arraste os painéis pelo título.', 'info');
  else registrarLog('Disposição padrão dos painéis restaurada.', 'info');
});
el.alternarLogs.addEventListener('click', () => definirVisibilidadeLogs(el.painelLogs.hidden));
document.getElementById('restaurar-layout').addEventListener('click', restaurarLayoutPadrao);
configurarArrastePaineis();
definirVisibilidadeLogs(preferenciasLayout.logs);
ativarModoFlutuante(preferenciasLayout.flutuante);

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

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LAYOUT_FAZENDA } from './domain/farm-layout.js';

/**
 * Gemeo digital 3D da estufa.
 *
 * A classe nao sabe nada de MQTT: recebe `aplicarEstado({...})` e anima a cena.
 * Cada valor do broker tem uma consequencia visual concreta:
 *   - umidade do solo  -> cor da terra, murcha das plantas
 *   - temperatura      -> cor do ceu, intensidade e cor do sol
 *   - irrigacao        -> aspersores ligados
 *   - exaustor         -> helice girando
 *   - iluminacao       -> luminarias acesas
 *   - estacao offline  -> cena apagada/acinzentada
 */

const ESTUFA = LAYOUT_FAZENDA.setores.estufa;
const MEIA_LARGURA = ESTUFA.dimensoes.largura / 2; // eixo X
const MEIA_PROFUNDIDADE = ESTUFA.dimensoes.profundidade / 2; // eixo Z
const ALTURA_PAREDE = ESTUFA.dimensoes.alturaParede;
const ALTURA_CUMEEIRA = ESTUFA.dimensoes.alturaCumeeira;

const CORES = {
  ceuFrio: new THREE.Color(0x7bb3df),
  ceuQuente: new THREE.Color(0xf2a55f),
  baseCeuFrio: new THREE.Color(0xdcecdf),
  baseCeuQuente: new THREE.Color(0xffd9a8),
  terraUmida: new THREE.Color(0x4a3626),
  terraSeca: new THREE.Color(0x8d7455),
  gramaViva: new THREE.Color(0x6f8d45),
  gramaSeca: new THREE.Color(0xa89a62),
  solNeutro: new THREE.Color(0xfff6e8),
  solQuente: new THREE.Color(0xffb066),
  folhaViva: new THREE.Color(0x67a63a),
  folhaSeca: new THREE.Color(0xa8a03a),
  cinza: new THREE.Color(0x59636b),
  aguaClara: new THREE.Color(0x3a96b8),
  aguaVerde: new THREE.Color(0x6a8f4e),
};

const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

function materialSolido(cor, extras = {}) {
  return new THREE.MeshStandardMaterial({ color: cor, roughness: 0.85, metalness: 0.05, ...extras });
}

export class Fazenda3D {
  constructor(container) {
    this.container = container;
    this.estado = {
      temperatura: 24,
      umidade: 60,
      umidadeSolo: 55,
      luminosidade: 14000,
      exaustor: false,
      irrigacao: false,
      iluminacao: false,
      oxigenioDissolvido: 7.4,
      temperaturaAgua: 23.5,
      nivelAgua: 142,
      algas: 16,
      geracaoSolar: 0,
      bovinos_total: 24,
      online: true,
      cenario: 'normal',
    };
    this.suave = { solo: 0.55, calor: 0.35, luz: 0, irrigacao: 0 };
    this.plantas = [];
    this.aspersores = [];
    this.luminarias = [];
    this.relogio = new THREE.Clock();
    this.executando = false;
    this.frameId = null;
    this.destruido = false;

    this.criarRenderer();
    this.criarCena();
    this.criarCeu();
    this.criarLuzes();
    this.criarTerreno();
    this.criarEstufa();
    this.criarCanteiros();
    this.criarExaustor();
    this.criarLuminarias();
    this.criarAspersores();
    this.criarRebanho();
    this.criarLago();
    this.criarPaineisSolares();
    this.criarArvores();

    this.controls.target.set(0, 1.1, 0);
    this.controls.update();

    this.aoRedimensionar = () => this.redimensionar();
    if (typeof ResizeObserver !== 'undefined') {
      this.observadorTamanho = new ResizeObserver(this.aoRedimensionar);
      this.observadorTamanho.observe(this.container);
    } else {
      window.addEventListener('resize', this.aoRedimensionar);
    }
    this.aplicarEstado({}); // sincroniza cores iniciais
  }

  // -------------------------------------------------------------------------
  // Infraestrutura
  // -------------------------------------------------------------------------
  criarRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(Math.max(1, this.container.clientWidth), Math.max(1, this.container.clientHeight));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);
  }

  criarCena() {
    this.cena = new THREE.Scene();
    this.cena.fog = new THREE.Fog(0xdfe9f2, 45, 130);
    const largura = Math.max(1, this.container.clientWidth);
    const altura = Math.max(1, this.container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(
      45,
      largura / altura,
      0.1,
      600,
    );
    this.camera.position.set(16, 11.5, 19);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 48;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
  }

  criarCeu() {
    const geometria = new THREE.SphereGeometry(260, 32, 16);
    this.materialCeu = new THREE.ShaderMaterial({
      uniforms: {
        topo: { value: CORES.ceuFrio.clone() },
        base: { value: CORES.baseCeuFrio.clone() },
        offset: { value: 30 },
        exponent: { value: 0.7 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPosicaoMundo;
        void main() {
          vec4 mundo = modelMatrix * vec4(position, 1.0);
          vPosicaoMundo = mundo.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topo;
        uniform vec3 base;
        uniform float offset;
        uniform float exponent;
        varying vec3 vPosicaoMundo;
        void main() {
          float h = normalize(vPosicaoMundo + vec3(0.0, offset, 0.0)).y;
          float mistura = pow(max(h, 0.0), exponent);
          gl_FragColor = vec4(mix(base, topo, mistura), 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.cena.add(new THREE.Mesh(geometria, this.materialCeu));

    // Nuvens simples para dar profundidade ao cenário.
    this.nuvens = new THREE.Group();
    const matNuvem = new THREE.MeshStandardMaterial({ color: 0xf4f8f2, roughness: 1, transparent: true, opacity: 0.82 });
    const configs = [
      [-28, 22, -42, 1.0], [10, 24, -55, 1.3], [42, 20, -30, 0.9], [-52, 26, -10, 1.1], [58, 23, -58, 1.4],
    ];
    for (const [x, y, z, s] of configs) {
      const nuvem = new THREE.Group();
      for (const [dx, dy, dz, rx, ry, rz] of [[0,0,0,2.8,1.2,1.8], [2.2,0.2,0.4,2.1,1,1.5], [-2.4,0.1,-0.2,2.2,0.95,1.4], [0.8,-0.2,1.1,1.6,0.8,1.2]]) {
        const parte = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), matNuvem);
        parte.scale.set(rx, ry, rz);
        parte.position.set(dx, dy, dz);
        nuvem.add(parte);
      }
      nuvem.position.set(x, y, z);
      nuvem.scale.setScalar(s);
      this.nuvens.add(nuvem);
    }
    this.cena.add(this.nuvens);
  }

  criarLuzes() {
    this.hemisferio = new THREE.HemisphereLight(0xcfe3ff, 0x62744a, 0.65);
    this.cena.add(this.hemisferio);

    this.sol = new THREE.DirectionalLight(0xfff3e0, 1.15);
    this.sol.position.set(20, 26, 14);
    this.sol.castShadow = true;
    this.sol.shadow.mapSize.set(2048, 2048);
    this.sol.shadow.camera.near = 1;
    this.sol.shadow.camera.far = 90;
    this.sol.shadow.camera.left = -28;
    this.sol.shadow.camera.right = 28;
    this.sol.shadow.camera.top = 28;
    this.sol.shadow.camera.bottom = -28;
    this.sol.shadow.bias = -0.0008;
    this.cena.add(this.sol);
  }

  // -------------------------------------------------------------------------
  // Terreno e vegetacao de fundo
  // -------------------------------------------------------------------------
  criarTerreno() {
    this.materialTerreno = materialSolido(CORES.gramaViva.clone(), { roughness: 1 });
    const terreno = new THREE.Mesh(
      new THREE.PlaneGeometry(LAYOUT_FAZENDA.terreno.dimensoes.largura, LAYOUT_FAZENDA.terreno.dimensoes.profundidade),
      this.materialTerreno,
    );
    terreno.rotation.x = -Math.PI / 2;
    terreno.receiveShadow = true;
    this.cena.add(terreno);

    // Caminho de terra batida
    const caminho = new THREE.Mesh(
      new THREE.PlaneGeometry(LAYOUT_FAZENDA.terreno.caminho.largura, LAYOUT_FAZENDA.terreno.caminho.comprimento),
      materialSolido(0x9c8b67, { roughness: 1 }),
    );
    caminho.rotation.x = -Math.PI / 2;
    caminho.position.set(...LAYOUT_FAZENDA.terreno.caminho.posicao);
    caminho.receiveShadow = true;
    this.cena.add(caminho);
  }

  criarArvores() {
    const posicoes = LAYOUT_FAZENDA.terreno.arvores;

    for (const [indice, [x, z]] of posicoes.entries()) {
      const arvore = new THREE.Group();
      arvore.userData.assetId = `arvore-${String(indice + 1).padStart(2, '0')}`;
      const tronco = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.24, 1.6, 7),
        materialSolido(0x6b4a2f),
      );
      tronco.position.y = 0.8;
      tronco.castShadow = true;

      const copa = new THREE.Mesh(
        new THREE.ConeGeometry(1.35, 3.4, 9),
        materialSolido(0x406b32, { roughness: 1 }),
      );
      copa.position.y = 3;
      copa.castShadow = true;

      arvore.add(tronco, copa);
      arvore.position.set(x, 0, z);
      arvore.rotation.y = Math.random() * Math.PI;
      this.cena.add(arvore);
    }
  }

  // -------------------------------------------------------------------------
  // Estufa
  // -------------------------------------------------------------------------
  criarEstufa() {
    const grupo = new THREE.Group();
    grupo.userData.assetId = ESTUFA.id;
    grupo.position.set(...ESTUFA.posicao);

    const materialEstrutura = materialSolido(0x93a0a8, { metalness: 0.65, roughness: 0.35 });
    const materialVidro = new THREE.MeshPhysicalMaterial({
      color: 0xbfe3f0,
      transparent: true,
      opacity: 0.16,
      roughness: 0.05,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const caixa = (largura, altura, profundidade, material, x, y, z, sombra = true) => {
      const malha = new THREE.Mesh(new THREE.BoxGeometry(largura, altura, profundidade), material);
      malha.position.set(x, y, z);
      malha.castShadow = sombra;
      malha.receiveShadow = sombra;
      grupo.add(malha);
      return malha;
    };

    // Laje
    caixa(MEIA_LARGURA * 2 + 0.8, 0.16, MEIA_PROFUNDIDADE * 2 + 0.8, materialSolido(0x9a9a8c), 0, 0.08, 0);

    // Paredes de vidro
    caixa(MEIA_LARGURA * 2, ALTURA_PAREDE, 0.06, materialVidro, 0, ALTURA_PAREDE / 2, MEIA_PROFUNDIDADE, false);
    caixa(MEIA_LARGURA * 2, ALTURA_PAREDE, 0.06, materialVidro, 0, ALTURA_PAREDE / 2, -MEIA_PROFUNDIDADE, false);
    caixa(0.06, ALTURA_PAREDE, MEIA_PROFUNDIDADE * 2, materialVidro, MEIA_LARGURA, ALTURA_PAREDE / 2, 0, false);
    caixa(0.06, ALTURA_PAREDE, MEIA_PROFUNDIDADE * 2, materialVidro, -MEIA_LARGURA, ALTURA_PAREDE / 2, 0, false);

    // Telhado em duas aguas
    const comprimentoAgua = Math.hypot(MEIA_LARGURA, ALTURA_CUMEEIRA);
    const angulo = Math.atan2(ALTURA_CUMEEIRA, MEIA_LARGURA);

    const aguaEsquerda = new THREE.Mesh(
      new THREE.BoxGeometry(comprimentoAgua, 0.05, MEIA_PROFUNDIDADE * 2),
      materialVidro,
    );
    aguaEsquerda.position.set(-MEIA_LARGURA / 2, ALTURA_PAREDE + ALTURA_CUMEEIRA / 2, 0);
    aguaEsquerda.rotation.z = angulo;
    grupo.add(aguaEsquerda);

    const aguaDireita = new THREE.Mesh(
      new THREE.BoxGeometry(comprimentoAgua, 0.05, MEIA_PROFUNDIDADE * 2),
      materialVidro,
    );
    aguaDireita.position.set(MEIA_LARGURA / 2, ALTURA_PAREDE + ALTURA_CUMEEIRA / 2, 0);
    aguaDireita.rotation.z = -angulo;
    grupo.add(aguaDireita);

    // Pilares verticais
    const xPilares = [-MEIA_LARGURA, MEIA_LARGURA];
    const zPilares = [-MEIA_PROFUNDIDADE, 0, MEIA_PROFUNDIDADE];
    for (const x of xPilares) {
      for (const z of zPilares) {
        caixa(0.14, ALTURA_PAREDE, 0.14, materialEstrutura, x, ALTURA_PAREDE / 2, z);
      }
    }
    // Cumeeira e travessas
    caixa(MEIA_LARGURA * 2 + 0.2, 0.12, 0.12, materialEstrutura, 0, ALTURA_PAREDE, -MEIA_PROFUNDIDADE);
    caixa(MEIA_LARGURA * 2 + 0.2, 0.12, 0.12, materialEstrutura, 0, ALTURA_PAREDE, MEIA_PROFUNDIDADE);
    caixa(0.12, 0.12, MEIA_PROFUNDIDADE * 2, materialEstrutura, 0, ALTURA_PAREDE + ALTURA_CUMEEIRA, 0);

    this.cena.add(grupo);
    this.estufa = grupo;
  }

  criarCanteiros() {
    this.materialSolo = materialSolido(CORES.terraUmida.clone(), { roughness: 1 });
    const { canteiros } = ESTUFA;

    for (const [indiceCanteiro, z] of canteiros.posicoesZ.entries()) {
      const canteiro = new THREE.Mesh(
        new THREE.BoxGeometry(canteiros.largura, 0.5, canteiros.profundidade),
        this.materialSolo,
      );
      canteiro.userData.assetId = `${canteiros.prefixoId}-${indiceCanteiro + 1}`;
      canteiro.position.set(0, 0.33, z);
      canteiro.castShadow = true;
      canteiro.receiveShadow = true;
      this.estufa.add(canteiro);

      // Bordas de madeira
      for (const deslocamento of [-0.88, 0.88]) {
        const borda = new THREE.Mesh(
          new THREE.BoxGeometry(11.2, 0.22, 0.08),
          materialSolido(0x8a6a45),
        );
        borda.position.set(0, 0.6, z + deslocamento);
        borda.castShadow = true;
        this.estufa.add(borda);
      }

      // Plantas
      for (let i = 0; i < canteiros.quantidadePlantasPorLinha; i += 1) {
        this.criarPlanta(indiceCanteiro, z, i);
      }
    }
  }

  criarPlanta(indiceCanteiro, z, indices) {
    const x = ESTUFA.canteiros.inicioPlantasX + indices * ESTUFA.canteiros.espacamentoPlantasX;
    const planta = new THREE.Group();

    const caule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.05, 0.72, 6),
      materialSolido(0x4d7c2a),
    );
    caule.position.y = 0.36;
    caule.castShadow = true;

    const materialFolha = materialSolido(CORES.folhaViva.clone(), { roughness: 0.9 });
    for (let i = 0; i < 3; i += 1) {
      const folha = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.62, 5), materialFolha);
      folha.position.y = 0.62 + i * 0.06;
      folha.rotation.z = Math.PI * 0.5 * (i % 2 === 0 ? 1 : -1) * 0.65;
      folha.rotation.y = i * 2.1;
      folha.castShadow = true;
      planta.add(folha);
    }

    if (Math.random() > 0.55) {
      const fruto = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 8),
        materialSolido(0xd9503c, { roughness: 0.55 }),
      );
      fruto.position.set(0.2, 0.78, 0.08);
      fruto.castShadow = true;
      planta.add(fruto);
    }

    planta.position.set(x, 0.58, z + (Math.random() - 0.5) * 0.5);
    planta.userData = {
      assetId: `${ESTUFA.canteiros.prefixoId}-${indiceCanteiro + 1}-planta-${indices + 1}`,
      fase: Math.random() * Math.PI * 2,
      inclinacao: Math.random() > 0.5 ? 1 : -1,
      materialFolha,
    };
    this.estufa.add(planta);
    this.plantas.push(planta);
  }

  // -------------------------------------------------------------------------
  // Atuadores visiveis
  // -------------------------------------------------------------------------
  criarExaustor() {
    const grupo = new THREE.Group();
    grupo.userData.assetId = ESTUFA.exaustor.id;
    // Montado na face frontal, que fica no campo de visão inicial da câmera.
    grupo.position.set(...ESTUFA.exaustor.posicao);

    this.materialAroExaustor = materialSolido(0x7d8891, {
      metalness: 0.7,
      roughness: 0.3,
      emissive: 0x17341b,
      emissiveIntensity: 0.05,
    });
    const aro = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.06, 10, 28),
      this.materialAroExaustor,
    );
    grupo.add(aro);

    const carcaça = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.14, 28, 1, true),
      materialSolido(0x5c666e, { metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }),
    );
    carcaça.rotation.x = Math.PI / 2;
    grupo.add(carcaça);

    this.rotorExaustor = new THREE.Group();
    for (let i = 0; i < 4; i += 1) {
      const pa = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.2, 0.04),
        materialSolido(0xb9c3ca, { metalness: 0.4, roughness: 0.5 }),
      );
      pa.position.set(0.26, 0, 0);
      pa.rotation.z = (i * Math.PI) / 2;
      const suporte = new THREE.Group();
      suporte.add(pa);
      suporte.rotation.z = (i * Math.PI) / 2;
      this.rotorExaustor.add(suporte);
    }
    const eixo = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 12, 10),
      materialSolido(0x39424a, { metalness: 0.6 }),
    );
    this.rotorExaustor.add(eixo);
    this.rotorExaustor.position.z = 0.02;
    grupo.add(this.rotorExaustor);

    const materialLed = new THREE.MeshStandardMaterial({
      color: 0x354239,
      emissive: 0x8bc34a,
      emissiveIntensity: 0.02,
      roughness: 0.35,
    });
    this.ledExaustor = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), materialLed);
    this.ledExaustor.position.set(0.48, 0.48, 0.08);
    grupo.add(this.ledExaustor);

    this.estufa.add(grupo);
  }

  criarLuminarias() {
    const luminarias = ESTUFA.luminarias;

    for (const [indice, z] of luminarias.posicoesZ.entries()) {
      const materialLampada = new THREE.MeshStandardMaterial({
        color: 0x2f3a31,
        emissive: new THREE.Color(0xfff2c4),
        emissiveIntensity: 0,
        roughness: 0.6,
      });

      const luminaria = new THREE.Mesh(new THREE.BoxGeometry(luminarias.comprimento, 0.14, 0.4), materialLampada);
      luminaria.userData.assetId = `${luminarias.prefixoId}-${indice + 1}`;
      luminaria.position.set(0, ALTURA_PAREDE - 0.35, z);
      luminaria.castShadow = false;
      this.estufa.add(luminaria);

      const luz = new THREE.PointLight(0xfff0c9, 0, 14, 2);
      luz.position.set(0, ALTURA_PAREDE - 0.7, z);
      this.estufa.add(luz);

      this.luminarias.push({ material: materialLampada, luz });
    }
  }

  criarAspersores() {
    const irrigacao = ESTUFA.irrigacao;

    for (const [indice, z] of irrigacao.posicoesZ.entries()) {
      const cano = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, irrigacao.comprimentoCano, 8),
        materialSolido(0x8fa6b2, { metalness: 0.6, roughness: 0.4 }),
      );
      cano.rotation.z = Math.PI / 2;
      cano.position.set(0, 1.75, z);
      this.estufa.add(cano);

      const quantidade = 160;
      const posicoes = new Float32Array(quantidade * 3);
      const velocidades = new Float32Array(quantidade);

      for (let i = 0; i < quantidade; i += 1) {
        posicoes[i * 3] = -5 + Math.random() * 10;
        posicoes[i * 3 + 1] = 1.6 - Math.random() * 1.1;
        posicoes[i * 3 + 2] = z + (Math.random() - 0.5) * 1.4;
        velocidades[i] = 0.9 + Math.random() * 1.4;
      }

      const geometria = new THREE.BufferGeometry();
      geometria.setAttribute('position', new THREE.BufferAttribute(posicoes, 3));

      const material = new THREE.PointsMaterial({
        color: 0x8fd3f4,
        size: 0.075,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });

      const particulas = new THREE.Points(geometria, material);
      particulas.userData.assetId = `${irrigacao.prefixoId}-${indice + 1}`;
      particulas.visible = false;
      this.estufa.add(particulas);
      this.aspersores.push({ particulas, velocidades, baseY: 1.6, z });
    }
  }

  criarRebanho() {
    this.rebanho = new THREE.Group();
    this.rebanho.userData.assetId = LAYOUT_FAZENDA.setores.pastagem.id;
    const pelagem = materialSolido(0xf0eee4, { roughness: 0.96 });
    const manchas = materialSolido(0x30343a, { roughness: 0.9 });
    const focinho = materialSolido(0xd99a8c, { roughness: 0.9 });
    const perna = materialSolido(0x51463c, { roughness: 0.95 });

    const criarVaca = (bovino) => {
      const vaca = new THREE.Group();
      vaca.userData.assetId = bovino.id;
      const corpo = new THREE.Mesh(new THREE.SphereGeometry(0.78, 16, 12), pelagem);
      corpo.scale.set(1.35, 0.78, 0.72);
      corpo.position.y = 1.1;
      corpo.castShadow = true;
      vaca.add(corpo);

      for (const [sx, sz, tamanho] of [[-0.45, 0.48, 0.25], [0.28, 0.55, 0.2], [0.42, -0.45, 0.23]]) {
        const mancha = new THREE.Mesh(new THREE.SphereGeometry(tamanho, 10, 8), manchas);
        mancha.scale.set(1, 0.65, 0.18);
        mancha.position.set(sx, 1.25, sz);
        mancha.castShadow = true;
        vaca.add(mancha);
      }

      for (const px of [-0.72, 0.65]) {
        for (const pz of [-0.34, 0.34]) {
          const pernaMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.78, 8), perna);
          pernaMesh.position.set(px, 0.47, pz);
          pernaMesh.castShadow = true;
          vaca.add(pernaMesh);
        }
      }

      const cabeca = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), pelagem);
      cabeca.position.set(1.0, 1.35, 0);
      cabeca.castShadow = true;
      vaca.add(cabeca);
      const focinhoMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), focinho);
      focinhoMesh.scale.set(1.1, 0.7, 0.8);
      focinhoMesh.position.set(1.26, 1.22, 0);
      vaca.add(focinhoMesh);

      for (const ez of [-0.15, 0.15]) {
        const olho = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), manchas);
        olho.position.set(1.18, 1.43, ez);
        vaca.add(olho);
        const orelha = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), pelagem);
        orelha.scale.set(1.5, 0.45, 0.7);
        orelha.position.set(0.85, 1.52, ez * 2.3);
        vaca.add(orelha);
      }

      vaca.position.set(...bovino.posicao);
      vaca.scale.setScalar(bovino.escala);
      vaca.rotation.y = bovino.rotacao;
      this.rebanho.add(vaca);
    };

    for (const bovino of LAYOUT_FAZENDA.setores.pastagem.bovinos) criarVaca(bovino);

    this.cena.add(this.rebanho);
  }

  criarLago() {
    const lago = new THREE.Group();
    const setorLago = LAYOUT_FAZENDA.setores.lago;
    lago.userData.assetId = setorLago.id;
    const margem = new THREE.Mesh(
      new THREE.BoxGeometry(...setorLago.dimensoes.margem),
      materialSolido(0x756246, { roughness: 1 }),
    );
    margem.position.y = 0.2;
    margem.receiveShadow = true;
    lago.add(margem);

    const materialAgua = new THREE.MeshPhysicalMaterial({
      color: 0x3586a5,
      roughness: 0.18,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
      clearcoat: 0.75,
      clearcoatRoughness: 0.12,
    });
    const agua = new THREE.Mesh(new THREE.BoxGeometry(...setorLago.dimensoes.agua), materialAgua);
    agua.position.y = 0.48;
    agua.receiveShadow = true;
    lago.add(agua);

    const ondasBomba = new THREE.Group();
    for (let i = 0; i < 3; i += 1) {
      const onda = new THREE.Mesh(
        new THREE.TorusGeometry(0.4 + i * 0.18, 0.018, 6, 32),
        new THREE.MeshBasicMaterial({ color: 0x9be7ff, transparent: true, opacity: 0.65 - i * 0.12 }),
      );
      onda.rotation.x = -Math.PI / 2;
      onda.position.set(-2.1, 0.6, 0.15);
      onda.userData.fase = i / 3;
      ondasBomba.add(onda);
    }
    ondasBomba.visible = false;
    lago.add(ondasBomba);

    this.peixes = [];
    const peixeMaterial = materialSolido(0xe4b04b, { metalness: 0.1, roughness: 0.55 });
    for (let i = 0; i < 5; i += 1) {
      const peixe = new THREE.Group();
      const corpo = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), peixeMaterial);
      corpo.scale.set(1.55, 0.58, 0.72);
      peixe.add(corpo);
      const cauda = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 4), peixeMaterial);
      cauda.rotation.z = Math.PI / 2;
      cauda.position.x = -0.3;
      peixe.add(cauda);
      peixe.position.set(-2.4 + i * 1.05, 0.62, i % 2 ? -1.2 : 1.1);
      peixe.userData.fase = i * 1.3;
      lago.add(peixe);
      this.peixes.push(peixe);
    }

    const quantidadeBolhas = 42;
    const posicoesBolhas = new Float32Array(quantidadeBolhas * 3);
    const velocidadesBolhas = new Float32Array(quantidadeBolhas);
    for (let i = 0; i < quantidadeBolhas; i += 1) {
      posicoesBolhas[i * 3] = -2.8 + Math.random() * 5.6;
      posicoesBolhas[i * 3 + 1] = 0.52 + Math.random() * 0.8;
      posicoesBolhas[i * 3 + 2] = -1.9 + Math.random() * 3.8;
      velocidadesBolhas[i] = 0.18 + Math.random() * 0.45;
    }
    const geometriaBolhas = new THREE.BufferGeometry();
    geometriaBolhas.setAttribute('position', new THREE.BufferAttribute(posicoesBolhas, 3));
    const bolhas = new THREE.Points(geometriaBolhas, new THREE.PointsMaterial({
      color: 0xc8f3ff,
      size: 0.075,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }));
    bolhas.visible = false;
    lago.add(bolhas);

    // Alimentador visível na margem, com partículas de ração durante a ação.
    const alimentador = new THREE.Group();
    const baseAlimentador = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.8, 0.5), materialSolido(0x555f59, { metalness: 0.35 }));
    baseAlimentador.position.y = 0.62;
    alimentador.add(baseAlimentador);
    const reservatorio = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 0.62, 8), materialSolido(0xb98e50));
    reservatorio.position.y = 1.32;
    alimentador.add(reservatorio);
    const materialLedAlimentador = new THREE.MeshStandardMaterial({ color: 0x354239, emissive: 0xffc857, emissiveIntensity: 0.03 });
    const ledAlimentador = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), materialLedAlimentador);
    ledAlimentador.position.set(0.28, 0.75, 0.26);
    alimentador.add(ledAlimentador);
    alimentador.position.set(3.72, 0.35, -1.35);
    lago.add(alimentador);

    const quantidadeRacao = 14;
    const posicoesRacao = new Float32Array(quantidadeRacao * 3);
    const velocidadesRacao = new Float32Array(quantidadeRacao);
    for (let i = 0; i < quantidadeRacao; i += 1) {
      posicoesRacao[i * 3] = 2.8 + Math.random() * 0.55;
      posicoesRacao[i * 3 + 1] = 0.55 + Math.random() * 0.9;
      posicoesRacao[i * 3 + 2] = -1.55 + Math.random() * 0.6;
      velocidadesRacao[i] = 0.4 + Math.random() * 0.6;
    }
    const geometriaRacao = new THREE.BufferGeometry();
    geometriaRacao.setAttribute('position', new THREE.BufferAttribute(posicoesRacao, 3));
    const particulasRacao = new THREE.Points(geometriaRacao, new THREE.PointsMaterial({
      color: 0xffcf70,
      size: 0.11,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }));
    particulasRacao.visible = false;
    lago.add(particulasRacao);

    lago.position.set(...setorLago.posicao);
    this.cena.add(lago);
    this.lago = { grupo: lago, agua, materialAgua, bolhas, velocidadesBolhas, ondasBomba, alimentador, ledAlimentador, particulasRacao, velocidadesRacao };
  }

  criarPaineisSolares() {
    this.paineisSolares = new THREE.Group();
    const sistemaSolar = LAYOUT_FAZENDA.setores.energia;
    this.paineisSolares.userData.assetId = sistemaSolar.id;
    const estrutura = materialSolido(0x4f5961, { metalness: 0.75, roughness: 0.34 });
    const painel = new THREE.MeshPhysicalMaterial({
      color: 0x173c68,
      emissive: 0x0a1f37,
      roughness: 0.28,
      metalness: 0.58,
      clearcoat: 0.5,
    });
    this.superficiesSolares = [];
    for (let i = 0; i < sistemaSolar.paineis.quantidade; i += 1) {
      const grupo = new THREE.Group();
      grupo.userData.assetId = `${sistemaSolar.paineis.prefixoId}-${String(i + 1).padStart(2, '0')}`;
      const placa = new THREE.Mesh(new THREE.BoxGeometry(...sistemaSolar.paineis.dimensoes), painel);
      placa.rotation.x = -0.22;
      placa.position.y = 1.15;
      placa.castShadow = true;
      grupo.add(placa);
      const linha = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 6), estrutura);
      linha.rotation.z = Math.PI / 2;
      linha.position.y = 0.67;
      grupo.add(linha);
      const [inicioX, inicioY, inicioZ] = sistemaSolar.paineis.posicaoInicial;
      const [espacamentoX, espacamentoZ] = sistemaSolar.paineis.espacamento;
      grupo.position.set(inicioX + (i % sistemaSolar.paineis.colunas) * espacamentoX, inicioY, inicioZ + Math.floor(i / sistemaSolar.paineis.colunas) * espacamentoZ);
      this.paineisSolares.add(grupo);
      this.superficiesSolares.push(placa);
    }
    this.cena.add(this.paineisSolares);
  }

  // -------------------------------------------------------------------------
  // Estado
  // -------------------------------------------------------------------------
  aplicarEstado(parcial) {
    Object.assign(this.estado, parcial);
  }

  /** Normaliza 0..1 com base em faixas agronomicas. */
  normalizarSolo() {
    return limitar((this.estado.umidadeSolo - 8) / 62, 0, 1);
  }

  normalizarCalor() {
    return limitar((this.estado.temperatura - 14) / 24, 0, 1);
  }

  animar(dt) {
    const t = this.relogio.elapsedTime;
    const soloAlvo = this.normalizarSolo();
    const calorAlvo = this.normalizarCalor();
    const luzAlvo = this.estado.iluminacao ? 1 : 0;
    const irrigacaoAlvo = this.estado.irrigacao ? 1 : 0;

    this.suave.solo += (soloAlvo - this.suave.solo) * Math.min(1, dt * 2);
    this.suave.calor += (calorAlvo - this.suave.calor) * Math.min(1, dt * 1.2);
    this.suave.luz += (luzAlvo - this.suave.luz) * Math.min(1, dt * 5);
    this.suave.irrigacao += (irrigacaoAlvo - this.suave.irrigacao) * Math.min(1, dt * 6);

    const offline = !this.estado.online;
    const fatorOffline = offline ? 0.45 : 1;

    // Ceu e sol
    const topo = this.materialCeu.uniforms.topo.value;
    topo.lerpColors(CORES.ceuFrio, CORES.ceuQuente, this.suave.calor);
    if (offline) topo.lerp(CORES.cinza, 0.55);

    const baseCeu = this.materialCeu.uniforms.base.value;
    baseCeu.lerpColors(CORES.baseCeuFrio, CORES.baseCeuQuente, this.suave.calor);

    this.cena.fog.color.copy(baseCeu);
    this.sol.intensity = (0.85 + this.suave.calor * 1.25) * fatorOffline;
    this.sol.color.copy(CORES.solNeutro).lerp(CORES.solQuente, this.suave.calor);
    this.hemisferio.intensity = 0.62 * fatorOffline;

    // Solo
    this.materialSolo.color.copy(CORES.terraSeca).lerp(CORES.terraUmida, this.suave.solo);
    this.materialTerreno.color.copy(CORES.gramaSeca).lerp(CORES.gramaViva, 0.25 + this.suave.solo * 0.75);

    // Plantas: murcham com solo seco, balancam com o vento do exaustor
    const vigor = 0.55 + this.suave.solo * 0.45;
    const vento = this.estado.exaustor ? 0.13 : 0.035;

    for (const planta of this.plantas) {
      const { fase, inclinacao, materialFolha } = planta.userData;
      planta.scale.y = 0.72 + vigor * 0.38;
      planta.rotation.z = (1 - this.suave.solo) * 0.32 * inclinacao + Math.sin(t * 1.6 + fase) * vento;
      materialFolha.color.copy(CORES.folhaSeca).lerp(CORES.folhaViva, this.suave.solo);
    }

    // Exaustor
    if (this.rotorExaustor) {
      const exaustorLigado = Boolean(this.estado.exaustor);
      if (exaustorLigado) this.rotorExaustor.rotation.z += dt * 14;
      this.materialAroExaustor.emissiveIntensity = exaustorLigado ? 0.85 : 0.05;
      this.ledExaustor.material.emissiveIntensity = exaustorLigado ? 2.2 : 0.02;
    }

    // Luminarias
    for (const { material, luz } of this.luminarias) {
      material.emissiveIntensity = this.suave.luz * 3.2;
      luz.intensity = this.suave.luz * 9 * fatorOffline;
    }

    // Irrigacao
    for (const aspersor of this.aspersores) {
      const ativo = this.suave.irrigacao > 0.2;
      aspersor.particulas.visible = ativo;
      if (!ativo) continue;

      const posicoes = aspersor.particulas.geometry.attributes.position;
      const array = posicoes.array;
      for (let i = 0; i < aspersor.velocidades.length; i += 1) {
        array[i * 3 + 1] -= aspersor.velocidades[i] * dt;
        if (array[i * 3 + 1] < 0.45) {
          array[i * 3 + 1] = aspersor.baseY;
          array[i * 3] = -5 + Math.random() * 10;
          array[i * 3 + 2] = aspersor.z + (Math.random() - 0.5) * 1.4;
        }
      }
      posicoes.needsUpdate = true;
    }

    // Lago: cor responde ao indice de algas; nivel e oxigenacao acompanham MQTT.
    if (this.lago) {
      const algas = limitar((Number(this.estado.algas) || 0) / 100, 0, 1);
      const oxigenio = limitar((Number(this.estado.oxigenioDissolvido) || 0) / 10, 0, 1);
      this.lago.materialAgua.color.copy(CORES.aguaClara).lerp(CORES.aguaVerde, algas * 0.78);
      this.lago.materialAgua.opacity = 0.68 + oxigenio * 0.25;
      this.lago.agua.position.y = 0.36 + limitar((Number(this.estado.nivelAgua) || 142) / 500, 0, 1) * 0.28;
      for (const peixe of this.peixes) {
        peixe.position.y = this.lago.agua.position.y + 0.12 + Math.sin(t * 1.3 + peixe.userData.fase) * 0.035;
        peixe.rotation.y = Math.sin(t * 0.45 + peixe.userData.fase) * 0.2;
      }
      this.lago.bolhas.visible = Boolean(this.estado.aerador_lago);
      if (this.lago.bolhas.visible) {
        const posicoes = this.lago.bolhas.geometry.attributes.position;
        for (let i = 0; i < this.lago.velocidadesBolhas.length; i += 1) {
          posicoes.array[i * 3 + 1] += this.lago.velocidadesBolhas[i] * dt;
          if (posicoes.array[i * 3 + 1] > this.lago.agua.position.y + 0.32) {
            posicoes.array[i * 3 + 1] = 0.5;
            posicoes.array[i * 3] = -2.8 + Math.random() * 5.6;
            posicoes.array[i * 3 + 2] = -1.9 + Math.random() * 3.8;
          }
        }
        posicoes.needsUpdate = true;
      }
      const bombaLigada = Boolean(this.estado.bomba_lago);
      this.lago.ondasBomba.visible = bombaLigada;
      this.lago.ondasBomba.children.forEach((onda) => {
        const fase = (t * 0.55 + onda.userData.fase) % 1;
        onda.scale.setScalar(0.65 + fase * 1.2);
        onda.material.opacity = bombaLigada ? (1 - fase) * 0.65 : 0;
      });
      const alimentadorLigado = Boolean(this.estado.alimentador_peixes);
      this.lago.ledAlimentador.material.emissiveIntensity = alimentadorLigado ? 2 : 0.03;
      this.lago.particulasRacao.visible = alimentadorLigado;
      if (alimentadorLigado) {
        const posicoes = this.lago.particulasRacao.geometry.attributes.position;
        for (let i = 0; i < this.lago.velocidadesRacao.length; i += 1) {
          posicoes.array[i * 3 + 1] -= this.lago.velocidadesRacao[i] * dt;
          if (posicoes.array[i * 3 + 1] < this.lago.agua.position.y + 0.12) {
            posicoes.array[i * 3 + 1] = 1.45 + Math.random() * 0.35;
            posicoes.array[i * 3] = 2.8 + Math.random() * 0.55;
            posicoes.array[i * 3 + 2] = -1.55 + Math.random() * 0.6;
          }
        }
        posicoes.needsUpdate = true;
      }
    }

    // Geracao alta deixa os paineis mais luminosos no gemeo digital.
    const solar = limitar((Number(this.estado.geracaoSolar) || 0) / 7000, 0, 1);
    for (const placa of this.superficiesSolares || []) {
      placa.material.emissiveIntensity = 0.08 + solar * 0.85;
    }
    if (this.rebanho) this.rebanho.visible = Number(this.estado.bovinos_total) !== 0;
  }

  redimensionar() {
    const largura = this.container.clientWidth;
    const altura = this.container.clientHeight;
    if (largura <= 0 || altura <= 0 || this.destruido) return;
    this.camera.aspect = largura / altura;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(largura, altura);
  }

  iniciar() {
    if (this.executando || this.destruido) return;
    this.executando = true;
    const ciclo = () => {
      if (!this.executando) return;
      const dt = Math.min(this.relogio.getDelta(), 0.1);
      this.animar(dt);
      this.controls.update();
      this.renderer.render(this.cena, this.camera);
      this.frameId = requestAnimationFrame(ciclo);
    };
    this.frameId = requestAnimationFrame(ciclo);
  }

  destruir() {
    if (this.destruido) return;
    this.destruido = true;
    this.executando = false;
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.observadorTamanho?.disconnect();
    window.removeEventListener('resize', this.aoRedimensionar);
    this.controls.dispose();

    const geometrias = new Set();
    const materiais = new Set();
    this.cena.traverse((objeto) => {
      if (objeto.geometry) geometrias.add(objeto.geometry);
      const lista = Array.isArray(objeto.material) ? objeto.material : [objeto.material];
      for (const material of lista) if (material) materiais.add(material);
    });
    for (const geometria of geometrias) geometria.dispose();
    for (const material of materiais) material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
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
    this.criarCercas();
    this.criarEstufa();
    this.criarCanteiros();
    this.criarExaustor();
    this.criarLuminarias();
    this.criarAspersores();
    this.criarRebanho();
    this.criarLago();
    this.criarPaineisSolares();
    this.criarArvores();
    this.criarAmbienteExtra();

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
    // Skybox procedural (Three.js Sky) para horizonte/atmosfera realista.
    this.sky = new Sky();
    this.sky.scale.setScalar(450);
    this.cena.add(this.sky);
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = 6;
    skyUniforms['rayleigh'].value = 1.6;
    skyUniforms['mieCoefficient'].value = 0.0045;
    skyUniforms['mieDirectionalG'].value = 0.8;

    this.solSky = new THREE.Vector3();
    this.atualizarSky(0.35, false);

    // Nuvens simples para dar profundidade ao cenário.
    this.nuvens = new THREE.Group();
    this.materialNuvem = new THREE.MeshStandardMaterial({ color: 0xf4f8f2, roughness: 1, transparent: true, opacity: 0.82 });
    const configs = [
      [-28, 22, -42, 1.0], [10, 24, -55, 1.3], [42, 20, -30, 0.9], [-52, 26, -10, 1.1], [58, 23, -58, 1.4], [-5, 20, -68, 1.2],
    ];
    for (const [x, y, z, s] of configs) {
      const nuvem = new THREE.Group();
      for (const [dx, dy, dz, rx, ry, rz] of [[0,0,0,2.8,1.2,1.8], [2.2,0.2,0.4,2.1,1,1.5], [-2.4,0.1,-0.2,2.2,0.95,1.4], [0.8,-0.2,1.1,1.6,0.8,1.2]]) {
        const parte = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), this.materialNuvem);
        parte.scale.set(rx, ry, rz);
        parte.position.set(dx, dy, dz);
        parte.castShadow = false;
        nuvem.add(parte);
      }
      nuvem.position.set(x, y, z);
      nuvem.scale.setScalar(s);
      nuvem.userData = { baseX: x, fase: Math.random() * Math.PI * 2, vel: 0.15 + Math.random() * 0.08 };
      this.nuvens.add(nuvem);
    }
    this.cena.add(this.nuvens);
  }

  atualizarSky(calor, offline) {
    if (!this.sky) return;
    const phi = THREE.MathUtils.degToRad(88 - (1 - limitar(calor, 0, 1)) * 35); // mais calor = sol mais alto/duro
    const theta = THREE.MathUtils.degToRad(210);
    this.solSky.setFromSphericalCoords(1, phi, theta);
    const u = this.sky.material.uniforms;
    u['sunPosition'].value.copy(this.solSky);
    u['rayleigh'].value = offline ? 0.6 : 1.4 + calor * 0.4;
    u['turbidity'].value = offline ? 2 : 5 + calor * 6;
    u['mieCoefficient'].value = offline ? 0.002 : 0.004 + calor * 0.004;
  }

  criarLuzes() {
    this.hemisferio = new THREE.HemisphereLight(0xd7ecff, 0x5f7a4a, 0.72);
    this.cena.add(this.hemisferio);

    this.sol = new THREE.DirectionalLight(0xfff3e0, 1.2);
    this.sol.position.set(20, 26, 14);
    this.sol.castShadow = true;
    this.sol.shadow.mapSize.set(2048, 2048);
    this.sol.shadow.camera.near = 1;
    this.sol.shadow.camera.far = 100;
    this.sol.shadow.camera.left = -32;
    this.sol.shadow.camera.right = 32;
    this.sol.shadow.camera.top = 32;
    this.sol.shadow.camera.bottom = -32;
    this.sol.shadow.bias = -0.0008;
    this.cena.add(this.sol);

    // Sol visível (reage a calor/cenário)
    const solGeo = new THREE.SphereGeometry(2.2, 20, 16);
    const solMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.95 });
    this.solMesh = new THREE.Mesh(solGeo, solMat);
    this.solMesh.position.copy(this.sol.position).multiplyScalar(2.2);
    this.cena.add(this.solMesh);

    const haloGeo = new THREE.SphereGeometry(3.4, 20, 16);
    this.haloMat = new THREE.MeshBasicMaterial({ color: 0xffd37a, transparent: true, opacity: 0.18 });
    this.haloSol = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloSol.position.copy(this.solMesh.position);
    this.cena.add(this.haloSol);

    this.luzQuente = new THREE.PointLight(0xffb36b, 0, 120, 2);
    this.luzQuente.position.set(0, 8, 0);
    this.cena.add(this.luzQuente);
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

    // Canteiro de flores decorativo (vida/ambiente)
    this.flores = new THREE.Group();
    const coresFlores = [0xf2c94c, 0xf299a3, 0xffffff, 0xffb36b];
    for (let i = 0; i < 28; i++) {
      const flor = new THREE.Group();
      const haste = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.35, 5), materialSolido(0x5f8f3a));
      haste.position.y = 0.18;
      flor.add(haste);
      const petalas = new THREE.Mesh(new THREE.CircleGeometry(0.07, 7), materialSolido(coresFlores[i % coresFlores.length], { roughness: 0.8 }));
      petalas.rotation.x = -Math.PI / 2 + (Math.random() - 0.5) * 0.4;
      petalas.position.y = 0.36;
      flor.add(petalas);
      const miolo = new THREE.Mesh(new THREE.CircleGeometry(0.025, 8), materialSolido(0xf6d365));
      miolo.rotation.x = petalas.rotation.x;
      miolo.position.y = 0.365;
      flor.add(miolo);
      flor.position.set(-8 + (i % 7) * 2.6 + (Math.random() - 0.5) * 0.8, 0, 4.8 + Math.floor(i / 7) * 0.9 + (Math.random() - 0.5) * 0.5);
      flor.userData = { fase: Math.random() * Math.PI * 2, baseY: flor.position.y };
      this.flores.add(flor);
    }
    this.cena.add(this.flores);
  }

  criarArvores() {
    const posicoes = LAYOUT_FAZENDA.terreno.arvores;
    this.arvores = [];

    for (const [indice, [x, z]] of posicoes.entries()) {
      const arvore = new THREE.Group();
      arvore.userData.assetId = `arvore-${String(indice + 1).padStart(2, '0')}`;
      const tronco = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.24, 1.7, 7),
        materialSolido(0x6b4a2f),
      );
      tronco.position.y = 0.85;
      tronco.castShadow = true;
      tronco.receiveShadow = true;

      const matCopa = materialSolido(0x4a7a3a, { roughness: 1 });
      const copa1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 0), matCopa);
      copa1.position.y = 2.6;
      copa1.scale.set(1, 0.95, 1);
      copa1.castShadow = true;
      const copa2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 0), matCopa);
      copa2.position.set(0.35, 3.35, -0.2);
      copa2.castShadow = true;
      const copa3 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 0), matCopa);
      copa3.position.set(-0.45, 3.15, 0.35);
      copa3.castShadow = true;

      arvore.add(tronco, copa1, copa2, copa3);
      arvore.position.set(x, 0, z);
      arvore.rotation.y = Math.random() * Math.PI;
      arvore.userData = { ...arvore.userData, fase: Math.random() * Math.PI * 2, baseRotZ: 0, baseScale: 0.9 + Math.random() * 0.25 };
      arvore.scale.setScalar(arvore.userData.baseScale);
      this.cena.add(arvore);
      this.arvores.push(arvore);
    }
  }

  criarCercas() {
    this.cercas = new THREE.Group();
    const madeira = materialSolido(0x8a6848, { roughness: 0.95 });
    const madeiraEscura = materialSolido(0x6f5238, { roughness: 0.95 });

    const criarPoste = (x, z) => {
      const poste = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.16), madeiraEscura);
      poste.position.set(x, 0.55, z);
      poste.castShadow = true;
      poste.receiveShadow = true;
      this.cercas.add(poste);
    };
    const criarTrilho = (x1, z1, x2, z2, y) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const comp = Math.hypot(dx, dz);
      const trilho = new THREE.Mesh(new THREE.BoxGeometry(comp, 0.1, 0.08), madeira);
      trilho.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
      trilho.rotation.y = Math.atan2(dz, dx);
      trilho.castShadow = true;
      trilho.receiveShadow = true;
      this.cercas.add(trilho);
    };
    const criarSegmentoCerca = (x1, z1, x2, z2, postes = 5) => {
      for (let i = 0; i <= postes; i++) {
        const t = i / postes;
        criarPoste(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t);
      }
      for (const y of [0.45, 0.8]) criarTrilho(x1, z1, x2, z2, y);
    };

    // Cerca do pasto/rebanho (aberta em direção à área interna)
    criarSegmentoCerca(-15.5, 5.5, -7.8, 5.5, 5);
    criarSegmentoCerca(-15.5, -5.5, -7.8, -5.5, 5);
    criarSegmentoCerca(-15.5, -5.5, -15.5, 5.5, 6);
    criarSegmentoCerca(-7.8, -5.5, -7.8, -1.2, 3);
    criarSegmentoCerca(-7.8, 1.2, -7.8, 5.5, 3);

    // Cerca menor ao redor do lago (afastada da estufa)
    criarSegmentoCerca(7.8, 5.7, 16.6, 5.7, 5);
    criarSegmentoCerca(7.8, -1.3, 16.6, -1.3, 5);
    criarSegmentoCerca(16.6, -1.3, 16.6, 5.7, 4);
    criarSegmentoCerca(7.8, -1.3, 7.8, 1.2, 2);
    criarSegmentoCerca(7.8, 3.1, 7.8, 5.7, 2);

    this.cena.add(this.cercas);
  }

  criarAmbienteExtra() {
    // Catavento simples (reage ao estado do exaustor/vento)
    this.catavento = new THREE.Group();
    const mastro = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.6, 8), materialSolido(0x9a9a9a, { metalness: 0.3, roughness: 0.6 }));
    mastro.position.y = 1.3;
    mastro.castShadow = true;
    this.catavento.add(mastro);
    this.rotorCatavento = new THREE.Group();
    this.rotorCatavento.position.set(0, 2.5, 0.12);
    const cubo = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), materialSolido(0xcfd6db, { metalness: 0.4, roughness: 0.4 }));
    this.rotorCatavento.add(cubo);
    for (let i = 0; i < 4; i++) {
      const pa = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.18, 0.03), materialSolido(i % 2 ? 0xf2eee8 : 0xd96c5a, { roughness: 0.7 }));
      pa.position.x = 0.42;
      const g = new THREE.Group();
      g.rotation.z = (Math.PI / 2) * i;
      g.add(pa);
      this.rotorCatavento.add(g);
    }
    this.catavento.add(this.rotorCatavento);
    this.catavento.position.set(6.2, 0, -10.5);
    this.cena.add(this.catavento);

    // Pássaros simples orbitando (ambiente vivo)
    this.passaros = new THREE.Group();
    const matPassaro = materialSolido(0x2f3a3a, { roughness: 0.8 });
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Group();
      const corpo = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), matPassaro);
      corpo.scale.set(1.4, 0.7, 0.8);
      p.add(corpo);
      const asaGeo = new THREE.BoxGeometry(0.34, 0.02, 0.1);
      const asaE = new THREE.Mesh(asaGeo, matPassaro); asaE.position.set(0, 0, -0.12);
      const asaD = new THREE.Mesh(asaGeo, matPassaro); asaD.position.set(0, 0, 0.12);
      p.add(asaE, asaD);
      p.userData = { fase: (i / 5) * Math.PI * 2, raio: 10 + i * 1.8, altura: 8 + (i % 3) * 0.8, vel: 0.25 + i * 0.03, asaE, asaD };
      this.passaros.add(p);
    }
    this.cena.add(this.passaros);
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

    this.vacas = [];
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

      const cabeca = new THREE.Group();
      cabeca.position.set(1.0, 1.35, 0);
      const cabecaMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), pelagem);
      cabecaMesh.castShadow = true;
      cabeca.add(cabecaMesh);
      const focinhoMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), focinho);
      focinhoMesh.scale.set(1.1, 0.7, 0.8);
      focinhoMesh.position.set(0.26, -0.13, 0);
      cabeca.add(focinhoMesh);
      for (const ez of [-0.15, 0.15]) {
        const olho = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), manchas);
        olho.position.set(0.18, 0.08, ez);
        cabeca.add(olho);
        const orelha = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), pelagem);
        orelha.scale.set(1.5, 0.45, 0.7);
        orelha.position.set(-0.15, 0.17, ez * 2.3);
        cabeca.add(orelha);
      }
      vaca.add(cabeca);

      vaca.position.set(...bovino.posicao);
      vaca.scale.setScalar(bovino.escala);
      vaca.rotation.y = bovino.rotacao;
      vaca.userData = { ...vaca.userData, fase: Math.random() * Math.PI * 2, baseY: bovino.posicao[1], cabeca };
      this.rebanho.add(vaca);
      this.vacas.push(vaca);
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
    const base = limitar((this.estado.umidadeSolo - 8) / 62, 0, 1);
    const cenario = String(this.estado.cenario || 'normal');
    if (cenario === 'seca') return Math.min(base, 0.18);
    return base;
  }

  normalizarCalor() {
    const base = limitar((this.estado.temperatura - 14) / 24, 0, 1);
    const cenario = String(this.estado.cenario || 'normal');
    if (cenario === 'onda_calor') return Math.max(base, 0.88);
    if (cenario === 'falha_sensor') return base * 0.6;
    return base;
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
    const ventoBase = this.estado.exaustor ? 0.22 : 0.06;

    // Céu/skybox e sol (reagem ao calor e ao estado online)
    this.atualizarSky(this.suave.calor, offline);
    const corNeblina = new THREE.Color().lerpColors(CORES.baseCeuFrio, CORES.baseCeuQuente, this.suave.calor);
    if (offline) corNeblina.lerp(CORES.cinza, 0.45);
    this.cena.fog.color.copy(corNeblina);
    if (this.cena.background && this.cena.background.isColor) this.cena.background.copy(corNeblina);

    const posSol = this.solSky ? this.solSky.clone().multiplyScalar(70) : new THREE.Vector3(20, 26, 14);
    this.sol.position.copy(posSol);
    this.sol.intensity = (0.95 + this.suave.calor * 1.3) * fatorOffline;
    this.sol.color.copy(CORES.solNeutro).lerp(CORES.solQuente, this.suave.calor);
    this.hemisferio.intensity = (0.58 + (1 - this.suave.calor) * 0.18) * fatorOffline;
    this.hemisferio.color.setHex(offline ? 0x9aa7b0 : 0xd7ecff);
    this.hemisferio.groundColor.setHex(offline ? 0x5b6358 : 0x5f7a4a);
    if (this.solMesh) {
      this.solMesh.position.copy(posSol);
      this.solMesh.material.color.copy(CORES.solNeutro).lerp(CORES.solQuente, this.suave.calor);
      this.solMesh.material.opacity = offline ? 0.25 : 0.95;
      this.solMesh.scale.setScalar(1 + this.suave.calor * 0.18);
    }
    if (this.haloSol) {
      this.haloSol.position.copy(posSol);
      this.haloSol.material.opacity = (offline ? 0.04 : 0.12 + this.suave.calor * 0.12);
      this.haloSol.scale.setScalar(1 + Math.sin(t * 0.8) * 0.03 + this.suave.calor * 0.15);
    }
    if (this.luzQuente) this.luzQuente.intensity = this.suave.calor * 1.2 * fatorOffline;

    // Nuvens: movimento lento
    if (this.nuvens) {
      this.nuvens.children.forEach((nuvem, i) => {
        const d = nuvem.userData || {};
        nuvem.position.x = (d.baseX ?? nuvem.position.x) + Math.sin(t * (d.vel || 0.2) + (d.fase || 0)) * 2.2;
        nuvem.position.y += Math.sin(t * 0.3 + i) * 0.0008;
      });
      if (this.materialNuvem) this.materialNuvem.opacity = offline ? 0.55 : 0.82;
    }

    // Solo
    this.materialSolo.color.copy(CORES.terraSeca).lerp(CORES.terraUmida, this.suave.solo);
    this.materialTerreno.color.copy(CORES.gramaSeca).lerp(CORES.gramaViva, 0.25 + this.suave.solo * 0.75);

    // Plantas: murcham com solo seco, balançam com o vento do exaustor
    const vigor = 0.55 + this.suave.solo * 0.45;
    const vento = this.estado.exaustor ? 0.13 : 0.035;

    for (const planta of this.plantas) {
      const { fase, inclinacao, materialFolha } = planta.userData;
      planta.scale.y = 0.72 + vigor * 0.38;
      planta.rotation.z = (1 - this.suave.solo) * 0.32 * inclinacao + Math.sin(t * (1.4 + ventoBase * 2) + fase) * (vento + ventoBase * 0.35);
      materialFolha.color.copy(CORES.folhaSeca).lerp(CORES.folhaViva, this.suave.solo);
    }

    // Flores decorativas balançam levemente
    if (this.flores) {
      this.flores.children.forEach((flor) => {
        flor.rotation.z = Math.sin(t * 1.2 + (flor.userData.fase || 0)) * (0.04 + ventoBase * 0.18);
        flor.rotation.x = Math.cos(t * 0.9 + (flor.userData.fase || 0)) * 0.03;
      });
    }

    // Árvores balançam com vento/cenário
    if (this.arvores) {
      for (const arvore of this.arvores) {
        const f = arvore.userData.fase || 0;
        arvore.rotation.z = Math.sin(t * 0.7 + f) * (0.012 + ventoBase * 0.05);
        arvore.rotation.x = Math.cos(t * 0.5 + f) * (0.008 + ventoBase * 0.03);
      }
    }

    // Catavento gira conforme "vento" (exaustor/atividade)
    if (this.rotorCatavento) {
      this.rotorCatavento.rotation.z += dt * (0.8 + (this.estado.exaustor ? 8 : 1.8) + ventoBase * 2);
      this.catavento.rotation.y = Math.sin(t * 0.25) * 0.2;
    }

    // Pássaros orbitando
    if (this.passaros) {
      this.passaros.children.forEach((p) => {
        const d = p.userData;
        const a = t * d.vel + d.fase;
        p.position.set(Math.cos(a) * d.raio, d.altura + Math.sin(t * 1.2 + d.fase) * 0.35, Math.sin(a) * d.raio * 0.55);
        p.rotation.y = -a + Math.PI / 2;
        const flap = Math.sin(t * 6 + d.fase) * 0.45;
        d.asaE.rotation.x = flap;
        d.asaD.rotation.x = -flap;
      });
    }

    // Rebanho: leve respiração/movimento de cabeça
    if (this.vacas) {
      for (const vaca of this.vacas) {
        const d = vaca.userData;
        vaca.position.y = (d.baseY || 0) + Math.sin(t * 1.2 + d.fase) * 0.015;
        if (d.cabeca) d.cabeca.rotation.y = Math.sin(t * 0.7 + d.fase) * 0.18;
        if (d.cabeca) d.cabeca.rotation.x = Math.sin(t * 0.9 + d.fase) * 0.04;
      }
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
        const f = peixe.userData.fase || 0;
        const raioX = 2.2 + (f % 1) * 0.5;
        const raioZ = 1.2 + ((f * 0.3) % 0.6);
        const ang = t * (0.35 + (f % 0.2)) + f;
        peixe.position.x = Math.cos(ang) * raioX - 0.2;
        peixe.position.z = Math.sin(ang) * raioZ;
        peixe.position.y = this.lago.agua.position.y + 0.12 + Math.sin(t * 1.6 + f) * 0.04;
        peixe.rotation.y = -ang + Math.PI;
        // leve nado da cauda
        if (peixe.children[1]) peixe.children[1].rotation.y = Math.sin(t * 8 + f) * 0.35;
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

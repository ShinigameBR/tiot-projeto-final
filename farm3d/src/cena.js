import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

const MEIA_LARGURA = 7; // eixo X
const MEIA_PROFUNDIDADE = 4.6; // eixo Z
const ALTURA_PAREDE = 2.9;
const ALTURA_CUMEEIRA = 1.7;

const CORES = {
  ceuFrio: new THREE.Color(0x6fa3d6),
  ceuQuente: new THREE.Color(0xf2a55f),
  baseCeuFrio: new THREE.Color(0xe4eef6),
  baseCeuQuente: new THREE.Color(0xffd9a8),
  terraUmida: new THREE.Color(0x4a3626),
  terraSeca: new THREE.Color(0x8d7455),
  gramaViva: new THREE.Color(0x6f8f4a),
  gramaSeca: new THREE.Color(0xa8965f),
  solNeutro: new THREE.Color(0xfff6e8),
  solQuente: new THREE.Color(0xffb066),
  folhaViva: new THREE.Color(0x5fa234),
  folhaSeca: new THREE.Color(0xa8a03a),
  cinza: new THREE.Color(0x59636b),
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
      online: true,
      cenario: 'normal',
    };
    this.suave = { solo: 0.55, calor: 0.35, luz: 0, irrigacao: 0 };
    this.plantas = [];
    this.aspersores = [];
    this.luminarias = [];
    this.relogio = new THREE.Clock();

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
    this.criarArvores();

    this.controls.target.set(0, 1.1, 0);
    this.controls.update();

    window.addEventListener('resize', () => this.redimensionar());
    this.aplicarEstado({}); // sincroniza cores iniciais
  }

  // -------------------------------------------------------------------------
  // Infraestrutura
  // -------------------------------------------------------------------------
  criarRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);
  }

  criarCena() {
    this.cena = new THREE.Scene();
    this.cena.fog = new THREE.Fog(0xdfe9f2, 45, 130);

    this.camera = new THREE.PerspectiveCamera(
      45,
      this.container.clientWidth / this.container.clientHeight,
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
    const terreno = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), this.materialTerreno);
    terreno.rotation.x = -Math.PI / 2;
    terreno.receiveShadow = true;
    this.cena.add(terreno);

    // Caminho de terra batida
    const caminho = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 46),
      materialSolido(0x9c8b67, { roughness: 1 }),
    );
    caminho.rotation.x = -Math.PI / 2;
    caminho.position.set(0, 0.01, -16);
    caminho.receiveShadow = true;
    this.cena.add(caminho);
  }

  criarArvores() {
    const posicoes = [
      [-16, -12], [-19, -2], [-14, 9], [16, -13], [19, -2], [15, 10], [-8, -18], [9, -19], [-22, 14],
    ];

    for (const [x, z] of posicoes) {
      const arvore = new THREE.Group();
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
    const zCanteiros = [-2.7, 0, 2.7];

    for (const z of zCanteiros) {
      const canteiro = new THREE.Mesh(
        new THREE.BoxGeometry(11, 0.5, 1.7),
        this.materialSolo,
      );
      canteiro.position.set(0, 0.33, z);
      canteiro.castShadow = true;
      canteiro.receiveShadow = true;
      this.cena.add(canteiro);

      // Bordas de madeira
      for (const deslocamento of [-0.88, 0.88]) {
        const borda = new THREE.Mesh(
          new THREE.BoxGeometry(11.2, 0.22, 0.08),
          materialSolido(0x8a6a45),
        );
        borda.position.set(0, 0.6, z + deslocamento);
        borda.castShadow = true;
        this.cena.add(borda);
      }

      // Plantas
      for (let i = 0; i < 9; i += 1) {
        this.criarPlanta(0, z, i);
      }
    }
  }

  criarPlanta(indiceCanteiro, z, indices) {
    const x = -4.8 + indices * 1.2;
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
      fase: Math.random() * Math.PI * 2,
      inclinacao: Math.random() > 0.5 ? 1 : -1,
      materialFolha,
    };
    this.cena.add(planta);
    this.plantas.push(planta);
  }

  // -------------------------------------------------------------------------
  // Atuadores visiveis
  // -------------------------------------------------------------------------
  criarExaustor() {
    const grupo = new THREE.Group();
    grupo.position.set(2.6, 2.05, -MEIA_PROFUNDIDADE - 0.12);

    const aro = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.06, 10, 28),
      materialSolido(0x7d8891, { metalness: 0.7, roughness: 0.3 }),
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

    this.cena.add(grupo);
  }

  criarLuminarias() {
    const zLuminarias = [-2.7, 0, 2.7];

    for (const z of zLuminarias) {
      const materialLampada = new THREE.MeshStandardMaterial({
        color: 0x2f3a31,
        emissive: new THREE.Color(0xfff2c4),
        emissiveIntensity: 0,
        roughness: 0.6,
      });

      const luminaria = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 0.4), materialLampada);
      luminaria.position.set(0, ALTURA_PAREDE - 0.35, z);
      luminaria.castShadow = false;
      this.cena.add(luminaria);

      const luz = new THREE.PointLight(0xfff0c9, 0, 14, 2);
      luz.position.set(0, ALTURA_PAREDE - 0.7, z);
      this.cena.add(luz);

      this.luminarias.push({ material: materialLampada, luz });
    }
  }

  criarAspersores() {
    const zCanteiros = [-2.7, 0, 2.7];

    for (const z of zCanteiros) {
      const cano = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 10.6, 8),
        materialSolido(0x8fa6b2, { metalness: 0.6, roughness: 0.4 }),
      );
      cano.rotation.z = Math.PI / 2;
      cano.position.set(0, 1.75, z);
      this.cena.add(cano);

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
      particulas.visible = false;
      this.cena.add(particulas);
      this.aspersores.push({ particulas, velocidades, baseY: 1.6, z });
    }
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
      this.rotorExaustor.rotation.z += dt * (this.estado.exaustor ? 14 : 0.6);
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
  }

  redimensionar() {
    const largura = this.container.clientWidth;
    const altura = this.container.clientHeight;
    this.camera.aspect = largura / altura;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(largura, altura);
  }

  iniciar() {
    const ciclo = () => {
      const dt = Math.min(this.relogio.getDelta(), 0.1);
      this.animar(dt);
      this.controls.update();
      this.renderer.render(this.cena, this.camera);
      requestAnimationFrame(ciclo);
    };
    requestAnimationFrame(ciclo);
  }
}

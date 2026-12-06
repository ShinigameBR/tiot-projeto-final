/**
 * Planta espacial inicial do gêmeo digital, em metros.
 * Coordenadas usam X/Z no terreno e Y como altura. A cena é uma projeção deste
 * modelo; geometria, materiais e animações continuam na camada Three.js.
 */
function congelarRecursivo(valor) {
  if (Array.isArray(valor)) return Object.freeze(valor.map(congelarRecursivo));
  if (!valor || typeof valor !== 'object') return valor;
  return Object.freeze(Object.fromEntries(
    Object.entries(valor).map(([chave, item]) => [chave, congelarRecursivo(item)]),
  ));
}

export const LAYOUT_FAZENDA = congelarRecursivo({
  unidade: 'm',
  terreno: {
    id: 'terreno-principal',
    dimensoes: { largura: 160, profundidade: 160 },
    caminho: { largura: 3.4, comprimento: 46, posicao: [0, 0.01, -16] },
    arvores: [
      [-16, -12], [-19, -2], [-14, 9], [16, -13], [19, -2], [15, 10], [-8, -18], [9, -19], [-22, 14],
    ],
  },
  setores: {
    estufa: {
      id: 'estufa-01',
      posicao: [0, 0, 0],
      dimensoes: { largura: 14, profundidade: 9.2, alturaParede: 2.9, alturaCumeeira: 1.7 },
      canteiros: {
        prefixoId: 'canteiro',
        posicoesZ: [-2.7, 0, 2.7],
        largura: 11,
        profundidade: 1.7,
        quantidadePlantasPorLinha: 9,
        inicioPlantasX: -4.8,
        espacamentoPlantasX: 1.2,
      },
      exaustor: { id: 'exaustor-principal', posicao: [2.6, 2.05, 4.72] },
      luminarias: { prefixoId: 'luminaria', posicoesZ: [-2.7, 0, 2.7], comprimento: 3.6 },
      irrigacao: { prefixoId: 'aspersor', posicoesZ: [-2.7, 0, 2.7], comprimentoCano: 10.6 },
    },
    pastagem: {
      id: 'piquete-01',
      bovinos: [
        { id: 'bovino-01', posicao: [-10, 0, 1.8], escala: 0.82, rotacao: -0.45 },
        { id: 'bovino-02', posicao: [-12.4, 0, -1.2], escala: 0.72, rotacao: 0.55 },
        { id: 'bovino-03', posicao: [-9.3, 0, -3.8], escala: 0.76, rotacao: 2.2 },
      ],
    },
    lago: {
      id: 'lago-01',
      posicao: [10.7, 0, 2.2],
      dimensoes: { margem: [7.6, 0.44, 5.5], agua: [7.05, 0.18, 4.95] },
    },
    energia: {
      id: 'sistema-solar-01',
      paineis: {
        prefixoId: 'painel-solar',
        quantidade: 6,
        colunas: 3,
        posicaoInicial: [9, 0, -5.7],
        espacamento: [1.8, 1.5],
        dimensoes: [1.65, 0.08, 1.1],
      },
    },
  },
});

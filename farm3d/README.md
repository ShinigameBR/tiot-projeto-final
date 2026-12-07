# Fazenda 3D

Gêmeo digital demonstrativo de uma fazenda com Three.js, telemetria e comandos MQTT. A planta, as métricas, os atuadores e os cenários foram organizados em módulos para que a interface e a cena consumam um modelo comum.

## Executar localmente

1. Copie `.env.example` para `.env`.
2. Ajuste a URL WebSocket e as credenciais do broker MQTT local.
3. Instale dependências com `npm ci`.
4. Inicie com `npm run dev`.

O endereço padrão do broker WebSocket é `ws://localhost:9001`. O broker precisa aceitar conexões WebSocket nesse endereço.

Para gerar o bundle estático, use `npm run build`; para pré-visualizá-lo, `npm run preview`. Requer Node.js 20+.

As variáveis `VITE_*` são incluídas no código entregue ao navegador. Use apenas credenciais de demonstração no ambiente local. Para uso real, consulte `docs/arquitetura-e-modelo-de-dominio.md` antes de expor o sistema.

## Onde alterar o modelo

- `src/domain/farm-model.js`: setores, métricas, unidades, faixas de ajuste, alertas, atuadores, cenários e tópicos MQTT.
- `src/domain/farm-layout.js`: dimensões e coordenadas da planta em metros. Eixo Y representa altura; X e Z representam o terreno.
- `src/application/farm-store.js`: estado validado em memória.
- `src/application/actuator-command-service.js`: envio de comandos, bloqueio de duplicidade pendente, confirmação por estado MQTT e timeout.
- `src/mqtt.js`: tradução entre o contrato MQTT atual e o modelo de domínio.
- `src/cena.js`: geometria, materiais, animações e ciclo de vida do gêmeo digital.
- `src/presentation/voice-controller.js`: comandos por voz.
- `src/main.js`: inicialização da tela e ligação entre os módulos.

O arquivo de arquitetura descreve as entidades propostas, os limites do protótipo e a evolução necessária antes do controle de equipamentos reais.

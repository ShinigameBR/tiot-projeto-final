# Fazenda 3D

Gêmeo digital demonstrativo de uma fazenda com Three.js, telemetria e comandos MQTT. A planta, as métricas, os atuadores e os cenários foram organizados em módulos para que a interface e a cena consumam um modelo comum.

## Executar localmente

1. Copie `.env.example` para `.env`.
2. Ajuste a URL WebSocket e as credenciais do broker MQTT local.
3. Instale dependências com `npm ci`.
4. Inicie com `npm run dev`.

O endereço padrão do broker WebSocket é `ws://localhost:9001`. O broker precisa aceitar conexões WebSocket nesse endereço.

Se o indicador mostrar **MQTT offline**, o painel não consegue receber o QR. Confira no `.env` se `VITE_MQTT_WS_URL` usa um host e uma porta acessíveis pelo navegador e se `VITE_MQTT_USER` / `VITE_MQTT_PASS` são iguais às credenciais configuradas no Mosquitto. A senha de `.env.example` é apenas um exemplo. Se o navegador estiver em outro computador, `localhost` aponta para esse computador, então use o endereço acessível do host do broker. Reinicie o Vite após alterar o `.env`.

## Painéis e conexão do WhatsApp

O layout inicial preserva os painéis fixos. **Permitir arrastar painéis** ativa o modo flutuante; mova cada painel pelo título. A posição e o modo escolhido ficam salvos no navegador. **Layout padrão** volta à disposição inicial. O painel de Logs começa oculto e pode ser exibido pelo botão **Mostrar logs**; a lista guarda até 80 eventos da sessão.

O indicador do WhatsApp no rodapé abre o painel de conexão. A fazendinha assina `fazenda/sistema/whatsapp_status`; o bot publica ali um JSON retido como `{"status":"aguardando_qr","mensagem":"Escaneie o QR Code","qr":"<QR em texto ANSI>"}`. Quando a sessão é removida em **Aparelhos conectados**, o bot apaga o perfil local revogado, cria um novo cliente e publica o QR novo. Se não houver QR ou conexão dentro do tempo limite, ele tenta novamente com intervalos crescentes. Ao autenticar ou conectar, o painel limpa o QR. O QR também é removido da tela quando o broker fica indisponível.

Se a fazendinha indicar MQTT offline, confira a URL e as credenciais no `farm3d/.env`. O bot usa primeiro `MQTT_URL`, `MQTT_USER` e `MQTT_PASS` do `.env` da raiz; na ausência dessas variáveis, aceita `VITE_MQTT_WS_URL`, `VITE_MQTT_USER` e `VITE_MQTT_PASS` no `.env` da raiz ou neste arquivo.

## Painéis da interface

Os cartões de temperatura, umidade do ar, umidade do solo e luminosidade podem ser selecionados para trocar a métrica do gráfico. O gráfico permite filtrar 15 minutos, 1 hora ou 24 horas e mostra as amostras recebidas durante a sessão atual; recarregar a página reinicia esse histórico visual. Essa série é mantida apenas na interface e não altera os tópicos, assinaturas ou comandos MQTT.

Por padrão, os painéis ficam na disposição atual da fazendinha. Use **Permitir arrastar painéis** para ativar o modo flutuante e mover Estufa e canteiro, Tendência dos sensores, Outros domínios e Equipamentos e ações pelo título. O modo pode ser desativado para voltar à disposição padrão; posições e preferência ficam salvas neste navegador.

O painel de Logs começa oculto. **Mostrar logs** o exibe, e **Layout padrão** volta à disposição inicial e oculta os logs. Os eventos são mantidos em memória até 80 linhas, apenas durante a sessão atual.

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

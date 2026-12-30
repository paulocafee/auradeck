<img src="docs/images/icon.svg" width="96" alt="Ícone do AuraDeck">

# AuraDeck

**As luzes ASUS Aura do seu PC, nos dials e teclas do Stream Deck.** · [English](README.md)

Gire para escolher a cor, veja a prévia na tela e clique para aplicar. Placa-mãe, fitas e fans ARGB, placa de vídeo e memória RAM mudam juntas, em um só comando.

![Teclas e faixa desenhadas pelo AuraDeck](marketplace/thumbnail.png)

O plugin é em inglês, porque o Stream Deck não oferece português para plugins.

## Funcionalidades

### Dials

| Dial | Girar | Clicar ou tocar |
| --- | --- | --- |
| **Hue** (matiz) | Percorre as cores | Aplica a cor |
| **Saturation** (saturação) | Do branco à cor pura | Aplica a cor |
| **Brightness** (brilho) | Do apagado ao máximo | Aplica a cor |
| **Favorites** (favoritos) | Percorre as cores salvas | Aplica o favorito |

- **Prévia antes de aplicar:** as luzes só mudam quando você clica no dial ou toca na parte dele na tela. Até lá, uma bolinha mostra a cor que ainda está nas luzes.
- **Apply while turning:** opção no painel dos dials para mudar as luzes em tempo real.
- **Step size:** de 1 a 50 por giro, em cada dial.

### Teclas

| Tecla | O que faz |
| --- | --- |
| **Fixed Color** (cor fixa) | Aplica a cor escolhida no painel. Use quantas quiser, com nome opcional. |
| **Apply Favorite** (aplicar favorito) | Aplica sempre o mesmo favorito ou o que estiver selecionado no dial. |
| **Save Favorite** (salvar favorito) | Guarda a cor que está nos dials. No painel, você dá nome e exclui favoritos. |

- **A tecla mostra a cor** que vai aplicar, e uma borda indica a que está nas luzes.
- **Até 24 favoritos.** Red, Green, Blue, Cyan e Pink já vêm prontos.

### Conexão automática

Não há botão de conectar: a primeira cor aplicada já faz isso. Depois, o AuraDeck conecta sozinho ao abrir o Stream Deck e volta com a última cor.

## Requisitos

- Windows 10 ou superior
- [Stream Deck](https://www.elgato.com/downloads) 7.1 ou superior
- Um **Stream Deck +** para usar os dials; em modelos sem dials, só as teclas ficam disponíveis
- [Armoury Crate](https://www.asus.com/supportonly/armoury%20crate/helpdesk_download/) instalado, com o **GameSDK Service** em execução
- Componentes compatíveis com ASUS Aura Sync
- [.NET 10 Runtime x64](https://dotnet.microsoft.com/download/dotnet/10.0), recomendado: permite perceber quando o serviço da ASUS para ou reinicia. As cores funcionam sem ele.

## Instalação

1. Instale o Armoury Crate e confirme que ele controla as luzes do PC.
2. Baixe o arquivo `AuraDeck-<versão>.streamDeckPlugin` da [versão mais recente](https://github.com/paulocafee/auradeck/releases/latest), dê dois cliques nele e confirme no Stream Deck.
3. Na lista de ações, abra a categoria **AuraDeck** e arraste os controles para o seu perfil.
4. Clique em um dial ou aperte uma tecla de cor. A primeira conexão pode levar até 30 segundos.

Para atualizar, baixe e abra o arquivo da versão nova. Favoritos e opções são mantidos.

**Vem da 1.0.0 ou anterior?** Desinstale-a primeiro no Stream Deck e coloque as ações de novo no perfil: os identificadores mudaram na 1.1.0. Favoritos e opções são mantidos.

> **Antes do primeiro uso:** a cor do AuraDeck substitui o efeito atual do Armoury Crate. Para voltar a ele, reaplique o efeito no Armoury Crate.

## Solução de problemas

| Na tela | O que fazer |
| --- | --- |
| `CONNECTING…` | Aguarde até 30 segundos. |
| `SERVICE STOPPED` | Aperte uma tecla de cor ou dial e aprove o aviso do Windows. O AuraDeck inicia o serviço e aplica a cor. |
| `RESTART SERVICE` | O serviço responde, mas não muda mais as luzes. Aperte uma tecla de cor ou dial e aprove o aviso do Windows. |
| `CONFIRM ON PC` | Escolha **Sim** no aviso do Windows. Se ele não aparecer, procure um ícone piscando na barra de tarefas. |
| `ASUS ERROR` | O serviço recusou o controle. Tente de novo; se continuar, reinicie o serviço. |
| `CONNECTION ERROR` ou `NO RESPONSE` | Clique de novo no dial ou na tecla. |

O AuraDeck só reinicia o GameSDK Service, e apenas quando você aperta e aprova. Sem o .NET Runtime ele não percebe que o serviço parou. Para fazer isso por conta própria, abra o PowerShell **como administrador**:

```powershell
Restart-Service "GameSDK Service"
```

**O serviço para com frequência?** É uma falha conhecida do próprio GameSDK Service, que pode fechar sozinho. As luzes ficam como estão, mas não mudam até ele voltar. Você pode pedir ao Windows para religá-lo:

1. Abra o menu Iniciar, digite `services.msc` e tecle Enter.
2. Dê dois cliques em **GameSDK Service** e abra a aba **Recuperação**.
3. Nas três opções de falha, escolha **Reiniciar o serviço** e confirme.

Quando o serviço volta, o AuraDeck reconecta sozinho e reaplica a cor.

**As luzes param de responder depois de desligar e ligar o PC?** Com a **Inicialização Rápida** do Windows, desligar hiberna os serviços em vez de fechá-los, e o serviço da ASUS pode voltar travado. Reinicie o serviço para resolver. Para evitar, desative a Inicialização Rápida:

1. Abra Painel de Controle → Opções de Energia → **Escolher a função dos botões de energia**.
2. Clique em **Alterar configurações não disponíveis no momento**.
3. Desmarque **Ligar inicialização rápida** e salve.

O Windows pode demorar um pouco mais para ligar. O mesmo pode acontecer depois da suspensão, que essa opção não muda.

O AuraDeck aprende quanto tempo o seu computador normalmente leva para aplicar uma cor e mostra `RESTART SERVICE` quando as respostas ficam rápidas demais. Em computadores sempre muito rápidos ele não consegue notar a diferença e não mostra nada.

**Uma parte do PC não mudou de cor?** Confira se ela aparece no Aura Sync do Armoury Crate. O AuraDeck só alcança o que o serviço da ASUS controla.

**Acabou de ligar o PC?** O AuraDeck espera cerca de um minuto antes de conectar sozinho, para a ASUS reconhecer os componentes.

## Limitações

- Aplica uma cor estática; não cria efeitos nem animações.
- Todos os componentes recebem a mesma cor.
- Não controla teclados, mouses e outros periféricos.
- Depende do GameSDK Service, da ASUS. Se ele parar, as cores só voltam a mudar quando ele for religado.

## Privacidade

O AuraDeck não envia dados pela internet: ele conversa apenas com o serviço da ASUS no próprio computador. Tudo o que ele guarda fica em `%LOCALAPPDATA%\AuraDeck`:

| Arquivo | Conteúdo |
| --- | --- |
| `settings.json` | Favoritos, cor e opções |
| `current-color.json` | Última cor aplicada, para outros programas lerem se quiserem |
| `logs\auradeck.log` | Registro de funcionamento, útil para investigar erros |

## Para desenvolvedores

Requer Node.js 24 e .NET SDK 10.

```powershell
npm install
npm run package
```

O instalador é criado em `dist\AuraDeck-<versão>.streamDeckPlugin`.

| Comando | Uso |
| --- | --- |
| `npm run watch` | Recompila e reinicia o plugin a cada alteração |
| `npm test` e `npm run test:bridge` | Testes automatizados; não alteram as luzes |
| `npm run typecheck` e `npm run lint` | Verificação do código |
| `npm run validate` | Validação do plugin pela ferramenta da Elgato |

Para testar sem hardware ASUS, abra o Stream Deck com a variável de ambiente `AURADECK_PROVIDER=simulation`.

### Publicar uma versão

1. Atualize a versão em `package.json`, `package-lock.json`, `manifest.json` e `AuraDeck.AsusBridge.csproj`, e descreva as mudanças no [CHANGELOG](CHANGELOG.md).
2. Rode os testes e `npm run package`, e envie o commit para a branch `main`.
3. No GitHub, abra **Releases → Draft a new release** e crie a tag da versão, como `v1.1.1`.
4. Escreva o título e as novidades, e anexe `dist\AuraDeck-<versão>.streamDeckPlugin`.
5. Clique em **Publish release**.

---

As cores são enviadas pela API oficial [ASUS Aura Ready Game SDK](https://www.asus.com/microsite/aurareadygamesdk/game_sdk_restful.html). O AuraDeck é um projeto independente, sem vínculo com a ASUS ou a Elgato. ASUS, Aura Sync, Armoury Crate, Elgato e Stream Deck são marcas de seus respectivos donos.

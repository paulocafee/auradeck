# Changelog

## 0.7.2

- Novo ícone: painéis hexagonais ligados por um fio de luz neon, em forma de S.

## 0.7.1

- Ícone próprio do AuraDeck no Stream Deck, no lugar da imagem de modelo.

## 0.7.0

- Teclas com a cor escolhida no fundo: gota na **Cor fixa**, estrela no favorito. As imagens vão em base64, porque o Stream Deck não mostrava o SVG puro.
- Ícones novos para todas as ações, no lugar dos círculos roxos com letras.
- Removida a tecla **Aplicar cor**; clicar em um dial aplica a prévia.
- **Aplicar ao girar** é uma caixa de seleção e só aparece no painel dos dials.
- Favoritos, cor e opções também ficam em `%LOCALAPPDATA%\AuraDeck\settings.json`, porque o Stream Deck os apaga ao trocar a versão do plugin.

## 0.6.1

- Corrige a tela preta dos dials: o Stream Deck recusa SVG puro na touch strip, então as imagens vão em base64. Texto, valor e barra agora são nativos.
- Um círculo por dial: roda de cores no matiz, anel na saturação, sol no brilho e anel de favoritos.
- Painéis no estilo do Stream Deck, com controle deslizante de 1 a 50 para o passo.

## 0.6.0

- Girar um dial mostra a prévia da cor; clicar aplica. "Aplicar ao girar" é uma opção do painel, desligada por padrão.
- Nova tecla **Cor fixa**, com cor e nome escolhidos no painel. **Aplicar favorito** pode usar um favorito fixo.
- Dials e teclas desenhados na cor real, com escala de matiz, saturação e brilho e a cor aplicada ao lado da prévia.
- Passo de cada dial configurável, de 1 em 1 até 50 em 50 ou outro valor.
- A tecla Conexão ASUS foi removida: qualquer tecla ou clique em dial conecta quando preciso.
- Favoritos padrão novos: vermelho, verde, azul, ciano e rosa. A lista anterior é reiniciada uma vez e fica registrada no log.
- Log em `%LOCALAPPDATA%\AuraDeck\logs\auradeck.log`, preservado nas atualizações. O teste por componente foi removido.
- Com a sessão aberta e parada, repete a cor atual a cada 30 a 40 s, para evitar a queda do GameSDK Service após ociosidade. Não repete se o Armoury Crate mudou por último.

## 0.5.0

- Grava a última cor aceita pela ASUS em `%LOCALAPPDATA%\AuraDeck\current-color.json`, para outros programas acompanharem o Stream Deck.

## 0.4.0

- Conexão automática: os dois toques autorizam uma vez; depois o plugin conecta ao abrir o Stream Deck e reconecta quando o serviço volta. Pode ser desligada no painel.
- Tentativas automáticas só ocorrem com a porta do serviço aberta e ficam mais espaçadas a cada falha, de 15 s até 5 min.
- Todos os componentes, incluindo os headers ARGB, recebem a cor no mesmo comando. A opção de ligar os headers foi removida.

## 0.3.0

- Conexão: no código 13, verifica com um PUT se a sessão existente ainda aceita comandos. Só `result 0` nesse PUT vale como sessão retomada; caso contrário é erro de aquisição.
- Estados explícitos: desconectado, conectando, conectado, serviço indisponível, erro de aquisição, erro de comunicação e desconhecido. Sempre é possível tentar de novo.
- Percebe em até cerca de 10 s que o GameSDK Service parou ou reiniciou e deixa de mostrar a sessão como conectada.
- Opção no painel para enviar a cor também aos headers ARGB (`Motherboard_LED_Strip`), desligada por padrão.
- A cor atual é restaurada ao abrir o Stream Deck; o painel de Salvar favorito lista e remove favoritos.
- A simulação só existe com `AURADECK_PROVIDER=simulation`; o plugin não inicia mais em simulação.
- A Bridge passa a só ler o estado dos serviços. Removidos o diagnóstico COM, o Laboratório Aura e `npm run diagnose:asus`.

## 0.2.4

- Catálogo com quatro dials e quatro teclas funcionais; diagnóstico COM e laboratório saem do catálogo.
- Favoritos nomeados e persistentes, aplicação da seleção sem avanço e tecla para reaplicar a cor atual.
- Registra tentativas REST e distingue recusas ASUS, HTTP, transporte e timeout; conexão TCP recusada permite nova tentativa manual.
- Mantém lote REST e liberação desabilitada.

## 0.2.3

- Distingue a recusa ASUS 13 de timeout: não presume aquisição e permite nova tentativa manual após recuperação.
- Distingue o diagnóstico COM da Bridge da sessão REST no laboratório.
- Registra toques, transições, HTTP, códigos ASUS e o resultado agregado dos comandos.

## 0.2.2

- Diagnóstico REST por categoria e cor, preparado e confirmado individualmente no painel, serializado com os dials.
- Indicação separada de aquisição, envio e aceitação.
- Preserva o lote normal Motherboard/VGA/Dram e mantém a liberação REST desabilitada.

## 0.2.1

- Remove a categoria de fita dos comandos e desabilita a liberação REST após falha do serviço.
- Serializa a aquisição e bloqueia novas tentativas após falha de sessão até reinício manual.
- Diagnóstico informa serviços, disponibilidade TCP, tempo, resposta e distinção entre aceitação e validação visual.

## 0.2.0

- Controle real opcional pela API oficial ASUS Aura Ready Game SDK (REST), com conexão e liberação confirmadas por dois toques.
- Estado HSV único compartilhado; dials de Saturação, Brilho e Favoritos além do Matiz.
- Favoritos persistentes; teclas para aplicar, salvar e remover.
- Escritas serializadas e coalescidas, timeouts e retorno identificado à simulação em caso de falha.
- Manifesto somente para Windows.

## 0.1.0

- Base do plugin, provider simulado, diagnóstico ASUS somente consulta.

# Antigravity Usage — Plugin para Stream Deck ESP

Plugin nativo (protocolo v2) para o [Stream Deck ESP](https://github.com/loez/stream-deck-esp) que exibe em tempo real a porcentagem usada da sua cota no **Google Antigravity** (consultando `agy usage --json`), com tempo restante para o próximo reset.

## Recursos

- **Dois estilos visuais**: **Barras** ou **Anéis (círculo)**, com código de cores automático (verde `< 60%`, amarelo `60–84%`, vermelho `≥ 85%`).
- **Escolha livre de modelos e períodos**: combine via checkboxes **Gemini** e/ou **Claude / GPT**, nos períodos **5 horas** e/ou **Semanal** (1, 2 ou 4 medidores simultâneos).
- **Layout responsivo**: adapta-se automaticamente a teclas quadradas (`196×196`) e à janela larga do **Ulanzi D200** (`458×196`), além de oferecer seletor manual (**Automático / Quadrado / Largo**) para botões estendidos no ESP ou faixa do N4.
- **Compatível com Carrossel**: espaçamento pensado para não sobrepor os indicadores do carrossel.
- **Ação configurável ao apertar**: atualizar agora, alternar modelos (`Gemini → Claude / GPT → Ambos`) ou alternar desenho (`Barras ↔ Anéis`).
- **Atualização automática** configurável (padrão: 120s, mínimo: 30s) e consulta compartilhada entre todos os botões do plugin.

## Pré-requisitos

- [Stream Deck ESP](https://github.com/loez/stream-deck-esp) instalado.
- CLI `agy` (Google Antigravity) instalada, autenticada e disponível no `PATH` (ou em `/usr/bin/agy`, `/usr/local/bin/agy`, `/opt/homebrew/bin/agy`, `~/.local/bin/agy`; também pode ser sobrescrita pela variável de ambiente `AGY_BIN`).

## Instalação no Stream Deck ESP

### Pelo GitHub (recomendado)

1. Abra o painel do **Stream Deck ESP** → aba **Plugins**.
2. Clique em **Instalar pelo GitHub** e cole a URL deste repositório:
   ```
   https://github.com/raphael-heilbuth/antigravity-usage-deckplugin
   ```
3. Atribua a ação **Antigravity Usage** a qualquer tecla (ou a um item de carrossel) e escolha o desenho, modelos, período e formato desejados.

### Instalação manual

Baixe ou clone este repositório na pasta de plugins do Stream Deck ESP (renomeando a pasta para terminar com `.deckplugin`), ou importe o `.zip` diretamente pela aba **Plugins** do app.

## Observação sobre a janela larga do D200

Para que o layout largo (`458×196`) preencha toda a janela larga do Ulanzi D200 sem ser comprimido em um quadrado, recomenda-se usar uma versão do Stream Deck ESP que inclua a preservação de proporção para imagens de plugin ([PR #14](https://github.com/loez/stream-deck-esp/pull/14)).

## Licença

[MIT](LICENSE)

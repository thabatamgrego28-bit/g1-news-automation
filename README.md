# Automação de notícias do G1

Projeto Node.js que automatiza a coleta dos três principais destaques e das demais
notícias da página inicial do portal G1 (g1.globo.com) utilizando Puppeteer.
As notícias coletadas são armazenadas em um banco de dados SQLite local (sem
duplicatas) e screenshots da página acessada são salvos para posterior consulta.

## Objetivo

Automatizar a coleta de notícias do G1, persistindo o histórico localmente e
registrando evidências visuais (screenshots) de cada execução.

## Tecnologias utilizadas

- Node.js (CommonJS, sem bundler/transpilação)
- Puppeteer (navegação headless e screenshots)
- SQLite via módulo nativo `node:sqlite` (sem dependências adicionais)

## Pré-requisitos

- Node.js 22.5+ (recomendado 26+) — necessário para o módulo nativo `node:sqlite`
- Acesso à internet (o G1 é acessado em tempo de execução)

## Instalação

```bash
npm install
```

## Execução

Modo headless (padrão, sem exibir o navegador):

```bash
npm start
# equivalente a: node src/index.js
```

Modo visual (headed, abre o navegador Chrome durante a automação):

```bash
HEADLESS=false npm start
# equivalente a: HEADLESS=false node src/index.js
# ou: npm run start:visual
```

A variável de ambiente `HEADLESS` controla o modo de execução:

- `HEADLESS=true` (ou não definida): execução em segundo plano (padrão).
- `HEADLESS=false`: abre o navegador visualmente.

No Ubuntu via WSL, o modo visual utiliza o display do WSLg (`DISPLAY=:0`)
automaticamente quando disponível; caso a variável `DISPLAY` não esteja definida,
o projeto a configura para `:0`. Certifique-se de estar em um WSL2 com WSLg
habilitado (Windows 11 ou Windows 10 atualizado) para que a janela do Chrome
seja exibida.

Ao final da execução, o terminal exibe um resumo com título, data de publicação,
link, status de armazenamento, total de notícias armazenadas, screenshots salvos
e as últimas notícias do histórico.

### Coleta separada: destaques vs. demais notícias

```bash
npm run principais   # node src/principais.js
npm run noticias     # node src/noticias.js
```

- `npm run principais`: coleta ao vivo no G1 **somente** os 3 destaques principais
  da seção `.bstn-hl-mainitem`, extrai título/subtítulo/conteúdo/data/URL, salva
  (upsert por URL, sem duplicatas) no mesmo SQLite e exibe **somente** esses 3
  (título, subtítulo, data de publicação, link). Não identifica, visita, processa
  nem salva as demais notícias `.feed-post`. Não depende de execução prévia de
  `npm start`. Sempre headless.
- `npm run noticias`: coleta ao vivo no G1 **somente** as demais notícias do feed
  `.feed-post`, **sem** incluir os 3 destaques `.bstn-hl-mainitem`, extrai
  título/subtítulo/conteúdo/data/URL, salva/atualiza no mesmo SQLite (upsert por
  URL, sem duplicatas) e exibe as notícias coletadas nesta execução. Sempre headless.
- `npm start` continua fazendo a coleta **completa** (3 destaques + demais).

### Recuperação de conteúdo antigo

```bash
npm run preencher-conteudo
```

Preenche somente registros com conteúdo ausente, vazio ou curto, visitando a URL
já armazenada e atualizando **apenas** a coluna `content`. Não cria registros,
não apaga dados, não altera URL/título/data e não duplica notícias.

Opções:

```bash
npm run preencher-conteudo -- --dry-run          # simula, sem gravar
npm run preencher-conteudo -- --ids 1,2          # processa IDs específicos
npm run preencher-conteudo -- --ids 19 --force   # substitui conteúdo válido já inspecionado
```

## Execução no Windows

Os mesmos comandos funcionam no Windows (PowerShell ou CMD), sem misturar
`node_modules` entre ambientes (execute `npm install` separadamente no Windows):

```powershell
npm start
npm run start:visual
```

Modo visual (headed) no Windows:

```powershell
$env:HEADLESS = 'false'; node src/index.js
# ou
node src/index.js --visual
```

Se o Chrome não for encontrado automaticamente, informe o caminho do executável:

```powershell
$env:CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'; npm start
```

Requisitos:
- Node.js 22.5+ (módulo nativo `node:sqlite`).
- Google Chrome instalado (ou o Chromium baixado pelo Puppeteer).
- Acesso à internet.

## Armazenamento das notícias

- Banco local: `data/news.db` (SQLite).
- Tabela `news` com colunas: `id`, `title`, `subtitle`, `content`,
  `publication_date`, `url` (único), `is_highlight`, `collected_at`.
- `content` armazena o texto integral da matéria obtido na página individual do
  G1, sem menus, cotações, recomendações, player de vídeo, newsletter ou comentários.
- `is_highlight = 1` identifica os três principais destaques da home.
- `publication_date` armazena a data/hora de publicação da notícia;
  `collected_at` armazena a data/hora da coleta.
- O banco e a tabela são criados automaticamente na primeira execução. Bancos
  antigos são migrados automaticamente (colunas adicionadas sem perda de dados).
- Antes de inserir, verifica-se se a URL já existe; notícias duplicadas não são
  inseridas, mantendo um histórico único.
- Uma atualização nunca substitui um conteúdo válido por extração vazia, curta
  ou muito menor. Registros novos só são criados com conteúdo válido.
- É possível consultar as últimas notícias armazenadas (exibidas no resumo da
  execução).

## Screenshots

- Salvos em `screenshots/`.
- Nomes de arquivo identificam data e horário da captura, por exemplo:
  `g1-noticia-2026-11-24_09-30-32-154.png`.
- Capturas da home do G1 e da página da notícia são geradas a cada execução.

## Estrutura do projeto

```
src/
  index.js                     # Orquestração (npm start / npm run start:visual)
  principais.js                # npm run principais — só destaques .bstn-hl-mainitem
  noticias.js                  # npm run noticias — só demais notícias .feed-post
  preencher-conteudo.js        # npm run preencher-conteudo — recupera conteúdo antigo
  browser/
    puppeteer.js               # launchBrowser(options)
  services/
    news-collector.js          # Coleta + formatação + persistência
                               # collectLatestNews / collectAndSaveHighlights / collectAndSaveFeed / persistNewsItems
    content-utils.js           # Validação e proteção do conteúdo integral
    screenshot.js              # Captura de screenshots
  sources/
    g1/
      index.js                 # Scraping do G1
                               # collectNews (completa) / collectHighlights (só .bstn-hl-mainitem) / collectFeedNews (só .feed-post, sem destaques)
  database/
    connection.js              # Conexão e schema SQLite
    news-repository.js         # Operações de persistência e atualização segura de conteúdo
    index.js                   # Barrel do módulo
data/                          # Banco de dados local (ignorado no Git)
screenshots/                   # Capturas de tela (ignoradas no Git)
```

## Git

O repositório não envia `node_modules`, banco de dados local, screenshots
gerados, arquivos temporários nem informações sensíveis (ver `.gitignore`).
# AGENTS.md

Guia para agentes de IA (OpenCode) trabalhando neste repositório.

## Visão geral

Projeto Node.js (CommonJS) de automação que coleta a notícia mais recente do portal G1 (g1.globo.com) usando Puppeteer. Executa por padrão em modo headless (configurável via `HEADLESS=false` para modo visual) e imprime título, data de publicação e link da notícia no console.

- Entrada: `src/index.js`
- Saída: console (stdout/stderr)
- Runtime: Node.js (sem bundler, sem transpilação)

## Comandos

```bash
# Instalar dependências
npm install

# Executar a coleta (headless, padrão)
npm start
# equivalente a: node src/index.js

# Executar em modo visual (headed)
HEADLESS=false npm start
# equivalente a: npm run start:visual

# Coletar ao vivo no G1 SOMENTE os 3 destaques principais (.bstn-hl-mainitem),
# salvar no SQLite e exibir só eles (headless; não depende de execução prévia de npm start)
npm run principais
# equivalente a: node src/principais.js

# Coletar ao vivo no G1 SOMENTE as demais notícias do feed (.feed-post),
# sem incluir os 3 destaques, salvar no SQLite e exibir as coletadas (headless)
npm run noticias
# equivalente a: node src/noticias.js

# Recuperar conteúdo ausente/vazio/curto de registros antigos, atualizando
# SOMENTE a coluna content (sem inserir, apagar ou duplicar notícias)
npm run preencher-conteudo
# equivalente a: node src/preencher-conteudo.js
# opções: --dry-run, --ids 1,2, --force (exige --ids), --limit N
```

Não há testes, lint ou build configurados. Valide manualmente executando `npm start` (requer acesso à internet e ao site do G1).

## Estrutura

```
src/
  index.js                     # Orquestração: lança browser, chama coletor, imprime resumo
  principais.js                # npm run principais — só destaques .bstn-hl-mainitem, salva e exibe só 3
  noticias.js                  # npm run noticias — só demais notícias .feed-post, salva e exibe
  preencher-conteudo.js        # npm run preencher-conteudo — recupera conteúdo antigo com segurança
  browser/
    puppeteer.js               # launchBrowser(options) — configuração do Puppeteer (headless, flags)
  services/
    news-collector.js          # collectLatestNews/collectAndSaveHighlights/collectAndSaveFeed + persistNewsItems — coleta, formatação, persistência
    content-utils.js           # normalizeContent/isValidContent/shouldReplaceContent — validação e proteção do conteúdo
    screenshot.js              # captureScreenshot(page, options) — captura de screenshots
  sources/
    g1/
      index.js                 # collectNews (completa) + collectHighlights (só .bstn-hl-mainitem) + collectFeedNews (só .feed-post, sem destaques), G1_URL — scraping do G1
  database/
    connection.js              # openDatabase/initSchema/closeDatabase — conexão SQLite
    news-repository.js         # insertNews/getLatestNews/countNews/getNewsMissingContent/getNewsByIds/updateNewsContent
    index.js                   # Barrel do módulo de banco
data/                          # Banco de dados local (news.db) — ignorado no Git
screenshots/                   # Capturas de tela — ignoradas no Git
```

Fluxo: `index.js` → `launchBrowser()` → `collectLatestNews(page)` → `collectNews(page)` (G1, com screenshots) → formatação da data → persistência SQLite → retorno.

Coletas separadas reutilizam o mesmo navegador, extração, screenshots e persistência: `principais.js`/`noticias.js` → `launchBrowser()` → `collectAndSaveHighlights(page)`/`collectAndSaveFeed(page)` → `collectHighlights(page)`/`collectFeedNews(page)` → `persistNewsItems(...)`. `principais` coleta só `.bstn-hl-mainitem`; `noticias` coleta só `.feed-post` excluindo os destaques.

## Convenções de código

- CommonJS (`require`/`module.exports`); `"type": "commonjs"` no `package.json`.
- Idioma do código e mensagens: português (pt-BR). Mantenha essa convenção em logs, comentários e documentação.
- Indentação: 2 espaços.
- Sem TypeScript; sem linter configurado — siga o estilo existente.
- Erros são capturados e registrados com `console.error`, sem lançar em fluxos de coleta; o processo sai com código 1 apenas em falha não tratada em `main()`.

## Pontos de atenção para alterações

- O scraping depende da estrutura HTML do G1 (seletores `.feed-post`, `a.feed-post-link`, `meta[property="article:published_time"]`, JSON-LD). Alterações no site podem quebrar a coleta — teste com `npm start`.
- `launchBrowser` aceita `options` mescladas após os args padrão; não remova as flags `--no-sandbox`/`--disable-setuid-sandbox` (ambiente pode não ter sandbox).
- Modo de execução controlado por `HEADLESS` (padrão `true`/headless); `HEADLESS=false` abre o navegador visualmente. Em WSL, `DISPLAY` é configurado automaticamente para `:0` quando ausente. Configuração centralizada em `src/browser/puppeteer.js` (não duplicar).
- Timeouts de navegação: 60s (goto), 20s (waitForSelector do feed), 10s (h1). Ajuste com cuidado.
- Datas são formatadas para `pt-BR` no fuso `America/Sao_Paulo` via `Intl.DateTimeFormat`. Mantenha esse comportamento.
- `collectNews` retorna `{ items, screenshots }`. `items` contém os três principais destaques (com `isHighlight: true`) seguidos das demais notícias do feed (`isHighlight: false`), sem duplicatas. `collectLatestNews` processa todos os itens e expõe `highlights`/`regular`. As coletas separadas reutilizam os mesmos helpers e retornam `{ items, screenshots }`: `collectHighlights` traz só os 3 destaques `.bstn-hl-mainitem` (`isHighlight: true`, nunca toca `.feed-post`); `collectFeedNews` traz só `.feed-post` sem os destaques (`isHighlight: false`, exclui `.bstn-hl-mainitem` e URLs já vistas). `collectAndSaveHighlights`/`collectAndSaveFeed` persistem só o tipo coletado no mesmo SQLite (`persistNewsItems`, upsert por URL).
- Tabela `news` possui colunas `subtitle`, `content`, `is_highlight` (além das anteriores); bancos antigos são migrados automaticamente em `initSchema`.
- `content` guarda o texto integral da matéria. A extração prioriza `.mc-article-body article` e remove scripts, anúncios, player de vídeo, newsletter, comentários, recomendações e CTAs. `src/services/content-utils.js` valida tamanho/palavras e impede que conteúdo válido seja substituído por extração vazia, curta ou muito menor.
- Registros novos só são inseridos com `content` válido; upsert continua por URL (sem duplicatas). `npm run preencher-conteudo` recupera registros antigos atualizando SOMENTE `content`; `--ids` seleciona registros inspecionados e `--force` permite substituir conteúdo válido apenas nesse caso.
- Execução visual multiplataforma via `node src/index.js --visual` (equivale a `HEADLESS=false`). Caminho do Chrome pode ser informado por `CHROME_PATH`/`PUPPETEER_EXECUTABLE_PATH`.
- Screenshots são salvos em `screenshots/` com nomes contendo data/horário da captura.
- Banco local em `data/news.db`; URL é identificador único (evita duplicatas).

## Dependências

- `puppeteer` ^25.18.1 — única dependência de produção.
- SQLite via módulo nativo `node:sqlite` (Node.js 22.5+) — sem dependência adicional.

## Escopo sugerido para agentes

- Ao adicionar novas fontes, crie um módulo em `src/sources/<fonte>/index.js` expondo `collectNews(page)` e registre-o em `src/services/news-collector.js` (ou crie um coletor dedicado).
- Mantenha `launchBrowser` como ponto único de criação do browser.
- Evite adicionar dependências sem necessidade; prefira APIs nativas do Node.
- Atualize este arquivo ao mudar estrutura, comandos ou convenções.

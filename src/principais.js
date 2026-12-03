const { launchBrowser } = require('./browser/puppeteer');
const {
  collectAndSaveHighlights,
  formatNewsBlock,
} = require('./services/news-collector');

const MAX_PRINCIPAIS = 3;

async function main() {
  let browser;
  try {
    // Coleta atualizada diretamente no G1; nunca depende de execução prévia de `npm start`.
    // Comando sempre headless.
    browser = await launchBrowser({ headless: true });
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60000);

    // Coleta SOMENTE os 3 destaques principais `.bstn-hl-mainitem`;
    // não identifica, visita, processa nem salva as demais notícias do feed (`.feed-post`).
    const result = await collectAndSaveHighlights(page, { quiet: true });

    const highlights = Array.isArray(result && result.highlights) ? result.highlights : [];
    const principais = highlights.slice(0, MAX_PRINCIPAIS);

    if (principais.length === 0) {
      console.error('[Principais] Nenhum destaque principal foi encontrado.');
      process.exitCode = 1;
      return;
    }

    // Exibe no terminal somente as 3 notícias principais: título, subtítulo, data de publicação e link.
    console.log(principais.map((item) => formatNewsBlock(item)).join('\n\n'));
  } catch (error) {
    console.error('[Principais] Não foi possível atualizar as notícias do G1:', error.message);
    process.exitCode = 1;
  } finally {
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignora */ }
    }
  }
}

main();

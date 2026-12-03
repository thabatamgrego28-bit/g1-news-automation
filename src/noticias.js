const { launchBrowser } = require('./browser/puppeteer');
const {
  collectAndSaveFeed,
  formatNewsBlock,
} = require('./services/news-collector');

async function main() {
  let browser;
  try {
    // Coleta atualizada diretamente no G1; comando sempre headless.
    browser = await launchBrowser({ headless: true });
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60000);

    // Coleta SOMENTE as demais notícias do feed `.feed-post`;
    // não inclui os 3 destaques principais `.bstn-hl-mainitem`.
    const result = await collectAndSaveFeed(page, { quiet: true });

    const noticias = Array.isArray(result && result.regular) ? result.regular : [];

    if (noticias.length === 0) {
      console.error('[Notícias] Nenhuma notícia do feed foi encontrada.');
      process.exitCode = 1;
      return;
    }

    // Exibe no terminal as notícias coletadas nesta execução: título, subtítulo, data de publicação e link.
    console.log(noticias.map((item) => formatNewsBlock(item)).join('\n\n'));
  } catch (error) {
    console.error('[Notícias] Não foi possível atualizar as notícias do G1:', error.message);
    process.exitCode = 1;
  } finally {
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignora */ }
    }
  }
}

main();

const { launchBrowser } = require('./browser/puppeteer');
const { collectLatestNews } = require('./services/news-collector');
const readline = require('node:readline');

async function main() {
  const visual = process.argv.includes('--visual') || process.argv.includes('--headed');
  if (visual) process.env.HEADLESS = 'false';

  let browser;
  try {
    console.log('[Automação] Iniciando coleta de notícias do G1...');
    browser = await launchBrowser();
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60000);
    const result = await collectLatestNews(page);

    if (result.latest) {
      console.log('');
      console.log('=== Notícia mais recente processada ===');
      console.log(`Título: ${result.latest.title}`);
      console.log(`Subtítulo: ${result.latest.subtitle || 'indisponível'}`);
      console.log(`Data de publicação: ${result.latest.publicationDate || 'indisponível'}`);
      console.log(`Link: ${result.latest.url}`);
      console.log(`Destaque principal: ${result.latest.isHighlight ? 'sim' : 'não'}`);
      console.log(`Status: ${result.inserted ? 'nova notícia armazenada' : result.updated ? 'notícia já existente (dados atualizados)' : 'notícia já existente (sem alterações)'}`);
    } else {
      console.log('Não foi possível identificar notícias no G1.');
    }

    console.log('');
    console.log(`Notícias processadas nesta execução: ${result.count}`);
    console.log(`Destaques principais: ${result.highlights ? result.highlights.length : 0}`);
    console.log(`Demais notícias: ${result.regular ? result.regular.length : 0}`);
    console.log(`Novas notícias armazenadas: ${result.insertedCount}`);
    console.log(`Notícias já existentes (atualizadas): ${result.updatedCount}`);
    if (result.skippedCount) {
      console.log(`Notícias ignoradas (conteúdo inválido/incompleto): ${result.skippedCount}`);
    }
    console.log(`Total de notícias armazenadas: ${result.totalStored}`);

    if (result.screenshots && result.screenshots.length) {
      console.log('Screenshots salvos:');
      for (const file of result.screenshots) console.log(`  - ${file}`);
    }

    if (result.highlights && result.highlights.length) {
      console.log('Destaques principais:');
      for (const news of result.highlights) {
        console.log(`  - ${news.title} (${news.url})`);
      }
    }

    if (result.recent && result.recent.length) {
      console.log('Últimas notícias armazenadas:');
      for (const news of result.recent) {
        console.log(`  - ${news.title} (${news.url})`);
      }
    }

    console.log('[Automação] Execução finalizada.');

    if (visual && browser && browser.connected) {
      console.log('');
      console.log('[Automação] Navegador permanece aberto. Pressione Enter para encerrar (ou feche a janela do navegador).');
      await waitForBrowserClose(browser);
    }
  } finally {
    if (browser && browser.connected) {
      try { await browser.close(); } catch (e) { /* ignore */ }
    }
  }
}

function waitForBrowserClose(browser) {
  return new Promise((resolve) => {
    let resolved = false;
    const done = () => {
      if (resolved) return;
      resolved = true;
      resolve();
    };

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on('line', () => { try { rl.close(); } catch (e) {} done(); });
    rl.on('close', () => done());

    const onDisconnected = () => { try { rl.close(); } catch (e) {} done(); };
    try { browser.on('disconnected', onDisconnected); } catch (e) {}

    const onSignal = () => { try { rl.close(); } catch (e) {} done(); };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  });
}

main().catch((error) => {
  console.error('Falha na coleta do G1:', error.message);
  process.exitCode = 1;
});
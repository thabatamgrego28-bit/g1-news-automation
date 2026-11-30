const { launchBrowser } = require('./browser/puppeteer');
const { collectLatestNews } = require('./services/news-collector');

function todayKey(timeZone = 'America/Sao_Paulo') {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

function publicationDay(value, timeZone = 'America/Sao_Paulo') {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(date);
}

function formatPublicationDisplay(value, timeZone = 'America/Sao_Paulo') {
  if (!value) return 'indisponível';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'indisponível';

  const datePart = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);

  const timePart = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);

  return `${datePart} às ${timePart}`;
}

function formatHeaderDate(timeZone = 'America/Sao_Paulo') {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
}

async function main() {
  let browser;
  try {
    console.log('[Principais] Iniciando coleta atualizada do G1...');
    // Este comando nunca abre o navegador visualmente.
    browser = await launchBrowser({ headless: true });
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60000);

    const result = await collectLatestNews(page);

    if (!result || !result.count) {
      console.error('[Principais] Não foi possível atualizar as notícias do G1.');
      process.exitCode = 1;
      return;
    }

    const highlights = Array.isArray(result && result.highlights) ? result.highlights : [];
    const today = todayKey();

    // Prioriza destaques publicados hoje; se não houver, usa os destaques coletados.
    const todays = highlights.filter((item) => publicationDay(item.publicationDate) === today);
    const pool = todays.length ? todays : highlights;

    const selected = pool
      .slice()
      .sort((a, b) => {
        const timeA = new Date(a.publicationDate).getTime();
        const timeB = new Date(b.publicationDate).getTime();
        if (Number.isNaN(timeA) && Number.isNaN(timeB)) return 0;
        if (Number.isNaN(timeA)) return 1;
        if (Number.isNaN(timeB)) return -1;
        return timeB - timeA;
      })
      .slice(0, 3);

    console.log('');
    console.log('Dados atualizados nesta execução.');
    console.log(
      `Notícias processadas: ${result.count || 0} | Novas: ${result.insertedCount || 0} | ` +
      `Atualizadas: ${result.updatedCount || 0} | Total armazenado: ${result.totalStored || 0}`,
    );

    console.log('');
    console.log(`PRINCIPAIS NOTÍCIAS DO G1 — ${formatHeaderDate()}`);
    console.log('');

    if (selected.length === 0) {
      console.log('Nenhum destaque principal foi encontrado.');
      console.log('Destaques do dia encontrados: 0');
      return;
    }

    selected.forEach((item, index) => {
      console.log(item.title);
      console.log(`Subtítulo: ${item.subtitle || 'indisponível'}`);
      console.log(`Publicação: ${formatPublicationDisplay(item.publicationDate)}`);
      console.log(`Link: ${item.url}`);
      if (index < selected.length - 1) console.log('');
    });

    if (selected.length < 3) {
      console.log('');
      console.log(`Foram encontrados ${selected.length} destaque(s) do dia.`);
    }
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
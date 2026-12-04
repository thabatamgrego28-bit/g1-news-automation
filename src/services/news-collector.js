const { collectNews, collectHighlights, collectFeedNews } = require('../sources/g1');
const {
  openDatabase,
  initSchema,
  closeDatabase,
  insertNews,
  getLatestNews,
  countNews,
  DEFAULT_DB_PATH,
} = require('../database');

function formatPublicationDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

// Formata data e horário de publicação em pt-BR no fuso America/Sao_Paulo.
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

// Monta o bloco de texto exibido no terminal para uma notícia.
function formatNewsBlock(item) {
  return [
    item.title,
    `Subtítulo: ${item.subtitle || 'indisponível'}`,
    `Publicação: ${formatPublicationDisplay(item.publicationDate)}`,
    `Link: ${item.url}`,
  ].join('\n');
}

// Persistência compartilhada: upsert no SQLite por URL, sem duplicidades.
// Reutilizada pela coleta completa, pela coleta de destaques e pela coleta do feed.
async function persistNewsItems(items, options = {}) {
  const dbPath = options.dbPath || DEFAULT_DB_PATH;
  const quiet = options.quiet === true;

  let recent = [];
  let totalStored = 0;
  const itemResults = [];
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  let db;
  try {
    db = openDatabase(dbPath);
    initSchema(db);

    const collectedAt = new Date().toISOString();
    for (const newsItem of items) {
      if (!newsItem || !newsItem.title || !newsItem.url) {
        console.error('[Coletor] Notícia inválida (campos obrigatórios ausentes); ignorada.');
        itemResults.push({ inserted: false, updated: false });
        continue;
      }

      const result = insertNews(db, {
        title: newsItem.title,
        subtitle: newsItem.subtitle,
        content: newsItem.content,
        publicationDate: newsItem.publicationDate,
        url: newsItem.url,
        isHighlight: newsItem.isHighlight,
        collectedAt,
      });

      itemResults.push(result);

      if (result.inserted) {
        insertedCount += 1;
        if (!quiet) console.log(`[Coletor] Notícia salva no banco: ${newsItem.title}`);
      } else if (result.updated) {
        updatedCount += 1;
        if (!quiet) console.log(`[Coletor] Notícia já existente (dados atualizados): ${newsItem.title}`);
      } else if (result.skipped) {
        skippedCount += 1;
        if (!quiet) {
          console.error(`[Coletor] Notícia não salva por conteúdo inválido/incompleto: ${newsItem.title}`);
        }
      } else {
        if (!quiet) console.log(`[Coletor] Notícia já existente (sem alterações): ${newsItem.title}`);
      }
    }

    recent = getLatestNews(db, options.recentLimit || 5);
    totalStored = countNews(db);
  } catch (error) {
    console.error('[Coletor] Não foi possível armazenar as notícias no SQLite:', error.message);
  } finally {
    closeDatabase(db);
  }

  return { insertedCount, updatedCount, skippedCount, itemResults, recent, totalStored };
}

function buildCollectResult(collected, persisted) {
  const items = (collected && collected.items) || [];
  const screenshots = (collected && collected.screenshots) || [];

  const latest = items[0] || null;
  const latestResult = persisted.itemResults[0] || { inserted: false, updated: false };

  return {
    count: items.length,
    latest: latest ? {
      ...latest,
      publicationDate: formatPublicationDate(latest.publicationDate),
    } : null,
    inserted: latestResult.inserted,
    updated: latestResult.updated,
    insertedCount: persisted.insertedCount,
    updatedCount: persisted.updatedCount,
    skippedCount: persisted.skippedCount,
    screenshots,
    recent: persisted.recent,
    totalStored: persisted.totalStored,
    items,
    highlights: items.filter((item) => item.isHighlight),
    regular: items.filter((item) => !item.isHighlight),
  };
}

// Coleta completa (destaques + demais notícias) e persiste tudo. Usada por `npm start`.
async function collectLatestNews(page, options = {}) {
  const collected = await collectNews(page, options);
  const persisted = await persistNewsItems((collected && collected.items) || [], options);
  return buildCollectResult(collected, persisted);
}

// Coleta SOMENTE os destaques principais (`.bstn-hl-mainitem`) e persiste apenas eles.
async function collectAndSaveHighlights(page, options = {}) {
  const collected = await collectHighlights(page, options);
  const persisted = await persistNewsItems((collected && collected.items) || [], options);
  return buildCollectResult(collected, persisted);
}

// Coleta SOMENTE as demais notícias do feed (`.feed-post`, sem destaques) e persiste apenas elas.
async function collectAndSaveFeed(page, options = {}) {
  const collected = await collectFeedNews(page, options);
  const persisted = await persistNewsItems((collected && collected.items) || [], options);
  return buildCollectResult(collected, persisted);
}

module.exports = {
  collectLatestNews,
  collectAndSaveHighlights,
  collectAndSaveFeed,
  persistNewsItems,
  formatPublicationDate,
  formatPublicationDisplay,
  formatNewsBlock,
};

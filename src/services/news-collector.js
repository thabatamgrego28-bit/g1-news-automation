const { collectNews } = require('../sources/g1');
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

async function collectLatestNews(page, options = {}) {
  const collected = await collectNews(page, options);
  const items = (collected && collected.items) || [];
  const screenshots = (collected && collected.screenshots) || [];

  const dbPath = options.dbPath || DEFAULT_DB_PATH;
  let recent = [];
  let totalStored = 0;
  const itemResults = [];
  let insertedCount = 0;
  let updatedCount = 0;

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
        console.log(`[Coletor] Notícia salva no banco: ${newsItem.title}`);
      } else if (result.updated) {
        updatedCount += 1;
        console.log(`[Coletor] Notícia já existente (dados atualizados): ${newsItem.title}`);
      } else {
        console.log(`[Coletor] Notícia já existente (sem alterações): ${newsItem.title}`);
      }
    }

    recent = getLatestNews(db, options.recentLimit || 5);
    totalStored = countNews(db);
  } catch (error) {
    console.error('[Coletor] Não foi possível armazenar as notícias no SQLite:', error.message);
  } finally {
    closeDatabase(db);
  }

  const latest = items[0] || null;
  const latestResult = itemResults[0] || { inserted: false, updated: false };

  return {
    count: items.length,
    latest: latest ? {
      ...latest,
      publicationDate: formatPublicationDate(latest.publicationDate),
    } : null,
    inserted: latestResult.inserted,
    updated: latestResult.updated,
    insertedCount,
    updatedCount,
    screenshots,
    recent,
    totalStored,
    items,
    highlights: items.filter((item) => item.isHighlight),
    regular: items.filter((item) => !item.isHighlight),
  };
}

module.exports = { collectLatestNews, formatPublicationDate };
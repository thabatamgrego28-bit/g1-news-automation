function newsExists(db, url) {
  const row = db.prepare('SELECT 1 FROM news WHERE url = ?').get(url);
  return Boolean(row);
}

function insertNews(db, item) {
  if (!item || !item.url) return { inserted: false, updated: false };

  const collectedAt = item.collectedAt || new Date().toISOString();
  const isHighlight = item.isHighlight ? 1 : 0;

  const existing = db.prepare(
    'SELECT id, title, subtitle, content, publication_date FROM news WHERE url = ?'
  ).get(item.url);

  if (existing) {
    const title = item.title && String(item.title).trim() ? String(item.title).trim() : existing.title;
    const subtitle = item.subtitle && String(item.subtitle).trim() ? String(item.subtitle).trim() : existing.subtitle;
    const content = item.content && String(item.content).trim() ? String(item.content).trim() : existing.content;
    const publicationDate = item.publicationDate && String(item.publicationDate).trim()
      ? item.publicationDate
      : existing.publication_date;

    db.prepare(`
      UPDATE news
      SET title = ?, subtitle = ?, content = ?, publication_date = ?, is_highlight = ?, collected_at = ?
      WHERE url = ?
    `).run(title, subtitle, content, publicationDate, isHighlight, collectedAt, item.url);

    return { inserted: false, updated: true, id: existing.id };
  }

  const stmt = db.prepare(`
    INSERT INTO news (title, subtitle, content, publication_date, url, is_highlight, collected_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    item.title || '',
    item.subtitle || null,
    item.content || null,
    item.publicationDate || null,
    item.url,
    isHighlight,
    collectedAt,
  );
  return { inserted: result.changes > 0, updated: false, id: result.lastInsertRowid };
}

function getLatestNews(db, limit = 5) {
  const rows = db.prepare(`
    SELECT id, title, subtitle, content, publication_date AS publicationDate, url,
           is_highlight AS isHighlight, collected_at AS collectedAt
    FROM news
    ORDER BY collected_at DESC, id DESC
    LIMIT ?
  `).all(limit);
  return rows;
}

function countNews(db) {
  const row = db.prepare('SELECT COUNT(*) AS total FROM news').get();
  return row ? row.total : 0;
}

function getHighlights(db) {
  const rows = db.prepare(`
    SELECT id, title, subtitle, content, publication_date AS publicationDate, url,
           is_highlight AS isHighlight, collected_at AS collectedAt
    FROM news
    WHERE is_highlight = 1
  `).all();
  return rows;
}

module.exports = { newsExists, insertNews, getLatestNews, countNews, getHighlights };
const {
  MIN_CONTENT_LENGTH,
  normalizeContent,
  isValidContent,
  shouldReplaceContent,
} = require('../services/content-utils');

function newsExists(db, url) {
  const row = db.prepare('SELECT 1 FROM news WHERE url = ?').get(url);
  return Boolean(row);
}

function insertNews(db, item) {
  if (!item || !item.url) return { inserted: false, updated: false, skipped: true };

  const collectedAt = item.collectedAt || new Date().toISOString();
  const isHighlight = item.isHighlight ? 1 : 0;
  const incomingContent = normalizeContent(item.content);

  const existing = db.prepare(
    'SELECT id, title, subtitle, content, publication_date FROM news WHERE url = ?'
  ).get(item.url);

  if (existing) {
    const title = item.title && String(item.title).trim() ? String(item.title).trim() : existing.title;
    const subtitle = item.subtitle && String(item.subtitle).trim() ? String(item.subtitle).trim() : existing.subtitle;
    const publicationDate = item.publicationDate && String(item.publicationDate).trim()
      ? item.publicationDate
      : existing.publication_date;

    // Nunca substitui um conteúdo válido por extração vazia, curta ou parcial.
    const content = shouldReplaceContent(existing.content, incomingContent)
      ? incomingContent
      : existing.content;
    const contentUpdated = content !== existing.content;

    db.prepare(`
      UPDATE news
      SET title = ?, subtitle = ?, content = ?, publication_date = ?, is_highlight = ?, collected_at = ?
      WHERE url = ?
    `).run(title, subtitle, content, publicationDate, isHighlight, collectedAt, item.url);

    return { inserted: false, updated: true, id: existing.id, contentUpdated };
  }

  // Não cria registro apenas com título/subtítulo/link: exige conteúdo válido.
  if (!isValidContent(incomingContent)) {
    return {
      inserted: false,
      updated: false,
      skipped: true,
      reason: 'conteudo-invalido',
    };
  }

  const stmt = db.prepare(`
    INSERT INTO news (title, subtitle, content, publication_date, url, is_highlight, collected_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    item.title || '',
    item.subtitle || null,
    incomingContent,
    item.publicationDate || null,
    item.url,
    isHighlight,
    collectedAt,
  );
  return { inserted: result.changes > 0, updated: false, id: result.lastInsertRowid };
}

// Lista registros com conteúdo ausente, vazio ou abaixo do tamanho mínimo.
// Não inclui conteúdos válidos contaminados: esses exigem seleção explícita.
function getNewsMissingContent(db, options = {}) {
  const minLength = options.minLength ?? MIN_CONTENT_LENGTH;
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : -1;

  return db.prepare(`
    SELECT id, title, url, content
    FROM news
    WHERE content IS NULL OR TRIM(content) = '' OR LENGTH(TRIM(content)) < ?
    ORDER BY id
    LIMIT ?
  `).all(minLength, limit);
}

// Busca registros por IDs explícitos (usado pelo backfill de casos inspecionados).
function getNewsByIds(db, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(', ');
  return db.prepare(`
    SELECT id, title, url, content
    FROM news
    WHERE id IN (${placeholders})
    ORDER BY id
  `).all(...ids);
}

// Atualiza SOMENTE a coluna `content` de um registro existente.
// Nunca insere, nunca altera URL/título/data e nunca aceita conteúdo inválido.
function updateNewsContent(db, target, content, options = {}) {
  const normalized = normalizeContent(content);
  if (!isValidContent(normalized, options)) {
    return { updated: false, reason: 'conteudo-invalido' };
  }

  const existing = target && target.id
    ? db.prepare('SELECT id, url, content FROM news WHERE id = ?').get(target.id)
    : db.prepare('SELECT id, url, content FROM news WHERE url = ?').get(target && target.url);

  if (!existing) return { updated: false, reason: 'registro-nao-encontrado' };

  if (!shouldReplaceContent(existing.content, normalized, options)) {
    return { updated: false, reason: 'protecao-conteudo-existente', id: existing.id };
  }

  db.prepare('UPDATE news SET content = ? WHERE id = ?').run(normalized, existing.id);
  return {
    updated: true,
    id: existing.id,
    previousLength: existing.content ? existing.content.length : 0,
    newLength: normalized.length,
  };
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

module.exports = {
  newsExists,
  insertNews,
  getLatestNews,
  countNews,
  getHighlights,
  getNewsMissingContent,
  getNewsByIds,
  updateNewsContent,
};
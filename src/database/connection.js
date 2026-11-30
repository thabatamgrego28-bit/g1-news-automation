const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, 'data', 'news.db');

function openDatabase(dbPath = DEFAULT_DB_PATH) {
  const resolvedPath = path.resolve(dbPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  return db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT,
      content TEXT,
      publication_date TEXT,
      url TEXT NOT NULL UNIQUE,
      is_highlight INTEGER DEFAULT 0,
      collected_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_news_collected_at ON news(collected_at);
  `);

  // Migração para bancos já existentes: adiciona colunas novas sem perder dados.
  const columns = db.prepare('PRAGMA table_info(news)').all().map((column) => column.name);
  const addColumn = (name, definition) => {
    if (!columns.includes(name)) {
      db.exec(`ALTER TABLE news ADD COLUMN ${name} ${definition};`);
    }
  };

  addColumn('subtitle', 'TEXT');
  addColumn('content', 'TEXT');
  addColumn('is_highlight', 'INTEGER DEFAULT 0');
}

function closeDatabase(db) {
  if (db) {
    try { db.close(); } catch (error) { /* ignora erros ao fechar */ }
  }
}

module.exports = {
  PROJECT_ROOT,
  DEFAULT_DB_PATH,
  openDatabase,
  initSchema,
  closeDatabase,
};
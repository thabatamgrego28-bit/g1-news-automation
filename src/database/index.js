const { openDatabase, initSchema, closeDatabase, DEFAULT_DB_PATH } = require('./connection');
const {
  newsExists,
  insertNews,
  getLatestNews,
  countNews,
  getHighlights,
  getNewsMissingContent,
  getNewsByIds,
  updateNewsContent,
} = require('./news-repository');

module.exports = {
  openDatabase,
  initSchema,
  closeDatabase,
  DEFAULT_DB_PATH,
  newsExists,
  insertNews,
  getLatestNews,
  countNews,
  getHighlights,
  getNewsMissingContent,
  getNewsByIds,
  updateNewsContent,
};
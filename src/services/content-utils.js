// Utilidades compartilhadas para validar e normalizar o texto integral das matérias.
// Usadas tanto pela extração (G1) quanto pela persistência/backfill.

const MIN_CONTENT_LENGTH = 200;
const MIN_CONTENT_WORDS = 30;

// Normaliza quebras de linha e espaços sem alterar o texto da matéria.
function normalizeContent(value) {
  if (typeof value !== 'string') return null;

  const normalized = value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized || null;
}

// Considera válido apenas um conteúdo com tamanho e quantidade de palavras mínimos.
// Isso evita persistir títulos, menus, avisos ou extrações vazias/parciais.
function isValidContent(value, options = {}) {
  const normalized = normalizeContent(value);
  if (!normalized) return false;

  const minLength = options.minLength ?? MIN_CONTENT_LENGTH;
  const minWords = options.minWords ?? MIN_CONTENT_WORDS;
  if (normalized.length < minLength) return false;

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  return wordCount >= minWords;
}

// Decide se um conteúdo novo pode substituir o conteúdo já armazenado.
// - Conteúdo novo inválido nunca substitui.
// - Registro sem conteúdo válido pode ser preenchido.
// - Conteúdo novo só substitui um conteúdo válido se não for muito menor
//   (proteção contra extrações incompletas). `force` é reservado ao backfill
//   explícito de registros previamente inspecionados.
function shouldReplaceContent(existingContent, incomingContent, options = {}) {
  if (!isValidContent(incomingContent, options)) return false;
  if (options.force === true) return true;

  const existing = normalizeContent(existingContent);
  if (!isValidContent(existing, options)) return true;

  const minRatio = options.minRatio ?? 0.9;
  return incomingContent.length >= existing.length * minRatio;
}

module.exports = {
  MIN_CONTENT_LENGTH,
  MIN_CONTENT_WORDS,
  normalizeContent,
  isValidContent,
  shouldReplaceContent,
};

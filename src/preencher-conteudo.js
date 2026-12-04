const { launchBrowser } = require('./browser/puppeteer');
const { extractArticleData, ARTICLE_BODY_SELECTOR } = require('./sources/g1');
const {
  openDatabase,
  initSchema,
  closeDatabase,
  getNewsMissingContent,
  getNewsByIds,
  updateNewsContent,
  DEFAULT_DB_PATH,
} = require('./database');
const { normalizeContent, isValidContent } = require('./services/content-utils');

const NAVIGATION_TIMEOUT_MS = 60000;
const ARTICLE_TIMEOUT_MS = 10000;
const RETRY_DELAY_MS = 1500;

function printHelp() {
  console.log(`Uso: npm run preencher-conteudo [opções]

Sem opções, preenche apenas registros com conteúdo ausente/vazio/curto.
Atualiza SOMENTE a coluna content; nunca insere, apaga ou altera outros campos.

Opções:
  --ids 1,2       Processa explicitamente os IDs informados
  --force         Permite substituir conteúdo válido (exige --ids)
  --limit N       Limita a quantidade de registros no modo padrão
  --dry-run       Apenas simula, sem gravar no banco
  --help          Mostra esta ajuda

Banco: ${DEFAULT_DB_PATH}`);
}

function readIds(args) {
  const index = args.indexOf('--ids');
  if (index === -1) return [];

  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error('Informe os IDs após --ids, por exemplo: --ids 1,2');
  }

  const ids = value.split(',').map((entry) => Number(entry.trim()));
  if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error(`Lista de IDs inválida: ${value}`);
  }
  return ids;
}

function readLimit(args) {
  const index = args.indexOf('--limit');
  if (index === -1) return undefined;

  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('O valor de --limit deve ser um inteiro positivo.');
  }
  return value;
}

async function extractContentFromUrl(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
  await page.waitForSelector('h1', { timeout: ARTICLE_TIMEOUT_MS }).catch(() => {});
  await page.waitForSelector(ARTICLE_BODY_SELECTOR, { timeout: ARTICLE_TIMEOUT_MS }).catch(() => {});

  let extracted = await extractArticleData(page);
  if (!isValidContent(extracted.content)) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    extracted = await extractArticleData(page);
  }
  return extracted;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  let ids;
  let limit;

  try {
    ids = readIds(args);
    limit = readLimit(args);
  } catch (error) {
    console.error(`[Preencher conteúdo] ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (force && ids.length === 0) {
    console.error('[Preencher conteúdo] --force só pode ser usado com --ids (registros inspecionados).');
    process.exitCode = 1;
    return;
  }

  let db;
  let browser;
  let updatedCount = 0;
  let ignoredCount = 0;
  let failedCount = 0;

  try {
    db = openDatabase();
    initSchema(db);

    const targets = ids.length
      ? getNewsByIds(db, ids)
      : getNewsMissingContent(db, { limit });

    if (targets.length === 0) {
      console.log('[Preencher conteúdo] Nenhum registro pendente de conteúdo encontrado.');
      return;
    }

    console.log(`[Preencher conteúdo] ${targets.length} registro(s) a processar.`);
    if (dryRun) console.log('[Preencher conteúdo] Modo simulação (--dry-run): nada será gravado.');

    browser = await launchBrowser({ headless: true });
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);

    for (const target of targets) {
      console.log(`[Preencher conteúdo] Processando id ${target.id}: ${target.title}`);

      try {
        const extracted = await extractContentFromUrl(page, target.url);
        const content = normalizeContent(extracted.content);

        if (!isValidContent(content)) {
          failedCount += 1;
          console.error(`[Preencher conteúdo] Conteúdo inválido/incompleto para id ${target.id}: ${target.url}`);
          continue;
        }

        if (dryRun) {
          console.log(
            `[Preencher conteúdo] [dry-run] id ${target.id}: conteúdo válido (${content.length} caracteres).`
          );
          continue;
        }

        const result = updateNewsContent(db, { id: target.id }, content, { force });
        if (result.updated) {
          updatedCount += 1;
          console.log(
            `[Preencher conteúdo] id ${result.id} atualizado: ${result.previousLength} -> ${result.newLength} caracteres.`
          );
        } else {
          ignoredCount += 1;
          console.log(`[Preencher conteúdo] id ${target.id} não alterado (${result.reason}).`);
        }
      } catch (error) {
        failedCount += 1;
        console.error(`[Preencher conteúdo] Falha no id ${target.id}: ${error.message}`);
      }
    }

    console.log(
      `[Preencher conteúdo] Resumo: ${updatedCount} atualizado(s), ${ignoredCount} ignorado(s) por proteção, ${failedCount} falha(s).`
    );

    if (failedCount > 0) process.exitCode = 1;
  } catch (error) {
    console.error('[Preencher conteúdo] Não foi possível concluir a recuperação:', error.message);
    process.exitCode = 1;
  } finally {
    if (browser) {
      try { await browser.close(); } catch (e) { /* ignora */ }
    }
    closeDatabase(db);
  }
}

main();

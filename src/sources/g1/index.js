const G1_URL = 'https://g1.globo.com/';
const { captureScreenshot } = require('../../services/screenshot');

// Seletores da estrutura da página inicial do G1.
const HIGHLIGHT_SELECTOR = '.bstn-hl-mainitem';
const HIGHLIGHT_TITLE_SELECTOR = '.bstn-hl-title';
const FEED_SELECTOR = '.feed-post';
const FEED_LINK_SELECTOR = 'a.feed-post-link';

// Quantidade de destaques principais da seção de highlights do G1.
const MAX_HIGHLIGHTS = 3;

// Timeouts de navegação (mantidos conforme valores originais).
const NAVIGATION_TIMEOUT_MS = 60000;
const SELECTOR_TIMEOUT_MS = 20000;
const ARTICLE_TIMEOUT_MS = 10000;
const HOME_SETTLE_MS = 3000;

function isArticleUrl(href) {
  try {
    const url = new URL(href, G1_URL);
    return url.hostname === 'g1.globo.com' && url.pathname.split('/').filter(Boolean).length >= 3;
  } catch {
    return false;
  }
}

async function extractArticleData(page) {
  return page.evaluate(() => {
    const title = document.querySelector('h1')?.innerText?.trim() || null;

    const subtitle =
      document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ||
      document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() ||
      document.querySelector('meta[name="twitter:description"]')?.getAttribute('content')?.trim() ||
      null;

    const readDatePublished = (value) => {
      if (Array.isArray(value)) {
        for (const entry of value) {
          const date = readDatePublished(entry);
          if (date) return date;
        }
      } else if (value && typeof value === 'object') {
        if (typeof value.datePublished === 'string' && value.datePublished.trim()) {
          return value.datePublished.trim();
        }
        for (const entry of Object.values(value)) {
          const date = readDatePublished(entry);
          if (date) return date;
        }
      }
      return null;
    };

    let publicationDate = null;
    const selectors = [
      'meta[property="article:published_time"]',
      'meta[itemprop="datePublished"]',
      'meta[name="date"]',
      'time[datetime]',
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const value = element?.getAttribute('content') || element?.getAttribute('datetime');
      if (value?.trim()) {
        publicationDate = value.trim();
        break;
      }
    }

    if (!publicationDate) {
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const date = readDatePublished(JSON.parse(script.textContent));
          if (date) {
            publicationDate = date;
            break;
          }
        } catch { /* JSON-LD inválido; tenta o próximo bloco. */ }
      }
    }

    const contentSelectors = ['.mc-article-body', '.content-text', 'article', 'main'];
    let content = null;
    let maxLength = 0;
    for (const selector of contentSelectors) {
      for (const element of document.querySelectorAll(selector)) {
        const text = (element.innerText || '').trim().replace(/\s+\n{3,}/g, '\n\n');
        if (text.length > maxLength) {
          maxLength = text.length;
          content = text;
        }
      }
    }

    return { title, subtitle, publicationDate, content };
  });
}

function log(quiet, ...args) {
  if (!quiet) console.log(...args);
}

// Abre a página inicial do G1 e aguarda a renderização. `waitFor` lista os
// seletores aguardados; coletas separadas só aguardam o que efetivamente usam.
async function loadHomePage(page, { waitFor = [] } = {}) {
  await page.goto(G1_URL, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
  for (const selector of waitFor) {
    await page.waitForSelector(selector, { timeout: SELECTOR_TIMEOUT_MS }).catch(() => {});
  }
  // Pequena espera para garantir a renderização completa dos destaques.
  await new Promise((resolve) => setTimeout(resolve, HOME_SETTLE_MS));
}

async function captureHomeScreenshot(page, { capture, screenshotsDir, screenshots }) {
  if (!capture) return;
  try {
    screenshots.push(await captureScreenshot(page, { label: 'g1-home', dir: screenshotsDir }));
  } catch (error) {
    console.error('[G1] Não foi possível capturar screenshot da home do G1:', error.message);
  }
}

// Identifica links dos destaques principais. Lê APENAS `.bstn-hl-mainitem`.
async function extractHighlightLinks(page, seenUrls) {
  const highlightData = await page.evaluate((highlightSelector, titleSelector) => {
    return Array.from(document.querySelectorAll(highlightSelector)).map((element) => {
      const title = element.querySelector(titleSelector)?.innerText?.trim() || element.innerText?.trim() || null;
      let url = null;
      let current = element;
      while (current && !url) {
        if (current.getAttribute) {
          url = current.getAttribute('href') || current.getAttribute('data-mrf-link') || null;
        }
        current = current.parentElement;
      }
      return { title, url };
    });
  }, HIGHLIGHT_SELECTOR, HIGHLIGHT_TITLE_SELECTOR);

  const highlights = [];
  for (const highlight of highlightData) {
    if (!highlight.title || !highlight.url || !isArticleUrl(highlight.url)) continue;
    if (seenUrls.has(highlight.url)) continue;
    seenUrls.add(highlight.url);
    highlights.push({ title: highlight.title, url: highlight.url, isHighlight: true });
  }
  return highlights;
}

// Lê APENAS as URLs dos destaques `.bstn-hl-mainitem` para servir de exclusão
// na coleta do feed. Nada é visitado, processado ou salvo a partir daqui.
async function extractHighlightUrls(page) {
  const urls = await page.evaluate((highlightSelector) => {
    return Array.from(document.querySelectorAll(highlightSelector)).map((element) => {
      let url = null;
      let current = element;
      while (current && !url) {
        if (current.getAttribute) {
          url = current.getAttribute('href') || current.getAttribute('data-mrf-link') || null;
        }
        current = current.parentElement;
      }
      return url;
    });
  }, HIGHLIGHT_SELECTOR);

  return urls.filter((url) => url && isArticleUrl(url));
}

// Identifica notícias da seção feed. Lê APENAS `.feed-post`, ignora itens
// dentro de `.bstn-hl-mainitem` e URLs já vistas (exclui os destaques).
async function extractFeedLinks(page, seenUrls) {
  const feedData = await page.evaluate((feedSelector, linkSelector, highlightSelector) => {
    return Array.from(document.querySelectorAll(feedSelector))
      .filter((card) => !card.closest(highlightSelector))
      .map((card) => {
        const link = card.querySelector(linkSelector);
        const title = (link?.innerText || link?.getAttribute('title') || '').trim().replace(/\s+/g, ' ');
        return { title, url: link?.href || null };
      });
  }, FEED_SELECTOR, FEED_LINK_SELECTOR, HIGHLIGHT_SELECTOR);

  const regularNews = [];
  for (const entry of feedData) {
    if (!entry.title || !entry.url || !isArticleUrl(entry.url)) continue;
    if (seenUrls.has(entry.url)) continue;
    seenUrls.add(entry.url);
    regularNews.push({ title: entry.title, url: entry.url, isHighlight: false });
  }
  return regularNews;
}

// Visita cada notícia informada e extrai título, subtítulo, conteúdo, data e URL.
// Reutilizado pelas coletas de destaques, demais notícias e coleta completa.
async function processNewsList(page, list, { capture, screenshotsDir, screenshots, quiet }) {
  const items = [];

  for (let index = 0; index < list.length; index += 1) {
    const news = list[index];
    log(quiet, `[G1] Processando notícia ${index + 1}/${list.length}: ${news.title}`);

    try {
      await page.goto(news.url, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
      await page.waitForSelector('h1', { timeout: ARTICLE_TIMEOUT_MS }).catch(() => {});

      const extracted = await extractArticleData(page);

      if (!extracted.title || !news.url) {
        console.error('[G1] Campos obrigatórios vazios; notícia não processada:', news.url);
        continue;
      }

      if (capture) {
        try {
          screenshots.push(await captureScreenshot(page, { label: 'g1-noticia', dir: screenshotsDir }));
        } catch (error) {
          console.error('[G1] Não foi possível capturar screenshot da notícia do G1:', error.message);
        }
      }

      const title = extracted.title || news.title;
      const item = {
        title,
        subtitle: extracted.subtitle,
        content: extracted.content,
        publicationDate: extracted.publicationDate,
        url: news.url,
        isHighlight: news.isHighlight,
      };

      if (!item.content || !item.publicationDate) {
        console.error('[G1] Extração incompleta (conteúdo ou data ausentes):', item.url);
      }

      items.push(item);
    } catch (error) {
      console.error('[G1] Falha na extração da notícia:', news.url, error.message);
    }
  }

  return items;
}

// Coleta SOMENTE os 3 destaques principais identificados em `.bstn-hl-mainitem`.
// Não identifica, visita, processa nem salva as demais notícias do feed.
async function collectHighlights(page, options = {}) {
  const capture = options.captureScreenshots !== false;
  const quiet = options.quiet === true;
  const screenshots = [];
  const seenUrls = new Set();

  try {
    log(quiet, '[G1] Iniciando automação e abrindo o portal G1...');
    await loadHomePage(page, { waitFor: [HIGHLIGHT_SELECTOR] });
    await captureHomeScreenshot(page, { capture, screenshotsDir: options.screenshotsDir, screenshots });

    const highlights = (await extractHighlightLinks(page, seenUrls)).slice(0, MAX_HIGHLIGHTS);
    log(quiet, `[G1] ${highlights.length} destaques principais identificados.`);

    const items = await processNewsList(page, highlights, {
      capture,
      screenshotsDir: options.screenshotsDir,
      screenshots,
      quiet,
    });

    log(quiet, `[G1] Coleta concluída: ${items.length} destaque(s) principal(is) processado(s) com sucesso.`);
    return { items, screenshots };
  } catch (error) {
    console.error('[G1] Não foi possível carregar ou extrair os destaques do G1:', error.message);
    return { items: [], screenshots };
  }
}

// Coleta SOMENTE as demais notícias do feed identificadas por `.feed-post`.
// Exclui os 3 destaques principais (`.bstn-hl-mainitem`) e URLs duplicadas.
async function collectFeedNews(page, options = {}) {
  const capture = options.captureScreenshots !== false;
  const quiet = options.quiet === true;
  const screenshots = [];

  try {
    log(quiet, '[G1] Iniciando automação e abrindo o portal G1...');
    await loadHomePage(page, { waitFor: [HIGHLIGHT_SELECTOR, FEED_LINK_SELECTOR] });
    await captureHomeScreenshot(page, { capture, screenshotsDir: options.screenshotsDir, screenshots });

    // Destaques são apenas exclusão: não são visitados, processados nem salvos aqui.
    const seenUrls = new Set(await extractHighlightUrls(page));
    const regularNews = await extractFeedLinks(page, seenUrls);
    log(quiet, `[G1] ${regularNews.length} demais notícias identificadas no feed.`);

    const items = await processNewsList(page, regularNews, {
      capture,
      screenshotsDir: options.screenshotsDir,
      screenshots,
      quiet,
    });

    log(quiet, `[G1] Coleta concluída: ${items.length} notícia(s) do feed processada(s) com sucesso.`);
    return { items, screenshots };
  } catch (error) {
    console.error('[G1] Não foi possível carregar ou extrair o feed do G1:', error.message);
    return { items: [], screenshots };
  }
}

// Coleta COMPLETA: destaques principais + demais notícias, sem duplicatas.
// Preserva o comportamento original usado por `npm start`.
async function collectNews(page, options = {}) {
  const capture = options.captureScreenshots !== false;
  const quiet = options.quiet === true;
  const screenshots = [];
  const items = [];
  const seenUrls = new Set();

  try {
    log(quiet, '[G1] Iniciando automação e abrindo o portal G1...');
    await loadHomePage(page, { waitFor: [HIGHLIGHT_SELECTOR, FEED_LINK_SELECTOR] });
    await captureHomeScreenshot(page, { capture, screenshotsDir: options.screenshotsDir, screenshots });

    const highlights = await extractHighlightLinks(page, seenUrls);
    log(quiet, `[G1] ${highlights.length} destaques principais identificados.`);

    const regularNews = await extractFeedLinks(page, seenUrls);
    log(quiet, `[G1] ${regularNews.length} demais notícias identificadas no feed.`);

    const allNews = [...highlights, ...regularNews];
    const processed = await processNewsList(page, allNews, {
      capture,
      screenshotsDir: options.screenshotsDir,
      screenshots,
      quiet,
    });
    items.push(...processed);

    log(quiet, `[G1] Coleta concluída: ${items.length} notícias processadas com sucesso.`);
    return { items, screenshots };
  } catch (error) {
    console.error('[G1] Não foi possível carregar ou extrair o feed do G1:', error.message);
    return { items: [], screenshots };
  }
}

module.exports = {
  collectNews,
  collectHighlights,
  collectFeedNews,
  extractArticleData,
  G1_URL,
  HIGHLIGHT_SELECTOR,
  FEED_SELECTOR,
  MAX_HIGHLIGHTS,
};

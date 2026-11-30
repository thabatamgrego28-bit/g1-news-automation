const G1_URL = 'https://g1.globo.com/';
const { captureScreenshot } = require('../../services/screenshot');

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

async function collectNews(page, options = {}) {
  const capture = options.captureScreenshots !== false;
  const screenshots = [];
  const items = [];
  const seenUrls = new Set();

  try {
    console.log('[G1] Iniciando automação e abrindo o portal G1...');
    await page.goto(G1_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.bstn-hl-mainitem', { timeout: 20000 }).catch(() => {});
    await page.waitForSelector('a.feed-post-link', { timeout: 20000 }).catch(() => {});
    // Pequena espera para garantir a renderização completa dos destaques.
    await new Promise((resolve) => setTimeout(resolve, 3000));

    if (capture) {
      try {
        screenshots.push(await captureScreenshot(page, { label: 'g1-home', dir: options.screenshotsDir }));
      } catch (error) {
        console.error('[G1] Não foi possível capturar screenshot da home do G1:', error.message);
      }
    }

    const highlightData = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('.bstn-hl-mainitem')).map((element) => {
        const title = element.querySelector('.bstn-hl-title')?.innerText?.trim() || element.innerText?.trim() || null;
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
    });

    const highlights = [];
    for (const highlight of highlightData) {
      if (!highlight.title || !highlight.url || !isArticleUrl(highlight.url)) continue;
      if (seenUrls.has(highlight.url)) continue;
      seenUrls.add(highlight.url);
      highlights.push({ title: highlight.title, url: highlight.url, isHighlight: true });
    }
    console.log(`[G1] ${highlights.length} destaques principais identificados.`);

    const feedData = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('.feed-post')).map((card) => {
        const link = card.querySelector('a.feed-post-link');
        const title = (link?.innerText || link?.getAttribute('title') || '').trim().replace(/\s+/g, ' ');
        return { title, url: link?.href || null };
      });
    });

    const regularNews = [];
    for (const entry of feedData) {
      if (!entry.title || !entry.url || !isArticleUrl(entry.url)) continue;
      if (seenUrls.has(entry.url)) continue;
      seenUrls.add(entry.url);
      regularNews.push({ title: entry.title, url: entry.url, isHighlight: false });
    }
    console.log(`[G1] ${regularNews.length} demais notícias identificadas no feed.`);

    const allNews = [...highlights, ...regularNews];

    for (let index = 0; index < allNews.length; index += 1) {
      const news = allNews[index];
      console.log(`[G1] Processando notícia ${index + 1}/${allNews.length}: ${news.title}`);

      try {
        await page.goto(news.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForSelector('h1', { timeout: 10000 }).catch(() => {});

        const extracted = await extractArticleData(page);

        if (!extracted.title || !news.url) {
          console.error('[G1] Campos obrigatórios vazios; notícia não processada:', news.url);
          continue;
        }

        if (capture) {
          try {
            screenshots.push(await captureScreenshot(page, { label: 'g1-noticia', dir: options.screenshotsDir }));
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

    console.log(`[G1] Coleta concluída: ${items.length} notícias processadas com sucesso.`);
    return { items, screenshots };
  } catch (error) {
    console.error('[G1] Não foi possível carregar ou extrair o feed do G1:', error.message);
    return { items: [], screenshots };
  }
}

module.exports = { collectNews, G1_URL };
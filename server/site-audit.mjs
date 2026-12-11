import {inspectFoundations} from './audit-foundations.mjs';
import {detectPlatform} from './audit-platform.mjs';
import {buildInventory, selectInventoryPages, inventoryReport} from './audit-inventory.mjs';
import {readAuditPage, summarizeAuditPages} from './audit-evidence.mjs';
import {attrs, readLinks, additionalPages} from './site-links.mjs';
import {Resolver} from 'node:dns/promises';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {BlockList, isIP} from 'node:net';

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(address, prefix);

export function auditTarget(message) {
  const explicit = message.match(/https?:\/\/[^\s<>"`]+/i);
  const bare = message.match(/(?:^|[\s(])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#][^\s<>"`]*)?)(?=$|[\s).,!])/i);
  if (explicit) return explicit[0].replace(/[),.!?]+$/, '');
  if (bare) return 'https://' + bare[1].replace(/[),.!?]+$/, '');
}

export async function fetchPublicPage(address, signal, redirects = 0, requiredOrigin) {
  const url = new URL(address);
  url.hash = '';
  if (requiredOrigin && url.origin !== requiredOrigin) throw Error('The page moved outside the inspected site.');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.port || isIP(url.hostname) || url.hostname.startsWith('[') ||
      !url.hostname.includes('.') || url.hostname.endsWith('.') ||
      /\.(?:localhost|local|internal|test|invalid|onion|home\.arpa)$/i.test(url.hostname)) {
    throw Error('Use a public HTTP or HTTPS hostname on its standard port.');
  }

  // Resolve once per hop and pin the connection to the checked address.
  const dnsResolver = new Resolver({timeout: 1500, tries: 1});
  const cancelLookup = () => dnsResolver.cancel();
  signal.throwIfAborted();
  signal.addEventListener('abort', cancelLookup, {once: true});
  let addresses;
  try {
    addresses = await dnsResolver.resolve4(url.hostname);
  } finally {
    signal.removeEventListener('abort', cancelLookup);
  }
  signal.throwIfAborted();
  if (!addresses.length || addresses.some(ip => blocked.check(ip))) {
    throw Error('The hostname has no eligible public address.');
  }
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const result = await new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false, family: 4, autoSelectFamily: false, signal,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      headers: {'User-Agent': 'ThinkMarketing-Toolbox-Audit/1.0', 'Accept-Encoding': 'identity'},
    }, async response => {
      const {statusCode: status, headers} = response;
      if (status !== 200) {
        response.destroy();
        resolve({status, headers, url: url.href, text: ''});
        return;
      }
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 1024 * 1024) throw Error('The response exceeded the audit size limit.');
          chunks.push(chunk);
        }
        resolve({status, headers, url: url.href, text: Buffer.concat(chunks).toString('utf8')});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
    req.end();
  });
  if ([301, 302, 303, 307, 308].includes(result.status) && result.headers.location) {
    if (redirects >= 4) throw Error('The URL exceeded the redirect limit.');
    const next = await fetchPublicPage(new URL(result.headers.location, url), signal, redirects + 1, requiredOrigin);
    return {...next, redirects: [{from: url.href, to: new URL(result.headers.location, url).href, status: result.status}, ...(next.redirects || [])]};
  }
  return result;
}

const entities = new Map(Object.entries({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“'}));
const clean = (value, limit = 240) => (value || '').replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
    if (!code.startsWith('#')) return entities.get(code) ?? entity;
    const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
  }).replace(/\s+/g, ' ').trim().slice(0, limit);
// Capture text and link labels only. The report never embeds a third-party page.
export function inspectPageContent(source, address) {
  const markup = source.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const mainElement = markup.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1];
  const main = mainElement ?? markup.replace(/<(head|header|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const sections = [...main.matchAll(/<(h[12]|p)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)]
    .map(([, tag, value]) => ({tag: tag.toLowerCase(), text: clean(value)})).filter(item => item.text);
  const headingIndex = sections.findIndex(item => item.tag === 'h1');
  const introduction = sections.slice(Math.max(0, headingIndex + 1)).find(item => item.tag !== 'h1');
  const navigation = [...markup.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav\s*>/gi)]
    .flatMap(([, nav]) => readLinks(nav, address).filter(link => link.url).map(link => clean(link.text)));
  return {
    headline: headingIndex >= 0 ? sections[headingIndex].text : '',
    intro: introduction?.text || '',
    introType: introduction?.tag || '',
    navigation: [...new Set(navigation.filter(Boolean))].slice(0, 4),
    mainParagraphs: mainElement === undefined ? null : sections.filter(item => item.tag === 'p').length,
    subheadings: sections.filter(item => item.tag === 'h2').map(item => item.text).slice(0, 4),
  };
}

// Retain bounded excerpts with element and region information for evidence and scoring.
function collectRubricEvidence(source, url, metadata) {
  const markup = source.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const main = markup.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1];
  const readable = main ?? markup.replace(/<(head|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  function excerpts(html, limit, length = 240) {
    return [...html.matchAll(/<(h[1-6]|p|li|address)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)]
      .map(([, element, raw]) => ({element: element.toLowerCase(), text: clean(raw, length)}))
      .filter(({text}) => text).slice(0, limit);
  }
  function linkRecords(html, limit) {
    return readLinks(html, url).filter(link => link.url && !link.url.search && !link.url.hash)
      .slice(0, limit).map(link => ({label: clean(link.text), destination: link.url.href}));
  }
  const formMarkup = [...markup.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form\s*>/gi)].slice(0, 2);
  const forms = formMarkup.map(([, html]) => {
    const labels = [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label\s*>/gi)].map(([, text]) => clean(text)).filter(Boolean);
    const required = [...html.matchAll(/<(?:input|textarea|select)\b([^>]*)>/gi)]
      .filter(([, value]) => /(?:^|\s)required(?:\s|=|$)/i.test(value)).length;
    return {labels: labels.slice(0, 16), required, submitControl: /<button\b|<input\b[^>]*type=["']?submit\b/i.test(html)};
  });
  const nav = [...markup.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav\s*>/gi)].map(([, html]) => html).join(' ');
  const footer = markup.match(/<footer\b[^>]*>([\s\S]*?)<\/footer\s*>/i)?.[1] || '';
  const statements = excerpts(readable, 1000, 540).filter(item => !item.text.endsWith('?'));
  const context = {
    coverage: statements.filter(({text}) => /\b(?:we (?:serve|cover)|serving|service area|service coverage|throughout)\b/i.test(text)).slice(0, 10),
    availability: statements.filter(({text}) => /\b(?:24[ /-]7|after.hours|opening hours|business hours|by appointment|around the clock|any time of day)\b/i.test(text)).slice(0, 10),
    followup: statements.filter(({text}) => /\b(?:follow up|confirm your appointment|get back to you|respond within|we(?:’|')ll (?:reply|respond|contact|get back))\b/i.test(text)).slice(0, 8),
    visit: statements.filter(({text}) => /\b(?:visit (?:us|our)|located at|we come to you|walk.ins welcome|by appointment)\b/i.test(text)).slice(0, 8),
  };
  const offices = excerpts(footer, 100, 360).flatMap(({text}) => {
    const number = text.match(/(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/);
    const city = text.match(/,\s*([A-Za-z][A-Za-z .'-]{1,35}),\s*([A-Z]{2})\s*\d{5}\b/);
    return number && city ? [{role: `${city[1].trim()}, ${city[2]} office`, number: number[0], text}] : [];
  }).slice(0, 8);
  const emailLinks = readLinks(markup, url).filter(link => /^mailto:/i.test(link.href)).slice(0, 10)
    .map(link => ({label: clean(link.text), destination: link.href.split('?')[0].slice(0, 254)}));
  return {
    context, offices, emailLinks,
    mainExcerpts: excerpts(readable, 28),
    footerExcerpts: excerpts(footer, 12),
    mainLinks: linkRecords(readable, 32), navigationLinks: linkRecords(nav, 24),
    forms, siteName: metadata.siteName, metaDescription: metadata.description, jsonLd: metadata.jsonLd,
  };
}

export function inspectHtml(source, headers = {}) {
  const html = source.replace(/<!--[\s\S]*?-->/g, '');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const markup = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const meta = [...markup.matchAll(/<meta\b[^>]*>/gi)].map(match => attrs(match[0]));
  const links = [...markup.matchAll(/<link\b[^>]*>/gi)].map(match => attrs(match[0]));
  const h1 = [...markup.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map(match => clean(match[1])).filter(Boolean);
  const indexDirectives = meta.filter(tag => /^(robots|googlebot)$/i.test(tag.name))
    .map(tag => ({agent: tag.name, content: clean(tag.content)}));
  const scriptText = scripts.map(([, attributes, body]) => attributes + '\n' + body).join('\n');
  const jsonLd = scripts.filter(([, attributes]) => attrs(attributes).type?.toLowerCase() === 'application/ld+json');
  let validJsonLd = 0;
  const jsonLdTypes = new Set();
  for (const [, , body] of jsonLd) {
    try {
      const data = JSON.parse(body);
      if (!data || typeof data !== 'object') continue;
      validJsonLd++;
      const stack = [data];
      for (let seen = 0; stack.length && seen < 500 && jsonLdTypes.size < 24; seen++) {
        const node = stack.pop();
        for (const type of [node['@type']].flat()) {
          if (typeof type === 'string' && /^[a-z][\w:/.#-]{0,99}$/i.test(type)) jsonLdTypes.add(type);
        }
        for (const value of Object.values(node)) {
          if (value && typeof value === 'object') stack.push(value);
        }
      }
    } catch { /* Malformed blocks remain visible in the parse count. */ }
  }
  const thinkBuilt = meta.some(tag => /^generator$/i.test(tag.name) && /^\s*Think Marketing\b/i.test(tag.content || '')) ||
    readLinks(markup, 'https://audit.invalid/').some(link =>
      /^(?:www\.)?thinkmarketingbend\.com$/i.test(link.url?.hostname || '') &&
      /\b(?:(?:website|site|built|designed|developed|powered|design|development).{0,45}think marketing|think marketing.{0,24}(?:website|web design))\b/i.test(link.visibleText + ' ' + link.text)) ||
    [...markup.matchAll(/<footer\b[^>]*>([\s\S]*?)<\/footer>/gi)].some(([, footer]) =>
      [...footer.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)].some(match =>
        /\b(?:built|designed|developed|website|web design)\s+by\s*:?$/i.test(clean(footer.slice(Math.max(0, match.index - 180), match.index))) &&
        readLinks(match[0], 'https://audit.invalid/').some(link => /^(?:www\.)?thinkmarketingbend\.com$/i.test(link.url?.hostname || '') &&
          /think marketing/i.test(link.visibleText))));
  const actionButtons = [...markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button\s*>|<input\b([^>]*)>/gi)].flatMap(([, buttonAttributes, body, inputAttributes]) => {
    const attributes = buttonAttributes ?? inputAttributes;
    const props = attrs(attributes);
    if ('disabled' in props || /(?:^|\s)disabled(?:\s|$)/i.test(attributes) || props['aria-disabled'] === 'true' ||
      inputAttributes !== undefined && !/^(?:button|submit)$/i.test(props.type || '')) return [];
    const label = clean(props['aria-label'] || props.value || body);
    const patterns = {call: /\b(?:call us|call now|call today)\b/i, booking: /\b(?:book|reserve|schedule)\b/i,
      quote: /\b(?:quote|estimate)\b/i, contact: /\b(?:contact|get in touch|send inquiry)\b/i, ordering: /\b(?:order now|order online)\b/i};
    const kind = Object.keys(patterns).find(key => patterns[key].test(label));
    return kind ? [kind] : [];
  });
  return {
    title: clean(markup.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]),
    description: clean(meta.find(tag => /^description$/i.test(tag.name))?.content),
    siteName: clean(meta.find(tag => /^og:site_name$/i.test(tag.property))?.content, 120),
    canonical: clean(links.find(tag => /(?:^|\s)canonical(?:\s|$)/i.test(tag.rel))?.href),
    h1: h1.slice(0, 5), h1Count: h1.length,
    visibleCopySample: clean(markup.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]),
    indexDirectives, xRobotsTag: clean(headers['x-robots-tag']),
    jsonLd: {found: jsonLd.length, validJson: validJsonLd}, jsonLdTypes: [...jsonLdTypes], thinkBuilt, actionButtons,
    verificationMeta: meta.some(tag => /^google-site-verification$/i.test(tag.name) && tag.content?.trim()),
    analytics: {
      leadEvent: /\b(?:gtag\s*\(\s*['"]event['"]\s*,\s*['"]|event\s*:\s*['"])(?:generate_lead|form_submit|book_appointment|request_quote|call_click|phone_click|conversion)\b/i.test(scriptText),
      googleTag: /googletagmanager\.com\/gtag\/js\b|\bgtag\s*\(/i.test(scriptText),
      ga4Signal: /\bgtag\s*\(\s*['"]config['"]\s*,\s*['"]G-[A-Z0-9]+/i.test(scriptText) || /\bG-[A-Z0-9]{4,}\b/i.test(scriptText) && /gtag|googletagmanager|google-analytics/i.test(scriptText),
      googleTagManager: /googletagmanager\.com\/(?:gtm\.js|ns\.html)\?[^"'\s]*id=GTM-|gtm\.start[\s\S]*?GTM-/i.test(html),
      otherSignals: ['plausible.io/js', 'cdn.usefathom.com', 'cloud.umami.is', 'matomo.js']
        .filter(marker => scriptText.toLowerCase().includes(marker)),
    },
  };
}

const crawlers = ['Googlebot', 'OAI-SearchBot', 'GPTBot', 'Google-Extended', 'Claude-SearchBot', 'ClaudeBot', 'PerplexityBot'];

function matchesRobotsPath(pattern, path) {
  const anchored = pattern.endsWith('$');
  const [prefix, ...parts] = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(prefix)) return false;
  if (!parts.length) return !anchored || path === prefix;
  const suffix = anchored ? parts.pop() : '';
  if (suffix && !path.endsWith(suffix)) return false;
  const end = path.length - suffix.length;
  let offset = prefix.length;
  for (const part of parts) {
    const index = path.indexOf(part, offset);
    if (index === -1) return false;
    offset = index + part.length;
  }
  return offset <= end;
}

export function inspectRobots(text, path) {
  const groups = [];
  const sitemaps = [];
  let group;
  for (const line of text.split(/\r?\n/)) {
    const [, field, value] = line.split('#', 1)[0].match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/) || [];
    switch (field?.toLowerCase()) {
      case 'user-agent':
        if (!value) break;
        if (!group || group.hasRules) {
          group = {agents: [], rules: [], hasRules: false};
          groups.push(group);
        }
        group.agents.push(value.toLowerCase());
        break;
      case 'allow':
      case 'disallow':
        if (group) {
          group.hasRules = true;
          if (value.startsWith('/')) group.rules.push({allow: field.toLowerCase() === 'allow', pattern: value});
        }
        break;
      case 'sitemap':
        if (sitemaps.length < 5 && /^https?:\/\//i.test(value)) sitemaps.push(value.slice(0, 500));
    }
  }
  const normalize = value => encodeURI(value).replace(/%25([\da-f]{2})/gi, (_, hex) => {
    const character = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9._~-]/.test(character) ? character : '%' + hex.toUpperCase();
  });
  const robotsPath = normalize(path);
  return {sitemaps, crawlers: crawlers.map(agent => {
    const specific = groups.filter(group => group.agents.includes(agent.toLowerCase()));
    const applicable = specific.length ? specific : groups.filter(group => group.agents.includes('*'));
    let match;
    for (const {rules} of applicable) {
      for (const rule of rules) {
        const pattern = normalize(rule.pattern);
        const weight = pattern.replaceAll('*', '').replace(/\$$/, '').replace(/%[\dA-F]{2}/g, '_').length;
        if (matchesRobotsPath(pattern, robotsPath) &&
            (!match || weight > match.weight || (weight === match.weight && rule.allow))) {
          match = {...rule, weight};
        }
      }
    }
    return {agent, status: match?.allow === false ? 'blocked' : 'allowed', rule: match?.pattern ?? null,
      group: specific.length ? 'named' : applicable.length ? 'wildcard' : 'none'};
  })};
}

export async function inspectSitemap(origin, advertised, signal, fetchPage = fetchPublicPage, collectUrls) {
  const candidates = new Set();
  const urls = new Set();
  const sources = [];
  let incomplete = false;
  const files = [];
  const urlsByType = new Map();
  const fileLimit = 12;
  const concurrentFiles = 4;

  function sitemapUrl(value) {
    try {
      const url = new URL(value.replaceAll('&amp;', '&'));
      return url.origin === origin && !url.username && !url.password && !url.hash ? url.href : null;
    } catch {
      return null;
    }
  }

  for (const value of advertised) {
    const url = sitemapUrl(value);
    if (url) candidates.add(url);
    else incomplete = true;
  }
  if (!candidates.size) candidates.add(new URL('/sitemap.xml', origin).href);
  const seen = new Set();
  while (candidates.size && seen.size < fileLimit && !signal.aborted) {
    const batch = [...candidates].slice(0, Math.min(concurrentFiles, fileLimit - seen.size));
    const results = await Promise.allSettled(batch.map(url => {
      candidates.delete(url);
      seen.add(url);
      return fetchPage(url, signal, 0, origin);
    }));
    for (const result of results) {
      if (result.status === 'rejected' || result.value.status !== 200 || typeof result.value.text !== 'string' ||
          new URL(result.value.url).origin !== origin) {
        incomplete = true;
        continue;
      }
      const xml = result.value.text.replace(/<!--[\s\S]*?-->/g, '').trim().replace(/^(?:<\?xml(?:-stylesheet)?\b[^?]*\?>\s*)+/i, '');
      const root = xml.match(/^<(urlset|sitemapindex)\b[^>]*>([\s\S]*)<\/\1>$/i);
      if (!root) {
        incomplete = true;
        continue;
      }
      sources.push(result.value.url);
      const index = root[1].toLowerCase() === 'sitemapindex';
      const entries = index ? /<sitemap\b[^>]*>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/gi
        : /<url\b[^>]*>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/gi;
      const matches = [...root[2].matchAll(entries)];
      const entryTags = index ? /<sitemap\b/gi : /<url\b/gi;
      if (matches.length !== [...root[2].matchAll(entryTags)].length) incomplete = true;
      const sourcePath = new URL(result.value.url).pathname;
      const type = /(?:^|\/)page-sitemap\d*\.xml$/i.test(sourcePath) ? 'pages'
        : /(?:^|\/)post-sitemap\d*\.xml$/i.test(sourcePath) ? 'posts' : 'other';
      const listed = new Set();
      for (const [, value] of matches) {
        const url = sitemapUrl(value.trim());
        if (!url) {
          incomplete = true;
          continue;
        }
        if (index) {
          if (!seen.has(url)) candidates.add(url);
        } else {
          urls.add(url);
          listed.add(url);
          if (!urlsByType.has(url) || urlsByType.get(url) === 'other') urlsByType.set(url, type);
        }
      }
      if (!index) files.push({url: result.value.url, type, urlCount: listed.size});
    }
  }
  if (collectUrls) collectUrls(urls);
  return {
    status: !sources.length ? 'unavailable' : incomplete || candidates.size ? 'partial' : 'read',
    urlCount: sources.length ? urls.size : null,
    sources, files,
    ...(files.some(file => file.type !== 'other') ? {
      breakdown: Object.fromEntries(['pages', 'posts', 'other'].map(type => [
        type, [...urlsByType.values()].filter(value => value === type).length,
      ])),
    } : {}),
  };
}

export async function auditSite(target, parentSignal, fetchPage = fetchPublicPage, {includeInventory = false, area = '', onProgress = () => {}} = {}) {
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(9500)]);
  let page;
  onProgress({stage: 'connect'});
  try {
    page = await fetchPage(target, signal);
  } catch {
    return {requestedUrl: target, error: 'Could not fetch the public URL within the audit limits.'};
  }
  const result = {requestedUrl: target, inspectedUrl: page.url, httpStatus: page.status};
  if (page.status !== 200 || !/^(text\/html|application\/xhtml\+xml)\b/i.test(page.headers['content-type'] || '')) {
    return {...result, error: 'The URL did not return an HTML page with HTTP 200.'};
  }
  onProgress({stage: 'entry', path: new URL(page.url).pathname, status: page.status});
  result.page = inspectHtml(page.text, page.headers);
  const url = new URL(page.url);
  const robotsUrl = new URL('/robots.txt', url);
  const origin = url.origin;
  const resolver = new Resolver({timeout: 1200, tries: 1});
  let sitemapUrls = new Set();
  let sitemap;
  const initialLinks = readLinks(page.text, page.url);
  const robotsSignal = includeInventory ? AbortSignal.any([signal, AbortSignal.timeout(2100)]) : signal;
  const robotsFetch = Promise.allSettled([fetchPage(robotsUrl, robotsSignal, 0, origin)]);
  const dnsFetch = Promise.allSettled([resolver.resolveTxt(url.hostname)]);
  let candidates = additionalPages({url: page.url, links: initialLinks}, 4);
  if (includeInventory) {
    onProgress({stage: 'discovery'});
    const [robots] = await robotsFetch;
    const robotsInfo = readRobots(robots, robotsUrl, url);
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(3600)]);
    sitemap = await inspectSitemap(origin, robotsInfo.sitemaps || [], discoverySignal, fetchPage, urls => { sitemapUrls = urls; });
    const discovered = buildInventory(origin, page, sitemapUrls, [page]);
    onProgress({stage: 'sitemap', status: sitemap.status, listed: sitemap.urlCount, discovered: discovered.size});
    const primaryActions = readAuditPage(page, result.page).actions.filter(action => action.canCheck);
    candidates = selectInventoryPages(discovered, origin, page, 12, primaryActions.map(action => action.destination));
    if (url.pathname !== '/') {
      const home = new URL('/', origin);
      candidates = [home, ...candidates.filter(candidate => candidate.href !== home.href)];
    }
  }
  const pages = new Map([[page.url, page]]);
  const statuses = new Map([[page.url, page.status]]);
  const unavailable = [];
  const attempted = [{url: target, finalUrl: page.url, status: page.status, readable: true, redirects: page.redirects || []}];
  const seen = new Set([page.url, target]);
  const sampleLimit = includeInventory ? 8 : 5;
  const attemptLimit = includeInventory ? 12 : 5;
  const queue = [...candidates];
  const reportedPages = new Set([page.url]);
  onProgress({stage: 'crawl', inspected: 1, limit: sampleLimit});
  while (queue.length && pages.size < sampleLimit && attempted.length < attemptLimit && !signal.aborted) {
    const batch = [];
    const slots = Math.min(sampleLimit - pages.size, attemptLimit - attempted.length);
    while (queue.length && batch.length < slots) {
      const candidate = queue.shift();
      if (seen.has(candidate.href)) continue;
      seen.add(candidate.href);
      batch.push(candidate);
    }
    const sampled = await Promise.allSettled(batch.map(async candidate => {
      let response;
      try { response = await fetchPage(candidate, signal, 0, origin); }
      catch (error) {
        onProgress({stage: 'page_unavailable', path: candidate.pathname});
        throw error;
      }
      const final = new URL(response.url);
      const readable = final.origin === origin && response.status === 200 &&
        /^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers['content-type'] || '');
      if (readable && reportedPages.has(response.url)) {
        onProgress({stage: 'duplicate', path: candidate.pathname, destination: final.pathname});
      } else if (readable) {
        reportedPages.add(response.url);
        onProgress({stage: 'page', path: final.pathname, inspected: reportedPages.size, limit: sampleLimit});
      } else {
        onProgress({stage: 'page_unavailable', path: candidate.pathname, status: response.status});
      }
      return response;
    }));
    for (const [index, response] of sampled.entries()) {
      const requested = batch[index].href;
      if (response.status !== 'fulfilled' || new URL(response.value.url).origin !== origin) {
        unavailable.push({url: requested, status: null});
        attempted.push({url: requested, status: null, readable: false, redirects: []});
        if (includeInventory) statuses.set(requested, null);
        continue;
      }
      const candidate = response.value;
      seen.add(candidate.url);
      statuses.set(requested, candidate.status);
      statuses.set(candidate.url, candidate.status);
      const readable = candidate.status === 200 && /^(text\/html|application\/xhtml\+xml)\b/i.test(candidate.headers['content-type'] || '');
      attempted.push({url: requested, finalUrl: candidate.url, status: candidate.status, readable,
        redirects: candidate.redirects || [], duplicateDestination: readable && pages.has(candidate.url)});
      if (readable) pages.set(candidate.url, candidate);
      else unavailable.push({url: requested, status: candidate.status});
    }
  }
  const [[robots], [dns]] = await Promise.all([robotsFetch, dnsFetch]);
  const rootAttempt = attempted.find(item => new URL(item.url).pathname === '/' && item.readable);
  const homepage = (rootAttempt && pages.get(rootAttempt.finalUrl)) || [...pages.values()].find(candidate => {
    const address = new URL(candidate.url);
    return address.pathname === '/' && !address.search;
  });
  result.robots = readRobots(robots, robotsUrl, url);
  const pageEvidence = [...pages.values()].map(candidate =>
    readAuditPage(candidate, candidate === page ? result.page : inspectHtml(candidate.text, candidate.headers)));
  onProgress({stage: 'evidence'});
  [result.sitemap, result.siteReview] = await Promise.all([
    sitemap ?? inspectSitemap(origin, result.robots.sitemaps || [], signal, fetchPage),
    summarizeAuditPages(pageEvidence, origin, signal, fetchPage, statuses),
  ]);
  result.siteReview.unavailable = unavailable;
  if (includeInventory) {
    result.platform = detectPlatform(homepage || page);
    const discovered = buildInventory(origin, page, sitemapUrls, [...pages.values()]);
    result.overview = {
      requestedUrl: target,
      loadedUrl: page.url,
      httpStatus: page.status,
      homepageUrl: homepage?.url || null,
      attempted: attempted.length,
      duplicateDestinations: attempted.filter(item => item.duplicateDestination).length,
      unavailable: unavailable.length,
      inspected: pageEvidence.length,
    };
    result.inventory = inventoryReport(discovered, statuses, result.siteReview.pages, result.sitemap.status, origin);
    result.attemptedPages = attempted;
    const inspectedHome = homepage || page;
    const homeAddress = new URL(inspectedHome.url);
    const homeEvidence = result.siteReview.pages.find(item => item.url === homeAddress.origin + homeAddress.pathname);
    if (homeEvidence) result.foundations = inspectFoundations(inspectedHome === page ? result.page : inspectHtml(inspectedHome.text, inspectedHome.headers),
      homeEvidence, readRobots(robots, robotsUrl, homeAddress), result.sitemap, homeAddress);
    const robotsSource = readableRobots(robots) ? robots.value.text : null;
    for (const evidence of result.siteReview.pages) {
      const source = [...pages.values()].find(candidate => candidate.url === evidence.url || new URL(candidate.url).pathname === new URL(evidence.url).pathname);
      if (source) {
        evidence.content = inspectPageContent(source.text, source.url);
        evidence.raw = collectRubricEvidence(source.text, source.url, inspectHtml(source.text, source.headers));
        evidence.group = discovered.get(new URL(evidence.url).origin + (new URL(evidence.url).pathname.replace(/\/+$/, '') || '/'))?.group || 'Other';
      }
      if (area && source) {
        const body = source.text.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1];
        const markup = body?.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '') || '';
        const phrase = area.toLowerCase().replace(/\s+/g, ' ').trim();
        const visible = markup.replace(/<[^>]*>/g, ' ').replace(/(?:&nbsp;|\s)+/gi, ' ').toLowerCase();
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matcher = new RegExp('(?:^|[^\\p{L}\\p{N}])' + escaped + '(?=$|[^\\p{L}\\p{N}])', 'u');
        evidence.areaMatch = Boolean(phrase && matcher.test(visible));
        evidence.areaExcerpts = [...(evidence.raw?.mainExcerpts || []).map(value => ({...value, region: 'main'})),
          ...(evidence.raw?.footerExcerpts || []).map(value => ({...value, region: 'footer'}))]
          .filter(value => phrase && matcher.test(value.text.toLowerCase())).slice(0, 3);
      }
      const address = new URL(evidence.url);
      evidence.googlebot = robotsSource === null ? null : inspectRobots(robotsSource, address.pathname)
        .crawlers.find(({agent}) => agent === 'Googlebot');
    }
  }
  result.searchConsole = {
    verifiedAccountStatus: 'unverified',
    pageMeta: result.page.verificationMeta,
    homepageMeta: homepage ? inspectHtml(homepage.text).verificationMeta : null,
    exactHostnameDnsTxt: dns.status === 'fulfilled' ? dns.value.some(record => /^google-site-verification=/i.test(record.join(''))) : null,
  };
  result.grades = gradeAudit(result);
  return result;
}

function readableRobots(robots) {
  return robots.status === 'fulfilled' && robots.value.status === 200 &&
    /^text\/plain\b/i.test(robots.value.headers['content-type'] || '') && robots.value.text.length <= 500 * 1024;
}

function readRobots(robots, robotsUrl, url) {
  return {
    url: robotsUrl.href,
    status: robots.status === 'fulfilled' ? robots.value.status : 'unavailable',
    ...(readableRobots(robots) ? inspectRobots(robots.value.text, url.pathname + url.search) : {}),
  };
}

function gradeAudit({page, robots}) {
  const searchBot = robots.crawlers?.find(({agent}) => agent === 'Googlebot');
  const aiSearch = robots.crawlers?.filter(({agent}) =>
    ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot'].includes(agent));
  const noindex = [page.xRobotsTag, ...page.indexDirectives.map(({content}) => content)]
    .some(value => /\b(?:noindex|none)\b/i.test(value));
  return {
    pageMetadata: page.title && page.description && page.h1Count === 1 ? 'pass' : 'review',
    canonical: page.canonical ? 'present' : 'review',
    indexabilitySignals: noindex || searchBot?.status === 'blocked' ? 'review'
      : searchBot ? 'pass' : 'unverified',
    structuredData: !page.jsonLd.found ? 'absent'
      : page.jsonLd.found === page.jsonLd.validJson ? 'present' : 'review',
    aiSearchCrawlers: aiSearch ? (aiSearch.every(({status}) => status === 'allowed') ? 'pass' : 'review') : 'unverified',
    searchConsoleRegistration: 'unverified',
    analyticsCode: page.analytics.ga4Signal || page.analytics.otherSignals.length ? 'present'
      : page.analytics.googleTagManager ? 'review' : 'undetected',
    analyticsCollection: 'unverified',
  };
}

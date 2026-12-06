import {readLinks} from './site-links.mjs';

const groups = ['Home', 'Contact & booking', 'Services & products', 'Locations', 'About', 'Articles & resources', 'Other'];
const patterns = [
  /(?:^|[\/_-])(?:contact|book|booking|appointments?|reservations?|quote|order|inquiry)(?:[\/_-]|$)/i,
  /(?:^|[\/_-])(?:services?|plumbing|hvac|products?|solutions?|shop|store|collections?|menu|pricing|websites|marketing|seo)(?:[\/_-]|$)/i,
  /(?:^|[\/_-])(?:locations?|service-areas?|coverage|areas-served)(?:[\/_-]|$)/i,
  /(?:^|[\/_-])(?:about|team|company|staff)(?:[\/_-]|$)/i,
  /(?:^|[\/_-])(?:blog|posts?|articles?|resources?|news|guides?|faq)(?:[\/_-]|$)/i,
];
const files = /\.(?:pdf|xml|txt|json|zip|png|jpe?g|gif|webp|avif|svg|ico|mp[34]|webm|css|m?js|docx?|xlsx?)$/i;
const actionPaths = /(?:^|\/)(?:logout|log-out|signout|sign-out|cart|checkout|account|admin|wp-admin)(?:\/|$)/i;
const exampleLimit = 500;

function groupFor(path) {
  if (path === '/') return groups[0];
  const cleanPath = path.replace(/\.(?:html?|aspx?|php)$/i, '');
  const matched = patterns.findIndex(pattern => pattern.test(cleanPath));
  return groups[matched < 0 ? groups.length - 1 : matched + 1];
}

export function pageKey(address, origin) {
  const url = new URL(address);
  if (url.href.length > 1000) return null;
  if (url.origin !== origin || url.username || url.password || url.search || files.test(url.pathname)) return null;
  return origin + (url.pathname.replace(/\/+$/, '') || '/');
}

export function buildInventory(origin, entry, sitemapUrls, pages) {
  const map = new Map();
  function add(address, source) {
    const key = pageKey(address, origin);
    if (!key) return;
    if (!map.has(key)) {
      const url = new URL(address);
      url.hash = '';
      map.set(key, {url: url.href, path: url.pathname, group: groupFor(url.pathname), sources: []});
    }
    const item = map.get(key);
    if (!item.sources.includes(source)) item.sources.push(source);
    if (source === 'inspected') item.url = address;
  }
  add(entry.url, 'inspected');
  for (const address of sitemapUrls) add(address, 'sitemap');
  for (const page of pages) {
    add(page.url, 'inspected');
    for (const link of readLinks(page.text, page.url)) if (link.url) add(link.url, 'link');
  }
  return map;
}

export function selectInventoryPages(inventory, origin, entry, limit, preferred = []) {
  const candidates = [...inventory.entries()].filter(([key, item]) =>
    key !== pageKey(entry.url, origin) && !actionPaths.test(item.path))
    .sort(([, a], [, b]) => Number(b.sources.includes('link')) - Number(a.sources.includes('link')));
  const preferredKeys = new Set(preferred.map(url => pageKey(url, origin)));
  const queue = candidates.filter(([key]) => preferredKeys.has(key)).slice(0, 2);
  for (const group of groups) {
    const candidate = candidates.find(([key, item]) => item.group === group && !queue.some(([queued]) => queued === key));
    if (candidate) queue.push(candidate);
  }
  const keys = new Set(queue.map(([key]) => key));
  queue.push(...candidates.filter(([key]) => !keys.has(key)));
  return queue.slice(0, limit).map(([, item]) => new URL(item.url));
}

export function inventoryReport(inventory, statuses, pages, sitemapStatus, origin) {
  const byKey = new Map(pages.map(page => [pageKey(page.url, origin), page]));
  const entries = [...inventory].sort(([a], [b]) => a.localeCompare(b));
  const grouped = new Map(groups.map(group => [group, {name: group, count: 0, pages: []}]));
  for (const [key, item] of entries) grouped.get(item.group).count++;
  // Always list inspected or attempted URLs first, even in a very large inventory.
  const attempted = ([key, item]) => byKey.has(key) || statuses.has(item.url);
  const ordered = [...entries.filter(attempted), ...entries.filter(entry => !attempted(entry))];
  for (const [key, item] of ordered.slice(0, exampleLimit)) {
    const page = byKey.get(key);
    grouped.get(item.group).pages.push({
      ...item, status: page ? 'inspected' : statuses.has(item.url) ? 'unavailable' : 'discovered',
      httpStatus: statuses.get(item.url) ?? null,
      ...(page ? {title: page.title, heading: page.h1[0] || ''} : {}),
    });
  }
  return {
    discovered: inventory.size,
    listedInSitemap: entries.filter(([, item]) => item.sources.includes('sitemap')).length,
    qualifyingCount: sitemapStatus === 'read' ? 'observed' : 'at-least',
    listed: Math.min(inventory.size, exampleLimit),
    groups: [...grouped.values()].filter(group => group.count),
  };
}

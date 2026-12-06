import test from 'node:test';
import assert from 'node:assert/strict';
import {auditTarget, auditSite, fetchPublicPage, inspectRobots, inspectPageContent} from '../server/site-audit.mjs';

test('accepts an explicit URL or a bare website address', () => {
  assert.equal(auditTarget('Audit https://example.org/services?q=1 please'), 'https://example.org/services?q=1');
  assert.equal(auditTarget('example.org/services'), 'https://example.org/services');
  assert.equal(auditTarget('Please audit my website.'), undefined);
});

test('rejects non-public destination forms before making a request', async () => {
  const signal = new AbortController().signal;
  for (const url of ['https://127.0.0.1/', 'http://[::1]/', 'https://example.org:8080/',
    'http://example.local/', 'https://user@example.org/', 'file:///tmp/example']) {
    await assert.rejects(fetchPublicPage(url, signal), /public HTTP or HTTPS hostname/);
  }
});

test('evaluates named and wildcard robots groups, most specific rules and end anchors', () => {
  const rules = 'User-agent: *\nDisallow: /\nUser-agent: OAI-SearchBot\nDisallow: /services\nAllow: /services/*/public$\nSitemap: https://example.org/sitemap.xml';
  const status = (path, agent) => inspectRobots(rules, path).crawlers.find(crawler => crawler.agent === agent).status;
  assert.equal(status('/services/seo/public', 'OAI-SearchBot'), 'allowed');
  assert.equal(status('/services/seo/public?x=1', 'OAI-SearchBot'), 'blocked');
  assert.equal(status('/services/seo/public', 'GPTBot'), 'blocked');
  assert.deepEqual(inspectRobots(rules, '/').sitemaps, ['https://example.org/sitemap.xml']);
});

test('grades observed page evidence while leaving private account and collection status unverified', async () => {
  const responses = new Map([
    ['/services', {headers: {'content-type': 'text/html', 'x-robots-tag': 'noindex'}, text:
      '<title>Services</title><meta content="Local help" name="description"><link rel="canonical" href="/services"><h1>Services</h1><script type="application/ld+json">{"@type":"Service"}</script><script src="https://www.googletagmanager.com/gtm.js?id=GTM-1234"></script>'}],
    ['/', {headers: {'content-type': 'text/html'}, text: '<meta name="google-site-verification" content="hidden-token">'}],
    ['/robots.txt', {headers: {'content-type': 'text/plain'}, text: 'User-agent: GPTBot\nDisallow: /'}],
  ]);
  const result = await auditSite('https://example.invalid/services', AbortSignal.timeout(2000), async address => {
    const url = new URL(address);
    return {url: url.href, status: 200, ...responses.get(url.pathname)};
  });
  assert.equal(result.searchConsole.homepageMeta, true);
  assert.equal(result.grades.searchConsoleRegistration, 'unverified');
  assert.equal(result.grades.pageMetadata, 'pass');
  assert.equal(result.grades.indexabilitySignals, 'review');
  assert.equal(result.grades.structuredData, 'present');
  assert.equal(result.grades.aiSearchCrawlers, 'pass');
  assert.equal(result.grades.analyticsCode, 'review');
  assert.equal(result.grades.analyticsCollection, 'unverified');
  assert.doesNotMatch(JSON.stringify(result), /hidden-token/);
});

test('samples linked pages and records cross-page SEO, dead booking links, and business details', async () => {
  const origin = 'https://example.invalid';
  const fixtures = {
    '/': ['text/html', '<title>Example</title><h1>Home</h1><a href="/services">Services</a><a href="/contact">Contact</a><a href="/start">Book now</a><a href="https://booking.example.net/app">Reserve</a><a href="tel:+15415550100">Call</a>'],
    '/services': ['text/html', '<title>Example</title><form></form>'],
    '/contact': ['text/html', '<title>Contact</title><script type="application/ld+json">{"telephone":"541-555-0199","address":{"addressLocality":"Bend"},"openingHours":"Mo 09:00-17:00","areaServed":{"name":"Central Oregon"}}</script>'],
    '/robots.txt': ['text/plain', 'User-agent: *\nAllow: /'],
    '/sitemap.xml': ['application/xml', '<urlset><url><loc>https://example.invalid/</loc></url></urlset>'],
  };
  const calls = [];
  const result = await auditSite(origin, AbortSignal.timeout(2500), async (address, signal, redirects, allowedOrigin) => {
    const url = new URL(address);
    calls.push(url.href);
    if (url.pathname !== '/') assert.equal(allowedOrigin, origin);
    const fixture = fixtures[url.pathname];
    return {url: url.href, status: fixture ? 200 : 404, headers: {'content-type': fixture?.[0]}, text: fixture?.[1] || ''};
  });
  assert.equal(result.siteReview.pages.length, 3);
  assert.deepEqual(result.siteReview.duplicateTitles[0].urls, [origin+'/', origin+'/services']);
  assert.equal(result.siteReview.pages.find(page => page.url.endsWith('/services')).h1Count, 0);
  const home = result.siteReview.pages[0];
  assert.equal(home.actions.find(action => action.destination === origin+'/start').httpStatus, 404);
  assert.equal(home.actions.find(action => action.placement === 'external link').httpStatus, undefined);
  assert.equal(calls.some(url => url.includes('booking.example.net')), false);
  assert.equal(result.siteReview.multiplePhoneNumbersObserved, true);
  const contact = result.siteReview.pages.find(page => page.url.endsWith('/contact'));
  assert.deepEqual(contact.business.structuredAddresses, ['Bend']);
  assert.deepEqual(contact.business.serviceAreas, ['Central Oregon']);
  assert.equal(result.sitemap.urlCount, 1);
});

test('toolbox inventories a large sitemap separately and samples a mix of page types', async () => {
  const origin = 'https://example.invalid';
  const articles = Array.from({length: 400}, (_, index) => '/blog/post-' + index);
  const urls = [...articles, '/', '/services/plumbing/', '/locations/bend', '/contact', '/about'];
  const calls = [];
  const result = await auditSite(origin, AbortSignal.timeout(2500), async (address, _signal, _redirects, allowedOrigin) => {
    const url = new URL(address);
    calls.push(url.pathname);
    if (url.pathname !== '/') assert.equal(allowedOrigin, origin);
    const response = (type, text, status = 200) => ({url: url.href, status, headers: {'content-type': type}, text});
    if (url.pathname === '/robots.txt') return response('text/plain', 'User-agent: *\nDisallow: /contact');
    if (url.pathname === '/sitemap.xml') return response('application/xml',
      '<urlset>' + urls.concat('/services/plumbing', '/file.pdf').map(path => `<url><loc>${origin}${path}</loc></url>`).join('') + '</urlset>');
    if (url.pathname === '/book') return response('text/html', '', 404);
    return response('text/html', `<title>${url.pathname}</title><body><h1>Plumbing in Bend</h1>
      ${url.pathname === '/' ? '<a href="/book">Book a visit</a><a href="/extra">More</a>' : ''}</body>`);
  }, {includeInventory: true, area: 'Bend'});
  assert.equal(result.inventory.listedInSitemap, 405);
  assert.equal(result.inventory.discovered, 407);
  assert.equal(result.inventory.groups.find(group => group.name === 'Articles & resources').count, 400);
  assert.equal(result.siteReview.pages.length, 8);
  for (const path of ['/contact', '/services/plumbing/', '/locations/bend', '/about']) assert.ok(calls.includes(path));
  assert.equal(calls.filter(path => path.startsWith('/blog/')).length, 2);
  assert.equal(result.siteReview.pages[0].areaMatch, true);
  assert.equal(result.siteReview.pages[0].actions.find(action => action.kind === 'booking').httpStatus, 404);
  assert.equal(result.siteReview.pages.find(page => page.url.endsWith('/contact')).googlebot.status, 'blocked');
  assert.equal(result.inventory.groups.find(group => group.name === 'Contact & booking').pages.find(page => page.path === '/book').status, 'unavailable');
});

test('toolbox inspects all known pages on a small site and qualifies discovery without a sitemap', async () => {
  const origin = 'https://example.invalid';
  const result = await auditSite(origin, AbortSignal.timeout(2000), async address => {
    const url = new URL(address);
    return {url: url.href, status: url.pathname.includes('.') ? 404 : 200, headers: {'content-type': 'text/html'},
      text: '<title>Example</title><body><h1>Serving Bendigo</h1><a href="/pricing">Pricing</a><a href="/about">About</a><a href="/faq">FAQ</a></body>'};
  }, {includeInventory: true, area: 'Bend'});
  assert.equal(result.inventory.qualifyingCount, 'at-least');
  assert.equal(result.inventory.discovered, 4);
  assert.equal(result.siteReview.pages.length, 4);
  assert.equal(result.siteReview.pages[0].areaMatch, false);
});

test('page evidence captures the real heading, navigation and next text without scripts', () => {
  const content = inspectPageContent(
    '<header><nav><a href="/services">Services</a></nav><p>Header promo</p></header>' +
    '<main><script><h1>Injected text</h1></script><h1>Plumbing &amp; heating</h1><p>Serving Bend homes.</p><h2>Repairs</h2></main>',
    'https://example.invalid/');
  assert.deepEqual(content, {
    headline: 'Plumbing & heating', intro: 'Serving Bend homes.', introType: 'p',
    navigation: ['Services'], mainParagraphs: 1, subheadings: ['Repairs'],
  });
});

test('reads a styled sitemap index and backfills a duplicate final page within the scan budget', async () => {
  const origin = 'https://example.invalid';
  const childFiles = ['page', 'post', 'category', 'post_tag', 'resource', 'archive'];
  const prolog = '<?xml version="1.0"?><?xml-stylesheet type="text/css" href="style.css"?>';
  const mainPaths = ['/contact', '/contact-us', '/services', '/locations/bend', '/about', '/faq', '/other', '/extra'];
  const result = await auditSite(origin + '/', AbortSignal.timeout(2500), async address => {
    const {pathname} = new URL(address);
    const response = (text, type = 'text/html') => ({url: origin + pathname, status: 200, headers: {'content-type': type}, text});
    if (pathname === '/robots.txt') return response('Sitemap: ' + origin + '/sitemap_index.xml', 'text/plain');
    if (pathname === '/sitemap_index.xml') return response(prolog + '<sitemapindex>' +
      childFiles.map(type => `<sitemap><loc>${origin}/${type}-sitemap.xml</loc></sitemap>`).join('') + '</sitemapindex>', 'text/xml');
    const child = childFiles.find(type => pathname === `/${type}-sitemap.xml`);
    if (child) {
      const listed = child === 'page' ? mainPaths : [`/${child}/one`];
      return response(prolog + '<urlset>' + listed.map(path => `<url><loc>${origin}${path}</loc></url>`).join('') + '</urlset>', 'text/xml');
    }
    if (pathname === '/contact-us') return {...response('<h1>Contact</h1>'), url: origin + '/contact'};
    return response('<main><h1>Example</h1>' + (pathname === '/' ? mainPaths.map(path => `<a href="${path}">${path === '/contact' || path === '/contact-us' ? 'Contact' : path}</a>`).join('') : '') + '</main>');
  }, {includeInventory: true});
  assert.equal(result.sitemap.status, 'read');
  assert.equal(result.sitemap.sources.length, 7);
  assert.equal(result.sitemap.urlCount, 13);
  assert.deepEqual(result.sitemap.breakdown, {pages: 8, posts: 1, other: 4});
  assert.equal(result.overview.inspected, 8);
  assert.equal(result.overview.attempted, 9);
  assert.equal(result.overview.duplicateDestinations, 1);
  assert.equal(result.overview.unavailable, 0);
});

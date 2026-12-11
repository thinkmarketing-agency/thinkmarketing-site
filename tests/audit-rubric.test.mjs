import test from 'node:test';
import assert from 'node:assert/strict';
import {auditSite} from '../server/site-audit.mjs';
import {detectPlatform} from '../server/audit-platform.mjs';
import {auditRubric} from '../server/audit-rubric.mjs';
import {summarizeAudit, summarizeXray} from '../server/audit-summary.mjs';

const origin = 'https://plumber.example.invalid';
const pages = {
  '/': '<meta content="WordPress 6.9" name="generator"><script src="/wp-content/plugins/elementor/frontend.js"></script><title>Bend plumbers</title><main><h1>Plumbing for Bend homeowners</h1><p>Serving Bend. We offer 24/7 emergency plumbing.</p><a href="/services/emergency">Emergency plumbing</a><a href="/book">Book a visit</a></main>',
  '/services/emergency': '<title>Emergency plumbing in Bend</title><meta name="robots" content="noindex"><main><h1>Emergency plumbing</h1><p>We repair leaks. Emergency service is only available during business hours.</p></main>',
  '/robots.txt': 'User-agent: *\nAllow: /',
  '/sitemap.xml': '<urlset>' + ['/', '/services/emergency'].map(path => '<url><loc>' + origin + path + '</loc></url>').join('') + '</urlset>',
};
async function fixture() {
  return auditSite(origin, AbortSignal.timeout(1600), async address => {
    const url = new URL(address);
    const type = url.pathname.endsWith('.txt') ? 'text/plain' : url.pathname.endsWith('.xml') ? 'application/xml' : 'text/html';
    return {url: url.href, status: pages[url.pathname] ? 200 : 404, headers: {'content-type': type}, text: pages[url.pathname] || ''};
  }, {includeInventory: true, area: 'Bend'});
}

test('evaluates all 40 checks and prioritizes confirmed business blockers without model input', async () => {
  const report = await fixture();
  const rubric = auditRubric(report, {area: 'Bend'});
  const check = id => rubric.checks.find(item => item.id === id);
  assert.deepEqual(rubric.checks.map(item => item.id), Array.from({length:40}, (_, i) => i + 1));
  assert.equal(Object.values(rubric.counts).reduce((a,b) => a + b, 0), 40);
  assert.equal(check(8).status, 'unverified');
  assert.equal(check(12).status, 'pass');
  assert.equal(check(15).status, 'attention');
  assert.ok(check(15).evidence.some(item => item.url === origin + '/services/emergency'));
  assert.equal(check(27).status, 'fail');
  assert.match(check(27).evidence[1].value, /HTTP 404/);
  assert.equal(check(35).status, 'fail');
  assert.equal(check(40).status, 'not-applicable');
  assert.deepEqual(rubric.priority.slice(0, 2), [27, 35]);
});

test('failed entry keeps one priority and leaves dependent checks unverified', () => {
  const rubric = auditRubric({requestedUrl: origin + '/', httpStatus: 404});
  assert.equal(rubric.checks.length, 40);
  assert.equal(rubric.counts.fail, 2);
  assert.equal(rubric.counts.unverified, 38);
  assert.deepEqual(rubric.priority, [1]);
});

test('AI summary accepts only references to supplied checks, with deterministic fallback', async () => {
  const report = await fixture();
  const rubric = auditRubric(report, {area: 'Bend'});
  const fetchModel = ids => async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.equal(body.store, false);
    assert.ok(JSON.parse(body.input).checks.some(item => item.id === 27));
    return Response.json({status: 'completed', output: [{content: [{type: 'output_text',
      text: JSON.stringify({observations: [{text: 'The booking link returned 404.', ids}]})}]}]});
  };
  assert.equal((await summarizeAudit(report, rubric, {key: 'test-only', fetchModel: fetchModel([27])})).type, 'ai');
  assert.equal((await summarizeAudit(report, rubric, {key: 'test-only', fetchModel: fetchModel([999])})).type, 'scanner');
  assert.equal((await summarizeAudit(report, rubric)).type, 'scanner');
});

test('X-Ray submits screenshot evidence with a strict schema and falls back on unusable model output', async () => {
  const report = await fixture();
  const rubric = auditRubric(report);
  const fallback = await summarizeXray(report, rubric);
  assert.equal(fallback.platform_insight.display_name, 'WordPress');
  assert.equal(fallback.platform_insight.recommended_path, 'conversion_and_ai_upgrade');
  const assessment = {
    ...fallback,
    platform_insight: {...fallback.platform_insight, recommended_path: 'full_modern_rebuild'},
  };
  const desktop = {status: 'captured', jpeg: '/9j/2Q=='};
  const options = result => ({
    key: 'test-only', desktop, mobile: {status: 'unavailable'},
    fetchModel: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.equal(body.text.format.type, 'json_schema');
      assert.equal(body.text.format.strict, true);
      assert.deepEqual(body.text.format.schema.required, ['recommended_path', 'hero_rewrite']);
      assert.equal(body.store, false);
      assert.deepEqual(JSON.parse(body.input[0].content[0].text).under_the_hood, report.foundations);
      assert.deepEqual(body.input[0].content.filter(item => item.type === 'input_image'),
        [{type: 'input_image', image_url: 'data:image/jpeg;base64,' + desktop.jpeg, detail: 'low'}]);
      return Response.json({status: 'completed', output: [{content: [{type: 'output_text', text: JSON.stringify(Object.fromEntries(body.text.format.schema.required.map(key => [key, key === 'recommended_path' ? result.platform_insight.recommended_path : result[key]])))}]}]});
    },
  });
  assert.deepEqual(await summarizeXray(report, rubric, options(assessment)), assessment);
  assert.deepEqual(await summarizeXray(report, rubric, options({
    ...assessment, clarity_score: 1, visual_pins: [],
  })), assessment);
  assert.deepEqual(await summarizeXray(report, rubric, options({
    ...assessment, platform_insight: {...assessment.platform_insight, recommended_path: 'unsupported'},
  })), fallback);
});


test('uses homepage evidence to write a concrete hero without OpenAI and repair model placeholders', async () => {
  const url = 'https://seversonplumbers.com/';
  const report = await auditSite(url, AbortSignal.timeout(1600), async address => {
    const homepage = address === url;
    return {
      url: address, status: homepage ? 200 : 404, headers: {'content-type': 'text/html'},
      text: homepage ? '<title>Plumbing Bend, Oregon | Severson Plumbing Since 1977</title>' +
        '<meta property="og:site_name" content="Severson Plumbing">' +
        '<main><h1>Plumbing Services in Bend, Oregon</h1>' +
        '<p>Residential and commercial plumbing throughout Central Oregon.</p>' +
        '<a href="/contact-us/">Request Service</a></main>' : '',
    };
  }, {includeInventory: true});
  const rubric = auditRubric(report);
  const fallback = await summarizeXray(report, rubric);
  assert.equal(fallback.business_name, 'Severson Plumbing');
  assert.equal(fallback.detected_industry, 'Plumbing');
  assert.equal(fallback.detected_location, 'Bend, Oregon');
  assert.deepEqual(fallback.hero_rewrite, {
    current_headline_summary: 'Plumbing Services in Bend, Oregon',
    upgraded_headline: 'Plumbing services in Bend, Oregon',
    upgraded_subheadline: 'Residential and commercial plumbing throughout Central Oregon.',
    upgraded_cta_text: 'Request Plumbing Service',
  });
  const invalid = {...fallback, clarity_score: 6.5, hero_rewrite: {
    ...fallback.hero_rewrite, upgraded_headline: '[Main service] in [City]',
    upgraded_subheadline: 'Describe what customers can expect when they reach out.',
    upgraded_cta_text: 'Request [Service]',
  }, recommended_path: 'conversion_and_ai_upgrade'};
  const result = await summarizeXray(report, rubric, {key: 'fixture', fetchModel: async (_url, request) => {
    const keys = JSON.parse(request.body).text.format.schema.required;
    return Response.json({status: 'completed', output: [{content: [{type: 'output_text',
      text: JSON.stringify(Object.fromEntries(keys.map(key => [key, invalid[key]])))}]}]});
  }});
  assert.equal(result.clarity_score, fallback.clarity_score);
  assert.deepEqual(result.hero_rewrite, fallback.hero_rewrite);
  assert.deepEqual(result.queries, fallback.queries);
});


test('classifies homepage platform signatures and only marks WordPress page builders', () => {
  const cases = [
    ['wordpress', false, '<link href="/wp-includes/css/site.css" rel="stylesheet">'],
    ['wordpress', true, '<META content="WordPress 6.9" NAME="Generator"><div class="et_pb_row">'],
    ['wordpress', true, '<script src="/wp-content/plugins/js_composer/assets/site.js"></script>'],
    ['squarespace', false, '<!-- This is Squarespace. --><h1>Example</h1>'],
    ['squarespace', false, '<script src="//static.squarespace.com/site.js"></script>'],
    ['wix', false, '', {'X-Wix-Request-Id': 'sample'}],
    ['wix', false, '<img src="https://static.wixstatic.com/media/site.jpg">'],
    ['shopify', false, '<script>Shopify.theme = {id: 1};</script>'],
    ['shopify', false, '<script src="https://cdn.shopify.com/site.js"></script>'],
    ['webflow', false, '<html data-wf-site="example"><img src="https://cdn.shopify.com/image.jpg">'],
    ['webflow', false, '<script src="https://assets.website-files.com/site.js"></script>'],
    ['custom', false, '<p>WordPress and Wix</p><script src="https://cdn.shopify.com.example.org/site.js"></script>'],
  ];
  for (const [detected_platform, has_page_builder, text, headers] of cases) {
    assert.deepEqual(detectPlatform({text, headers}), {detected_platform, has_page_builder}, text);
  }
});

test('foundations use homepage evidence for tags, typed schema, crawler access and contact paths', async () => {
  const base = 'https://foundation.example.invalid';
  const scan = (blocked = false, headline = 'Plumbing services in Bend', secondary = '', leadEvent = true, credit = true, brokenService = false) => auditSite(base + '/', AbortSignal.timeout(3500), async address => {
    const path = new URL(address).pathname;
    const pages = {
      '/': ['text/html', '<meta name="generator" content="Think Marketing Site">' +
        '<title>Juniper Plumbing in Bend</title><meta name="description" content="Plumbing repairs for Bend homeowners.">' +
        '<link rel="canonical" href="' + (blocked ? '/other/' : '/') + '">' +
        '<script src="https://www.googletagmanager.com/gtag/js?id=G-EXAMPLE1"></script>' +
        (leadEvent ? '<script>gtag("event","generate_lead")</script>' : '') +
        '<script type="application/ld+json">{"@graph":[{"@type":["LocalBusiness","Organization"],"makesOffer":{"@type":"Service"}},{"@type":"FAQPage"}]}</script>' +
        (blocked ? '<script type="application/ld+json">{malformed}</script>' : '') +
        '<main><h1>' + headline + '</h1>' + (secondary ? '<h2>' + secondary + '</h2>' : '') + '<button type="button">Request a quote</button>' +
        (blocked ? '<a href="/booking/">Book a visit</a>' : '<a href="tel:+15415550100">Call us</a>') + '</main>' +
        (brokenService ? '<a href="/services/maintenance">Commercial maintenance</a>' : '') +
        (credit ? '<footer>Built by <a href="https://thinkmarketingbend.com/">Think Marketing</a></footer>' :
          '<footer><!-- Built by Think Marketing -->Find us on social media.</footer>')],
      ...(brokenService ? {'/services/maintenance': ['text/html', '<main><h1>Commercial maintenance</h1><a href="/broken-quote">Request a maintenance quote</a></main>']} : {}),
      '/robots.txt': ['text/plain', 'User-agent: *\nAllow: /\nSitemap: ' + base + '/sitemap.xml' +
        (blocked ? '\nUser-agent: OAI-SearchBot\nDisallow: /\nUser-agent: GPTBot\nDisallow: /' : '')],
      '/sitemap.xml': ['application/xml', '<urlset><url><loc>' + base + '/</loc></url></urlset>'],
    };
    const [type, markup] = pages[path] || ['text/html', ''];
    return {url: address, status: pages[path] ? 200 : 404, headers: {
      'content-type': type, ...(blocked && path === '/' ? {'x-robots-tag': 'googlebot: noindex'} : {}),
    }, text: markup};
  }, {includeInventory: true});
  const good = await scan();
  assert.equal(good.foundations.checked_url, base + '/');
  assert.equal(Object.hasOwn(good.foundations, 'is_think_built'), false);
  assert.equal(good.foundations.ga4_or_tag, true);
  assert.deepEqual(good.foundations.json_ld_types.toSorted(), ['FAQPage', 'LocalBusiness', 'Organization', 'Service']);
  assert.equal(good.foundations.sitemap_referenced, true);
  assert.equal(good.foundations.sitemap_found, true);
  assert.deepEqual(good.foundations.ai_bot_blocks, []);
  assert.deepEqual(good.foundations.cta_signals.toSorted(), ['call', 'quote']);
  assert(good.foundations.checks.every(check => check.status === 'found' && !check.fix));
  const withoutCredit = await scan(false, 'Plumbing services in Bend', '', true, false);
  assert.equal(withoutCredit.creditedBuild, false);
  assert.equal(good.creditedBuild, true);
  const publicCreditOnly = await summarizeXray(withoutCredit, auditRubric(withoutCredit));
  const goodXray = await summarizeXray(good, auditRubric(good));
  assert(goodXray.clarity_score > publicCreditOnly.clarity_score);
  assert.equal(goodXray.ai_search_simulation, undefined);
  assert.equal(Object.hasOwn(goodXray, 'build_credit'), false);
  assert(goodXray.queries.length >= 6 && goodXray.queries.length <= 8);
  assert(goodXray.queries.some(query => query.text === 'plumbing in Bend' && query.fit === 'strong'));
  assert(goodXray.queries.some(query => query.fit === 'needs_signals'));
  assert(goodXray.queries.every(query => !/the scan|could not verify|on a sampled/i.test(query.evidence)));
  assert.equal(goodXray.queries.filter(query => query.text === 'plumbing in Bend').length, 1);
  assert(!goodXray.under_the_hood_challenges.some(finding => /secondary offer/i.test(finding.title)));
  assert(goodXray.visual_pins.every(pin => pin.actionable === false));
  assert(goodXray.clarity_score >= 9.5 && goodXray.clarity_score < 10);
  assert.equal(goodXray.green_light_wins.length, 3);
  const unverified = await scan(false, 'Plumbing services in Bend', '', false);
  assert((await summarizeXray(unverified, auditRubric(unverified))).clarity_score <= 7.5);

  const broad = await scan(false, 'Life flows better');
  const broadXray = await summarizeXray(broad, auditRubric(broad));
  assert(broadXray.clarity_score <= 7.8);
  assert.match(broadXray.under_the_hood_challenges[0].evidence, /Life flows better.*plumbing/);
  assert(broadXray.queries.some(query => /plumbing in Bend/.test(query.text) && query.fit === 'needs_signals'));
  assert.equal(broadXray.visual_pins[0].actionable, true);

  const secondary = await scan(false, 'Plumbing services in Bend', 'Commercial Preventive Maintenance Packages');
  const secondaryXray = await summarizeXray(secondary, auditRubric(secondary));
  assert.deepEqual(secondaryXray.under_the_hood_challenges, goodXray.under_the_hood_challenges);
  assert.equal(secondaryXray.clarity_score, goodXray.clarity_score);
  assert(!secondaryXray.queries.some(query => /Commercial Preventive Maintenance Packages/.test(query.text)));


  const offerWithBrokenLink = await scan(false, 'Plumbing services in Bend', '', true, true, true);
  const offerXray = await summarizeXray(offerWithBrokenLink, auditRubric(offerWithBrokenLink));
  assert.match(offerXray.summary, /Request a maintenance quote.*Commercial maintenance.*returned an error/);
  assert.equal(offerXray.under_the_hood_challenges[0].fix_id, 'conversion');

  const restricted = await scan(true);
  assert.deepEqual(restricted.foundations.ai_bot_blocks, ['OAI-SearchBot', 'GPTBot']);
  assert.equal(restricted.foundations.has_noindex, true);
  assert.equal(restricted.foundations.canonical_status, 'review');
  assert.equal(restricted.foundations.failed_cta_count, 1);
  assert.deepEqual(restricted.foundations.checks.map(check => check.status), ['found', 'attention', 'attention', 'attention']);
  const restrictedXray = await summarizeXray(restricted, auditRubric(restricted));
  assert(restrictedXray.clarity_score <= 6.4);
  assert.equal(restrictedXray.under_the_hood_challenges[0].fix_id, 'crawl');
  assert.match(restrictedXray.under_the_hood_challenges[1].evidence, /Book a visit/);
  assert(restrictedXray.queries.every(query => query.fit === 'needs_signals'));
});

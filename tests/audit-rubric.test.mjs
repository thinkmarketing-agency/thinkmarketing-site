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
    ...fallback, business_name: 'Fixture business', clarity_score: 6.5,
    platform_insight: {...fallback.platform_insight, recommended_path: 'full_modern_rebuild'},
  };
  const desktop = {status: 'captured', jpeg: '/9j/2Q=='};
  const options = result => ({
    key: 'test-only', desktop, mobile: {status: 'unavailable'},
    fetchModel: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.equal(body.text.format.type, 'json_schema');
      assert.equal(body.text.format.strict, true);
      assert.match(body.instructions, /"detected_platform":"wordpress","has_page_builder":true/);
      assert.equal(body.store, false);
      assert.deepEqual(body.input[0].content.filter(item => item.type === 'input_image'),
        [{type: 'input_image', image_url: 'data:image/jpeg;base64,' + desktop.jpeg, detail: 'low'}]);
      return Response.json({status: 'completed', output: [{content: [{type: 'output_text', text: JSON.stringify(result)}]}]});
    },
  });
  assert.deepEqual(await summarizeXray(report, rubric, options(assessment)), assessment);
  assert.deepEqual(await summarizeXray(report, rubric, options({
    ...assessment, visual_pins: assessment.visual_pins.map(pin => ({...pin, recommended_fix_id: 'navigation'})),
  })), fallback);
  assert.deepEqual(await summarizeXray(report, rubric, options({
    ...assessment, platform_insight: {...assessment.platform_insight, detected_platform: 'wix'},
  })), fallback);
  assert.deepEqual(await summarizeXray(report, rubric, options({...assessment, first_impression_verdict: 'one '.repeat(19)})), fallback);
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
  }, ai_search_simulation: {...fallback.ai_search_simulation, query_example: 'Who offers [main service]?'}};
  const result = await summarizeXray(report, rubric, {key: 'fixture', fetchModel: async () =>
    Response.json({status: 'completed', output: [{content: [{type: 'output_text', text: JSON.stringify(invalid)}]}]})});
  assert.equal(result.clarity_score, 6.5);
  assert.deepEqual(result.hero_rewrite, fallback.hero_rewrite);
  assert.equal(result.ai_search_simulation.query_example, fallback.ai_search_simulation.query_example);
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

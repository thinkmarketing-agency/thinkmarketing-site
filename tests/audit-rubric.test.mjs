import test from 'node:test';
import assert from 'node:assert/strict';
import {auditSite} from '../server/site-audit.mjs';
import {auditRubric} from '../server/audit-rubric.mjs';
import {summarizeAudit} from '../server/audit-summary.mjs';

const origin = 'https://plumber.example.invalid';
const pages = {
  '/': '<title>Bend plumbers</title><main><h1>Plumbing for Bend homeowners</h1><p>Serving Bend. We offer 24/7 emergency plumbing.</p><a href="/services/emergency">Emergency plumbing</a><a href="/book">Book a visit</a></main>',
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

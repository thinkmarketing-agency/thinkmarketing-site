import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createAuditHandler} from '../api/toolbox-audit.mjs';
import {auditSite} from '../server/site-audit.mjs';

const origin = 'https://toolbox.example.invalid';
const target = 'https://business.example.invalid/';
function request(accept, url = target) {
  return {method: 'POST', headers: {origin, host: new URL(origin).host, accept}, body: {url}};
}
function response() {
  const res = new EventEmitter();
  res.headers = {};
  res.events = [];
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.write = value => { res.events.push(JSON.parse(value)); };
  res.end = value => { res.payload = value; res.writableEnded = true; };
  return res;
}
function fixtureScan(url, signal, _, options) {
  return auditSite(url, signal, async address => {
    const {href, pathname} = new URL(address);
    if (pathname === '/robots.txt' || pathname === '/sitemap.xml') return {url: href, status: 404, headers: {}, text: ''};
    return {url: href, status: 200, headers: {'content-type': 'text/html'}, text: '<main><h1>Local plumbing</h1></main>'};
  }, options);
}

test('streams actual progress and delivers the checklist before screenshot capture completes', async t => {
  const key = process.env.SCREENSHOTONE_ACCESS_KEY;
  process.env.SCREENSHOTONE_ACCESS_KEY = 'fixture-key';
  t.after(() => { if (key === undefined) delete process.env.SCREENSHOTONE_ACCESS_KEY; else process.env.SCREENSHOTONE_ACCESS_KEY = key; });
  let release;
  let captureStarted;
  const started = new Promise(resolve => { captureStarted = resolve; });
  const handler = createAuditHandler({
    scan: fixtureScan,
    capture: (_url, _key, _fetch, _signal, device) => {
      if (device === 'mobile') return Promise.resolve({status: 'unavailable'});
      captureStarted(); return new Promise(resolve => { release = resolve; }); },
    summarize: async () => ({type: 'scanner', observations: []}),
  });
  const res = response();
  const work = handler(request('application/x-ndjson'), res);
  await started;
  assert.equal(res.writableEnded, undefined);
  assert.equal(res.headers['Content-Type'], 'application/x-ndjson; charset=utf-8');
  assert.deepEqual(res.events.filter(event => event.type === 'progress').map(event => event.data.stage),
    ['connect', 'entry', 'discovery', 'sitemap', 'crawl', 'evidence', 'rubric']);
  assert.equal(res.events.at(-1).type, 'report');
  assert.equal(res.events.at(-1).data.rubric.checks.length, 40);
  assert.equal(res.events.at(-1).data.pending.snapshot, true);
  release({status: 'captured', jpeg: 'fixture'});
  await work;
  assert.deepEqual(res.events.filter(event => event.type !== 'progress').map(event => event.type), ['report','mobile-snapshot','snapshot','done']);
});

test('keeps the non-streaming response and rejects invalid public scan input before starting', async () => {
  const handler = createAuditHandler({
    scan: fixtureScan, capture: async () => null, summarize: async () => ({type: 'scanner', observations: []}),
  });
  const res = response();
  await handler(request('application/json'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.payload).rubric.checks.length, 40);
  assert.equal(Object.hasOwn(JSON.parse(res.payload), 'has_page_builder'), false);
  assert.deepEqual(Object.keys(JSON.parse(res.payload).foundations).sort(), ['checked_url', 'checks']);
  assert.deepEqual(JSON.parse(res.payload).pending, {snapshot: false, narrative: false});
  const invalid = response();
  await handler(request('application/x-ndjson', 'file:///tmp/example'), invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.events.length, 0);
});

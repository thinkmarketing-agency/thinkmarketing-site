import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {quoteBlueprint} from '../assets/toolbox-blueprint.mjs';
import inquiry from '../api/toolbox-inquiry.mjs';

const catalog = JSON.parse(await readFile(new URL('../content/catalog.json', import.meta.url)));
const packages = JSON.parse(await readFile(new URL('../content/packages.json', import.meta.url)));
catalog.page_limit = packages.find(item => item.name === 'Essential').pages;
const priced = new Map(catalog.items.map(item => [item.id, item]));
const starting = {pages: new Set(['Services', 'Gallery', 'Contact']), features: new Set(), extraPages: 0, goal: 'Receive inquiries'};

test('uses catalog prices for both starting amounts and preserves the requested page and capability choices', () => {
  const features = new Set(['form', 'scheduling', 'analytics', 'crm']);
  const blueprint = quoteBlueprint(catalog, {...starting, features});
  const scopes = ['essential', ...features].map(id => priced.get(id));
  assert.deepEqual(blueprint.selectedPages, ['Home', 'Services', 'Gallery', 'Contact']);
  assert.equal(blueprint.estimateSummary.status, 'starting_at');
  assert.equal(blueprint.estimateSummary.build_min, scopes.reduce((sum, item) => sum + item.setup, 0));
  assert.equal(blueprint.estimateSummary.monthly_min, scopes.reduce((sum, item) => sum + item.monthly, 0));
  assert.equal(blueprint.capabilities.length, features.size);
});

test('quotes up to 10 standard pages using the additional page rate and counts Home', () => {
  const essential = priced.get('essential');
  const page = priced.get('page');
  for (const count of [5, 6, 8, 10]) {
    const blueprint = quoteBlueprint(catalog, {...starting, extraPages: count - 4});
    const paidPages = count - catalog.page_limit;
    assert.equal(blueprint.count, count);
    assert.equal(blueprint.estimateSummary.status, 'starting_at');
    assert.equal(blueprint.estimateSummary.build_min, essential.setup + paidPages * page.setup);
    assert.equal(blueprint.estimateSummary.monthly_min, essential.monthly + paidPages * page.monthly);
    assert.equal(blueprint.prices.lines.find(line => line.id === 'page')?.quantity ?? 0, paidPages);
  }
  const eightSelected = new Set(['Services', 'About', 'Contact', 'Service areas', 'Gallery', 'FAQ', 'Menu']);
  const picked = quoteBlueprint(catalog, {...starting, pages: eightSelected});
  const typed = quoteBlueprint(catalog, {...starting, extraPages: 4});
  assert.deepEqual(picked.estimateSummary, typed.estimateSummary);
});

test('defers larger builds and avoids pricing two payment or booking setups before confirming scope', () => {
  const features = new Set(['store', 'payment', 'existing_embed', 'scheduling']);
  const focused = quoteBlueprint(catalog, {...starting, features});
  assert.equal(focused.estimateSummary.status, 'partial');
  assert.equal(focused.estimateSummary.items_to_scope.length, 2);
  assert.deepEqual(focused.prices.lines.map(item => item.id), ['essential', 'scheduling', 'store']);
  const larger = quoteBlueprint(catalog, {...starting, features, extraPages: 7});
  assert.equal(larger.estimateSummary.status, 'custom_quote');
  assert.equal(larger.estimateSummary.build_min, null);
  assert.equal(larger.estimateSummary.monthly_min, null);
  assert.equal(larger.capabilities.length, 4);
});

test('sends both starting points through the same endpoint, with phone-only and email replies', async t => {
  const config = {RESEND_API_KEY: 'fixture', TOOLBOX_FROM_EMAIL: 'toolbox@example.org'};
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }

  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response('{}');
  });
  async function submit(tool, brief, consent = true) {
    const res = {setHeader() {}, end(value) {this.data = JSON.parse(value);}};
    await inquiry({
      method: 'POST', headers: {origin: 'https://toolbox.example.org', host: 'toolbox.example.org'},
      body: {tool, brief, email: brief.email, summary: 'Project summary fixture', consent},
    }, res);
    return res;
  }

  const plan = {
    starting_path: 'new_website', name: 'Owner', phone: '541-555-0100', email: '', note: 'Planning a gallery',
    business_name: 'Example company', goal: starting.goal, requested_pages: ['Home', 'Gallery'], additional_pages: 0,
    requested_capabilities: [{id: 'scheduling', title: 'Online booking calendar'}],
    estimate: quoteBlueprint(catalog, {...starting, features: new Set(['scheduling'])}).estimateSummary,
  };
  const audit = {
    starting_path: 'existing_website', name: 'Owner', phone: '', email: 'owner@example.org', note: '',
    scanned_url: 'https://example.org/', detected_platform: 'wordpress',
    selected_fixes: [{id: 'conversion', title: 'Make booking easier', phase: 'Phase 1'}],
    under_the_hood: {checked_url: 'https://example.org/', is_think_built: true, checks: [
      {id: 'conversion', title: 'Contact & booking actions', status: 'attention', detail: 'A booking link returned an error.'},
    ]},
    estimate: {status: 'custom_quote', currency: 'USD', build_min: null, monthly_min: null, items_to_scope: ['Make booking easier']},
  };
  assert.equal((await submit('plan', plan, false)).statusCode, 400);
  assert.equal((await submit('plan', plan)).statusCode, 200);
  assert.equal((await submit('audit', audit)).statusCode, 200);
  assert.equal((await submit('plan', audit)).statusCode, 400);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].reply_to, undefined);
  assert.match(sent[0].text, /541-555-0100/);
  assert.equal(sent[1].reply_to, audit.email);
  assert.deepEqual(sent.map(item => JSON.parse(Buffer.from(item.attachments[0].content, 'base64'))), [plan, audit]);
});

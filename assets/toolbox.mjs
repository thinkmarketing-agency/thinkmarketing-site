const get = id => document.getElementById(id);
const screen = get('tb-screen');
const status = get('tb-status');
const state = {
  tool: '', step: 0, url: '', business: '', area: '', goal: 'Receive inquiries',
  pages: new Set(['Services', 'About', 'Contact']), features: new Set(), extraPages: 0,
  audit: null, auditInputs: null, contact: false, email: '', consent: false,
};
const pages = ['Services', 'About', 'Contact', 'Service areas', 'Gallery', 'FAQ', 'Menu', 'Shop'];
const features = [
  ['form', 'Advanced inquiry form'],
  ['scheduling', 'Online booking for one staff member'],
  ['ordering', 'Set up online ordering'],
  ['commerce', 'Sell products online'],
  ['local', 'Local SEO beyond basic search setup'],
  ['custom', 'Custom integrations, migration, or extra functionality'],
];
const priceData = JSON.parse(get('tb-prices').textContent);
const priced = new Map(priceData.map(item => [item.id, item]));
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[character]);
const safeLink = (value, label) => {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
    }
  } catch { /* Some signals have no public destination. */ }
  return escape(label);
};

function track(action, tool = state.tool) {
  const props = {tool};
  if (typeof window.gtag === 'function') window.gtag('event', 'toolbox_' + action, props);
  else if (typeof window.plausible === 'function') window.plausible('toolbox_' + action, {props});
  document.dispatchEvent(new CustomEvent('toolbox:' + action, {detail: props}));
}

async function post(path, data, signal = AbortSignal.timeout(18000)) {
  const response = await fetch('/api/' + path, {
    method: 'POST', signal,
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data),
  });
  let result;
  try { result = await response.json(); }
  catch { throw Error('The Toolbox service is unavailable. Please try again later.'); }
  if (!response.ok) throw Error(result.error + (result.httpStatus ? ` (HTTP ${result.httpStatus})` : ''));
  return result;
}

const button = (label, action, primary = false) =>
  `<button class="${primary ? 'tb-button' : 'tb-secondary'}" type="button" data-action="${action}">${label}</button>`;
const heading = title => `<h2 class="tb-heading" tabindex="-1">${title}</h2>`;
const field = (label, key, placeholder = '', required = false) =>
  `<label>${label}<input name="${key}" value="${escape(state[key])}" placeholder="${escape(placeholder)}" ${required ? 'required' : ''} maxlength="${key === 'url' ? 512 : 100}" ${key === 'url' ? 'inputmode="url" autocapitalize="none" spellcheck="false"' : ''}></label>`;
const checkbox = (key, value, label) =>
  `<label class="tb-option"><input type="checkbox" name="${key}" value="${escape(value)}" ${state[key].has(value) ? 'checked' : ''}><span>${escape(label)}</span></label>`;

function choose(tool) {
  scan?.abort();
  scan = null;
  state.tool = tool;
  state.step = 0;
  state.contact = false;
  state.consent = false;
  state.email = '';
  get('tb-choices').hidden = !!tool;
  get('tb-work').hidden = !tool;
  if (tool) {
    track('start');
    render();
  } else {
    screen.replaceChildren();
    get('tb-choices').querySelector('button').focus();
  }
}

function quote() {
  const selected = ['Home', ...state.pages];
  const count = selected.length + state.extraPages;
  const essential = priced.get('essential');
  const custom = features.filter(([id]) => state.features.has(id) && !priced.has(id)).map(([, label]) => label);
  if ((state.pages.has('Shop') || state.goal === 'Sell products') && !state.features.has('commerce')) custom.push('Shop page and product requirements');
  if (state.goal === 'Take online orders' && !state.features.has('ordering')) custom.push('Online ordering requirements');
  if (state.goal === 'Get bookings' && !state.features.has('scheduling')) custom.push('Booking requirements');
  if (count > 5) custom.unshift('Website with more than five pages');
  const lines = count > 5 ? [] : [essential, ...features
    .filter(([id]) => state.features.has(id) && priced.has(id)).map(([id]) => priced.get(id))];
  const totals = {setup: 0, monthly: 0};
  for (const line of lines) {
    totals.setup += line.setup;
    totals.monthly += line.monthly;
  }
  const label = custom.length ? 'Needs a conversation' : 'Starting estimate';
  const assumptions = [
    'You supply final copy, images and branding.',
    'Essential includes hosting, HTTPS and basic search setup. Development is paid 50% to start and 50% on completion. Hosting is month-to-month after development is paid.',
    'Content production, third-party charges, taxes and any separately scoped work are outside these totals.',
  ];
  return {selected, count, custom, lines, totals, label, assumptions};
}

function planPreview(full) {
  const q = quote();
  const totalsLabel = q.custom.length ? 'Priced portion only' : 'Estimated total';
  return `<section class="tb-panel tb-preview">
    <p class="eyebrow">${q.label}</p><h3>Your website map</h3>
    <p>${escape(state.goal)} · ${q.count} ${q.count === 1 ? 'page' : 'pages'}</p>
    <div class="tb-branch"><strong class="tb-root">Home</strong>
    <div class="tb-map">${q.selected.slice(1).map(page => `<div class="tb-node">${escape(page)}</div>`).join('')}
    ${state.extraPages ? `<div class="tb-node">+${state.extraPages} additional</div>` : ''}</div></div>
    <h3>Cost breakdown</h3>
    ${q.lines.length ? `<table class="tb-cost"><thead><tr><th scope="col">Scope</th><th scope="col">One-time</th><th scope="col">Monthly</th></tr></thead>
    <tbody>${q.lines.map(line => `<tr><th scope="row">${escape(line.name)}</th><td>${money.format(line.setup)}</td><td>${money.format(line.monthly)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">${totalsLabel}</th><td>${money.format(q.totals.setup)}</td><td>${money.format(q.totals.monthly)}</td></tr></tfoot></table>`
      : '<p>Enterprise websites are individually scoped. The build and monthly costs need a proposal.</p>'}
    ${q.custom.length ? `<h3>Needs individual pricing</h3><ul>${q.custom.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''}
    ${full ? `<h3>Assumptions and exclusions</h3><ul>${q.assumptions.map(text => `<li>${escape(text)}</li>`).join('')}</ul>
    ${q.lines.slice(1).map(line => `<p class="tb-muted"><strong>${escape(line.name)}</strong> · ${escape(line.scope)}</p>`).join('')}
    <p><a href="/websites/" data-outbound>See published website pricing</a></p>` : ''}
    </section>`;
}

function auditFindings(report) {
  const [first] = report.pages;
  const findings = [];
  const add = (label, text, source = first.url) => findings.push({label, text, source});
  if (report.crawl === 'review') add('Check first', 'The entry page shows an indexing restriction or a robots rule that blocks Googlebot. Confirm this is intentional.');
  const badAction = report.pages.flatMap(page => page.actions.map(action => ({page, action})))
    .find(({action}) => action.httpStatus >= 400);
  if (badAction) add('Check first', `The “${badAction.action.label}” link returned HTTP ${badAction.action.httpStatus}. Verify the customer can reach the intended destination.`, badAction.page.url);
  if (!first.actions.length && !first.formPresent) add('Improve', 'No recognizable contact, booking, ordering or quote link or HTML form was found on the entry page. Give customers a clear next step near the main heading.');
  if (!first.title || !first.h1Count || !first.descriptionPresent) {
    const missing = [!first.title && 'page title', !first.h1Count && 'main heading', !first.descriptionPresent && 'meta description'].filter(Boolean);
    add('Improve', `Missing from the entry page HTML: ${missing.join(', ')}. Use specific language about the business and its main service.`);
  }
  if (report.duplicateTitles.length) add('Improve', 'Two or more sampled pages use the same page title. Give each page a title that describes its purpose.', report.duplicateTitles[0].urls[0]);
  if (!report.pages.some(page => page.business.structuredAddresses.length || page.business.serviceAreas.length)) {
    add('Review', 'No address or service area was found in the sampled structured data. If you serve customers locally, make that area clear in visible copy and keep your structured details consistent.');
  }
  if (report.sitemap.status !== 'read') add('Could not fully check', 'The scanner could not read a complete same-site sitemap. Review its location and format.', report.sitemap.sources[0] || new URL('/sitemap.xml', first.url).href);
  return findings.slice(0, 4);
}

function auditReport(report) {
  const [first] = report.pages;
  const actions = first.actions.map(action => action.label).slice(0, 3);
  const findings = auditFindings(report);
  const context = [state.business, state.area].filter(Boolean).join(' · ');
  return `<div class="tb-result">
    ${heading('Your website scan')}
    <p>${safeLink(first.url, first.url)} · ${report.pages.length} sampled ${report.pages.length === 1 ? 'page' : 'pages'} · ${escape(new Date(report.checkedAt).toLocaleDateString())}</p>
    ${context ? `<p class="tb-muted">Your business context · ${escape(context)}</p>` : ''}
    <section class="tb-panel tb-preview"><h3>What a customer can find</h3>
      <div class="tb-journey">
        <div class="tb-node"><span class="tb-kicker">Who &amp; what</span><strong>${escape(first.h1[0] || 'No main heading observed')}</strong><p>${escape(first.title || 'No page title observed')}</p></div>
        <div class="tb-node"><span class="tb-kicker">Where</span><strong>${escape([...first.business.serviceAreas, ...first.business.structuredAddresses].slice(0, 2).join(' · ') || 'No structured location observed')}</strong><p>From address and service-area markup on this page.</p></div>
        <div class="tb-node"><span class="tb-kicker">Next step</span><strong>${escape(actions.join(' · ') || (first.formPresent ? 'HTML form observed' : 'No clear action detected'))}</strong><p>From public HTML links and forms.</p></div>
      </div>
    </section>
    <section class="tb-panel"><h3>What to look at first</h3>
      ${findings.length ? `<ol>${findings.map(item => `<li><span class="tb-kicker">${item.label}</span>${escape(item.text)} ${safeLink(item.source, 'Evidence page ↗')}</li>`).join('')}</ol>`
      : '<p>No priority issues surfaced in the checks shown below.</p>'}
    </section>
    <section class="tb-panel"><h3>Sampled site map</h3>
      <div class="tb-map">${report.pages.map(page => `<article class="tb-node"><strong>${safeLink(page.url, new URL(page.url).pathname)}</strong>
        <p><b>Title</b> · ${escape(page.title || 'Absent')}</p><p><b>Main heading</b> · ${escape(page.h1.join(' / ') || 'Absent')}</p>
        <p><b>Next step</b> · ${escape(page.actions.slice(0, 3).map(action => action.label).join(' · ') || (page.formPresent ? 'HTML form' : 'None detected'))}</p></article>`).join('')}</div>
      ${report.unavailable?.length ? `<h4>Pages we could not inspect</h4><ul>${report.unavailable.map(page =>
        `<li>${safeLink(page.url, new URL(page.url).pathname)} · ${page.status ? `HTTP ${page.status}${page.status === 200 ? ' without readable HTML' : ''}` : 'Could not fetch'}</li>`).join('')}</ul>` : ''}
      <p class="tb-muted">The map includes up to five readable HTML pages. Other pages, content added by scripts, and whether forms work were not checked.</p>
    </section>
    <section class="tb-panel"><h3>Discovery signals</h3>
      <dl><dt>${safeLink(report.robots.url, 'robots.txt')}</dt><dd>${escape(robotsText(report))}</dd>
      <dt>${safeLink(report.sitemap.sources[0] || new URL('/sitemap.xml', first.url).href, 'Sitemap')}</dt><dd>${escape(sitemapText(report))}</dd>
      <dt>Entry page crawl and index signals</dt><dd>${crawlText(report)}</dd></dl>
      <p class="tb-muted">This quick HTML scan checks page signals. The <a href="/ai-search-visibility/" data-outbound>paid Search &amp; AI Visibility Review</a> also samples customer questions across agreed AI services and covers a wider set of pages.</p>
    </section>
  </div>`;
}

const robotsText = ({robots}) => robots.crawlers ? 'Read and interpreted for the entry page.'
  : `Could not interpret robots rules${Number.isInteger(robots.status) ? ` (HTTP ${robots.status})` : ''}.`;
const sitemapText = ({sitemap}) => sitemap.status === 'unavailable' ? 'Could not read a same-site sitemap.'
  : `${sitemap.urlCount} same-site URLs observed${sitemap.status === 'partial' ? ' in a partial sitemap read' : ''}.`;
const crawlText = ({crawl}) => ({review: 'Restriction observed. Review the robots rules or indexing directives.',
  pass: 'No restriction detected in the inspected entry page signals.', unverified: 'Could not verify crawl rules.'})[crawl];

function summary() {
  const business = [state.business, state.area].filter(Boolean).join(' · ');
  if (state.tool === 'plan') {
    const q = quote();
    return [
      'Think Marketing · Website Scope & Quote Builder', business, state.url && `Existing site: ${state.url}`,
      `Goal: ${state.goal}`, `Pages (${q.count}): ${q.selected.join(', ')}${state.extraPages ? ` + ${state.extraPages} additional` : ''}`,
      'Features: ' + (features.filter(([id]) => state.features.has(id)).map(([, label]) => label).join(', ') || 'Essential scope'),
      q.label, ...q.lines.map(line => `${line.name}: ${money.format(line.setup)} one-time · ${money.format(line.monthly)}/month`),
      q.lines.length && `Priced total: ${money.format(q.totals.setup)} one-time · ${money.format(q.totals.monthly)}/month`,
      q.custom.length && `Needs individual pricing: ${q.custom.join(', ')}`, ...q.assumptions,
      ...q.lines.slice(1).map(line => `${line.name}: ${line.scope}`), new URL('/websites/', location.origin).href,
    ].filter(Boolean).join('\n');
  }
  const report = state.audit;
  return [
    'Think Marketing · Website & Local Visibility Audit', business, report.checkedAt,
    ...report.pages.map(page => `${page.url}\nTitle: ${page.title || 'Absent'}\nMain heading: ${page.h1.join(' / ') || 'Absent'}\nNext step: ${page.actions.slice(0, 3).map(action => action.label).join(' · ') || (page.formPresent ? 'HTML form' : 'None detected')}\nStructured location: ${[...page.business.serviceAreas, ...page.business.structuredAddresses].slice(0, 2).join(' · ') || 'None observed'}`),
    ...auditFindings(report).map(item => `${item.label}: ${item.text}\nEvidence: ${item.source}`),
    ...(report.unavailable || []).map(page => `Could not inspect: ${page.url}${page.status ? ` (HTTP ${page.status})` : ''}`),
    robotsText(report), sitemapText(report), crawlText(report),
    'Limited public HTML sample. Search rankings, form submissions and AI answers were not checked.',
  ].filter(Boolean).join('\n\n');
}

function handoff() {
  const label = state.tool === 'audit' ? 'Ask Think Marketing to review this with me' : 'Talk through this website plan';
  return `<div class="tb-actions">
    ${button('Print result', 'print')}${button('Download summary', 'download')}
    ${button(label, 'contact', true)}
  </div>
  ${state.contact ? `<section class="tb-panel tb-handoff"><h3>Share your result with Think Marketing</h3>
    <p>Your answers and summary will go to Think Marketing. Jacob will use your email to reply to this inquiry.</p>
    <details><summary>Preview what will be shared</summary><pre style="white-space:pre-wrap">${escape(summary())}</pre></details>
    <form class="tb-fields" data-form="contact">
      <label>Reply email <input type="email" name="email" autocomplete="email" maxlength="254" value="${escape(state.email)}" required></label>
      <input type="text" name="companyWebsite" tabindex="-1" autocomplete="off" hidden>
      <label class="tb-option"><input type="checkbox" name="consent" required ${state.consent ? 'checked' : ''}> Send my email and this result to Think Marketing</label>
      <div class="tb-actions"><button class="tb-button" type="submit">Send inquiry</button><a class="tb-secondary" href="/contact/" data-outbound>Other contact options</a></div>
      <p role="status" data-delivery></p>
    </form></section>` : ''}`;
}

const goals = ['Receive inquiries', 'Explain my services', 'Get bookings', 'Take online orders', 'Sell products'];
function render() {
  status.textContent = '';
  const plan = state.tool === 'plan';
  const labels = plan ? ['Business and goal', 'Pages and features', 'Website plan'] : ['Website details', 'Audit results'];
  get('tb-step').textContent = `Step ${state.step + 1} of ${labels.length} · ${labels[state.step]}`;
  get('tb-progress').max = labels.length;
  get('tb-progress').value = state.step + 1;
  let content;
  if (!plan && state.step === 0) {
    content = `<div class="tb-layout"><form class="tb-panel tb-fields" data-form="audit">${heading('Check my website')}
      ${field('Website address', 'url', 'example.com', true)}
      ${field('Business name or type (optional)', 'business', 'e.g. Juniper Plumbing')}
      ${field('Service area (optional)', 'area', 'e.g. Central Oregon')}
      <div class="tb-actions"><button class="tb-button" type="submit">Scan public pages</button></div>
      </form><aside class="tb-panel tb-preview"><h3>What the scan covers</h3><p>We read your entry page and up to four linked pages for headings, contact options and basic discovery signals. Your business details are kept with the result for reference.</p><p class="tb-muted">Use a public page you’re comfortable having inspected.</p></aside></div>`;
  } else if (plan && state.step < 2) {
    const fields = state.step === 0 ?
      `${field('Business name or type (optional)', 'business', 'e.g. Juniper Plumbing')}
      ${field('Existing website (optional)', 'url', 'example.com')}
      ${field('Service area (optional)', 'area', 'e.g. Central Oregon')}
      <label>Main website goal<select name="goal">${goals.map(goal => `<option ${state.goal === goal ? 'selected' : ''}>${goal}</option>`).join('')}</select></label>` :
      `<fieldset><legend>Pages</legend><p class="tb-muted">Home is included.</p><div class="tb-map">${pages.map(page => checkbox('pages', page, page)).join('')}</div></fieldset>
      <label>Additional pages<input name="extraPages" type="number" min="0" max="100" value="${state.extraPages}" required></label>
      <fieldset><legend>Features</legend>${features.map(([id, label]) => checkbox('features', id, label)).join('')}</fieldset>`;
    content = `<div class="tb-layout"><form class="tb-panel tb-fields" data-form="plan">
      ${heading(state.step === 0 ? 'Plan a website' : 'Choose pages and features')}${fields}
      <div class="tb-actions">${state.step ? button('Back', 'back') : ''}<button class="tb-button" type="submit">${state.step ? 'See my plan' : 'Choose pages and features'}</button></div>
      </form><div id="tb-live-preview">${planPreview(false)}</div></div>`;
  } else {
    content = (plan ? heading('Your website plan') + planPreview(true) : auditReport(state.audit)) +
      `<div class="tb-actions">${button(plan ? 'Edit pages and features' : 'Edit website details', 'back')}
      ${button(plan ? 'Check my website' : 'Plan a website', 'switch')}</div>` + handoff();
  }
  screen.innerHTML = `<div class="tb-enter">${content}</div>`;
  screen.querySelector('h2').focus();
}

let scan;
async function runAudit(form) {
  const inputs = {url: state.url, business: state.business, area: state.area};
  if (state.audit && state.auditInputs.url === inputs.url) {
    state.step = 1;
    track('complete');
    render();
    return;
  }
  const controller = new AbortController();
  scan = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
  for (const control of form.elements) control.disabled = true;
  status.textContent = 'Scanning public pages, robots rules and sitemap. This can take about 10 seconds.';
  try {
    const report = await post('toolbox-audit', {url: inputs.url}, signal);
    if (scan !== controller) return;
    state.audit = report;
    state.auditInputs = inputs;
    state.step = 1;
    track('complete');
    render();
  } catch (error) {
    if (scan === controller) {
      status.textContent = signal.aborted ? 'The scan timed out. Try again or check a different page.' : error.message;
      for (const control of form.elements) control.disabled = false;
    }
  } finally {
    if (scan === controller) scan = null;
  }
}

for (const control of document.querySelectorAll('[data-start]')) {
  control.disabled = false;
  control.addEventListener('click', () => choose(control.dataset.start));
}
get('tb-home').addEventListener('click', () => choose(''));
screen.addEventListener('input', event => {
  const {name, value, checked, type} = event.target;
  if (!(name in state)) return;
  if (state[name] instanceof Set) {
    if (checked) state[name].add(value);
    else state[name].delete(value);
  } else {
    state[name] = type === 'number' ? Math.min(100, Math.max(0, Number(value))) : type === 'checkbox' ? checked : value;
  }
  if (get('tb-live-preview')) get('tb-live-preview').innerHTML = planPreview(false);
});
screen.addEventListener('click', event => {
  if (event.target.closest('[data-outbound]')) track('outbound_click');
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'back') {
    state.step--;
    state.contact = false;
    render();
  } else if (action === 'switch') {
    choose(state.tool === 'audit' ? 'plan' : 'audit');
  } else if (action === 'contact') {
    track('contact_click');
    if (!state.contact) {
      state.contact = true;
      render();
    }
    screen.querySelector('[name=email]').focus();
  } else if (action === 'print') {
    track('print');
    window.print();
  } else if (action === 'download') {
    const url = URL.createObjectURL(new Blob([summary()], {type: 'text/plain;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = `think-marketing-${state.tool}.txt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    track('download');
  }
});
screen.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.form === 'audit') return runAudit(form);
  if (form.dataset.form === 'plan') {
    state.step++;
    if (state.step === 2) track('complete');
    render();
    return;
  }
  const data = new FormData(form);
  const delivery = form.querySelector('[data-delivery]');
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  delivery.textContent = 'Sending your inquiry…';
  try {
    await post('toolbox-inquiry', {
      tool: state.tool, summary: summary(), email: String(data.get('email')).trim(),
      consent: data.has('consent'), companyWebsite: data.get('companyWebsite'),
    });
    delivery.textContent = 'Inquiry sent. Jacob will reply to the email address you provided.';
    track('inquiry_sent');
  } catch (error) {
    delivery.textContent = error.name === 'TimeoutError' ? 'Delivery could not be confirmed. You can use the contact page to follow up.' : error.message;
    submit.disabled = false;
  }
});

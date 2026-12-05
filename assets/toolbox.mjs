const get = id => document.getElementById(id);
const screen = get('tb-screen');
const status = get('tb-status');
const state = {
  tool: '', step: 0, url: '', business: '', area: '', goal: 'Receive inquiries',
  pages: new Set(['Services', 'About', 'Contact']), features: new Set(), extraPages: 0,
  audit: null, auditInputs: null, selectedFinding: null, contact: false, email: '', consent: false,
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
  state.selectedFinding = null;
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

const diagnosticCategories = ['Page content', 'Local signals', 'Contact paths', 'Search access'];
const diagnosticStatuses = {
  first: ['×', 'Fix first'],
  review: ['!', 'Review'],
  clear: ['✓', 'Passed'],
  unknown: ['?', 'Couldn’t verify'],
};

function auditFindings(report) {
  const [entry] = report.pages;
  const checks = [];
  const add = (group, status, title, observed, why, next, source, label = 'Evidence page') =>
    checks.push({id: String(checks.length + 1), group, status, title, observed, why, next, source, label});

  const broken = new Set();
  for (const page of report.pages) {
    for (const action of page.actions) {
      if (broken.size >= 4 || ![404, 410].includes(action.httpStatus) || broken.has(action.destination)) continue;
      broken.add(action.destination);
      add('Contact paths', 'first', `“${action.label}” leads to a missing page`,
        `The link on ${new URL(page.url).pathname} points to ${new URL(action.destination).pathname}, which returned HTTP ${action.httpStatus}.`,
        'Customers who use this link reach a missing page.',
        'Replace the link with the current destination, then test it from the page where it appears.', page.url, 'Page with the link');
    }
  }
  const restricted = report.pages.filter(page => page.googlebot?.status === 'blocked' ||
    [page.xRobotsTag, ...page.indexDirectives.map(item => item.content)].some(value => /\b(?:noindex|none)\b/i.test(value)));
  for (const page of restricted.slice(0, 4)) {
    const path = new URL(page.url).pathname;
    const robotsBlocked = page.googlebot?.status === 'blocked';
    const header = /\b(?:noindex|none)\b/i.test(page.xRobotsTag) ? `X-Robots-Tag: ${page.xRobotsTag}` : '';
    const meta = page.indexDirectives.filter(item => /\b(?:noindex|none)\b/i.test(item.content))
      .map(item => `meta ${item.agent}: ${item.content}`);
    const observed = [robotsBlocked && `robots.txt blocks Googlebot with the rule ${page.googlebot.rule}`, header, ...meta].filter(Boolean).join(' · ');
    add('Search access', page === entry || path === '/' ? 'first' : 'review',
      `Search restriction on ${path}`, observed,
      'The robots rule can block Googlebot from crawling this page. An applicable noindex directive can keep it out of search results.',
      'Confirm the restriction is intentional. If this page should be public in search, review the rule or directive in your site settings.',
      robotsBlocked ? report.robots.url : page.url, robotsBlocked ? 'View robots.txt' : 'View affected page');
  }

  const incomplete = report.pages.filter(page => !page.title || !page.h1Count);
  if (incomplete.length) {
    const page = incomplete[0];
    const missing = [!page.title && 'title element', !page.h1Count && 'main heading (H1)'].filter(Boolean).join(' and ');
    add('Page content', 'review', `Missing ${missing}`,
      `No ${missing} was found in the HTML for ${new URL(page.url).pathname}. ${incomplete.length} of ${report.pages.length} inspected pages lack a title or H1.`,
      'A descriptive page title and heading help people identify the subject of a page.',
      'Add a specific title and main heading that describe the page’s service, product, or purpose.', page.url);
  }
  if (report.duplicateTitles.length) {
    const duplicate = report.duplicateTitles[0];
    add('Page content', 'review', 'Pages share the same title',
      `“${duplicate.title}” appeared on ${duplicate.urls.length} pages, including ${duplicate.urls.slice(0, 3).map(url => new URL(url).pathname).join(', ')}.`,
      'Repeated titles make distinct pages harder to tell apart.',
      'Name each page for its own subject or service area.', duplicate.urls[0]);
  }
  if (!checks.some(check => check.group === 'Page content')) {
    add('Page content', 'clear', 'Titles and main headings found',
      `All ${report.pages.length} inspected pages had a title and H1. Entry-page H1: “${entry.h1[0]}”.`,
      'These are detectable cues that introduce each page’s subject.',
      'Check that each heading tells a customer what the page is about in plain language.', entry.url);
  }

  const visibleArea = report.pages.find(page => page.areaMatch);
  const local = report.pages.find(page => page.business.serviceAreas.length || page.business.structuredAddresses.length);
  const localObserved = local && [...local.business.serviceAreas, ...local.business.structuredAddresses].slice(0, 3).join(' · ');
  const localStatus = visibleArea ? 'clear' : state.area.trim() ? 'review' : local ? 'clear' : 'unknown';
  add('Local signals', localStatus,
    visibleArea ? 'Service area found in page copy'
      : state.area.trim() ? 'Provided service area wasn’t found in page copy'
      : local ? 'Structured location found' : 'Structured location not detected',
    visibleArea ? `“${state.area.trim()}” appears in the readable HTML for ${new URL(visibleArea.url).pathname}.`
      : [state.area.trim() && `The scan didn’t match “${state.area.trim()}” in the readable HTML. A variation of the name may be present.`,
        local ? `Public structured data lists ${localObserved}.`
          : `No structured address or service area was detected in the ${report.pages.length} inspected pages.`].filter(Boolean).join(' '),
    'Location information helps customers confirm coverage. Structured data can express that information in a machine-readable format.',
    visibleArea || local && !state.area.trim() ? 'Check that your coverage details are easy to find near the services you offer.'
      : 'If you serve customers locally, make your location or coverage clear in visible copy and consider matching structured data.',
    visibleArea?.url || local?.url || entry.url);

  const path = report.pages.find(page => page.actions.length || page.formPresent);
  if (!broken.size) {
    add('Contact paths', path ? 'clear' : 'review', path ? 'Contact path detected' : 'No contact path detected',
      path ? `On ${new URL(path.url).pathname}: ${path.actions.slice(0, 3).map(action => action.label).join(' · ') || 'HTML form'}.`
        : 'No recognizable call, email, booking, quote, or order link or HTML form was detected in the inspected pages.',
      'A clear next step makes it easier for customers to reach you.',
      path ? 'Test the full action on a phone. This scan checks HTML and some link responses; it does not submit forms or test external booking flows.'
        : 'Add a clear contact or booking action near the services customers are reading.', path?.url || entry.url);
  }

  const missing = report.unavailable.find(page => [404, 410].includes(page.status) && !broken.has(page.url));
  if (missing) {
    add('Search access', 'review', `Discovered page returns HTTP ${missing.status}`,
      `The scanner requested ${new URL(missing.url).pathname} and received HTTP ${missing.status}.`,
      'Visitors or crawlers following this URL reach a missing page.',
      'Update links and sitemap entries for this URL, or redirect it if the page moved.', missing.url, 'View requested URL');
  }
  if (!restricted.length) {
    add('Search access', report.robots.crawlers ? 'clear' : 'unknown',
      report.robots.crawlers ? 'No restriction detected in tested signals' : 'Robots rules couldn’t be verified',
      report.robots.crawlers ? 'No noindex directive or Googlebot block was detected on the inspected pages.'
        : `robots.txt could not be interpreted${Number.isInteger(report.robots.status) ? ` (HTTP ${report.robots.status})` : ''}.`,
      'Crawl and index directives can affect discovery. This check does not establish whether any page is indexed.',
      'For indexing status, check the important URLs in your Google Search Console account.', report.robots.url, 'View robots.txt');
  }
  if (report.sitemap.status !== 'read') {
    add('Search access', 'unknown', 'Sitemap couldn’t be fully verified', sitemapText(report),
      'An accessible sitemap can help search engines discover URLs and gives you an inventory to maintain.',
      'Check that your sitemap opens and that robots.txt lists the correct sitemap URL.',
      report.sitemap.sources[0] || new URL('/sitemap.xml', entry.url).href, 'View sitemap URL');
  }
  return checks;
}

function diagnosticBadge(status) {
  const [symbol, label] = diagnosticStatuses[status];
  return `<span class="tb-signal tb-${status}"><span aria-hidden="true">${symbol}</span> ${label}</span>`;
}

function discoveryCount(report) {
  const inventory = report.inventory;
  return `${inventory.qualifyingCount === 'at-least' ? 'At least ' : ''}${inventory.discovered.toLocaleString()}`;
}

function auditInventory(report) {
  const {inventory} = report;
  return `<section class="tb-inventory" aria-labelledby="tb-inventory-title">
    <h3 id="tb-inventory-title">Site inventory</h3>
    <p class="tb-muted">${inventory.listedInSitemap.toLocaleString()} URLs in readable sitemap files · Categories are inferred from URL paths.</p>
    ${inventory.listed < inventory.discovered ? `<p class="tb-muted">Showing up to ${inventory.listed.toLocaleString()} URL examples, including the attempted pages. Counts cover all discovered URLs.</p>` : ''}
    ${inventory.groups.map(group => `<details class="tb-inventory-group">
      <summary><strong>${escape(group.name)}</strong><span>${group.count.toLocaleString()} ${group.count === 1 ? 'URL' : 'URLs'}</span></summary>
      ${group.pages.length ? `<ul>${group.pages.map(page => `<li>
        <div>${safeLink(page.url, page.path)}${page.title ? `<p>${escape(page.title)}</p>` : ''}${page.heading ? `<p class="tb-muted">H1 · ${escape(page.heading)}</p>` : ''}</div>
        <span class="tb-inventory-state">${page.status === 'inspected' ? 'Inspected' : page.status === 'discovered' ? 'Discovered'
          : page.httpStatus && page.httpStatus !== 200 ? `HTTP ${page.httpStatus}` : 'Couldn’t inspect'}</span>
      </li>`).join('')}</ul>` : '<p class="tb-muted">This group is included in the count. Its URLs are outside the displayed sample.</p>'}
    </details>`).join('')}
  </section>`;
}

const sitemapText = ({sitemap}) => sitemap.status === 'unavailable' ? 'Could not read a same-site sitemap.'
  : `${sitemap.urlCount} same-site URLs observed in a partial sitemap read.`;

function auditReport(report) {
  const [entry] = report.pages;
  const findings = auditFindings(report);
  const priority = findings.filter(item => item.status === 'first');
  const top = priority[0];
  const groups = diagnosticCategories.map(group => {
    const checks = findings.filter(item => item.group === group);
    const order = ['first', 'review', 'unknown', 'clear'];
    const status = order.find(level => checks.some(check => check.status === level));
    return {group, checks, status};
  });
  return `<div class="tb-result tb-audit-report">
    <div class="tb-report-head">
      <div><p class="eyebrow">Website &amp; Local Visibility Audit</p>${heading('Website Diagnostics')}
      <p>${safeLink(entry.url, new URL(entry.url).hostname)} · ${escape(new Date(report.checkedAt).toLocaleDateString())}</p></div>
      <dl class="tb-report-counts"><div><dt>URLs discovered</dt><dd>${discoveryCount(report)}</dd></div>
      <div><dt>Pages inspected</dt><dd>${report.pages.length}</dd></div></dl>
    </div>
    <section class="tb-priority ${top ? 'tb-priority-alert' : ''}" aria-labelledby="tb-priority-title">
      <div>
        <p class="tb-priority-label">${top ? `${priority.length} ${priority.length === 1 ? 'confirmed issue' : 'confirmed issues'} to check first` : 'Priority check'}</p>
        <h3 id="tb-priority-title">${top ? escape(top.title) : 'No obvious blockers found in the pages we checked.'}</h3>
        <p>${top ? escape(top.next) : 'Open the checks below to review the evidence and see which signals couldn’t be verified.'}</p>
      </div>
      ${top ? `<div class="tb-priority-evidence"><strong>Observed</strong><p>${escape(top.observed)}</p>
        ${button('Explain this to me', `explain-${top.id}`)}</div>` : ''}
    </section>
    <section class="tb-diagnostics" aria-labelledby="tb-checks-title">
      <h3 id="tb-checks-title">Diagnostic checks</h3>
      <nav class="tb-diagnostic-nav" aria-label="Jump to a diagnostic check">
        ${groups.map(({group, status}, index) => `<button type="button" data-action="category-${index}"><strong>${escape(group)}</strong>${diagnosticBadge(status)}</button>`).join('')}
      </nav>
      ${groups.map(({group, checks}, index) => `<section class="tb-diagnostic-group" id="tb-category-${index}">
        <h4 tabindex="-1">${escape(group)}</h4>
        ${checks.map(item => `<details class="tb-diagnostic-finding tb-${item.status}" id="tb-finding-${item.id}">
          <summary>${diagnosticBadge(item.status)}<strong>${escape(item.title)}</strong><span class="tb-explain">Explain this to me</span></summary>
          <div class="tb-explanation"><dl><dt>What we saw</dt><dd>${escape(item.observed)} ${safeLink(item.source, item.label)}</dd>
          <dt>Why it matters</dt><dd>${escape(item.why)}</dd><dt>What to do</dt><dd>${escape(item.next)}</dd></dl>
          ${['first', 'review'].includes(item.status) ? button('Ask Think Marketing about this issue', `discuss-${item.id}`) : ''}</div>
        </details>`).join('')}
      </section>`).join('')}
    </section>
    ${auditInventory(report)}
    <p class="tb-muted">Up to eight pages receive HTML checks. This scan reads public HTML and discovery files. The <a href="/ai-search-visibility/" data-outbound>paid Search &amp; AI Visibility Review</a> also samples real customer questions across agreed AI services.</p>
  </div>`;
}

function summary(forInquiry = false) {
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
  const findings = auditFindings(report);
  const selected = forInquiry && findings.find(item => item.id === state.selectedFinding);
  const inventory = report.inventory;
  const compact = value => String(value).slice(0, 250);
  const findingLine = item => `${diagnosticStatuses[item.status][1]} · ${compact(item.title)}\n${compact(item.observed)}\nEvidence: ${compact(item.source)}`;
  return [
    'Think Marketing · Website Diagnostics', compact(report.pages[0].url), business, report.checkedAt,
    selected && `Visitor wants help with:\n${findingLine(selected)}`,
    `${discoveryCount(report)} URLs discovered · ${report.pages.length} pages inspected · ${inventory.listedInSitemap} URLs in readable sitemap files`,
    ...inventory.groups.map(group => {
      const examples = forInquiry ? group.pages.slice(0, 2).map(page => page.path.slice(0, 100)).join(', ') : '';
      return `${group.name} (${group.count})${examples ? ` · ${examples}` : ''}`;
    }),
    ...findings.filter(item => item.status !== 'clear').slice(0, forInquiry ? 8 : findings.length).map(findingLine),
    'Inspected pages:',
    ...report.pages.map(page => `${compact(page.url)} · ${compact(page.title || page.h1[0] || 'Title and H1 absent')}`),
    ...(!forInquiry ? inventory.groups.flatMap(group => [`${group.name} · ${group.pages.length} URLs listed`,
      ...group.pages.map(page => `${page.status} · ${page.url}`)]) : []),
  ].filter(Boolean).join('\n\n');
}

function handoff() {
  const label = state.tool === 'audit' ? 'Ask Think Marketing to review this with me' : 'Talk through this website plan';
  return `<div class="tb-actions">
    ${button('Print result', 'print')}${button('Download summary', 'download')}
    ${button(label, 'contact', true)}
  </div>
  <div id="tb-handoff-slot">${state.contact ? inquiryForm() : ''}</div>`;
}

function inquiryForm() {
  return `<section class="tb-panel tb-handoff"><h3>Share your result with Think Marketing</h3>
    <p>Your answers, summary, and any issue you selected will go to Think Marketing. Jacob will use your email to reply.</p>
    <details><summary>Preview what will be shared</summary><pre style="white-space:pre-wrap">${escape(summary(true))}</pre></details>
    <form class="tb-fields" data-form="contact">
      <label>Reply email <input type="email" name="email" autocomplete="email" maxlength="254" value="${escape(state.email)}" required></label>
      <input type="text" name="companyWebsite" tabindex="-1" autocomplete="off" hidden>
      <label class="tb-option"><input type="checkbox" name="consent" required ${state.consent ? 'checked' : ''}> Send my email and this result to Think Marketing</label>
      <div class="tb-actions"><button class="tb-button" type="submit">Send inquiry</button><a class="tb-secondary" href="/contact/" data-outbound>Other contact options</a></div>
      <p role="status" data-delivery></p>
    </form></section>`;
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
      </form><aside class="tb-panel tb-preview"><h3>What the scan covers</h3><p>We discover URLs from your sitemap and page links, then inspect up to eight representative pages for page content, local signals, contact paths and search access. Your business details are kept with the result for reference.</p><p class="tb-muted">Use a public page you’re comfortable having inspected.</p></aside></div>`;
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
  if (state.audit && state.auditInputs.url === inputs.url && state.auditInputs.area === inputs.area) {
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
    const report = await post('toolbox-audit', {url: inputs.url, area: inputs.area}, signal);
    if (scan !== controller) return;
    state.audit = report;
    state.selectedFinding = null;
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
  } else if (action?.startsWith('explain-')) {
    const finding = get('tb-finding-' + action.slice(8));
    finding.open = true;
    finding.querySelector('summary').focus();
  } else if (action?.startsWith('category-')) {
    get('tb-category-' + action.slice(9)).querySelector('h4').focus();
  } else if (action === 'contact' || action?.startsWith('discuss-')) {
    track('contact_click');
    state.selectedFinding = action.startsWith('discuss-') ? action.slice(8) : null;
    const existing = screen.querySelector('.tb-handoff');
    if (existing) {
      existing.querySelector('pre').textContent = summary(true);
    } else {
      state.contact = true;
      screen.querySelector('#tb-handoff-slot').innerHTML = inquiryForm();
    }
    screen.querySelector('[name=email]').focus();
  } else if (action === 'print') {
    track('print');
    const findings = [...screen.querySelectorAll('.tb-diagnostic-finding:not([open])')];
    for (const finding of findings) finding.open = true;
    try { window.print(); }
    finally { for (const finding of findings) finding.open = false; }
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
      tool: state.tool, summary: summary(true), email: String(data.get('email')).trim(),
      consent: data.has('consent'), companyWebsite: data.get('companyWebsite'),
    });
    delivery.textContent = 'Inquiry sent. Jacob will reply to the email address you provided.';
    track('inquiry_sent');
  } catch (error) {
    delivery.textContent = error.name === 'TimeoutError' ? 'Delivery could not be confirmed. You can use the contact page to follow up.' : error.message;
    submit.disabled = false;
  }
});

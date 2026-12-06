const get = id => document.getElementById(id);
const screen = get('tb-screen');
const status = get('tb-status');
const state = {
  tool: '', step: 0, url: '', business: '', area: '', goal: 'Receive inquiries',
  pages: new Set(['Services', 'About', 'Contact']), features: new Set(), extraPages: 0,
  audit: null, selectedFinding: null, contact: false, email: '', consent: false,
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
const priceData = JSON.parse(get('tb-prices')?.textContent || '[]');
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
  if (!response.ok) {
    const error = Error(result.error + (result.httpStatus ? ` (HTTP ${result.httpStatus})` : ''));
    error.status = response.status;
    throw error;
  }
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

const checkLabels = {
  pass: 'Pass', attention: 'Needs attention', fail: 'Fail', unverified: 'Unverified', 'not-applicable': 'Not applicable',
};

function checkBadge(status) {
  return `<span class="tb-check-badge tb-check-${status}">${checkLabels[status]}</span>`;
}

function discoveryCount(report) {
  const inventory = report.inventory;
  return `${inventory.qualifyingCount === 'at-least' ? 'At least ' : ''}${inventory.discovered.toLocaleString()}`;
}

function auditInventory(report, findings) {
  const normalize = path => path.replace(/\/$/, '') || '/';
  const flags = new Map();
  for (const item of findings) {
    for (const evidence of item.evidence) {
      if (!evidence.url || new URL(evidence.url).origin !== new URL(report.overview.loadedUrl).origin) continue;
      const path = normalize(new URL(evidence.url).pathname);
      if (!flags.has(path)) flags.set(path, item);
    }
  }
  const max = Math.max(1, ...report.inventory.groups.map(group => group.count));
  const {inventory} = report;
  return `<section class="tb-inventory" aria-labelledby="tb-inventory-title">
    <p class="eyebrow">Site inventory</p><h3 id="tb-inventory-title">What’s on the site</h3>
    <p class="tb-muted">${inventory.listedInSitemap.toLocaleString()} eligible inventory URLs came from sitemap files. Inventory groups are inferred from URL paths.</p>
    ${report.sitemap?.files?.length ? `<details class="tb-inventory-group"><summary><strong>Sitemap sources</strong></summary>
      <ul>${report.sitemap.files.map(file => `<li>${safeLink(file.url, new URL(file.url).pathname)} · ${file.urlCount} listed URLs</li>`).join('')}</ul></details>` : ''}
    ${inventory.listed < inventory.discovered ? `<p class="tb-muted">Showing up to ${inventory.listed.toLocaleString()} URL examples, including the attempted pages. Counts cover all discovered URLs.</p>` : ''}
    ${inventory.groups.map(group => `<details class="tb-inventory-group">
      <summary><strong>${escape(group.name)}</strong><span class="tb-site-bar" aria-hidden="true"><i style="width:${group.count / max * 100}%"></i></span><span>${group.count.toLocaleString()} ${group.count === 1 ? 'URL' : 'URLs'}</span></summary>
      ${group.pages.length ? `<ul>${group.pages.map(page => `<li>
        <div>${safeLink(page.url, page.path)}${page.title ? `<p>${escape(page.title)}</p>` : ''}${page.heading ? `<p class="tb-muted">H1 · ${escape(page.heading)}</p>` : ''}</div>
        ${flags.has(normalize(page.path)) ? button('View finding', `check-${flags.get(normalize(page.path)).id}`) : ''}
        <span class="tb-inventory-state">${page.status === 'inspected' ? 'Inspected' : page.status === 'discovered' ? 'Discovered'
          : page.httpStatus && page.httpStatus !== 200 ? `HTTP ${page.httpStatus}` : 'Couldn’t inspect'}</span>
      </li>`).join('')}</ul>` : '<p class="tb-muted">This group is included in the count. Its URLs are outside the displayed sample.</p>'}
    </details>`).join('')}
  </section>`;
}

function rawAuditEvidence(report) {
  if (!report.pages.length) return '';
  const elementRows = list => list.map(item => `<li><strong>${escape(item.element.toUpperCase())}</strong> · ${escape(item.text)}</li>`).join('');
  return `<details class="tb-check-group tb-raw-evidence">
    <summary>Collected page evidence</summary>
    <p class="tb-muted">These bounded extracts come from the public HTML. Page sections and navigation reflect the source markup.</p>
    ${report.pages.map(page => `<details class="tb-check">
      <summary>${escape(new URL(page.url).pathname)} · ${escape(page.title || 'Title unavailable')}</summary>
      <div class="tb-check-content">
        <p>${safeLink(page.url, 'Open inspected page ↗')}</p>
        <dl>
          <dt>Meta description</dt><dd>${escape(page.raw?.metaDescription || 'None captured')}</dd>
          <dt>Canonical</dt><dd>${escape(page.canonical || 'None captured')}</dd>
          <dt>Indexing directives</dt><dd>${escape([...page.indexDirectives.map(item => `${item.agent}: ${item.content}`), page.xRobotsTag].filter(Boolean).join(' · ') || 'None detected')}</dd>
          <dt>Googlebot rule</dt><dd>${escape(page.googlebot ? `${page.googlebot.status}${page.googlebot.rule ? ' · ' + page.googlebot.rule : ''}` : 'Unverified')}</dd>
          <dt>Structured business details</dt><dd>${escape([...page.business.structuredAddresses, ...page.business.serviceAreas, ...page.business.structuredHours].join(' · ') || 'None captured')}</dd>
        </dl>
        ${Object.values(page.raw?.context || {}).some(items => items.length) ? `<h4>Coverage, availability, and follow-up excerpts</h4><ul>${elementRows(Object.values(page.raw.context).flat())}</ul>` : ''}
        ${page.raw?.mainExcerpts.length ? `<h4>Main excerpts</h4><ul>${elementRows(page.raw.mainExcerpts)}</ul>` : ''}
        ${page.raw?.footerExcerpts.length ? `<h4>Footer excerpts</h4><ul>${elementRows(page.raw.footerExcerpts)}</ul>` : ''}
        ${page.raw?.navigationLinks.length ? `<h4>Navigation links</h4><ul>${page.raw.navigationLinks.map(link => `<li>${safeLink(link.destination, link.label || link.destination)}</li>`).join('')}</ul>` : ''}
        ${page.actions.length ? `<h4>Action links</h4><ul>${page.actions.map(action => `<li>
          ${escape(action.label)} · ${safeLink(action.destination, action.destination)}${Number.isInteger(action.httpStatus) ? ` · HTTP ${action.httpStatus}` : ''}
        </li>`).join('')}</ul>` : ''}
      </div>
    </details>`).join('')}
  </details>`;
}

function snapshotContents(report) {
  const scan = report.overview;
  const homepage = report.pages.find(page => page.url === scan.homepageUrl);
  const image = scan.snapshot?.status === 'captured' && /^[a-z0-9+/]+=*$/i.test(scan.snapshot.jpeg)
    ? `<img src="data:image/jpeg;base64,${scan.snapshot.jpeg}" alt="Screenshot of the scanned homepage" width="960" height="570">` : '';
  return `${report.pending?.snapshot ? '<div class="tb-snapshot-fallback"><small>Capturing homepage…</small></div>' : image || `<div class="tb-snapshot-fallback">
        <small>${homepage ? 'Homepage HTML excerpt' : 'Homepage not inspected'}</small>
        <strong>${escape(homepage?.content?.headline || homepage?.title || 'No homepage screenshot available')}</strong>
        ${homepage?.content?.intro ? `<p>${escape(homepage.content.intro)}</p>` : ''}
        ${homepage ? '<span>Screenshot unavailable</span>' : ''}
      </div>`}
      ${scan.homepageUrl ? `<figcaption>${safeLink(scan.homepageUrl, 'Open homepage ↗')}</figcaption>` : ''} `;
}

function scanOverview(report) {
  const scan = report.overview;
  const rerouted = scan.requestedUrl !== scan.loadedUrl;
  const sitemap = report.sitemap;
  const sitemapCount = sitemap?.urlCount;
  const attempts = [
    scan.attempted !== scan.inspected && `${scan.attempted} URLs attempted`,
    scan.duplicateDestinations && `${scan.duplicateDestinations} duplicate destination${scan.duplicateDestinations === 1 ? '' : 's'}`,
    scan.unavailable && `${scan.unavailable} unavailable`,
  ].filter(Boolean).join(' · ');
  return `<section class="tb-scan-overview" aria-labelledby="tb-overview-title">
    <div class="tb-scan-main">
      <div class="tb-scan-url"><span class="tb-live-signal ${scan.error ? 'tb-scan-problem' : ''}"><i aria-hidden="true"></i> ${scan.error ? 'Page not inspected' : 'Site responded'}</span>
        ${scan.httpStatus ? `<span class="tb-http-code">HTTP ${scan.httpStatus}</span>` : ''}
      </div>
      <h2 class="tb-heading" id="tb-overview-title" tabindex="-1">${safeLink(scan.loadedUrl, new URL(scan.loadedUrl).host + new URL(scan.loadedUrl).pathname.replace(/\/$/, ''))}</h2>
      ${scan.error ? `<p class="tb-scan-origin">${escape(scan.error)}</p>` : ''}
      ${rerouted ? `<p class="tb-scan-origin">Requested ${escape(scan.requestedUrl)}. The scan used the address above.</p>` : ''}
      <dl class="tb-scan-metrics">
        <div><dt>${Number.isInteger(sitemapCount) ? 'URLs listed in sitemaps' : 'URLs discovered'}</dt><dd>${
          Number.isInteger(sitemapCount) ? `${sitemap.status === 'partial' ? '≥ ' : ''}${sitemapCount.toLocaleString()}`
            : report.inventory.discovered ? discoveryCount(report) : '—'}</dd>
          <small>${sitemap?.breakdown ? `${sitemap.breakdown.pages} pages · ${sitemap.breakdown.posts} posts · ${sitemap.breakdown.other} other URLs`
            : Number.isInteger(sitemapCount) ? 'Unique entries in the sitemap files read.' : 'From public links. A site-wide total was not verified.'}</small></div>
        <div><dt>Pages inspected</dt><dd>${scan.inspected.toLocaleString()}</dd><small>${attempts || 'Distinct pages read as public HTML.'}</small></div>
      </dl>
      <p class="tb-scan-date">Checked ${escape(new Date(report.checkedAt).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'}))}</p>
    </div>
    <figure class="tb-scan-snapshot" id="tb-audit-snapshot">${snapshotContents(report)}</figure>
  </section>`;
}

function narrativeContents(report) {
  if (report.pending?.narrative) return '<h3 id="tb-narrative-heading">Site summary</h3><p>Preparing the summary from the audit evidence…</p>';
  return `<h3 id="tb-narrative-heading">${report.narrative.type === 'ai' ? 'AI site summary' : 'Site summary'}</h3>
      ${report.narrative.observations.length ? report.narrative.observations.map(item => `<div>
        <p>${escape(item.text)}</p>
        ${item.ids.map(id => button(`Check ${id}`, `check-${id}`)).join('')}
      </div>`).join('') : '<p>There wasn’t enough page evidence to describe this site.</p>'}
      <p class="tb-muted">${report.narrative.type === 'ai' ? 'The summary uses the audit evidence. Statuses come from the checklist rules.' : 'Automatic overview from the scanner. An AI summary was not available for this scan.'}</p>`;
}

function auditReport(report) {
  const {checks, counts, priority} = report.rubric;
  const groups = [...new Set(checks.map(check => check.group))];
  const issues = priority.map(id => checks.find(check => check.id === id));
  const confirmed = new Set(checks.filter(check => check.status === 'fail').map(check => check.issueKey || check.id)).size;
  const lead = issues.find(check => check.status === 'fail');
  const filters = [['all', 'All checks', checks.length], ...Object.entries(counts)
    .map(([key, count]) => [key, checkLabels[key], count]).filter(([key, , count]) => key !== 'not-applicable' || count)];
  return `<div class="tb-result tb-audit-report">
    ${scanOverview(report)}
    ${lead ? `<section class="tb-panel tb-confirmed-issue" aria-labelledby="tb-confirmed-heading">
      <h3 id="tb-confirmed-heading">${confirmed} confirmed issue${confirmed === 1 ? '' : 's'}</h3>
      <p>${escape(lead.reason)}</p>
      ${lead.evidence.length ? `<ul>${lead.evidence.slice(0, 2).map(item => `<li>
        <strong>${escape(item.field)}</strong> · ${escape(item.value)} ${safeLink(item.url, 'Source ↗')}
      </li>`).join('')}</ul>` : ''}
      ${button('See the full check', `check-${lead.id}`)}
    </section>` : ''}
    <section aria-labelledby="tb-checklist-heading" class="tb-checklist">
      <h3 id="tb-checklist-heading">${checks.length} checks evaluated</h3>
      <p class="tb-muted">The checks cover sampled pages and observed signals. Open a check to see the rule, evidence, and status.</p>
      <div class="tb-check-filters" aria-label="Filter audit checks">
        ${filters.map(([key, label, count]) => `<button type="button" class="tb-check-filter tb-check-${key}" data-action="filter-${key}" aria-pressed="${key === 'all'}">
          <strong>${count}</strong><span>${label}</span>
        </button>`).join('')}
      </div>
      <p id="tb-check-filter-status" class="tb-sr-only" role="status"></p>
      <div id="tb-check-groups">
        ${groups.map(group => `<details class="tb-check-group">
          <summary>${escape(group)}</summary>
          ${checks.filter(check => check.group === group).map(check => `<details class="tb-check" id="tb-check-${check.id}" data-check-status="${check.status}">
            <summary><strong>${check.id}. ${escape(check.title)}</strong>${checkBadge(check.status)}</summary>
            <div class="tb-check-content">
              <p><strong>Rule:</strong> ${escape(check.criterion)}</p>
              <p><strong>What we found:</strong> ${escape(check.reason)}</p>
              ${check.evidence.length ? `<ul class="tb-check-evidence">${check.evidence.map(item => `<li>
                <strong>${escape(item.field)}</strong> · ${escape(item.value)} ${safeLink(item.url, 'Source ↗')}
              </li>`).join('')}</ul>` : ''}
              ${check.fix && ['fail', 'attention'].includes(check.status) ? `<p><strong>Next step:</strong> ${escape(check.fix)}</p>` : ''}
            </div>
          </details>`).join('')}
        </details>`).join('')}
      </div>
    </section>
    ${auditInventory(report, issues)}
    ${rawAuditEvidence(report)}
    <section class="tb-panel tb-priority-list" aria-labelledby="tb-priority-heading">
      <h3 id="tb-priority-heading">What to fix first</h3>
      ${issues.length ? `<ol>${issues.map(check => `<li>
        ${checkBadge(check.status)}<h4>${escape(check.fix)}</h4>
        <p>${escape(check.reason)}</p>
        <div class="tb-actions">${button('See evidence', `check-${check.id}`)}
          ${button('Ask Think Marketing about this issue', `discuss-${check.id}`)}</div>
      </li>`).join('')}</ol>` : '<p>No evidence-backed fixes were prioritized in the pages we could inspect. Review Unverified checks for gaps in coverage.</p>'}
    </section>
    <section class="tb-panel tb-report-narrative" id="tb-narrative-content" aria-labelledby="tb-narrative-heading">${narrativeContents(report)}</section>
  </div>`;
}

function filterAuditChecks(filter) {
  let visible = 0;
  for (const group of screen.querySelectorAll('.tb-check-group')) {
    let count = 0;
    for (const check of group.querySelectorAll('.tb-check')) {
      check.hidden = filter !== 'all' && check.dataset.checkStatus !== filter;
      if (!check.hidden) count++;
    }
    visible += count;
    group.hidden = !count;
    group.open = filter !== 'all' && count > 0;
  }
  for (const filterButton of screen.querySelectorAll('.tb-check-filter')) {
    filterButton.setAttribute('aria-pressed', String(filterButton.dataset.action === `filter-${filter}`));
  }
  get('tb-check-filter-status').textContent = `${visible} checks shown.`;
}

function revealAuditCheck(id) {
  filterAuditChecks('all');
  const detail = get('tb-check-' + id);
  detail.closest('.tb-check-group').open = true;
  detail.open = true;
  detail.querySelector('summary').focus();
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
  const findings = report.rubric.checks;
  const selected = forInquiry && findings.find(item => item.id === Number(state.selectedFinding));
  const inventory = report.inventory;
  const compact = value => String(value).slice(0, 250);
  const findingLine = item => `Check ${item.id}: ${checkLabels[item.status]} · ${compact(item.title)}\n${compact(item.reason)}` +
    (item.evidence[0] ? `\nEvidence: ${compact(item.evidence[0].value)} · ${compact(item.evidence[0].url)}` : '');
  return [
    'Think Marketing · Website Diagnostics', compact(report.overview.loadedUrl), business, report.checkedAt,
    selected && `Visitor wants help with:\n${findingLine(selected)}`,
    `${discoveryCount(report)} URLs discovered · ${report.pages.length} pages inspected · ${inventory.listedInSitemap} URLs in readable sitemap files`,
    ...inventory.groups.map(group => {
      const examples = forInquiry ? group.pages.slice(0, 2).map(page => page.path.slice(0, 100)).join(', ') : '';
      return `${group.name} (${group.count})${examples ? ` · ${examples}` : ''}`;
    }),
    Object.entries(report.rubric.counts).map(([status, total]) => `${total} ${checkLabels[status]}`).join(' · '),
    ...(forInquiry ? report.rubric.priority.map(id => findings.find(item => item.id === id)) : findings).map(findingLine),
    ...report.narrative.observations.map(item => item.text),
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
  const labels = ['Business and goal', 'Pages and features', 'Website plan'];
  get('tb-step').textContent = `Step ${state.step + 1} of ${labels.length} · ${labels[state.step]}`;
  get('tb-progress').max = labels.length;
  get('tb-progress').value = state.step + 1;
  let content;
  if (state.step < 2) {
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
    content = heading('Your website plan') + planPreview(true) +
      `<div class="tb-actions">${button('Edit pages and features', 'back')}
      <a class="tb-secondary" href="/toolbox/audit/" data-transfer-website>Check my website</a></div>` + handoff();
  }
  screen.innerHTML = `<div class="tb-enter">${content}</div>`;
  screen.querySelector('h2').focus();
}

let scan;
const auditForm = get('tb-audit-form');
const feed = get('tb-scan-feed');
const auditStatus = get('tb-feed-current');
const transferKey = 'think-toolbox-website';

function readTransferredWebsite() {
  try {
    const url = sessionStorage.getItem(transferKey) || '';
    sessionStorage.removeItem(transferKey);
    return url;
  } catch { return ''; }
}

function linkWebsiteToOtherTool(url) {
  try {
    const address = new URL(url.includes('://') ? url : 'https://' + url);
    if (['http:', 'https:'].includes(address.protocol) && !address.username && !address.password) {
      address.search = '';
      address.hash = '';
      sessionStorage.setItem(transferKey, address.href);
    }
  } catch { /* Browser storage and prefill are optional. */ }
}

function feedEvent(event) {
  const {stage, path, status: code, inspected, limit} = event;
  let text;
  let active;
  switch (stage) {
    case 'connect': active = 'Connecting to your site…'; break;
    case 'entry':
      text = `${path === '/' ? 'Homepage' : path} responded · HTTP ${code}`;
      active = 'Looking for your sitemap and public links…';
      break;
    case 'discovery': active = 'Looking for your sitemap and public links…'; break;
    case 'sitemap':
      text = event.status === 'unavailable' ? 'Sitemap unavailable · discovering pages from site links'
        : `${event.status === 'partial' ? 'Sitemap partially read' : 'Sitemap read'} · ${event.listed} URLs listed`;
      active = 'Opening representative pages…';
      break;
    case 'crawl': active = 'Opening representative pages…'; break;
    case 'page': text = `Opened ${path}`; active = 'Opening representative pages…'; break;
    case 'page_unavailable': text = `Couldn’t read ${path}${code ? ` · HTTP ${code}` : ''}`; break;
    case 'duplicate':
      text = path === event.destination ? `${path} · already counted` : `${path} leads to ${event.destination} · already counted`;
      break;
    case 'evidence': active = 'Checking links, page evidence, and search signals…'; break;
    case 'rubric': active = 'Evaluating the 40 audit checks…'; break;
    default: return;
  }
  if (Number.isInteger(inspected) && Number.isInteger(limit)) {
    get('tb-feed-count').textContent = `${inspected} of up to ${limit} pages read`;
  }
  if (text) {
    const row = document.createElement('li');
    row.className = stage === 'page_unavailable' || stage === 'duplicate' ||
      stage === 'sitemap' && event.status !== 'read' ? 'tb-feed-note' : '';
    row.textContent = text;
    const list = get('tb-feed-events');
    list.append(row);
    if (list.children.length > 6) list.firstElementChild.remove();
  }
  if (active && auditStatus.textContent !== active) auditStatus.textContent = active;
}

async function readAuditStream(url, signal, onEvent) {
  const response = await fetch('/api/toolbox-audit', {
    method: 'POST', signal,
    headers: {'Content-Type': 'application/json', Accept: 'application/x-ndjson'},
    body: JSON.stringify({url}),
  });
  if (!response.ok || !response.body || !response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.rubric) throw Error(data?.error || 'The audit service is unavailable. Try again shortly.');
    onEvent('report', data);
    return;
  }
  const decoder = new TextDecoder();
  let buffer = '';
  const dispatch = line => {
    if (!line.trim()) return;
    const {type, data} = JSON.parse(line);
    if (type === 'error') throw Error(data.error);
    onEvent(type, data);
  };
  const reader = response.body.getReader();
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, {stream: true});
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        dispatch(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
    }
    dispatch(buffer + decoder.decode());
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function showAuditReport() {
  screen.innerHTML = `<div class="tb-enter">${auditReport(state.audit)}
    <div class="tb-actions"><a class="tb-secondary" href="/toolbox/#plan" data-transfer-website>Plan a website</a></div>
    ${handoff()}</div>`;
  get('tb-overview-title').focus();
}

function settleAuditExtras(pending) {
  if (pending.snapshot) {
    pending.snapshot = false;
    state.audit.overview.snapshot = null;
    const figure = get('tb-audit-snapshot');
    if (figure) figure.innerHTML = snapshotContents(state.audit);
  }
  if (pending.narrative) {
    pending.narrative = false;
    const narrative = get('tb-narrative-content');
    if (narrative) narrative.innerHTML = narrativeContents(state.audit);
  }
}

async function runAudit() {
  const url = get('tb-audit-url').value.trim();
  if (!url) return;
  scan?.abort();
  const controller = new AbortController();
  scan = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(21000)]);
  const submit = auditForm.querySelector('button');
  const progress = get('tb-feed-events');
  state.url = url;
  state.audit = null;
  state.selectedFinding = null;
  state.contact = false;
  state.email = '';
  state.consent = false;
  screen.replaceChildren();
  status.textContent = '';
  submit.disabled = true;
  submit.textContent = 'Scanning…';
  get('tb-audit-url').readOnly = true;
  progress.replaceChildren();
  get('tb-feed-count').textContent = '';
  auditStatus.textContent = 'Connecting to your site…';
  feed.hidden = false;
  track('start');
  try {
    await readAuditStream(url, signal, (type, data) => {
      if (scan !== controller) return;
      if (type === 'progress') feedEvent(data);
      if (type === 'report') {
        state.audit = data;
        state.audit.pending ||= {};
        track('complete');
        feed.hidden = true;
        get('tb-audit-url').readOnly = false;
        submit.disabled = false;
        submit.textContent = 'Scan website';
        showAuditReport();
      } else if (type === 'snapshot' && state.audit) {
        state.audit.overview.snapshot = data;
        state.audit.pending.snapshot = false;
        get('tb-audit-snapshot').innerHTML = snapshotContents(state.audit);
      } else if (type === 'narrative' && state.audit) {
        state.audit.narrative = data;
        state.audit.pending.narrative = false;
        get('tb-narrative-content').innerHTML = narrativeContents(state.audit);
        const preview = screen.querySelector('.tb-handoff pre');
        if (preview) preview.textContent = summary(true);
      }
    });
    if (scan === controller && !state.audit) throw Error('No scan report was received. Please try again.');
  } catch (error) {
    if (scan === controller && !state.audit) {
      status.textContent = controller.signal.aborted ? 'Scan canceled.'
        : signal.aborted ? 'The scan timed out. Try again or check a different address.' : error.message;
    }
  } finally {
    if (scan === controller) {
      feed.hidden = true;
      submit.disabled = false;
      submit.textContent = 'Scan website';
      get('tb-audit-url').readOnly = false;
      if (state.audit?.pending) settleAuditExtras(state.audit.pending);
      scan = null;
    }
  }
}

if (auditForm) {
  state.tool = 'audit';
  get('tb-audit-url').value = readTransferredWebsite();
  auditForm.querySelector('button').disabled = false;
  auditForm.addEventListener('submit', event => {
    event.preventDefault();
    runAudit();
  });
  get('tb-cancel-scan').addEventListener('click', () => {
    scan?.abort();
    get('tb-audit-url').focus();
  });
} else {
  state.url = readTransferredWebsite();
  const launch = get('tb-choices').querySelector('[data-start="plan"]');
  launch.disabled = false;
  launch.addEventListener('click', () => choose('plan'));
  get('tb-home').addEventListener('click', () => choose(''));
  if (location.hash === '#plan') choose('plan');
}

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
  if (event.target.closest('[data-transfer-website]') && state.url) linkWebsiteToOtherTool(state.url);
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'back') {
    state.step--;
    state.contact = false;
    render();
  } else if (action?.startsWith('filter-')) {
    filterAuditChecks(action.slice(7));
  } else if (action?.startsWith('check-')) {
    revealAuditCheck(action.slice(6));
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
    const findings = [...screen.querySelectorAll('.tb-check-group:not([open]), .tb-check:not([open])')];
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

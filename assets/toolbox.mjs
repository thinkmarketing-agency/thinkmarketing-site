import {plainXrayCopy} from './toolbox-xray-copy.mjs';
import {formatRoadmap, foundationStatusLabels, mountXray} from './toolbox-xray.mjs';
import {capabilityOptions, goalOptions, pageOptions, quoteBlueprint} from './toolbox-blueprint.mjs';

const get = id => document.getElementById(id);
const toolbox = get('tb-toolbox');
const auditScreen = get('tb-audit-screen');
const planScreen = get('tb-plan-screen');
const work = get('tb-work');
const summaryStep = get('tb-summary-step');
const status = get('tb-status');
const state = {
  tool: '', business: '', goal: 'Receive inquiries',
  pages: new Set(['Services', 'About', 'Contact']), features: new Set(), extraPages: 0,
  audit: null, xray: null, selectedFinding: null, reviewing: false,
  name: '', email: '', phone: '', note: '',
};
const catalog = JSON.parse(get('tb-prices').textContent);
const priced = new Map(catalog.items.map(item => [item.id, item]));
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

function focusAtTop(id) {
  get(id).focus({preventScroll: true});
  window.scrollTo({top: 0, behavior: 'instant'});
}

function choose(tool, focus = false) {
  if (state.tool === tool) return;
  state.xray?.dismissReaction();
  state.tool = tool;
  closeSummary(false);
  if (tool === 'plan' && !planScreen.firstElementChild) renderBlueprint();
  planScreen.hidden = tool !== 'plan';
  get('tb-audit-path').hidden = tool !== 'audit';
  for (const link of toolbox.querySelectorAll('[data-start]')) {
    if (link.dataset.start === tool) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  renderResultActions();
  if (focus) focusAtTop(tool === 'plan' ? 'tb-plan-title' : 'tb-audit-title');
  if (tool === 'plan') track('start');
}

function formatStartingEstimate(details) {
  if (details.status === 'custom_quote') return 'Build and monthly costs need a custom quote.';
  if (details.status === 'no_selection') return 'Choose fixes to start pricing your roadmap.';
  const monthly = details.monthly_min ? money.format(details.monthly_min) + ' per month' : 'no monthly charge for these items';
  const prefix = details.status === 'partial' ? 'Priced items from ' : 'From ';
  return prefix + money.format(details.build_min) + ' one-time · ' + monthly;
}

function planPreview(quote) {
  const {selectedPages, count, capabilities, prices, larger, estimateSummary} = quote;
  const label = larger ? 'Larger website · custom quote' :
    estimateSummary.status === 'partial' ? 'Focused build · some items need a quote' : 'Focused starting build';
  return `<section class="tb-panel tb-preview tb-blueprint" aria-labelledby="tb-blueprint-title">
    <div class="tb-x-section-head"><h3 id="tb-blueprint-title">Your website blueprint</h3><span class="tb-x-pill">${count} ${count === 1 ? 'page' : 'pages'}</span></div>
    <div class="tb-branch"><strong class="tb-root">Home</strong>
    <div class="tb-map">${selectedPages.slice(1).map(page => `<div class="tb-node">${escape(page)}</div>`).join('')}
    ${state.extraPages ? `<div class="tb-node">+${state.extraPages} more</div>` : ''}</div></div>
    <div class="tb-blueprint-capabilities"><h4>What visitors can do</h4>
      <div class="tb-map">${capabilities.length ? capabilities.map(item => `<div class="tb-node">${escape(item.title)}</div>`).join('')
        : '<div class="tb-node">Learn about your business and get in touch</div>'}</div>
    </div>
    <section class="tb-blueprint-estimate" aria-label="Starting estimate">
      <p class="tb-x-kicker">${label}</p>
      ${prices ? `<div class="tb-blueprint-totals">
        <div><span>One-time build from</span><strong>${money.format(prices.setup)}</strong></div>
        <div><span>Monthly from</span><strong>${money.format(prices.monthly)}</strong></div>
      </div>
      <details><summary>See cost breakdown</summary>
        <table class="tb-cost"><thead><tr><th scope="col">Scope</th><th scope="col">One-time</th><th scope="col">Monthly</th></tr></thead>
        <tbody>${prices.lines.map(line => `<tr><th scope="row">${line.id === 'page' && line.quantity > 1
          ? `${line.quantity} additional standard pages` : escape(capabilityOptions.find(item => item.id === line.id)?.title || line.name)}</th>
          <td>${money.format(line.setup)}</td><td>${money.format(line.monthly)}</td></tr>`).join('')}</tbody></table>
      </details>` : '<p>Jacob will quote the build and monthly costs after reviewing the pages and features you need.</p>'}
      ${estimateSummary.items_to_scope.length ? `<h4>To scope with Jacob</h4><ul>${estimateSummary.items_to_scope.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''}
      <p class="tb-muted">You supply final copy, photos, and branding. Build payments are split 50% to start and 50% on completion. Hosting is month-to-month after the build is paid.</p>
      ${prices?.warnings.length ? `<p class="tb-muted">${escape(prices.warnings.join(' '))}</p>` : ''}
      ${prices ? '<p class="tb-muted">Some features may cost less when bundled. Send your plan to Jacob for a final quote.</p>' : ''}
    </section>
    </section>`;
}

function renderBlueprint() {
  planScreen.innerHTML = `<div class="tb-blueprint-quick" id="tb-mobile-estimate" aria-hidden="true"></div>
  <div class="tb-layout tb-blueprint-layout">
    <div class="tb-panel tb-fields">
      <h2 id="tb-plan-title" class="tb-heading" tabindex="-1">Plan your first website</h2>
      ${field('Business name (optional)', 'business', 'e.g. Juniper Plumbing')}
      <label>What should your website do first?
        <select name="goal">${goalOptions.map(goal => `<option ${state.goal === goal ? 'selected' : ''}>${goal}</option>`).join('')}</select>
      </label>
      <fieldset><legend>Pages</legend><p class="tb-muted">Home is included. Choose the other pages you need.</p>
        <div class="tb-map">${pageOptions.map(page => checkbox('pages', page, page)).join('')}</div>
      </fieldset>
      <label>Additional pages<input name="extraPages" type="number" min="0" max="100" step="1" value="${state.extraPages}"></label>
      <fieldset><legend>What should the site help people do?</legend>
        ${capabilityOptions.map(item => `<label class="tb-option tb-capability">
          <input type="checkbox" name="features" value="${item.id}" ${state.features.has(item.id) ? 'checked' : ''}>
          <span><strong>${escape(item.title)}</strong><small>${escape(item.detail)}</small></span>
        </label>`).join('')}
      </fieldset>
    </div>
    <div class="tb-blueprint-live"><div id="tb-live-preview"></div><p class="tb-sr-only" id="tb-estimate-status" role="status"></p></div>
  </div>`;
  updateBlueprint();
}

function updateBlueprint() {
  const quote = quoteBlueprint(catalog, state);
  const preview = get('tb-live-preview');
  const wasOpen = preview.querySelector('details')?.open;
  preview.innerHTML = planPreview(quote);
  const breakdown = preview.querySelector('details');
  if (breakdown && wasOpen) breakdown.open = true;
  const label = formatStartingEstimate(quote.estimateSummary);
  get('tb-mobile-estimate').textContent = label;
  get('tb-estimate-status').textContent = label;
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
  for (const group of auditScreen.querySelectorAll('.tb-check-group')) {
    let count = 0;
    for (const check of group.querySelectorAll('.tb-check')) {
      check.hidden = filter !== 'all' && check.dataset.checkStatus !== filter;
      if (!check.hidden) count++;
    }
    visible += count;
    group.hidden = !count;
    group.open = filter !== 'all' && count > 0;
  }
  for (const filterButton of auditScreen.querySelectorAll('.tb-check-filter')) {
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

function auditEstimate(fixes) {
  const prices = fixes.map(fix => priced.get(fix.id)).filter(Boolean);
  const custom = fixes.filter(fix => !priced.has(fix.id)).map(fix => fix.title);
  return {
    status: prices.length ? (custom.length ? 'partial' : 'starting_at') : (custom.length ? 'custom_quote' : 'no_selection'),
    currency: 'USD',
    build_min: prices.length ? prices.reduce((total, item) => total + item.setup, 0) : null,
    monthly_min: prices.length ? prices.reduce((total, item) => total + item.monthly, 0) : null,
    items_to_scope: custom,
  };
}

function handoffBrief() {
  const contact = {name: state.name.trim(), email: state.email.trim(), phone: state.phone.trim(), note: state.note.trim()};
  if (state.tool === 'audit') {
    const audit = state.xray?.brief() ?? {scanned_url: state.audit.overview.requestedUrl, selected_fixes: []};
    const finding = state.audit.rubric.checks.find(item => item.id === Number(state.selectedFinding));
    const essential = priced.get('essential');
    const rebuild = audit.detected_platform === 'wordpress' && audit.recommended_path === 'full_modern_rebuild' && essential;
    return {
      starting_path: 'existing_website', ...audit,
      detected_platform: audit.detected_platform || state.audit.detected_platform || 'custom',
      ...(finding ? {additional_issue: finding.title} : {}),
      estimate: auditEstimate(audit.selected_fixes),
      ...(rebuild ? {rebuild_option: {
        currency: 'USD', status: 'starting_at', build_min: essential.setup, monthly_min: essential.monthly,
        items_to_scope: ['Moving your current website and any extras'],
      }} : {}),
      ...contact,
    };
  }
  const quote = quoteBlueprint(catalog, state);
  return {
    starting_path: 'new_website', business_name: state.business.trim(), goal: state.goal,
    requested_pages: quote.selectedPages, additional_pages: state.extraPages,
    requested_capabilities: quote.capabilities.map(({id, title}) => ({id, title})),
    estimate: quote.estimateSummary, ...contact,
  };
}

function summary(brief = handoffBrief()) {
  const contact = [brief.name && 'Name · ' + brief.name, brief.email && 'Email · ' + brief.email,
    brief.phone && 'Phone · ' + brief.phone, brief.note && 'Note · ' + brief.note];
  const base = brief.starting_path === 'existing_website' ? [
    'Starting point · I have a website',
    brief.hero_rewrite ? formatRoadmap({...brief, email: '', phone: '', note: ''}) : brief.scanned_url,
    brief.additional_issue && 'Additional issue · ' + brief.additional_issue,
  ] : [
    'Starting point · I don’t have a website yet', brief.business_name,
    'Goal · ' + brief.goal,
    'Pages · ' + brief.requested_pages.join(', ') + (brief.additional_pages ? ' + ' + brief.additional_pages + ' more' : ''),
    'Capabilities · ' + (brief.requested_capabilities.map(item => item.title).join(', ') || 'Standard website'),
  ];
  return ['Think Marketing · Project summary', ...base,
    'Starting estimate · ' + formatStartingEstimate(brief.estimate),
    brief.rebuild_option && 'Optional Essential rebuild · ' + formatStartingEstimate(brief.rebuild_option),
    ...brief.estimate.items_to_scope.map(item => 'To scope · ' + item), ...contact].filter(Boolean).join('\n');
}

function renderResultActions() {
  const actions = get('tb-result-actions');
  const available = state.tool === 'plan' || Boolean(state.audit && !state.audit.xrayPending);
  actions.hidden = !available;
  if (!available) return;
  actions.innerHTML = `<div class="tb-actions tb-result-actions">
    ${button('Summary &amp; Send to Think Marketing', 'contact', true)}
    ${button('Download summary', 'download')}${button('Print result', 'print')}
  </div>`;
}

function briefPreview(brief) {
  const existing = brief.starting_path === 'existing_website';
  const items = existing ? brief.selected_fixes : brief.requested_capabilities;
  const platform = plainXrayCopy(state.audit?.xray?.platform_insight?.display_name);
  const {estimate: costs} = brief;
  return `<div class="tb-brief-preview">
    <p class="tb-x-kicker">${existing ? 'I have a website' : 'I don’t have a website yet'}</p>
    ${existing ? `<p>${safeLink(brief.scanned_url, brief.scanned_url)}${platform ? ` <span class="tb-x-pill">${escape(platform)}</span>` : ''}</p>` :
      `<p><strong>${escape(brief.business_name || brief.goal)}</strong>${brief.business_name ? ` · ${escape(brief.goal)}` : ''}</p>
      <h4>Pages</h4><p>${escape(brief.requested_pages.join(', '))}${brief.additional_pages ? ` + ${brief.additional_pages} more` : ''}</p>`}
    <h4>${existing ? 'Selected fixes' : 'Requested capabilities'}</h4>
    ${items.length ? `<ul>${items.map(item => `<li>${escape(item.title)}</li>`).join('')}</ul>` :
      `<p>${existing ? 'No fixes selected' : 'Standard website features'}</p>`}
    ${brief.additional_issue ? `<p>Also discuss · ${escape(brief.additional_issue)}</p>` : ''}
    <h4>Starting estimate</h4><p>${escape(formatStartingEstimate(costs))}</p>
    ${brief.rebuild_option ? `<p><strong>Optional Essential rebuild</strong> · ${escape(formatStartingEstimate(brief.rebuild_option))}</p>` : ''}
    ${costs.items_to_scope.length ? `<p class="tb-muted">Jacob will quote the items that need a closer look.</p>` : ''}
    ${brief.under_the_hood ? `<details><summary>Under-the-Hood X-Ray</summary><ul>
      ${brief.under_the_hood.checks.map(check => `<li><strong>${escape(check.title)} · ${foundationStatusLabels[check.status]}</strong><br>${escape(check.detail)}</li>`).join('')}
    </ul></details>` : ''}
    ${brief.hero_rewrite ? `<details><summary>Proposed homepage copy</summary>
      <p><strong>${escape(brief.hero_rewrite.upgraded_headline)}</strong><br>${escape(brief.hero_rewrite.upgraded_subheadline)}</p>
      <p>Button · ${escape(brief.hero_rewrite.upgraded_cta_text)}</p>
    </details>` : ''}
    </div>`;
}

function openSummary() {
  state.xray?.dismissReaction();
  state.reviewing = true;
  work.hidden = true;
  summaryStep.hidden = false;
  summaryStep.innerHTML = `<div class="tb-x-section-head">
      <h2 id="tb-summary-title" class="tb-heading" tabindex="-1">Summary &amp; Send to Think Marketing</h2>
      ${button('Back to my ' + (state.tool === 'audit' ? 'roadmap' : 'blueprint'), 'edit')}
    </div>
    <div class="tb-summary-grid">
      <div>
        <h3>What Jacob will receive</h3>
        ${briefPreview(handoffBrief())}
        <div class="tb-actions">${button('Download summary', 'download')}</div>
      </div>
      <form class="tb-fields tb-handoff" data-form="contact">
        <h3>How should Jacob reach you?</h3>
        <label>Your name <input name="name" autocomplete="name" maxlength="100" value="${escape(state.name)}" required></label>
        <p id="tb-reply-help" class="tb-muted">Enter an email address, phone number, or both.</p>
        <label>Email <input type="email" name="email" autocomplete="email" maxlength="254" aria-describedby="tb-reply-help" value="${escape(state.email)}"></label>
        <label>Phone <input type="tel" name="phone" autocomplete="tel" maxlength="50" aria-describedby="tb-reply-help" value="${escape(state.phone)}"></label>
        <label>Quick note (optional) <textarea name="note" maxlength="1000" rows="3">${escape(state.note)}</textarea></label>
        <input type="text" name="companyWebsite" tabindex="-1" autocomplete="off" hidden>
        <label class="tb-option"><input type="checkbox" name="consent" required> Share this summary and my contact details with Think Marketing</label>
        <button class="tb-button" type="submit">Send to Jacob</button>
        <p role="status" data-delivery></p>
        <div class="tb-direct-contact" aria-label="Contact Think Marketing directly">
          <a href="tel:+15413160735" data-outbound>Call (541) 316-0735</a>
          <a href="sms:+15413160735" data-outbound>Text Jacob</a>
          <a href="mailto:thinkmarketingbend@gmail.com" data-outbound>Email Jacob</a>
          <a href="/contact/" data-outbound>Contact page</a>
        </div>
      </form>
    </div>`;
  focusAtTop('tb-summary-title');
}

function closeSummary(focus = true) {
  state.reviewing = false;
  summaryStep.hidden = true;
  work.hidden = false;
  if (focus) focusAtTop(state.tool === 'plan' ? 'tb-plan-title' : (state.xray ? 'tb-x-title' : 'tb-audit-title'));
}

let scan;
const auditForm = get('tb-audit-form');
const feed = get('tb-scan-feed');
const auditStatus = get('tb-feed-current');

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
  if (state.audit.xrayPending) {
    auditScreen.innerHTML = '<p class="tb-panel" role="status">Preparing your Site X-Ray…</p>';
  } else {
    auditScreen.innerHTML = `<div class="tb-enter">
      ${state.audit.xray ? '<div class="tb-xray" id="tb-xray"></div>' : ''}
      <details class="tb-x-diagnostics"><summary>View scan details</summary>${auditReport(state.audit)}</details>
    </div>`;
    if (state.audit.xray) {
      state.xray = mountXray(get('tb-xray'), state.audit, {escape, priced, money});
      if (state.tool === 'audit' && !state.reviewing) get('tb-x-title').focus({preventScroll: true});
    }
  }
  if (state.tool === 'audit') renderResultActions();
}

async function runAudit() {
  const url = get('tb-audit-url').value.trim();
  if (!url) return;
  scan?.abort();
  const controller = new AbortController();
  scan = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(36000)]);
  const submit = auditForm.querySelector('button');
  const progress = get('tb-feed-events');
  state.audit = null;
  state.xray = null;
  state.selectedFinding = null;
  auditScreen.replaceChildren();
  renderResultActions();
  status.textContent = '';
  submit.disabled = true;
  submit.textContent = 'Scanning…';
  get('tb-audit-url').readOnly = true;
  progress.replaceChildren();
  get('tb-feed-count').textContent = '';
  auditStatus.textContent = 'Connecting to your site…';
  feed.hidden = false;
  track('start', 'audit');
  try {
    await readAuditStream(url, signal, (type, data) => {
      if (scan !== controller) return;
      if (type === 'progress') feedEvent(data);
      if (type === 'report') {
        state.audit = data;
        state.audit.pending ||= {};
        state.audit.mobileSnapshotPending = Boolean(state.audit.pending.snapshot && !state.audit.overview.mobileSnapshot);
        track('complete', 'audit');
        feed.hidden = true;
        get('tb-audit-url').readOnly = false;
        submit.disabled = false;
        submit.textContent = 'Scan website';
        showAuditReport();
      } else if (type === 'snapshot' && state.audit) {
        state.audit.overview.snapshot = data;
        state.audit.pending.snapshot = false;
        state.xray?.refreshCapture();
      } else if (type === 'mobile-snapshot' && state.audit) {
        state.audit.overview.mobileSnapshot = data;
        state.audit.mobileSnapshotPending = false;
        state.xray?.refreshCapture();
      } else if (type === 'xray' && state.audit) {
        state.audit.xray = data;
        state.audit.xrayPending = false;
        showAuditReport();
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
      if (state.audit) {
        state.audit.pending.snapshot = false;
        state.audit.mobileSnapshotPending = false;
        if (state.audit.xrayPending) {
          state.audit.xrayPending = false;
          showAuditReport();
        } else {
          state.xray?.refreshCapture();
        }
      }
      scan = null;
    }
  }
}

const pathFromLocation = () => location.hash === '#plan' ? 'plan' : (toolbox.dataset.defaultPath || 'audit');
choose(pathFromLocation());
window.addEventListener('hashchange', () => choose(pathFromLocation(), true));
toolbox.querySelectorAll('[data-start]').forEach(link => {
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const path = link.dataset.start;
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    if (state.tool !== path) choose(path, true);
    else if (state.reviewing) closeSummary();
  });
});
auditForm.addEventListener('submit', event => {
  event.preventDefault();
  runAudit();
});
get('tb-cancel-scan').addEventListener('click', () => {
  scan?.abort();
  get('tb-audit-url').focus();
});

planScreen.addEventListener('input', event => {
  const {name, value, checked} = event.target;
  if (state[name] instanceof Set) {
    if (checked) state[name].add(value);
    else state[name].delete(value);
  } else if (name === 'extraPages') {
    state.extraPages = Math.min(100, Math.max(0, Math.trunc(Number(value) || 0)));
  } else if (['business', 'goal'].includes(name)) {
    state[name] = value;
  }
  if (name !== 'business') updateBlueprint();
});
summaryStep.addEventListener('input', event => {
  const {name, value} = event.target;
  if (['name', 'email', 'phone', 'note'].includes(name)) {
    state[name] = value;
  }
});
toolbox.addEventListener('click', event => {
  if (event.target.closest('[data-outbound]')) track('outbound_click');
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'edit') {
    closeSummary();
  } else if (action?.startsWith('filter-')) {
    filterAuditChecks(action.slice(7));
  } else if (action?.startsWith('check-')) {
    revealAuditCheck(action.slice(6));
  } else if (action === 'contact' || action?.startsWith('discuss-')) {
    track('contact_click');
    if (state.tool === 'plan') track('complete');
    if (action.startsWith('discuss-')) state.selectedFinding = action.slice(8);
    openSummary();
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

summaryStep.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  for (const key of ['name', 'email', 'phone', 'note']) state[key] = String(data.get(key) || '');
  const brief = handoffBrief();
  const delivery = form.querySelector('[data-delivery]');
  const submit = form.querySelector('[type=submit]');
  if (!brief.name || !brief.email && !brief.phone) {
    delivery.textContent = 'Enter your name and at least one way for Jacob to reach you.';
    form.elements[brief.name ? 'email' : 'name'].focus();
    return;
  }
  if (brief.phone && (!/^[+0-9(). -]+$/.test(brief.phone) || brief.phone.replace(/\D/g, '').length < 7)) {
    delivery.textContent = 'Enter a phone number with at least seven digits.';
    form.elements.phone.focus();
    return;
  }
  const tool = state.tool;
  submit.disabled = true;
  delivery.textContent = 'Sending your summary…';
  try {
    await post('toolbox-inquiry', {
      tool, summary: summary(brief), email: brief.email, brief,
      consent: data.has('consent'), companyWebsite: data.get('companyWebsite'),
    });
    delivery.textContent = 'Summary sent. Jacob will use your contact details to follow up.';
    track('inquiry_sent', tool);
  } catch (error) {
    delivery.textContent = error.name === 'TimeoutError' ? 'Delivery could not be confirmed. Use the contact options below to follow up.' : error.message;
    submit.disabled = false;
  }
});

import {plainXrayCopy, repairXrayCopy} from './toolbox-xray-copy.mjs';

const phases = ['Phase 1 · Core Foundation', 'Phase 2 · Growth & AI Visibility'];
const addOns = [
  ['form', 'Give customers a guided way to explain what they need.', 0],
  ['scheduling', 'Let customers book an available time online.', 0],
  ['visibility_fixes', 'Improve how clearly your site answers the questions customers search for.', 1],
];
const positions = {navigation: 14, hero_headline: 14, primary_cta: 38, below_fold: 62, trust_proof: 86};
const pathLabels = {
  full_modern_rebuild: 'Explore a rebuild',
  conversion_and_ai_upgrade: 'Improve your existing site',
};
export const foundationStatusLabels = {found: 'Found', missing: 'Missing', attention: 'Needs Attention'};
const impacts = {critical: 'High Impact', warning: 'Quick Win', opportunity: 'Opportunity'};
const zoneNames = {navigation: 'Navigation', hero_headline: 'Main offer', primary_cta: 'Next step', trust_proof: 'Customer proof', below_fold: 'Further down'};
const imageReady = image => image?.status === 'captured' && /^[a-z0-9+/]+=*$/i.test(image.jpeg);
const scoreText = score => score === null ? 'Unscored' : Number(score.toFixed(1)) + ' / 10';

function hostLabel(host, escape) {
  const tail = host.match(/[a-z\d-]{1,5}\.[a-z\d-]{1,15}$/i)?.[0];
  if (!tail) return escape(host);
  return escape(host.slice(0, -tail.length)) + '<span class="tb-x-domain-tail">' + escape(tail) + '</span>';
}

export function mountXray(root, report, {escape: e, priced, money}) {
  const scan = report.overview;
  const xray = repairXrayCopy(report.xray, report.pages, scan);
  const selected = new Set();
  const {hero_rewrite: hero, platform_insight: platform} = xray;
  const pins = [...xray.visual_pins].sort((a, b) => positions[a.zone] - positions[b.zone]).map(pin => ({
    ...pin,
    pin_label: plainXrayCopy(pin.pin_label, zoneNames[pin.zone]),
    customer_reaction: plainXrayCopy(pin.customer_reaction, 'I want to know what to do next.'),
    fix_title: plainXrayCopy(pin.fix_title, 'Make the ' + zoneNames[pin.zone].toLowerCase() + ' clearer'),
  }));
  const address = new URL(scan.loadedUrl);
  const displayHost = address.hostname.replace(/^www\./, '');
  const domainTitle = xray.business_name.toLowerCase() === displayHost.toLowerCase();
  const businessLabel = domainTitle ? hostLabel(displayHost, e) : e(xray.business_name);
  const rebuild = platform?.detected_platform === 'wordpress' && platform.recommended_path === 'full_modern_rebuild';
  const essential = priced.get('essential');
  const formatPrice = price => `From ${money.format(price.setup)}${price.monthly ? ' + ' + money.format(price.monthly) + '/mo' : ' one-time'}`;
  const foundations = report.foundations;
  const checks = foundations?.checks || [];
  const challenges = xray.under_the_hood_challenges || [];
  const challengeById = new Map(challenges.map(challenge => [challenge.fix_id, challenge]));
  const wins = xray.green_light_wins || [];
  const queries = xray.queries || [];
  const technicalFixes = checks.filter(check => check.fix || challengeById.has(check.id))
    .map(check => ({...check, fix: check.fix || challengeById.get(check.id).title}));
  const technicalIds = new Set(technicalFixes.map(check => check.id));
  const items = [
    ...pins.filter(pin => pin.actionable !== false && !technicalIds.has(pin.recommended_fix_id)).map(pin => ({
      id: pin.recommended_fix_id, title: pin.fix_title, impact: impacts[pin.severity], description: pin.customer_reaction,
      phase: ['trust_proof', 'below_fold'].includes(pin.zone) ? 1 : 0,
    })),
    ...technicalFixes.map(check => ({
      id: check.id, title: check.fix, description: challengeById.get(check.id)?.why_it_matters || check.detail,
      impact: check.status === 'found' ? 'Verify' : foundationStatusLabels[check.status],
      phase: ['crawl', 'metadata'].includes(check.id) ? 1 : 0,
    })),
    ...addOns.filter(([id]) => priced.has(id)).map(([id, description, phase]) => ({
      id, description, phase, title: priced.get(id).name, impact: 'Optional add-on', price: priced.get(id),
    })),
  ];
  let active = -1;
  let device = matchMedia('(max-width: 600px)').matches ? 'mobile' : 'desktop';
  let upgrade = false;
  const slot = name => root.querySelector('[data-x-slot="' + name + '"]');
  const selectedItems = () => items.filter(item => selected.has(item.id));

  root.innerHTML = `<header class="tb-x-head">
    <div class="tb-x-identity"><p class="tb-x-kicker">Site X-Ray</p>
      <h2 id="tb-x-title" class="${domainTitle ? 'tb-x-domain-title' : ''}" tabindex="-1">${businessLabel}</h2>
      <a class="tb-x-url" href="${e(scan.loadedUrl)}" target="_blank" rel="noopener noreferrer">${hostLabel(displayHost, e)}${address.pathname === '/' ? '' : '<wbr>' + e(address.pathname)}</a>
      <div class="tb-x-header-badges">
        ${platform ? `<span class="tb-x-pill">${e(plainXrayCopy(platform.display_name, 'Platform unconfirmed'))}</span>` : ''}
      </div>
      <p class="tb-x-business-model"><strong>Core Bottleneck</strong> · ${e(plainXrayCopy(xray.summary || xray.core_bottleneck, 'This scan could not identify a specific bottleneck.'))}</p>
    </div>
    <div class="tb-x-gauge" style="--score:${(xray.clarity_score ?? 0) * 10}%">
      <div><strong>${scoreText(xray.clarity_score)}</strong><span>Site readiness</span></div>
    </div>
  </header>
  <div>
    <section class="tb-x-card tb-x-visual" aria-labelledby="tb-x-visual-title">
      <div class="tb-x-section-head"><h3 id="tb-x-visual-title">See what customers see</h3>
      <div class="tb-x-switch" role="group" aria-label="Screen size">
        <button type="button" data-x-device="desktop">Desktop</button><button type="button" data-x-device="mobile">Mobile</button>
      </div></div>
      <div class="tb-x-switch" role="group" aria-label="Homepage version">
        <button type="button" data-x-version="current">Current Site</button><button type="button" data-x-version="upgrade">Think Marketing Upgrade</button>
      </div>
      <div data-x-slot="visual"></div>
      <section class="tb-x-inspector" id="tb-x-inspector" data-x-slot="inspector" aria-label="Pin inspector" aria-live="polite" hidden></section>
    </section>
  </div>
  <section class="tb-x-card tb-x-consulting" aria-labelledby="tb-x-search-read">
    <h3 id="tb-x-search-read">What You Could Be Found For</h3>
    <p class="tb-muted">${queries.length ? 'Likely search and AI queries based on the pages inspected. Rankings and recommendations were not measured.' :
      'The scan did not find enough evidence to suggest specific search queries.'}</p>
    ${queries.length ? `<ul class="tb-x-query-list">${queries.map(query => `<li>
      <div><strong>${e(query.text)}</strong><span class="tb-x-pill tb-x-foundation-${query.fit === 'strong' ? 'found' : 'attention'}">
        ${query.fit === 'strong' ? 'Strong Fit Today' : 'Needs Stronger Signals'}</span></div>
      <p>${e(query.evidence)}</p>
    </li>`).join('')}</ul>` : ''}
  </section>
  <section class="tb-x-card tb-x-consulting" aria-label="Audit findings">
  ${wins.length ? `<div class="tb-x-finding-group" aria-labelledby="tb-x-wins">
    <h3 id="tb-x-wins">What’s Working</h3>
    <ul class="tb-x-win-list">${wins.map(win => `<li><strong>${e(win.title)}</strong><p>${e(win.detail)}</p></li>`).join('')}</ul>
  </div>` : ''}
  ${challenges.length ? `<div class="tb-x-finding-group" aria-labelledby="tb-x-priorities">
    <h3 id="tb-x-priorities">What’s Worth Fixing First</h3>
    <div class="tb-x-priority-grid">${challenges.map(item => `<article>
      <h4>${e(item.title)}</h4><p>${e(item.evidence)}</p><p><strong>Why it matters</strong> · ${e(item.why_it_matters)}</p>
      ${items.some(fix => fix.id === item.fix_id) ? `<button class="tb-secondary" type="button" data-x-foundation-fix="${e(item.fix_id)}" aria-pressed="false">Add fix to roadmap</button>` : ''}
    </article>`).join('')}</div>
  </div>` : ''}
  ${!wins.length && !challenges.length ? '<p>There was not enough readable evidence to verify wins or priorities.</p>' : ''}
  ${checks.length ? `<details class="tb-x-scan-evidence">
    <summary>Technical evidence</summary>
    <div class="tb-x-foundation-grid">${checks.map(check => `<article class="tb-x-foundation">
      <div><h4>${e(check.title)}</h4><span class="tb-x-pill tb-x-foundation-${check.status}">${foundationStatusLabels[check.status]}</span></div>
      <p>${e(check.detail)}</p>
    </article>`).join('')}</div>
  </details>` : ''}
  </section>
  <section class="tb-x-card tb-x-roadmap" aria-labelledby="tb-x-roadmap-title">
    <h3 id="tb-x-roadmap-title">Build your roadmap</h3>
    <div class="tb-x-road-grid">
      <div class="tb-x-fixes">${items.map(item => `<label class="tb-x-fix">
        <span><strong>${e(item.title)}</strong><span class="tb-x-pill">${item.impact}</span>
        <small>${e(item.description)}</small>${item.price ? `<small>${formatPrice(item.price)}</small>` : ''}</span>
        <input type="checkbox" role="switch" aria-label="${e(item.title)}" data-x-fix="${item.id}">
      </label>`).join('')}</div>
      <aside class="tb-x-scope">
        <h4>Live scope summary</h4>
        ${rebuild && essential ? `<div class="tb-x-rebuild">
          <h5>Phase 1 option · Rebuild on Essential</h5>
          <p>A simpler build can cut the number of extras you have to maintain. Compare your current costs with a one-time build and month-to-month hosting.</p>
          <p><strong>From ${money.format(essential.setup)} to build + ${money.format(essential.monthly)}/month for hosting</strong></p>
          <p class="tb-muted">Up to five pages. Moving your existing site and any extras are scoped separately.</p>
          <a href="/websites/" data-outbound>See Essential website pricing</a>
        </div>` : ''}
        <div data-x-slot="selected-count"></div><div data-x-slot="scope" aria-live="polite"></div>
      </aside>
    </div>
    <section class="tb-x-transition" aria-labelledby="tb-x-transition-title">
      <h4 id="tb-x-transition-title">Switching to a new site</h4>
      <div class="tb-x-transition-grid">
        <div>
          <h5>What stays</h5>
          <p>Your brand, contact details, and the story behind your business carry forward.</p>
        </div>
        <div>
          <h5>What gets clearer</h5>
          <p>What you offer, how customers can reach or book you, and how search tools and AI describe your business.</p>
        </div>
      </div>
      <p class="tb-x-transition-note">Your current site can stay live while we build the new one. You review it first, then we agree on when to switch. Send your roadmap to Jacob to confirm what needs to move and what your starting costs would be.</p>
    </section>
  </section>
  <section class="tb-x-card tb-x-reaction-popover" id="tb-x-mobile-reaction" data-x-mobile-reaction
    aria-label="Pin detail" popover="auto"></section>`;

  const reaction = root.querySelector('[data-x-mobile-reaction]');
  const usePopover = () => typeof reaction.showPopover === 'function';
  function dismissReaction() {
    if (typeof reaction.hidePopover === 'function' && reaction.matches(':popover-open')) reaction.hidePopover();
  }

  const markPressed = (selector, value) => root.querySelectorAll(selector).forEach(button =>
    button.setAttribute('aria-pressed', String(button.getAttribute(selector.slice(1, -1)) === value)));

  function visual() {
    const mobile = device === 'mobile';
    const snapshot = mobile ? scan.mobileSnapshot : scan.snapshot;
    const captured = imageReady(snapshot);
    const alternate = mobile ? 'desktop' : 'mobile';
    const otherCapture = mobile ? scan.snapshot : scan.mobileSnapshot;
    const homepage = report.pages.find(page => page.url === scan.homepageUrl);
    const pending = mobile ? report.mobileSnapshotPending : report.pending?.snapshot;
    const captureNote = snapshot?.reason === 'timeout' ? 'The live screenshot took too long.' : 'A live screenshot wasn’t available.';
    const size = mobile ? 'width="390" height="844"' : 'width="960" height="570"';
    const body = upgrade ? `<div class="tb-x-hero-preview">
      <div class="tb-x-preview-brand"><i aria-hidden="true"></i><span>${businessLabel}</span></div>
      <div class="tb-x-preview-content">
        <p class="tb-x-preview-kicker">Homepage concept</p>
        <h4>${e(hero.upgraded_headline)}</h4>
        <p class="tb-x-preview-description">${e(hero.upgraded_subheadline)}</p>
        <span class="tb-x-preview-cta">${e(hero.upgraded_cta_text)}</span>
      </div>
    </div>` : captured ? `<img src="data:image/jpeg;base64,${snapshot.jpeg}" alt="${device} homepage capture" ${size}>` :
      `<div class="tb-x-wire"><span>${pending ? 'Capturing homepage…' : 'Homepage wireframe'}</span>
        <strong>${e(plainXrayCopy(homepage?.content?.headline, hero.current_headline_summary))}</strong>
        ${plainXrayCopy(homepage?.content?.intro) ? `<p>${e(plainXrayCopy(homepage.content.intro).slice(0, 140))}</p>` : ''}
        <i aria-hidden="true"></i><i aria-hidden="true"></i>
      </div>`;
    markPressed('[data-x-device]', device);
    markPressed('[data-x-version]', upgrade ? 'upgrade' : 'current');
    const pinButton = (pin, index) => {
      const y = positions[pin.zone];
      return `<button type="button" class="tb-x-pin tb-x-${pin.severity}" data-x-pin="${index}"
        style="--y:${y}%" aria-label="${e(pin.pin_label)}" aria-controls="${usePopover() ? 'tb-x-mobile-reaction' : 'tb-x-inspector'}" aria-pressed="${index === active}">${index + 1}</button>`;
    };
    slot('visual').innerHTML = `<div class="tb-x-frame tb-x-${device}">
      <div class="tb-x-browser"><i aria-hidden="true"></i><span class="tb-x-browser-address">${hostLabel(new URL(scan.homepageUrl || scan.loadedUrl).hostname, e)}</span></div>
      <div class="tb-x-viewport${!upgrade && pins.length ? ' tb-x-with-pins' : ''}">${body}
        ${upgrade ? '' : pins.map(pinButton).join('')}
      </div>
      ${mobile && !upgrade ? '<div class="tb-x-fold">Above the fold · Visible before scrolling</div>' : ''}
    </div>
    ${upgrade ? `<p class="tb-x-caption">Current headline · ${e(hero.current_headline_summary)}</p>` :
      `<p class="tb-x-caption">Select a marker to inspect the corresponding part of the page.</p>
        ${!captured && !pending ? `<div class="tb-x-capture-note"><span>${captureNote}</span>
          ${imageReady(otherCapture) ? `<button type="button" class="tb-secondary" data-x-alternate="${alternate}">See the ${alternate} screenshot</button>` : ''}</div>` : ''}`}`;
    markPins();
  }

  function markPins() {
    root.querySelectorAll('[data-x-pin]').forEach((pin, index) => {
      pin.setAttribute('aria-pressed', String(index === active));
      pin.classList.toggle('tb-x-picked', selected.has(pins[index].recommended_fix_id));
    });
  }

  function inspector() {
    const pin = pins[active];
    const panel = slot('inspector');
    panel.hidden = !pin || usePopover() || upgrade;
    if (!pin) return;
    const checked = selected.has(pin.recommended_fix_id);
    const finding = pin.actionable !== false ? challengeById.get(pin.recommended_fix_id) : null;
    const details = `<p class="tb-x-kicker">Pin inspector · ${zoneNames[pin.zone]}</p>
      ${finding ? `<h3>${e(finding.title)}</h3>` : ''}
      <p>${e(finding?.evidence || pin.customer_reaction)}</p>
      ${finding ? `<p>${e(finding.why_it_matters)}</p>` : ''}
      ${pin.actionable === false ? '' : `${finding ? '' : `<p class="tb-x-fix-title">${e(pin.fix_title)}</p>`}
      <button class="tb-button" type="button" data-x-add aria-pressed="${checked}">
        ${checked ? '✓ Added · Remove fix' : 'Add Fix to My Roadmap (+)'}
      </button>`}`;
    panel.innerHTML = details;
    reaction.innerHTML = '<button type="button" class="tb-x-popover-close tb-secondary" data-x-dismiss aria-label="Close pin detail">×</button>' + details;
  }

  function updateScope() {
    const chosen = selectedItems();
    const fixes = items.filter(item => !item.price);
    const applied = fixes.filter(item => selected.has(item.id)).length;
    for (const toggle of root.querySelectorAll('[data-x-foundation-fix]')) {
      const checked = selected.has(toggle.dataset.xFoundationFix);
      toggle.setAttribute('aria-pressed', String(checked));
      toggle.textContent = checked ? 'Added · Remove fix' : 'Add fix to roadmap';
    }
    slot('selected-count').textContent = fixes.length ? `${applied} of ${fixes.length} suggested fixes selected` : '';
    const pricedItems = chosen.filter(item => item.price);
    const setup = pricedItems.reduce((sum, item) => sum + item.price.setup, 0);
    const monthly = pricedItems.reduce((sum, item) => sum + item.price.monthly, 0);
    slot('scope').innerHTML = phases.map((phase, index) => {
      const group = chosen.filter(item => item.phase === index);
      return `<h5>${phase}</h5>${group.length ? `<ul>${group.map(item => `<li>${e(item.title)}</li>`).join('')}</ul>`
        : '<p class="tb-muted">No fixes added yet</p>'}`;
    }).join('') + (pricedItems.length ? `<p class="tb-x-cost"><strong>Add-ons from ${money.format(setup)} one-time${monthly ? ' + ' + money.format(monthly) + '/mo' : ''}</strong></p>` : '') +
      (chosen.some(item => !item.price) ? '<p class="tb-muted">Selected fixes are quoted after a scope review.</p>' : '');
  }

  function selectFix(id, checked) {
    if (checked) selected.add(id);
    else selected.delete(id);
    root.querySelector('[data-x-fix="' + id + '"]').checked = checked;
    markPins();
    inspector();
    updateScope();
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.xDevice || button.dataset.xAlternate) {
      dismissReaction();
      device = button.dataset.xDevice || button.dataset.xAlternate;
      visual();
      if (button.dataset.xAlternate) {
        root.querySelector('[data-x-device="' + device + '"]').focus({preventScroll: true});
      }
    } else if (button.dataset.xVersion) {
      dismissReaction();
      upgrade = button.dataset.xVersion === 'upgrade';
      visual();
      inspector();
    } else if (button.dataset.xFoundationFix) {
      const id = button.dataset.xFoundationFix;
      selectFix(id, !selected.has(id));
    } else if (button.hasAttribute('data-x-pin')) {
      active = Number(button.dataset.xPin);
      markPins();
      inspector();
      if (usePopover()) {
        if (!reaction.matches(':popover-open')) reaction.showPopover({source: button});
        (reaction.querySelector('[data-x-add]') || reaction.querySelector('[data-x-dismiss]')).focus({preventScroll: true});
      }
    } else if (button.hasAttribute('data-x-dismiss')) {
      dismissReaction();
    } else if (button.hasAttribute('data-x-add')) {
      const inspectorPanel = reaction.contains?.(button) ? reaction : slot('inspector');
      const id = pins[active].recommended_fix_id;
      selectFix(id, !selected.has(id));
      inspectorPanel.querySelector('[data-x-add]').focus({preventScroll: true});
    }
  });
  root.addEventListener('change', event => {
    const input = event.target;
    if (!input.dataset.xFix) return;
    const index = pins.findIndex(pin => pin.recommended_fix_id === input.dataset.xFix);
    if (index >= 0) active = index;
    selectFix(input.dataset.xFix, input.checked);
  });

  visual();
  inspector();
  updateScope();
  return {
    dismissReaction,
    refreshCapture() {
      const pin = document.activeElement?.dataset.xPin;
      visual();
      if (pin != null) root.querySelector('[data-x-pin="' + pin + '"]')?.focus({preventScroll: true});
    },
    brief: () => ({
      scanned_url: scan.requestedUrl, clarity_score: xray.clarity_score,
      ...(platform ? {detected_platform: platform.detected_platform, recommended_path: platform.recommended_path} : {}),
      selected_fixes: selectedItems().map(item => ({
        id: item.id, title: item.title, phase: phases[item.phase],
        ...(challengeById.has(item.id) ? {reason: challengeById.get(item.id).why_it_matters} : {}),
        ...(item.price ? {starting_price: formatPrice(item.price)} : {}),
      })),
      hero_rewrite: hero,
      ...(checks.length ? {under_the_hood: {
        checked_url: foundations.checked_url,
        checks: checks.map(({id, title, status, detail}) => ({id, title, status, detail})),
      }} : {}),
    }),
  };
}

export function formatRoadmap(brief) {
  return [
    'Think Marketing · Site X-Ray Roadmap', brief.scanned_url, 'Clarity score · ' + scoreText(brief.clarity_score),
    ...(brief.detected_platform ? ['Detected platform · ' + brief.detected_platform] : []),
    ...(brief.recommended_path ? ['Recommended path · ' + pathLabels[brief.recommended_path]] : []),
    ...phases.flatMap(phase => {
      const fixes = brief.selected_fixes.filter(fix => fix.phase === phase);
      return [phase, ...fixes.map(fix => '- ' + fix.title + (fix.starting_price ? ' · ' + fix.starting_price : '') + (fix.reason ? ' · ' + fix.reason : '')),
        ...(fixes.length ? [] : ['No fixes selected'])];
    }),
    ...(brief.under_the_hood ? [
      'Under-the-Hood X-Ray',
      ...(brief.under_the_hood.checked_url ? ['Checked page · ' + brief.under_the_hood.checked_url] : []),
      ...brief.under_the_hood.checks.map(check => `${check.title} · ${foundationStatusLabels[check.status]} · ${check.detail}`),
    ] : []),
    'Proposed homepage hero', brief.hero_rewrite.upgraded_headline, brief.hero_rewrite.upgraded_subheadline,
    'Button · ' + brief.hero_rewrite.upgraded_cta_text,
    ...(brief.note ? ['Your note · ' + brief.note] : []),
    ...(brief.phone ? ['Phone · ' + brief.phone] : []),
    ...(brief.email ? ['Email · ' + brief.email] : []),
  ].join('\n');
}

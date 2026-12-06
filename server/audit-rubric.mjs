const groups = ['Site access and coverage', 'Offer and service information', 'Local fit and business information',
  'Contact, booking, and conversion paths', 'Search discovery and technical signals'];

const bad = status => Number.isInteger(status) && status >= 400 && ![401, 403, 429].includes(status);
const path = value => new URL(value).pathname;
const key = value => {
  try { const url = new URL(value); return url.origin + (url.pathname.replace(/\/+$/, '') || '/'); }
  catch { return ''; }
};
const normalize = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const excerpt = (page, text, field = 'Page copy') => ({url: page.url, field, value: text});
const generic = /^(?:home|welcome(?: to our (?:website|site))?|solutions (?:built|designed) for you|quality you can trust)[.!]?$/i;
const offerWords = /\b(?:services?|products?|menu|pricing|shop|web design|marketing|plumbing|repair|installation|consulting|training)\b/i;
const intentWords = /\b(?:homeowners?|businesses|commercial|residential|families|teams|contractors|restaurants|patients|students|parents)\b/i;
const decisionWords = /\b(?:includes?|starts? at|\bpricing\b|ideal for|for homeowners|for businesses|we (?:install|repair|replace|deliver|design|build)|you(?:’|')ll|we cover|up to|minimum)\b/i;
const claimWords = /\b(?:24[ /-]7|same.day|emergency|free (?:estimate|quote|consultation)|after.hours)\b/i;
const proofWords = /\b(?:case stud(?:y|ies)|testimonials?|our work|portfolio|certified|licensed|before and after|projects? completed)\b/i;
const nextWords = /\b(?:we(?:’|')ll (?:reply|respond|get back|contact)|(?:reply|respond) within|business days?|confirmation email|what happens next|follow up.{0,80}(?:confirm|appointment)|get back to you)\b/i;
const main = page => page?.raw?.mainExcerpts || [];
const context = (page, kind) => page?.raw?.context?.[kind] || [];
const all = page => [...main(page), ...(page?.raw?.footerExcerpts || [])];
const phoneNumber = number => number.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const fullPhone = /(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/;
const match = (pages, regex, select = main) => {
  for (const page of pages) {
    const found = select(page).find(({text}) => regex.test(text));
    if (found) return excerpt(page, found.text, found.element.toUpperCase());
  }
};
const pageStatus = item => item?.readable ? 'pass' : bad(item?.status) ? 'fail' : 'unverified';
const responseProof = item => item ? [{url: item.url, field: 'HTTP response', value: Number.isInteger(item.status)
  ? `HTTP ${item.status}${item.readable ? ' · readable HTML' : ''}` : 'No HTTP status observed'}] : [];
const transport = item => item?.readable ? 'Public HTML loaded.' : bad(item?.status)
  ? `The server returned HTTP ${item.status}.` : 'The scanner did not verify a readable page.';
const statusLabels = ['pass', 'attention', 'fail', 'unverified', 'not-applicable'];

export function auditRubric(report, {area = ''} = {}) {
  const pages = report.siteReview?.pages || [];
  const attempts = report.attemptedPages || [{url: report.requestedUrl, status: report.httpStatus, readable: false}];
  const entry = pages[0];
  const homepage = pages.find(page => key(page.url) === key(report.overview?.homepageUrl));
  const first = homepage || entry;
  const mapped = new Map(pages.map(page => [key(page.url), page]));
  const outcomes = new Map(attempts.flatMap(item => [[key(item.url), item], ...(item.finalUrl ? [[key(item.finalUrl), item]] : [])]));
  const inventory = (report.inventory?.groups || []).flatMap(group => group.pages);
  const keyGroups = ['Services & products', 'Locations', 'Contact & booking'];
  const critical = inventory.filter(page => keyGroups.includes(page.group) && outcomes.has(key(page.url)));
  const services = pages.filter(page => page.group === 'Services & products');
  const locations = pages.filter(page => page.group === 'Locations');
  const actionRows = pages.flatMap(page => page.actions.map(action => ({page, action})));
  const evidenceForAction = ({page, action}) => [
    excerpt(page, action.label, 'Source link'),
    {url: /^https?:/.test(action.destination) ? action.destination : page.url, field: 'Destination',
      value: `${action.destination}${Number.isInteger(action.httpStatus) ? ` · HTTP ${action.httpStatus}` : ''}`},
  ];
  const mainLinks = first?.raw?.mainLinks || [];
  const navLinks = first?.raw?.navigationLinks || [];
  const named = [...navLinks, ...mainLinks].filter(link =>
    link.label && (offerWords.test(link.label) || services.some(page => key(page.url) === key(link.destination))));
  const review = [];
  function add(id, title, criterion, status = 'unverified', reason = 'The scan did not collect enough evidence for this check.',
    evidence = [], fix = '', priority = 0, issueKey = '') {
    review.push({id, group: groups[Math.floor((id - 1) / 8)], title, criterion, status, reason,
      evidence: evidence.filter(Boolean).slice(0, 10), fix, priority, issueKey});
  }
  const addUnverified = (id, title, criterion, reason, evidence) => add(id, title, criterion, 'unverified', reason, evidence);
  const noEntry = 'Page content was unavailable for this scan.';

  add(1, 'Does the submitted page load?', 'The submitted URL resolves to HTTP 200 with readable HTML.',
    pageStatus(attempts[0]), transport(attempts[0]), responseProof(attempts[0]), 'Check hosting and restore the submitted URL.', 100, 'entry');
  const root = attempts.find(item => item.url && path(item.url) === '/');
  add(2, 'Does the homepage load?', 'The root URL resolves to readable HTML.',
    pageStatus(root), root ? transport(root) : 'The scanner could not verify the homepage.', responseProof(root),
    'Check the homepage response and restore its public URL.', 96, root === attempts[0] ? 'entry' : 'home');
  const brokenKey = critical.find(item => bad(outcomes.get(key(item.url))?.status));
  const unknownKey = critical.some(item => pageStatus(outcomes.get(key(item.url))) !== 'pass');
  add(3, 'Do key business pages load?', 'Attempted service, location, and contact pages return readable HTML.',
    brokenKey ? 'fail' : !critical.length || unknownKey ? 'unverified' : 'pass',
    brokenKey ? 'An attempted business page returned an HTTP error.' : critical.length && !unknownKey
      ? `All ${critical.length} attempted key URLs returned readable HTML.` : 'One or more key page responses could not be verified.',
    (brokenKey ? [brokenKey] : critical).flatMap(item => responseProof(outcomes.get(key(item.url)))),
    'Restore the page or redirect its old address to a relevant replacement.', 82, brokenKey && key(brokenKey.url));
  const redirects = attempts[0]?.redirects || [];
  add(4, 'Do redirects take visitors where they expect?', 'The entry request loads directly or makes a simple redirect to an equivalent URL.',
    !entry ? 'unverified' : redirects.length > 1 ? 'attention' : !redirects.length || key(report.requestedUrl) === key(report.inspectedUrl) ||
      (new URL(report.requestedUrl).hostname.replace(/^www\./, '') === new URL(report.inspectedUrl).hostname.replace(/^www\./, '') &&
        path(report.requestedUrl).replace(/\/$/, '') === path(report.inspectedUrl).replace(/\/$/, '')) ? 'pass' : 'unverified',
    redirects.length ? `${redirects.length} redirect hops were recorded. Review the destination if the URL changed substantially.`
      : entry ? 'The submitted URL loaded directly.' : noEntry,
    redirects.map(step => ({url: step.from, field: 'Redirect', value: `HTTP ${step.status} → ${step.to}`})),
    'Update links to point directly to the final destination.', 37);
  add(5, 'Can we build a usable inventory?', 'Page links and readable sitemap files contribute a bounded site inventory.',
    report.sitemap?.status === 'partial' ? 'attention' : report.sitemap?.status === 'read' && inventory.some(item => item.sources.includes('link')) ? 'pass' : 'unverified',
    report.inventory ? `${report.inventory.discovered} URLs discovered, including ${report.inventory.listedInSitemap} from readable sitemap files.` : noEntry,
    (report.sitemap?.sources || []).map(url => ({url, field: 'Sitemap read', value: url})),
    'Review the sitemap index for files the scanner could not read.', 25);
  const siteLinks = pages.flatMap(page => (page.raw?.mainLinks || []).concat(page.raw?.navigationLinks || []).map(link => ({page, ...link})));
  const linkedKey = critical.find(item => siteLinks.some(link => key(link.destination) === key(item.url) &&
    key(link.page.url) !== key(item.url)));
  const sitemapOnly = critical.find(item => item.sources.includes('sitemap') && !siteLinks.some(link =>
    key(link.destination) === key(item.url) && key(link.page.url) !== key(item.url)));
  add(6, 'Can visitors find key pages through site links?', 'Key sampled pages have a navigation or content link in the inspected HTML.',
    sitemapOnly ? 'attention' : linkedKey ? 'pass' : 'unverified',
    sitemapOnly ? 'A key URL appeared in the sitemap, but we did not find a link to it in the inspected content or navigation.'
      : linkedKey ? 'We found a route from inspected page content or navigation to a key page.' : 'No key page link could be confirmed.',
    [sitemapOnly || linkedKey].filter(Boolean).map(item => ({url: item.url, field: 'Key URL', value: item.url})),
    'Link the page from a relevant service page or from the main navigation.', 53);
  const actionTargets = new Set(actionRows.map(({action}) => key(action.destination)));
  const checkedLinks = siteLinks.filter(link => !actionTargets.has(key(link.destination)) && outcomes.has(key(link.destination))
    && key(link.page.url) !== key(link.destination));
  const brokenOrdinary = checkedLinks.find(link => bad(outcomes.get(key(link.destination)).status));
  add(7, 'Do ordinary internal links work?', 'An observed same-site link reaches a destination checked by this scan.',
    brokenOrdinary ? 'fail' : checkedLinks.length && checkedLinks.every(link => outcomes.get(key(link.destination)).readable) ? 'pass' : 'unverified',
    brokenOrdinary ? 'A non-contact internal link points to an HTTP error.' : checkedLinks.length
      ? `${checkedLinks.length} link occurrences had a sampled destination response.` : 'No ordinary internal link had a sampled destination response.',
    (brokenOrdinary ? [brokenOrdinary] : checkedLinks.slice(0, 4)).flatMap(link => [excerpt(link.page, link.label, 'Source link'), ...responseProof(outcomes.get(key(link.destination)))]),
    'Correct the link or redirect the old address to the appropriate page.', 62, brokenOrdinary && key(brokenOrdinary.destination));
  addUnverified(8, 'Is the mobile page usable at first load?', 'A rendered mobile page fits the viewport and its principal action is usable.',
    'The scan does not run a mobile browser interaction test. The homepage capture uses a desktop viewport.');

  const opening = main(first).slice(0, 4);
  const intro = opening.find(item => offerWords.test(item.text));
  const headline = first?.content?.headline;
  const vague = generic.test(headline || '');
  add(9, 'Can I tell what the business does?', 'The opening copy names a recognizable offer.',
    vague ? 'attention' : intro ? 'pass' : 'unverified',
    vague ? 'The opening headline is a generic phrase. Look at the surrounding copy before deciding what to rewrite.'
      : intro ? 'The opening HTML contains a recognizable service or product cue.' : 'The scanner did not find a confident offer cue in the opening excerpt.',
    opening.map(item => excerpt(first, item.text, item.element.toUpperCase())),
    'Name your main service or product in the opening sentence or headline.', 64);
  const audience = match(pages, intentWords);
  add(10, 'Can I tell who the offer is for?', 'Relevant copy identifies an audience or recognizable use case.',
    audience ? 'pass' : 'unverified', audience ? 'We found an audience or use-case phrase in the HTML.' : 'The sampled copy did not establish a specific audience.',
    [audience], 'Name the people or businesses this service is designed to help.', 37);
  add(11, 'Can I find the services or products?', 'The entry page exposes a labeled path to offers.',
    named.length ? 'pass' : services.length && first ? 'attention' : 'unverified',
    named.length ? 'The entry page shows one or more paths to services or products.'
      : services.length ? 'Service pages were inspected, but no clearly labeled offer link was identified on the entry page.' : 'The scan could not confirm an offer path.',
    named.slice(0, 5).map(link => ({url: link.destination, field: 'Entry-page link', value: link.label})),
    'Add a plainly labeled link to the main services or products on the entry page.', 57);
  const offerPair = named.map(link => ({link, page: mapped.get(key(link.destination))})).find(item => item.page?.group === 'Services & products' && item.page !== first);
  const offerMatch = offerPair && [offerPair.page.title, ...main(offerPair.page).slice(0, 5).map(item => item.text)]
    .some(text => normalize(offerPair.link.label).length > 3 && normalize(text).includes(normalize(offerPair.link.label)));
  add(12, 'Does the linked page deliver on the offer?', 'A specific linked offer is named and explained at its sampled destination.',
    offerMatch && main(offerPair.page).some(item => item.element === 'p') ? 'pass' :
      offerPair?.page.raw?.mainExcerpts?.length && offerPair.page.content?.mainParagraphs === 0 ? 'attention' : 'unverified',
    offerMatch ? 'The link label is echoed in the destination copy. The excerpts below show what was found.'
      : 'The available source and destination excerpts do not establish that the offer is fully explained.',
    offerPair ? [excerpt(first, offerPair.link.label, 'Offer link'), ...main(offerPair.page).slice(0, 3).map(item => excerpt(offerPair.page, item.text))] : [],
    'Explain what the service includes on the page the visitor reaches.', 63);
  const decision = match(services, decisionWords);
  const thin = services.find(page => page.content?.mainParagraphs === 0);
  add(13, 'Does the service page help me decide?', 'Sampled service copy provides a concrete clue about scope, process, use case, or cost.',
    thin ? 'attention' : decision ? 'pass' : 'unverified',
    thin ? 'A service page had no paragraph text in its main HTML region. Lists and script-rendered content may still explain the service.'
      : decision ? 'We found a concrete service detail in an inspected page.' : 'No decision detail could be confidently identified in the service sample.',
    [thin && excerpt(thin, thin.h1[0] || thin.title, 'Service page'), decision],
    'Add what the service covers, who it is for, and what customers need to know before contacting you.', 61);
  const claim = match(pages, claimWords, page => [...context(page, 'availability'), ...main(page)]);
  const claimSource = claim && mapped.get(key(claim.url));
  const claimLink = (claimSource?.raw?.mainLinks || []).find(link => claimWords.test(link.label) && mapped.has(key(link.destination)));
  const claimPage = claimLink && mapped.get(key(claimLink.destination));
  const family = claim && (/\b(?:24[ /-]7|emergency|after.hours)\b/i.test(claim.value) ? 'hours'
    : /\bfree (?:estimate|quote|consultation)\b/i.test(claim.value) ? 'estimate' : 'same-day');
  const terms = family === 'hours'
    ? /\b(?:call|phone|text)\b.{0,75}\b(?:emergency|after.hours|24[ /-]7)\b|\b(?:emergency|after.hours)\b.{0,75}\b(?:call|phone|text)\b/i
    : family === 'estimate' ? /\b(?:free (?:estimate|quote|consultation))\b.{0,80}\b(?:call|request|submit|schedule|includes?)\b|\b(?:request|schedule)\b.{0,60}\bfree (?:estimate|quote|consultation)\b/i
      : /\bsame.day\b.{0,95}\b(?:availability|subject to|before|cut.off)\b/i;
  const confirmedTerms = claim && (match([claimPage || claimSource].filter(Boolean), terms, page => [...context(page, 'availability'), ...main(page)])
    || (family === 'hours' && match([claimSource].filter(Boolean), /\b(?:24[ /-]7|around the clock)\b.{0,100}\b(?:service|support|emergency)\b.{0,200}\b(?:when you call|call us|call directly)\b/i,
      page => context(page, 'availability'))));
  const qualifier = claimPage && match([claimPage], /\b(?:emergency|after.hours|24[ /-]7|same.day|free (?:estimate|quote|consultation))\b/i);
  add(14, 'Are important claims explained?', 'A specific advertised claim has a matching instruction or qualification in the sampled copy.',
    confirmedTerms ? 'pass' : claimPage && qualifier ? 'attention' : 'unverified',
    confirmedTerms ? 'The sampled copy pairs a concrete claim with a relevant instruction or condition.'
      : claimPage && qualifier ? 'We followed an offer link and found the claim on its destination, but the sampled copy did not show a matching instruction or condition.'
        : claim ? 'An explicit claim was observed. Its terms or customer instructions could not be confirmed.' : 'No supported claim was identified in the sampled excerpts.',
    [claim, claimLink && excerpt(claimSource, claimLink.label, 'Offer link'), confirmedTerms || qualifier],
    'State the terms or next step beside the claim, then repeat them on its destination page.', 69);
  const anytime = claimSource && match([claimSource], /\b(?:24[ /-]7|around the clock)\b.{0,50}\b(?:emergency|service|support)\b/i);
  const limited = claimPage && claimPage !== claimSource && match([claimPage], /\b(?:no after.hours (?:service|calls)|emergency service is only available during business hours)\b/i);
  add(15, 'Do important claims agree across pages?', 'Compare explicit statements about the same linked service commitment.',
    anytime && limited ? 'attention' : 'unverified',
    anytime && limited ? 'An around-the-clock claim and the linked page’s availability language appear to conflict. Confirm that they refer to the same service.'
      : 'The sampled evidence did not establish an exact comparison for the same promise.',
    [anytime || claim, limited], 'Confirm the actual availability and make the offer consistent across both pages.', 74);
  const proof = match(pages, proofWords);
  const concreteProof = match(pages, /\b(?:(?:licen[cs]e\s*(?:number|#|no\.)|CCB\s*#)\s*[a-z]*[-\s]?\d{3,}|case study\b.{0,85}\b(?:saved|increased|reduced)\b)/i, all);
  add(16, 'Does the site show evidence for its work?', 'Look for a concrete project outcome or identifiable credential in the public copy.',
    concreteProof ? 'pass' : 'unverified',
    concreteProof ? 'We found a specific outcome or credential identifier in the sampled copy. Its accuracy was not independently verified.'
      : proof ? 'A proof-related phrase was found, but a concrete example or credential wasn’t verified.' : 'No concrete proof was verified in the inspected excerpts.',
    [concreteProof || proof]);

  const areaPages = pages.filter(page => page.areaMatch);
  const localMarkup = pages.find(page => page.business.serviceAreas.length || page.business.structuredAddresses.length);
  const placeNames = [...new Set([area, ...pages.flatMap(page => page.business.serviceAreas)].map(normalize).filter(value => value.length >= 3))];
  const placeMention = text => placeNames.some(name => (' ' + normalize(text) + ' ').includes(' ' + name + ' '));
  const publishedCoverage = pages.flatMap(page => context(page, 'coverage')
    .filter(item => placeMention(item.text) || /\b(?:serv(?:e|es|ing)|throughout)\s+(?:(?:the|both)\s+)?[A-Z][a-z]+(?:\s+(?:County|Oregon|area)|\s+and\s+[A-Z][a-z]+)/.test(item.text))
    .map(item => excerpt(page, item.text, 'Coverage in main copy')));
  const localProof = [...publishedCoverage, ...areaPages.flatMap(page =>
    (page.areaExcerpts || []).map(item => excerpt(page, item.text, `Service area · ${item.region}`)))];
  const serviceHeadings = services.flatMap(page => {
    const headline = page.content?.headline || page.h1[0];
    const text = normalize(headline);
    return headline && placeNames.some(name => (' ' + text + ' ').includes(' in ' + name + ' '))
      ? [excerpt(page, headline, 'Service heading with location')] : [];
  });
  const serviceAreaPage = services.find(page => publishedCoverage.some(item => item.url === page.url) ||
    serviceHeadings.some(item => item.url === page.url) || page.areaExcerpts?.some(item => item.region === 'main'));
  add(17, 'Is the service area stated in customer-facing copy?', 'A named place or region appears in a coverage statement in readable copy.',
    publishedCoverage.length ? 'pass' : 'unverified',
    publishedCoverage.length ? 'The site explicitly describes where it serves customers.'
      : area ? 'The scan did not confirm the supplied place in a coverage statement.' : 'The scan did not confirm a coverage statement from the sampled copy.',
    localProof, 'State the service area in plain language near your main offer.', 53);
  const serviceCoverageLink = services.find(page => (page.raw?.mainLinks || []).some(link =>
    /\b(?:service area|coverage|areas we serve)\b/i.test(link.label) &&
    publishedCoverage.some(item => key(item.url) === key(link.destination))));
  add(18, 'Is coverage clear where customers choose a service?', 'A sampled service page gives local coverage or links directly to a verified coverage page.',
    serviceAreaPage || serviceCoverageLink ? 'pass' : services.length && publishedCoverage.length ? 'attention' : 'unverified',
    serviceAreaPage ? 'An inspected service page includes customer-facing local coverage evidence.'
      : serviceCoverageLink ? 'An inspected service page links to a page with a coverage statement.'
      : publishedCoverage.length ? 'Coverage was found elsewhere, but the sampled service-page evidence did not show it or a labeled path to it.'
        : 'The relationship between service copy and local coverage was not established.',
    (serviceAreaPage ? [...serviceHeadings, ...localProof].filter(item => item.url === serviceAreaPage.url) : localProof),
    'Add the service area or a clear link to coverage details beside the offer.', 52);
  const distinctLocations = locations.length > 1 && new Set(locations.map(page =>
    normalize(main(page).filter(item => item.element === 'p').slice(0, 3).map(item => item.text).join(' ')))).size === 1;
  add(19, 'Do location pages give distinct, useful details?', 'Compare the sampled location-page descriptions.',
    distinctLocations && locations.every(page => main(page).some(item => item.element === 'p')) ? 'attention' : 'unverified',
    distinctLocations ? 'The sampled location descriptions repeat the same excerpt.' : 'Distinct location-specific information could not be confirmed.',
    locations.slice(0, 3).flatMap(page => main(page).filter(item => item.element === 'p').slice(0, 1).map(item => excerpt(page, item.text))),
    'Add details that apply to each place, such as hours, access instructions, or coverage boundaries.', 44);
  const visit = match(pages, /\b(?:by appointment only|visit (?:us|our)|walk.ins welcome|we come to you|no storefront|located at)\b/i,
    page => [...context(page, 'visit'), ...all(page)]);
  add(20, 'Do visit instructions match how the business operates?', 'The inspected copy explains how to visit or request service at the customer’s location.',
    visit ? 'pass' : 'unverified', visit ? 'An explicit visit or service instruction was found.' : 'The scanner could not establish how customers should visit or request on-site service.', [visit]);
  const hours = match(pages, /\b(?:24[ /-]7|around the clock|business hours|open(?:ing)? hours|by appointment only|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))\b/i,
    page => [...context(page, 'availability'), ...all(page)]);
  add(21, 'Are hours or availability explained where they matter?', 'Readable copy communicates hours or availability for a named service or contact point.',
    hours ? 'pass' : 'unverified', hours ? 'The site states hours or availability in the sampled copy. This does not verify staffing or response time.' : 'Readable availability information was not verified.', [hours]);
  const offices = new Map();
  for (const page of pages) {
    for (const item of page.raw?.offices || []) {
      const role = normalize(item.role);
      if (!offices.has(role)) offices.set(role, []);
      offices.get(role).push({page, ...item});
    }
  }
  const comparableOffices = [...offices.values()].filter(items => new Set(items.map(item => item.page.url)).size >= 2);
  const conflictingOffice = comparableOffices.find(items => new Set(items.map(item => phoneNumber(item.number))).size > 1);
  const observedOffices = (conflictingOffice ? [conflictingOffice] : comparableOffices)
    .flatMap(items => items.slice(0, 2).map(item => excerpt(item.page, item.text, item.role)));
  const phonePages = pages.filter(page => page.business.phones.length);
  const normalizedPhones = new Set(phonePages.flatMap(page => page.business.phones.map(phoneNumber)));
  const sameNumber = phonePages.length >= 2 && normalizedPhones.size === 1;
  add(22, 'Do contact details agree across pages?', 'Compare repeated phone details for the same named office or a single consistently published number.',
    conflictingOffice ? 'attention' : comparableOffices.length || sameNumber ? 'pass' : 'unverified',
    conflictingOffice ? 'The same office address context shows different phone numbers. Confirm whether the difference is intentional.'
      : comparableOffices.length ? 'The sampled pages agree on the published numbers for the offices shown below.'
        : sameNumber ? 'The same number appeared wherever comparable phone evidence was found.'
          : 'The scan did not establish a shared office or purpose for the phone numbers it found.',
    observedOffices.length ? observedOffices : phonePages.map(page => excerpt(page, page.business.phones.join(', '), 'Phone in HTML or structured data')),
    'Label each phone number by office or purpose and confirm the correct published number.', 57);
  add(23, 'Is local information available in structured data?', 'A structured address or service area is present on a sampled page.',
    localMarkup ? 'pass' : areaPages.length ? 'attention' : 'unverified',
    localMarkup ? 'An address or service area was found in structured data.' : 'No structured address or service area was found in the inspected pages.',
    localMarkup ? [excerpt(localMarkup, [...localMarkup.business.structuredAddresses, ...localMarkup.business.serviceAreas].join(' · '), 'JSON-LD')] : localProof,
    'If the public coverage is correct, consider adding the matching service area to your business markup.', 26);
  const structuredText = localMarkup && [...localMarkup.business.structuredAddresses, ...localMarkup.business.serviceAreas].join(' · ');
  const matchesMarkup = localMarkup && [...localMarkup.business.serviceAreas, area].map(normalize).filter(Boolean)
    .some(name => (' ' + normalize(structuredText) + ' ').includes(' ' + name + ' ') &&
      publishedCoverage.some(item => (' ' + normalize(item.value) + ' ').includes(' ' + name + ' ')));
  add(24, 'Does structured data agree with the page?', 'Compare the same service-area phrase in readable copy and machine-readable markup.',
    matchesMarkup ? 'pass' : 'unverified',
    matchesMarkup ? 'At least one named service area appears in both a published coverage statement and structured data.'
      : 'The scanner did not collect directly comparable structured and visible location values.',
    [structuredText && excerpt(localMarkup, structuredText, 'JSON-LD'), ...localProof]);

  const entryActions = actionRows.filter(row => row.page === first);
  const serviceActions = actionRows.filter(row => services.includes(row.page));
  const foundInMain = entryActions.find(({action}) => mainLinks.some(link => key(link.destination) && key(link.destination) === key(action.destination)));
  add(25, 'Is there a clear next step on the entry page?', 'A named customer action appears in the main HTML or an HTML form is present.',
    foundInMain || first?.raw?.forms.length ? 'pass' : first && !entryActions.length && !first.formPresent ? 'attention' : 'unverified',
    foundInMain ? 'We found a recognized action link within the main page HTML.' : first?.raw?.forms.length ? 'A form is present in the HTML.'
      : entryActions.length ? 'A link was identified, but its placement in the content could not be confirmed.' : 'The inspected entry HTML showed no recognized customer action.',
    entryActions.slice(0, 3).flatMap(evidenceForAction), 'Add a clear call, quote, booking, or inquiry action near the offer.', 73);
  const noServiceAction = services.find(page => !page.actions.length && !page.formPresent);
  add(26, 'Can customers act from a service page?', 'A sampled service page includes a recognized contact action or form.',
    noServiceAction ? 'attention' : serviceActions.length || services.some(page => page.formPresent) ? 'pass' : 'unverified',
    noServiceAction ? 'We could not find a recognized contact path in the sampled service page HTML.' : 'A contact option is present on an inspected service page, if shown below.',
    noServiceAction ? [excerpt(noServiceAction, noServiceAction.title, 'Service page')] : serviceActions.slice(0, 3).flatMap(evidenceForAction),
    'Add a relevant next step on the service page itself.', 70);
  const webActions = actionRows.filter(({action}) => /^https?:/.test(action.destination));
  const mainAction = entryActions.find(row => row.action.placement === 'same-site link' || row.action.placement === 'external link') || webActions[0];
  const failedAction = webActions.find(({action}) => bad(action.httpStatus));
  const actionResult = failedAction || mainAction;
  add(27, 'Does the main contact, quote, or booking link load?', 'A sampled customer action resolves to a responding destination.',
    failedAction ? 'fail' : mainAction?.action.httpStatus === 200 ? 'pass' : 'unverified',
    failedAction ? `“${failedAction.action.label}” returned HTTP ${failedAction.action.httpStatus}.`
      : mainAction?.action.httpStatus === 200 ? 'The sampled action URL returned HTTP 200. The workflow itself was not submitted.' : 'No main customer-action destination was verified.',
    actionResult ? evidenceForAction(actionResult) : [], 'Update the action to the current destination and retest it from the source page.', 100,
    failedAction && key(failedAction.action.destination));
  const actionDestination = mainAction && mapped.get(key(mainAction.action.destination));
  const external = webActions.find(({action}) => action.placement === 'external link' && ['booking', 'ordering'].includes(action.kind));
  const labelMatches = actionDestination && normalize(mainAction.action.label).length > 3 && [actionDestination.title, ...actionDestination.h1]
    .some(value => normalize(value).includes(normalize(mainAction.action.label)));
  add(28, 'Does the destination match what the action promises?', 'Compare the action label with the destination content and controls.',
    labelMatches && (actionDestination.formPresent || actionDestination.actions.length) ? 'pass' : 'unverified',
    labelMatches ? 'The destination title or heading matches the action label. We inspected only the public HTML.' : external ? 'An external provider link was found, but the scanner did not verify its flow.' : 'The label and destination purpose could not be conclusively matched.',
    mainAction ? [...evidenceForAction(mainAction), actionDestination && excerpt(actionDestination, actionDestination.h1[0] || actionDestination.title, 'Destination heading'),
      ...(external && external !== mainAction ? evidenceForAction(external) : [])] : []);
  const calls = actionRows.filter(({action}) => action.kind === 'call');
  const comparable = calls.map(row => ({...row, label: row.action.visibleLabel?.match(fullPhone)?.[0],
    destination: phoneNumber(row.action.destination)})).filter(row => row.label && row.destination.length === 10);
  const mismatch = comparable.find(row => phoneNumber(row.label) !== row.destination);
  add(29, 'Does the displayed phone number match the number dialed?', 'Compare the visible phone number on a sampled click-to-call link with its dialing target.',
    mismatch ? 'fail' : comparable.length ? 'pass' : 'unverified',
    mismatch ? 'The contact link displays one number and dials another. Both values are shown below.'
      : comparable.length ? 'Comparable visible click-to-call numbers matched their dialing targets.' : 'No visible phone number and dialing target were available to compare.',
    (mismatch ? [mismatch] : comparable).flatMap(row => [
      excerpt(row.page, row.label, 'Displayed number'), excerpt(row.page, row.action.destination, 'Dialing target'),
    ]), 'Confirm the intended number and make the displayed text and tap-to-call destination match.', 89);
  const formPage = pages.find(page => page.raw?.forms.length);
  const form = formPage?.raw.forms[0];
  add(30, 'Can a customer understand the inquiry form?', 'A sampled HTML form has identifiable labels and a submit control.',
    form?.labels.length && form.submitControl && form.labels.length >= form.required ? 'pass' : form ? 'attention' : 'unverified',
    form ? `${form.labels.length} label elements and ${form.required} required fields found. ${form.submitControl ? 'A potential submit control was detected.' : 'No submit control was detected in the source.'}`
      : 'No form could be evaluated. The site may use a script or an external provider.',
    form ? [excerpt(formPage, form.labels.join(' · ') || 'No label text captured', 'Form labels')] : [],
    'Check the rendered form and make the purpose, required fields, and submit action explicit.', 50);
  const expected = match(pages.filter(page => page.formPresent || page.actions.length), nextWords,
    page => [...context(page, 'followup'), ...main(page)]);
  add(31, 'Does the site explain what happens after the inquiry?', 'The sampled copy states a follow-up step or response expectation.',
    expected ? 'pass' : 'unverified', expected ? 'The site explains what it will do after the customer inquires.' : 'No specific follow-up expectation could be confirmed.', [expected]);
  const emailFormat = /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/;
  const emailLinks = pages.flatMap(page => (page.raw?.emailLinks || []).map(item => ({page, ...item})));
  const comparableEmail = emailLinks.filter(link => emailFormat.test(link.label) && emailFormat.test(link.destination));
  const emailMismatch = comparableEmail.find(link => link.label.match(emailFormat)[0].toLowerCase() !== link.destination.slice(7).toLowerCase());
  add(32, 'Does the displayed email match its link?', 'Compare the shown email address with the mailto destination on sampled pages.',
    emailMismatch ? 'fail' : comparableEmail.length ? 'pass' : emailLinks.length ? 'unverified'
      : pages.some(page => page.formPresent || page.actions.some(action => action.kind === 'call')) ? 'not-applicable' : 'unverified',
    emailMismatch ? 'The displayed email address differs from the recipient in the link.'
      : comparableEmail.length ? 'Applicable visible email addresses matched their link destinations.'
        : emailLinks.length ? 'An email link was found, but the label does not show an address that can be compared.'
          : 'No email link was found on the sampled pages. Other contact options may be available.',
    (emailMismatch ? [emailMismatch] : comparableEmail).flatMap(link => [
      excerpt(link.page, link.label, 'Displayed email'), excerpt(link.page, link.destination, 'Email recipient'),
    ]), 'Confirm the intended address and make the display text and link recipient match.', 80);

  const robots = report.robots;
  add(33, 'Can the scanner read robots.txt?', 'A readable robots file can be interpreted for the scanned site.',
    robots?.crawlers ? 'pass' : robots?.status === 404 ? 'not-applicable' : bad(robots?.status) ? 'attention' : 'unverified',
    robots?.crawlers ? 'The published file was read and interpreted.' : robots?.status === 404 ? 'No robots.txt file was found at the standard URL.'
      : 'The scanner could not interpret a robots file.',
    robots ? [{url: robots.url, field: 'Robots response', value: String(robots.status)}] : [], 'Check that robots.txt is available as readable text if you intend to publish rules.', 29);
  const accessible = pages.filter(page => page === first || keyGroups.includes(page.group));
  const blocked = accessible.find(page => page.googlebot?.status === 'blocked');
  const inSitemap = page => inventory.some(item => key(item.url) === key(page.url) && item.sources.includes('sitemap'));
  add(34, 'Do crawl rules block important pages?', 'Googlebot is allowed on checked public pages, using sitemap inclusion as evidence of intended discovery.',
    blocked ? inSitemap(blocked) ? 'fail' : 'attention' : accessible.length && accessible.every(page => page.googlebot) ? 'pass' : 'unverified',
    blocked ? 'A Googlebot rule blocks a sampled key page.' : 'No Googlebot block was observed where crawl rules could be interpreted.',
    blocked ? [excerpt(blocked, blocked.googlebot.rule, 'Matching robots rule'), {url: robots.url, field: 'Source', value: 'robots.txt'}] : [],
    'Confirm intent. If this page should be discoverable, review the matching robots rule.', 88, blocked && 'search:' + key(blocked.url));
  function hasNoindex(page) {
    const meta = page.indexDirectives.some(item => /(?:^|[\s,])(?:noindex|none)(?=$|[\s,])/i.test(item.content));
    const header = /(?:^|,)\s*(?:googlebot:\s*)?(?:noindex|none)(?=$|[\s,])/i.test(page.xRobotsTag || '');
    return meta || header;
  }
  const noindex = accessible.find(hasNoindex);
  add(35, 'Do important pages carry indexing restrictions?', 'Check sampled public business pages for an applicable noindex directive.',
    noindex ? inSitemap(noindex) ? 'fail' : 'attention' : accessible.length ? 'pass' : 'unverified',
    noindex ? `An indexing directive was observed${inSitemap(noindex) ? ' on a page also listed in the sitemap' : ''}.` : 'No applicable noindex directive was detected on the checked business pages.',
    noindex ? [excerpt(noindex, [...noindex.indexDirectives.map(item => `${item.agent}: ${item.content}`), noindex.xRobotsTag].filter(Boolean).join(' · '), 'Indexing directives')] : [],
    'Confirm intent. If this page should appear in search, correct the indexing directive and then check the URL in Search Console.', 89, noindex && 'search:' + key(noindex.url));
  const omitted = accessible.find(page => !inSitemap(page));
  add(36, 'Is the sitemap readable and useful?', 'A readable sitemap lists the sampled key pages intended for discovery.',
    report.sitemap?.status === 'partial' || report.sitemap?.status === 'read' && omitted ? 'attention'
      : report.sitemap?.status === 'read' && accessible.length ? 'pass' : 'unverified',
    omitted && report.sitemap?.status === 'read' ? 'A sampled business URL was not listed in the sitemap files we read; it may intentionally be excluded.'
      : report.sitemap?.status === 'read' ? 'Readable sitemap files include the sampled business URLs.' : 'A complete same-site sitemap could not be verified.',
    [...(report.sitemap?.sources || []).map(url => ({url, field: 'Sitemap', value: url})), omitted && excerpt(omitted, omitted.url, 'Sampled URL')],
    'Review which business URLs should be listed and update the sitemap if needed.', 35);
  const canonicals = accessible.filter(page => page.canonical).flatMap(page => {
    try { return [{page, url: new URL(page.canonical, page.url).href}]; } catch { return []; }
  });
  const brokenCanonical = canonicals.find(item => bad(outcomes.get(key(item.url))?.status));
  const sameCanonical = canonicals.length && canonicals.every(item => key(item.url) === key(item.page.url)) && canonicals.length === accessible.length;
  add(37, 'Do canonical URLs point to intended pages?', 'Check declarations and any sampled canonical destination responses.',
    brokenCanonical ? 'fail' : sameCanonical ? 'pass' : 'unverified',
    brokenCanonical ? 'A sampled canonical target returned an HTTP error.' : sameCanonical ? 'The checked pages declare their own URL as canonical.' : 'Canonical intent or destination responses were not verified.',
    (brokenCanonical ? [brokenCanonical] : canonicals.slice(0, 5)).map(item => excerpt(item.page, item.url, 'Canonical destination')),
    'Update the canonical declaration to the preferred live equivalent page.', 65, brokenCanonical && key(brokenCanonical.url));
  const noTitle = accessible.find(page => !page.title);
  const duplicate = report.siteReview?.duplicateTitles?.[0];
  const vagueTitle = accessible.find(page => generic.test(page.title));
  add(38, 'Are key page titles specific and distinct?', 'Sampled titles exist and do not repeat or use a clearly generic label.',
    noTitle ? 'fail' : duplicate || vagueTitle ? 'attention' : accessible.length ? 'pass' : 'unverified',
    noTitle ? 'A sampled key page has no nonempty HTML title.' : duplicate ? 'Two or more inspected pages share the same title.'
      : vagueTitle ? 'A sampled title uses a generic label.' : 'The sampled key titles were present and no tested title issue was detected.',
    noTitle ? [excerpt(noTitle, 'No title text', 'HTML title')] : duplicate
      ? duplicate.urls.map(url => ({url, field: 'Repeated title', value: duplicate.title}))
      : accessible.map(page => excerpt(page, page.title, 'HTML title')),
    'Write a distinct title that identifies the offer or purpose of each page.', 46);
  const emptyDescription = accessible.find(page => !page.raw?.metaDescription);
  const descriptions = accessible.filter(page => page.raw?.metaDescription);
  const dupDescription = descriptions.find((page, index) => descriptions.slice(0, index).some(other => normalize(other.raw.metaDescription) === normalize(page.raw.metaDescription)));
  add(39, 'Do key pages have useful descriptions?', 'Sampled key pages have present and distinct description text.',
    emptyDescription || dupDescription ? 'attention' : descriptions.length ? 'pass' : 'unverified',
    emptyDescription ? 'A sampled key page had no meta description.' : dupDescription ? 'A sampled meta description repeats on another page.'
      : 'Sampled descriptions were present and distinct. The scanner did not judge the messaging.',
    emptyDescription ? [excerpt(emptyDescription, 'No meta description', 'Meta description')] : descriptions.slice(0, 5).map(page => excerpt(page, page.raw.metaDescription, 'Meta description')),
    'Add a concise, page-specific description for important pages.', 22);
  const detected = pages.filter(page => page.raw?.jsonLd.found);
  const invalid = detected.find(page => page.raw.jsonLd.found !== page.raw.jsonLd.validJson);
  add(40, 'Can structured data be parsed?', 'Detected JSON-LD blocks parse as supported JSON objects or arrays.',
    invalid ? 'fail' : detected.length ? 'pass' : pages.length ? 'not-applicable' : 'unverified',
    invalid ? 'A detected JSON-LD block did not parse as a supported JSON object or array.' : detected.length
      ? 'The detected blocks parsed. The scanner did not validate schema eligibility.' : 'No JSON-LD blocks were observed in the inspected pages.',
    detected.map(page => excerpt(page, `${page.raw.jsonLd.validJson} of ${page.raw.jsonLd.found} blocks parsed`, 'JSON-LD')),
    'Correct the JSON-LD syntax before assessing schema contents.', 31);

  const counts = Object.fromEntries(statusLabels.map(status => [status, review.filter(check => check.status === status).length]));
  const priority = [];
  const used = new Set();
  for (const item of review.filter(check => check.fix && ['fail', 'attention'].includes(check.status)).sort((a,b) => b.priority - a.priority)) {
    const issue = item.issueKey || `check:${item.id}`;
    if (used.has(issue)) continue;
    used.add(issue);
    priority.push(item.id);
    if (priority.length === 3) break;
  }
  return {checks: review, counts, priority};
}

const aiBots = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot'];
const schemaNames = {
  LocalBusiness: 'local business details', Organization: 'organization details',
  Service: 'services', FAQPage: 'frequently asked questions', Product: 'products',
};
const actionNames = {call: 'Call link', email: 'Email link', booking: 'Booking', ordering: 'Ordering', quote: 'Quote request', contact: 'Contact'};
const samePage = (a, b) => {
  const key = url => url.hostname.replace(/^www\./, '') + (url.pathname.replace(/\/+$/, '') || '/') + url.search;
  return key(a) === key(b);
};

export function inspectFoundations(metadata, page, robots, sitemap, url) {
  const robotsStatus = robots?.crawlers ? 'readable' : robots?.status === 404 || robots?.status === 410 ? 'missing' : 'unverified';
  const aiBlocks = robots?.crawlers?.filter(item => aiBots.includes(item.agent) && item.status === 'blocked').map(item => item.agent) ?? null;
  const google = robots?.crawlers?.find(item => item.agent === 'Googlebot')?.status ?? 'unverified';
  const noindex = metadata.indexDirectives.some(({content}) => /(?:^|[\s,])(?:noindex|none)(?=$|[\s,])/i.test(content)) ||
    /(?:^|,)\s*(?:googlebot:\s*)?(?:noindex|none)(?=$|[\s,])/i.test(metadata.xRobotsTag);
  let canonicalStatus = metadata.canonical ? 'review' : 'missing';
  if (metadata.canonical) {
    try {
      const destination = new URL(metadata.canonical, url);
      if (['http:', 'https:'].includes(destination.protocol) && samePage(destination, new URL(url))) canonicalStatus = 'self';
    } catch { /* An invalid declaration needs review. */ }
  }
  const badActions = page.actions.filter(action => action.httpStatus >= 400);
  const actionKinds = [...new Set([...page.actions.map(action => action.kind), ...metadata.actionButtons])];
  const ga4OrTag = metadata.analytics.ga4Signal || metadata.analytics.googleTagManager || metadata.analytics.googleTag;
  const sitemapReferenced = robotsStatus === 'readable' ? robots.sitemaps.length > 0 : robotsStatus === 'missing' ? false : null;
  const signals = {
    checked_url: page.url, ga4_or_tag: ga4OrTag, ga4_detected: metadata.analytics.ga4Signal, tag_manager_detected: metadata.analytics.googleTagManager,
    other_tracking: metadata.analytics.otherSignals,
    json_ld_types: metadata.jsonLdTypes, title: metadata.title, meta_description: metadata.description,
    canonical: metadata.canonical, canonical_status: canonicalStatus, has_noindex: noindex,
    robots_status: robotsStatus, ai_bot_blocks: aiBlocks, googlebot_status: google,
    sitemap_referenced: sitemapReferenced, sitemap_found: ['read', 'partial'].includes(sitemap?.status),
    public_lead_event: metadata.analytics.leadEvent, cta_signals: actionKinds,
    failed_cta_labels: badActions.map(action => action.label).slice(0, 3), failed_cta_count: badActions.length, is_think_built: metadata.thinkBuilt,
  };

  const check = (id, title, status, detail, fix) => ({id, title, status, detail, ...(fix ? {fix} : {})});
  const tracking = ga4OrTag ? check('tracking', 'Tracking', 'found',
    (metadata.analytics.ga4Signal ? 'A Google Analytics tag is visible.' :
      metadata.analytics.googleTagManager ? 'A Google Tag Manager tag is visible.' : 'A Google tag is visible.') +
      (metadata.analytics.leadEvent ? ' The page also shows a lead-related event. Verify incoming results in the account.' :
      ' Check your reports to confirm visits and inquiries are being counted.')) :
    metadata.analytics.otherSignals.length ? check('tracking', 'Tracking', 'attention',
      'Another measurement tool is visible. Confirm it counts the actions that bring you leads.', 'Verify inquiry tracking') :
      check('tracking', 'Tracking', 'missing', 'No Google measurement tag was visible in the homepage code. Without working tracking, it is harder to tell which visits turn into inquiries.', 'Set up or verify lead tracking');

  const markupProblem = metadata.jsonLd.found > metadata.jsonLd.validJson;
  const metadataGaps = [
    !metadata.title && 'Add a page title.',
    !metadata.description && 'Add a short description for search.',
    !metadata.jsonLdTypes.length && 'Add readable information about the business or its services.',
    markupProblem && 'Some of the published business information could not be read.',
    canonicalStatus === 'review' && 'Check the address the page names as its preferred version.',
    canonicalStatus === 'missing' && 'The page gives no preferred address. Check whether one would help clarify duplicate versions.',
  ].filter(Boolean);
  const typed = metadata.jsonLdTypes.length > 0;
  const schemaDetails = [...new Set(metadata.jsonLdTypes.map(type => type.split('/').at(-1))
    .filter(type => Object.hasOwn(schemaNames, type)).map(type => schemaNames[type]))];
  const schemaEvidence = schemaDetails.length ? 'Machine-readable details found for ' + schemaDetails.join(', ') + '.'
    : 'Machine-readable information was found.';
  const metadataStatus = metadataGaps.length ? (metadata.title || metadata.description || typed || markupProblem || metadata.canonical ? 'attention' : 'missing') : 'found';
  const schema = check('metadata', 'Schema & metadata', metadataStatus, metadataGaps.length
    ? [typed && schemaEvidence, ...metadataGaps].filter(Boolean).join(' ')
    : 'A page title, search description, and preferred address were found. ' + schemaEvidence,
  metadataGaps.length && 'Improve the information search tools can read');

  const crawlerGaps = [
    noindex && 'The homepage asks search engines to leave it out of results.',
    google === 'blocked' && 'Google’s crawler is blocked from this page.',
    aiBlocks?.length && ('These crawlers are blocked on this page: ' + aiBlocks.join(', ') + '. Review whether each restriction is intentional.'),
    robotsStatus === 'unverified' && 'Crawler rules could not be verified.',
    (sitemapReferenced === false && !signals.sitemap_found) && 'No sitemap was referenced or found.',
  ].filter(Boolean);
  const crawlStatus = crawlerGaps.length ? (robotsStatus === 'missing' && !noindex && !signals.sitemap_found ? 'missing' : 'attention') : 'found';
  const crawlerContext = robotsStatus === 'missing' ? 'No crawler rules file was found.' : '';
  const sitemapContext = sitemapReferenced ? 'The crawler rules reference a sitemap.' : signals.sitemap_found ? 'A sitemap was found.' : '';
  const crawl = check('crawl', 'Crawler access & indexability', crawlStatus,
    [crawlerContext, ...crawlerGaps, sitemapContext,
      crawlStatus === 'found' && 'No rule blocking the checked crawlers or asking search engines to leave this page out was found.',
    ].filter(Boolean).join(' '), crawlerGaps.length && 'Review search access and page visibility');

  const conversion = actionKinds.length ? check('conversion', 'Contact & booking actions', badActions.length ? 'attention' : 'found',
    'Found: ' + actionKinds.map(kind => actionNames[kind]).join(', ') + '.' +
      (badActions.length ? ' At least one linked action returned an error.' : ' The scan cannot confirm that a real inquiry reaches you.'),
    badActions.length && 'Repair the contact or booking link')
    : check('conversion', 'Contact & booking actions', 'missing',
      'No clear call, quote, booking, or contact action was found in the homepage links or buttons.',
      'Give visitors an obvious next step');
  return {...signals, checks: [tracking, schema, crawl, conversion]};
}

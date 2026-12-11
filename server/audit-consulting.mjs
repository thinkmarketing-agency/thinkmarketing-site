import {plainXrayCopy} from '../assets/toolbox-xray-copy.mjs';

const nonSpecificTypes = new Set(['WebSite', 'WebPage', 'CollectionPage', 'BreadcrumbList', 'ImageObject', 'Person', 'Article', 'BlogPosting', 'PostalAddress', 'Organization', 'FAQPage', 'Question', 'Answer', 'Thing', 'Brand', 'Place', 'ContactPoint', 'ItemList', 'ListItem', 'CreativeWork']);
const terms = value => (value.toLowerCase().match(/[a-z0-9]+/g) || [])
  .filter(term => term.length > 3 && !['services', 'service', 'with', 'your', 'from', 'home', 'about', 'business', 'contact', 'learn'].includes(term))
  .map(term => term.replace(/(?:ing|ers|er|s)$/, ''));
const content = value => plainXrayCopy(value);
const containsTerm = (text, patterns) => terms(text).some(term => patterns.includes(term));

export function assessConsulting(copy, homepage, foundations, servicePages, creditedBuild) {
  if (!homepage || !foundations) return {
    clarity_score: null,
    clear_offer: false,
    summary: 'The scan could not read enough of this page to identify a bottleneck.',
    green_light_wins: [],
    under_the_hood_challenges: [],
    queries: [],
  };

  const checks = new Map(foundations.checks.map(check => [check.id, check]));
  const headline = content(homepage.content?.headline);
  const intro = content(homepage.content?.intro);
  const title = content(foundations.title);
  const description = content(foundations.meta_description);
  const industry = /unconfirmed/i.test(copy.detected_industry) ? '' : copy.detected_industry.toLowerCase();
  const location = /unconfirmed/i.test(copy.detected_location) ? '' : copy.detected_location;
  const usableOffer = label => label && !/^(?:services?|products?|contact|home|welcome|learn more)[.!?]?$/i.test(label);
  const offers = servicePages.map(page => ({page, label: content(page.content?.headline || page.title)}))
    .filter(item => usableOffer(item.label));
  const service = offers[0]?.label;
  const offerWords = [...terms(industry), ...terms(service || '')];
  const excludedWords = [...terms(copy.business_name || ''), ...terms(location)];
  const repeatedOfferWords = terms(headline).filter(word => !excludedWords.includes(word) &&
    terms([title, description, intro].join(' ')).includes(word));
  const directWording = /\b(?:repairs?|installations?|cleaning|design|classes|rentals|consulting|care|packages|photography|tours|software|catering|subscriptions|workshops|accounting|insurance|logistics)\b/i;
  const headlineNamesOffer = Boolean(headline && (offerWords.length
    ? containsTerm(headline, offerWords) : directWording.test(headline) || new Set(repeatedOfferWords).size >= 2));
  const introNamesOffer = Boolean(intro && containsTerm(intro, offerWords));
  const clearOffer = headlineNamesOffer || (!headline && introNamesOffer);
  const topic = industry || service || '';
  const localTopic = topic && location && !topic.toLowerCase().includes(location.toLowerCase()) ? topic + ' in ' + location : topic;
  const verifiedActions = homepage.actions?.filter(action => action.kind === 'call' ||
    action.httpStatus >= 200 && action.httpStatus < 400) || [];
  const action = verifiedActions[0] || homepage.actions?.find(item => !(item.httpStatus >= 400));
  const actionLabel = content(action?.label);
  const brokenOffer = offers.flatMap(({page, label}) => (page.actions || [])
    .filter(action => ['booking', 'quote', 'ordering'].includes(action.kind) && action.httpStatus >= 400)
    .map(action => ({label, action})))[0];
  const specificActions = foundations.cta_signals.filter(kind => ['call', 'booking', 'quote', 'ordering'].includes(kind));
  const specificSchema = foundations.json_ld_types.map(type => type.split('/').at(-1))
    .filter(type => /^[A-Z]/.test(type) && !nonSpecificTypes.has(type));
  const searchBlock = foundations.has_noindex || foundations.googlebot_status === 'blocked' ||
    foundations.ai_bot_blocks?.some(bot => ['OAI-SearchBot', 'PerplexityBot'].includes(bot));
  const strong = clearOffer && specificActions.length && verifiedActions.length && (foundations.ga4_detected || foundations.tag_manager_detected) && foundations.public_lead_event &&
    specificSchema.length && ['metadata', 'crawl', 'conversion'].every(key => checks.get(key)?.status === 'found');
  const measured = foundations.ga4_detected || foundations.tag_manager_detected;
  const rawScore = 3.4 + (headlineNamesOffer ? 1.55 : introNamesOffer ? 0.9 : headline ? 0.4 : 0) +
    (verifiedActions.length ? 1.35 : foundations.cta_signals.length ? 0.65 : 0) + (measured ? 0.75 : foundations.ga4_or_tag ? 0.35 : 0) +
    (specificSchema.length ? 0.95 : foundations.json_ld_types.length ? 0.35 : 0) +
    (title && description && foundations.canonical_status === 'self' ? 0.75 : title || description ? 0.35 : 0) +
    (checks.get('crawl')?.status === 'found' ? 1.05 : 0.2) + (location && topic ? 0.45 : 0);
  const materialGap = !clearOffer || !measured || !foundations.public_lead_event || !specificSchema.length ||
    !verifiedActions.length || foundations.failed_cta_count > 0 || Boolean(brokenOffer);
  const cap = searchBlock ? 6.4 : materialGap ? 7.5 : strong ? 9.5 : 8.2;
  const score = strong && creditedBuild && !searchBlock && !brokenOffer ? Math.max(9.5, Math.min(9.8, rawScore + 0.3)) : Math.min(cap, rawScore);

  const win = (title, detail) => ({title, detail});
  const wins = [
    headlineNamesOffer && win('The offer is visible', `“${headline}” tells visitors what they can get from this business.`),
    actionLabel && win('Customers have a next step', `The page gives visitors “${actionLabel}” as a way to act.`),
    foundations.ga4_or_tag && win('A measurement tag is present', 'The page has a Google tag. Actual visits and lead counts still need to be checked in the account.'),
    specificSchema.length > 0 && win('Search tools have labeled details', 'The page publishes machine-readable information beyond a basic site or page label.'),
    title && checks.get('crawl')?.status === 'found' && win('Search tools have an entry point', `The scan found the title “${title}” and saw no rule blocking the checked search crawlers.`),
    description && win('The page has a search description', `The published description reads “${description}”`),
  ].filter(Boolean).slice(0, 3);

  const challenge = (fix_id, title, evidence, why_it_matters) => ({fix_id, title, evidence, why_it_matters});
  const headingGap = !clearOffer && (topic || !headline) && challenge('hero_headline', 'Connect the headline to the offer',
    headline && topic ? `The headline says “${headline}”. The inspected copy points to ${topic}, but the headline never names it.` :
      'The scanner could not find a homepage headline that names the offer.',
    'A buyer who already knows what they need has to keep looking before deciding whether to contact you.');
  const crawlGap = checks.get('crawl')?.fix && challenge('crawl', searchBlock ? 'Check whether this page should be discoverable' : 'Verify how search tools reach this page',
    checks.get('crawl').detail, searchBlock ? 'An unintended restriction can prevent eligible search tools from finding the page or showing it to customers.' :
      'Confirming access helps you tell a discovery problem from a page that simply needs clearer information.');
  const brokenActionLabel = content(foundations.failed_cta_labels?.[0] || brokenOffer?.action.label);
  const brokenActionNote = brokenActionLabel ?
    `“${brokenActionLabel}”${!foundations.failed_cta_count && brokenOffer ? ` on the “${brokenOffer.label}” page` : ''} leads to a page that returned an error.` : '';
  const conversionGap = (checks.get('conversion')?.fix || brokenOffer) && challenge('conversion',
    brokenActionNote ? 'Repair the inquiry path' : 'Make the next step obvious',
    brokenActionNote || checks.get('conversion').detail,
    'Customers who are ready to act need a working way to call, request a quote, or book.');
  const schemaGap = !specificSchema.length || checks.get('metadata')?.fix;
  const metadataGap = schemaGap && challenge('metadata', specificSchema.length ? 'Tighten the page’s search description' : 'Label the offer for search tools',
    !specificSchema.length && foundations.json_ld_types.length ? 'The page publishes labeled information, but the inspected markup doesn’t identify a specific service, product, event, or local business type.' : checks.get('metadata').detail,
    'A clearer description of the offer gives search tools more useful information when matching it to a specific request.');
  const missingMeasurement = checks.get('tracking')?.fix;
  const trackingGap = (missingMeasurement || foundations.ga4_or_tag && !foundations.public_lead_event && actionLabel) &&
    challenge('tracking', 'Find out which visits turn into leads',
      missingMeasurement ? [checks.get('tracking').detail, actionLabel && `One action to test is “${actionLabel}”.`].filter(Boolean).join(' ') :
        `A Google tag is visible and the page offers “${actionLabel}”. The public scan cannot verify whether that action is counted as a lead.`,
    'When you can count completed customer actions, you can see which pages and campaigns deliver inquiries.');

  const challenges = [searchBlock && crawlGap, brokenActionNote && conversionGap,
    headingGap, conversionGap, metadataGap, trackingGap, crawlGap].filter(Boolean);
  const priorities = challenges.filter((item, index) => challenges.findIndex(other => other.fix_id === item.fix_id) === index).slice(0, 3);
  const accessible = !searchBlock && foundations.canonical_status === 'self' && checks.get('crawl')?.status === 'found';
  const clearDiscovery = accessible && clearOffer && Boolean(title && description && specificSchema.length);
  const workingContact = Boolean(verifiedActions.length && !foundations.failed_cta_count);
  const buyerKind = ['booking', 'quote', 'ordering'].find(kind => specificActions.includes(kind));
  const buyerAction = {booking: 'book', quote: 'get a quote for', ordering: 'order'}[buyerKind] || 'contact a business about';
  const matchingAction = buyerKind ? verifiedActions.find(item => item.kind === buyerKind) : verifiedActions[0];
  const query = (text, supported, evidence) => ({text, fit: supported ? 'strong' : 'needs_signals', evidence});
  const offerName = (topic || (headlineNamesOffer ? headline : '')).replace(/[.!?]+$/, '');
  const primaryQuery = (localTopic || offerName).replace(/[.!?]+$/, '');
  const namedBusiness = copy.business_name && !/^[^\s]+\.[a-z]{2,}$/i.test(copy.business_name);
  const publicContext = [homepage, ...offers.map(item => item.page)].map(page => page.raw?.context || {});
  const firstStatement = key => publicContext.flatMap(context => context[key] || []).map(item => content(item.text)).find(Boolean);
  const hours = firstStatement('availability');
  const coverage = firstStatement('coverage');
  const followup = firstStatement('followup');
  const distinctOffer = offers.find(item => terms(item.label).some(word => !terms(offerName + ' ' + location).includes(word)));
  const priceMentioned = [intro, ...offers.map(item => content(item.page.content?.intro))]
    .some(text => /\$\s*\d|\b(?:pricing|rates) (?:start|from)\b/i.test(text));
  const discoveryNote = searchBlock ? 'Search restrictions can keep this page out of results.' :
    clearDiscovery ? 'The headline and search description name the offer, and the page gives search tools labeled details.' :
      !clearOffer ? 'Put the service name in the main heading so people can recognize the offer quickly.' :
        'Clearer search descriptions, business details, or page access would give this topic better support.';
  const queryRows = [
    namedBusiness && query(`${copy.business_name} contact`, accessible && workingContact,
      workingContact ? `“${actionLabel}” gives people who know your name a direct next step.` : 'Make the contact options easy to spot and check that they work.'),
    primaryQuery && query(primaryQuery, clearDiscovery, discoveryNote),
    distinctOffer && query(distinctOffer.label.replace(/[.!?]+$/, ''), clearDiscovery &&
      Boolean(distinctOffer.page.content?.intro && !brokenOffer),
      brokenOffer?.label === distinctOffer.label ? brokenActionNote : distinctOffer.page.content?.intro ? 'A dedicated page explains this service in more detail.' : 'Give this service a specific description and an obvious next step.'),
    offerName && query(`How do I ${buyerAction} ${offerName}?`, clearDiscovery && Boolean(matchingAction) && !brokenOffer,
      matchingAction && !brokenOffer ? `“${content(matchingAction.label)}” gives buyers a direct route to act.` : 'Put a working link for this action on the page that explains the offer.'),
    offerName && location && query(`What areas do you serve around ${location}?`, clearDiscovery && Boolean(coverage),
      coverage ? `The page spells out your coverage: “${coverage}”` : 'List the towns or areas you actually serve so buyers can check whether you cover them.'),
    offerName && query(`When can I reach someone about ${offerName}?`, clearDiscovery && Boolean(hours),
      hours ? `Customers can check availability in this line: “${hours}”` : 'Publish your hours or availability so people know when to get in touch.'),
    offerName && query(`What happens after I inquire about ${offerName}?`, clearDiscovery && Boolean(followup),
      followup ? `The page sets this expectation: “${followup}”` : 'Explain what happens after a message or call, such as a callback or an estimate.'),
    offerName && query(`How much does ${offerName} cost?`, clearDiscovery && priceMentioned,
      priceMentioned ? 'The page gives buyers a starting point for comparing prices.' : 'If you quote each job individually, explain what affects the price and how to request an estimate.'),
  ].filter(Boolean);
  const uniqueQueries = [...new Map(queryRows.map(item => [item.text.toLowerCase(), item])).values()];
  const leading = priorities[0];
  const bottlenecks = {
    hero_headline: headline && localTopic ? `The headline “${headline}” leaves buyers to work out that the site offers ${localTopic}.` : 'The homepage does not clearly name the offer.',
    conversion: brokenActionNote
      ? brokenActionNote + ' Fix that path before sending it more traffic.'
      : 'The homepage explains the offer without giving visitors a clear way to call, book, or inquire.',
    crawl: foundations.has_noindex ? 'The homepage asks search engines to leave it out of results.'
      : foundations.googlebot_status === 'blocked' ? 'The site’s crawler rules block Google from the homepage.'
        : searchBlock ? 'The site’s crawler rules block an AI search crawler from the homepage.'
          : checks.get('crawl')?.detail,
    metadata: foundations.canonical_status === 'review'
      ? 'The homepage names a different or unreadable preferred address, which can send search tools to the wrong page.'
      : !specificSchema.length ? 'Search tools have the page copy, but no labeled details identifying a specific service, product, event, or local business.'
        : !description ? 'The homepage has no search description to explain the offer before someone clicks.'
          : metadataGap?.evidence,
    tracking: actionLabel ? `“${actionLabel}” is a clear next step, but public tracking code does not show whether it counts as a lead.`
      : 'Without visible lead tracking, it is harder to tell which visits turn into inquiries.',
  };
  return {
    clarity_score: Math.round(score * 10) / 10,
    clear_offer: clearOffer,
    summary: bottlenecks[leading?.fix_id] || (clearOffer
      ? 'Buyers can identify the offer and take a clear next step.'
      : 'The scan could not verify a clear primary offer.'),
    green_light_wins: wins,
    under_the_hood_challenges: priorities,
    queries: uniqueQueries,
  };
}

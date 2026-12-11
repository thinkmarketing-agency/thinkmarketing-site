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
  const buyerOffer = /\b(?:events?|parties|private |corporate |group |packages?|rentals?|installations?|repairs?|appointments?|tours?|catering|workshops?|emergency|maintenance|memberships?)\b/i;
  const pageOffer = offers.find(item => buyerOffer.test(item.label) && terms(item.label).some(word => !terms(headline).includes(word)) &&
    !item.page.actions?.some(action => !['contact', 'email'].includes(action.kind) && (action.kind === 'call' || action.httpStatus >= 200 && action.httpStatus < 400)));
  const homepageOffer = [...(homepage.content?.subheadings || []), ...(homepage.content?.navigation || []),
    ...(homepage.raw?.navigationLinks || []).map(link => link.label)].map(content)
    .find(label => usableOffer(label) && buyerOffer.test(label) && terms(label).some(word => !terms(headline).includes(word)) &&
      !offers.some(item => containsTerm(item.label, terms(label))) &&
      !homepage.actions?.some(action => containsTerm(content(action.label), terms(label)) &&
        (action.kind === 'call' || action.httpStatus >= 200 && action.httpStatus < 400)));
  const secondaryOffer = pageOffer?.label || homepageOffer;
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
    !verifiedActions.length || foundations.failed_cta_count > 0;
  const cap = searchBlock ? 6.4 : materialGap ? 7.5 : secondaryOffer ? 8.2 : strong ? 9.5 : 8.2;
  const score = strong && creditedBuild && !searchBlock && !secondaryOffer ? Math.max(9.5, Math.min(9.8, rawScore + 0.3)) : Math.min(cap, rawScore);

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
  const conversionGap = checks.get('conversion')?.fix && challenge('conversion', foundations.failed_cta_count ? 'Repair the handoff from interest to inquiry' : 'Make the next step obvious',
    foundations.failed_cta_labels?.length ? `The scan followed “${foundations.failed_cta_labels[0]}” and the destination returned an error.` : checks.get('conversion').detail,
    'Customers who are ready to act need a working way to call, request a quote, or book.');
  const secondaryGap = secondaryOffer && challenge('metadata', 'Give the secondary offer its own next step',
    `The scan found “${secondaryOffer}” ${pageOffer ? 'on a sampled offer page' : 'under the main homepage copy'}, but could not verify a dedicated way to book or request it.`,
    'A buyer searching for this specific offer needs to know what is available and how to ask for it. Search tools need those same details to answer confidently.');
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

  const challenges = [searchBlock && crawlGap, foundations.failed_cta_count > 0 && conversionGap,
    headingGap, conversionGap, secondaryGap, metadataGap, trackingGap, crawlGap].filter(Boolean);
  const priorities = challenges.filter((item, index) => challenges.findIndex(other => other.fix_id === item.fix_id) === index).slice(0, 3);
  const indexed = !searchBlock && foundations.canonical_status === 'self' && checks.get('crawl')?.status === 'found';
  const clearDiscovery = indexed && clearOffer && Boolean(title && description && specificSchema.length);
  const workingContact = Boolean(verifiedActions.length && !foundations.failed_cta_count);
  const offerDetails = [intro, ...offers.map(item => content(item.page.content?.intro))].some(value => value.split(/\s+/).length >= 8);
  const buyerKind = ['booking', 'quote', 'ordering'].find(kind => specificActions.includes(kind));
  const buyerAction = {booking: 'book', quote: 'get a quote for', ordering: 'order'}[buyerKind] || 'ask about';
  const matchingAction = buyerKind ? verifiedActions.find(item => item.kind === buyerKind) : action;
  const supportedAction = workingContact && Boolean(matchingAction);
  const followup = [...(homepage.raw?.context?.followup || []),
    ...offers.flatMap(item => item.page.raw?.context?.followup || [])].find(item => content(item.text));
  const query = (text, supported, evidence) => ({text, fit: supported ? 'strong' : 'needs_signals', evidence});
  const offerName = localTopic || (headlineNamesOffer ? headline.replace(/[.!?]+$/, '') : '');
  const namedBusiness = copy.business_name && !/^[^\s]+\.[a-z]{2,}$/i.test(copy.business_name);
  const contactQuery = namedBusiness && query(`How do I contact ${copy.business_name}?`, clearDiscovery && workingContact,
    workingContact ? `The scan found a working next step: “${actionLabel}”.` : 'The scan did not verify a working contact path.');
  const discoveryEvidence = searchBlock ? 'The scan found a search access restriction.' :
    clearDiscovery ? 'The offer is clear in the copy, with supporting page metadata and structured details.' :
      headingGap?.evidence || metadataGap?.evidence || 'The scan could not verify all the information or access signals supporting this topic.';
  const primaryQueries = offerName ? [
    query(offerName, clearDiscovery, discoveryEvidence),
    query(`Who offers ${offerName}?`, clearDiscovery, discoveryEvidence),
    query(`Where can I find information about ${offerName}?`, clearDiscovery && offerDetails, offerDetails ? discoveryEvidence : 'The scan did not verify a clear description of what is included.'),
    query(`How can I ${buyerAction} ${offerName}?`, clearDiscovery && supportedAction,
      supportedAction ? `The scan verified “${content(matchingAction.label)}” as an available next step.` : 'The scan did not verify a working path for this specific action.'),
    ...(location && topic ? [
      query(`${topic} ${location}`, clearDiscovery, discoveryEvidence),
      query(`Can you recommend a business for ${offerName} that I can contact?`, clearDiscovery && workingContact, 'A recommendation needs both clear offer details and a way to reach the business.'),
    ] : [
      query(`${offerName} contact options`, clearDiscovery && workingContact, 'The next step should be visible on the page that explains the offer.'),
      query(`Which business can explain my options for ${offerName}?`, clearDiscovery && offerDetails, 'The page needs enough detail to help a buyer decide what to ask for.'),
    ]),
    query(`What should I expect when I ask about ${offerName}?`, clearDiscovery && Boolean(followup),
      followup ? `The page says “${content(followup.text)}”.` : 'The scan did not verify what happens after a first inquiry.'),
  ] : [];
  const secondaryQueries = secondaryOffer ? [
    query(secondaryOffer + (location && !secondaryOffer.toLowerCase().includes(location.toLowerCase()) ? ' ' + location : ''), false,
      secondaryGap.evidence),
    query(`How do I request ${secondaryOffer}?`, false, 'The scan could not verify a dedicated request or booking path.'),
  ] : [];
  const uniqueQueries = [...new Map([contactQuery, ...primaryQueries, ...secondaryQueries].filter(Boolean)
    .map(item => [item.text.toLowerCase(), item])).values()].slice(0, 10);
  const leading = priorities[0];
  const bottlenecks = {
    hero_headline: headline && localTopic ? `The headline “${headline}” leaves buyers to work out that the site offers ${localTopic}.` : 'The homepage does not clearly name the offer.',
    conversion: foundations.failed_cta_count
      ? 'A linked customer action returned an error, so fixing the inquiry path comes first.'
      : 'The homepage explains the offer without giving visitors a clear way to call, book, or inquire.',
    crawl: searchBlock ? 'A search restriction could keep this page from reaching customers.'
      : 'Search access needs verification before visibility work can be scoped.',
    metadata: secondaryGap && leading === secondaryGap ? `${clearOffer ? 'The main offer is clear, but ' : ''}the scan couldn’t verify how to request “${secondaryOffer}”.` :
      'Search tools need clearer information about what customers can get from this page.',
    tracking: actionLabel ? `The scan found “${actionLabel}” but couldn’t verify that it counts as a lead.` :
      'The public scan couldn’t verify which visits turn into inquiries.',
  };
  return {
    clarity_score: Math.round(score * 10) / 10,
    clear_offer: clearOffer,
    summary: bottlenecks[leading?.fix_id] || (clearOffer
      ? 'The main offer is clear and the scan found no material bottleneck.'
      : 'The scan could not verify a clear primary offer.'),
    green_light_wins: wins,
    under_the_hood_challenges: priorities,
    queries: uniqueQueries,
  };
}

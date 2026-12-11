import {plainXrayCopy} from '../assets/toolbox-xray-copy.mjs';

const nonSpecificTypes = new Set(['WebSite', 'WebPage', 'CollectionPage', 'BreadcrumbList', 'ImageObject', 'Person', 'Article', 'BlogPosting', 'PostalAddress', 'Organization', 'FAQPage', 'Question', 'Answer', 'Thing', 'Brand', 'Place', 'ContactPoint', 'ItemList', 'ListItem', 'CreativeWork']);
const terms = value => (value.toLowerCase().match(/[a-z0-9]+/g) || [])
  .filter(term => term.length > 3 && !['services', 'service', 'with', 'your', 'from', 'home', 'about', 'business', 'contact', 'learn'].includes(term))
  .map(term => term.replace(/(?:ing|ers|er|s)$/, ''));
const content = value => plainXrayCopy(value);
const containsTerm = (text, patterns) => terms(text).some(term => patterns.includes(term));

export function assessConsulting(copy, homepage, foundations, servicePages) {
  if (!homepage || !foundations) return {
    clarity_score: null,
    clear_offer: false,
    core_bottleneck: 'The scan could not read enough of this page to identify a bottleneck.',
    business_model_summary: 'The scan could not verify the offer or customer journey from this page.',
    green_light_wins: [],
    under_the_hood_challenges: [],
    search_and_ai_read: {currently_reads_as: 'There was too little readable evidence to assess search alignment.', likely_ranks_for: [], untapped_opportunities: []},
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
  const headlineNamesOffer = Boolean(headline && (offerWords.length
    ? containsTerm(headline, offerWords) : /\b(?:repair|installation|cleaning|design|classes|rentals|consulting|care|packages|photography|tours)\b/i.test(headline)));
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
  const strong = clearOffer && specificActions.length && verifiedActions.length && (foundations.ga4_detected || foundations.tag_manager_detected) &&
    specificSchema.length && ['metadata', 'crawl', 'conversion'].every(key => checks.get(key)?.status === 'found');
  const measured = foundations.ga4_detected || foundations.tag_manager_detected;
  const rawScore = 3.4 + (headlineNamesOffer ? 1.55 : introNamesOffer ? 0.9 : headline ? 0.4 : 0) +
    (verifiedActions.length ? 1.35 : foundations.cta_signals.length ? 0.65 : 0) + (measured ? 0.75 : foundations.ga4_or_tag ? 0.35 : 0) +
    (specificSchema.length ? 0.95 : foundations.json_ld_types.length ? 0.35 : 0) +
    (title && description && foundations.canonical_status === 'self' ? 0.75 : title || description ? 0.35 : 0) +
    (checks.get('crawl')?.status === 'found' ? 1.05 : 0.2) + (location && topic ? 0.45 : 0);
  const blindSpots = [!measured, !specificSchema.length, !verifiedActions.length,
    checks.get('crawl')?.status !== 'found'].filter(Boolean).length;
  const cap = searchBlock ? 6.4 : foundations.failed_cta_count ? 7.5 :
    !clearOffer || blindSpots >= 2 ? 7.5 : secondaryOffer ? 8.2 : strong ? 9.5 : 8.4;
  const score = strong && foundations.is_think_built && !searchBlock && !secondaryOffer ? Math.max(9.5, Math.min(9.8, rawScore + 0.3)) : Math.min(cap, rawScore);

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
  const readsAs = headlineNamesOffer ? `The first headline directly presents “${headline}”.` :
    headline && localTopic ? `The headline reads “${headline}”, while the rest of the page suggests ${localTopic}.` :
      title ? `The clearest label in the inspected page is its title, “${title}”.` : 'The scanned copy does not clearly name the offer.';
  const suppliedTopic = localTopic || (headlineNamesOffer ? headline : '');
  const supportedOffers = offers.filter(item => item.label !== secondaryOffer &&
    item.page.actions?.some(action => action.kind === 'call' || action.httpStatus >= 200 && action.httpStatus < 400)).map(item => item.label);
  const alignedTopics = [...new Set([suppliedTopic, ...supportedOffers].filter(Boolean))].slice(0, 3);
  const purchaseTopic = service ? service.toLowerCase().replace(/[.!?]+$/, '') : localTopic;
  const locationSuffix = location && secondaryOffer && !secondaryOffer.toLowerCase().includes(location.toLowerCase()) ? ' in ' + location : '';
  const opportunities = [
    secondaryGap && {fix_id: 'metadata', question: `How can I ask about “${secondaryOffer}”${locationSuffix}?`,
      detail: 'Put the offer details and a direct request option together.',
      current_answer: `The site mentions “${secondaryOffer}”, but this scan could not verify how to request it.`,
      improved_answer: `With a dedicated request path, the site could explain “${secondaryOffer}” and send buyers straight to the right contact or booking option.`},
    headingGap && localTopic && {fix_id: 'hero_headline', question: `Where can I find ${localTopic}?`,
      detail: 'Name the offer on the first screen so this question has an immediate answer.',
      current_answer: headline ? `The page says “${headline}” first. The offer comes into focus only in the supporting copy.` : 'The site does not open with a heading that identifies the offer.',
      improved_answer: `An opening line that names ${localTopic} would give this question a direct answer.`},
    conversionGap && purchaseTopic && {fix_id: 'conversion', question: `How can I ask about ${purchaseTopic}?`,
      detail: 'Give buyers a working next step from the page that explains the offer.',
      current_answer: conversionGap.evidence,
      improved_answer: `A working contact or booking option on the offer page would give buyers a clear way to ask about ${purchaseTopic}.`},
    metadataGap && purchaseTopic && !secondaryGap && {fix_id: 'metadata', question: `Who offers ${purchaseTopic}?`,
      detail: 'Describe this offer clearly and give search tools labeled business details.',
      current_answer: metadataGap.evidence,
      improved_answer: `Clear search copy and labeled business details could help a search tool connect this page to ${purchaseTopic}.`},
    searchBlock && localTopic && {fix_id: 'crawl', question: `Which business offers ${localTopic}?`,
      detail: 'Review the search restrictions before expecting this page to appear for the query.',
      current_answer: 'The scan found a restriction that may prevent this page from being used in search.',
      improved_answer: 'If the restriction is unintended and corrected, search tools could consider the offer on this page.'},
  ].filter(Boolean).slice(0, 3);
  const leading = priorities[0];
  const bottlenecks = {
    hero_headline: headingGap?.evidence,
    conversion: foundations.failed_cta_count
      ? 'The site gives interested customers a next step, but a linked action returned an error. Fixing that path takes priority over adding more traffic.'
      : 'Visitors need a clearer next step from the page that explains the offer. The scan could not verify a distinct call, quote, booking, or contact action.',
    crawl: searchBlock ? 'A search restriction is in the way. Check whether the page is meant to be discoverable before investing in new copy or visibility work.'
      : 'Search access is the first thing to verify. The scan found incomplete or restricted crawler signals.',
    metadata: secondaryGap && leading === secondaryGap ? `${clearOffer ? 'The main offer is clear. ' : ''}${secondaryGap.evidence}` :
      'The offer needs clearer information for search tools. The scan found gaps in how the page describes or labels what customers can get.',
    tracking: actionLabel ? `The site asks customers to use “${actionLabel}”. The scan could not confirm that this action is counted as a lead.` :
      'The first measurement gap is knowing which visits turn into inquiries. The public scan could not verify lead tracking.',
  };
  return {
    clarity_score: Math.round(score * 10) / 10,
    clear_offer: clearOffer,
    core_bottleneck: bottlenecks[leading?.fix_id] || (clearOffer
      ? 'The scan found a clear main offer and no specific bottleneck it could verify.'
      : 'The scan could not verify a clear primary offer.'),
    business_model_summary: localTopic ? [`${copy.business_name} presents ${localTopic}.`, actionLabel && `The page sends interested customers to “${actionLabel}”.`].filter(Boolean).join(' ') :
      intro || description || readsAs,
    green_light_wins: wins,
    under_the_hood_challenges: priorities,
    search_and_ai_read: {currently_reads_as: readsAs, likely_ranks_for: alignedTopics, untapped_opportunities: opportunities},
  };
}

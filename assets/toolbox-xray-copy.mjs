const bracketed = /[\[\]]/;
const genericHeading = /^(?:home(?:page)?|welcome(?: to (?:our (?:site|website)|home))?|untitled|services|our services|coming soon|just a moment|access denied|attention required|page not found)[.!]?$/i;
const instructions = /^(?:describe what|insert |add your |write (?:a|your) |enter your |your business name|your service area|your headline)/i;

export function plainXrayCopy(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/\[[^\[\]]*\]/g, '').replace(/[\[\]]/g, '').replace(/\s+/g, ' ').trim();
  return text && !instructions.test(text) ? text : fallback;
}

const offers = [
  [/\bplumb(?:ing|ers?)\b/i, 'Plumbing', 'Plumbing services', 'Request Plumbing Service'],
  [/\b(?:HVAC|heating and cooling|air conditioning)\b/i, 'Heating and cooling', 'Heating and cooling services', 'Request Service'],
  [/\b(?:electricians?|electrical(?: services| work))\b/i, 'Electrical services', 'Electrical services', 'Request Electrical Service'],
  [/\broof(?:ing|ers?)\b/i, 'Roofing', 'Roofing services', 'Request a Roofing Estimate'],
  [/\b(?:landscap(?:ing|ers?)|lawn care)\b/i, 'Landscaping', 'Landscaping services', 'Request an Estimate'],
  [/\b(?:cleaning services|house cleaning|commercial cleaning)\b/i, 'Cleaning', 'Cleaning services', 'Ask About Cleaning'],
  [/\b(?:dentists?|dentistry|dental care)\b/i, 'Dental care', 'Dental care', 'Request an Appointment'],
  [/\b(?:veterinar(?:y|ians?)|animal hospital)\b/i, 'Veterinary care', 'Veterinary care', 'Request an Appointment'],
  [/\b(?:photograph(?:y|ers?))\b/i, 'Photography', 'Photography services', 'Ask About Availability'],
  [/\b(?:restaurants?|dining room|food menu)\b/i, 'Dining', 'Food and dining', 'Explore the Menu'],
];

function serviceArea(page, samples) {
  const names = [
    ...samples,
    ...(page?.raw?.context?.coverage || []).map(item => plainXrayCopy(item.text)),
  ];
  const place = '(?:[A-Z][a-z]+(?:[-’\'][A-Z]?[a-z]+)?)(?: (?:[A-Z][a-z]+(?:[-’\'][A-Z]?[a-z]+)?)){0,2}';
  const locationPattern = new RegExp('(?:[Ii]n |[Ss]erving |[Ww]e serve |[Tt]hroughout |[Bb]ased in )(?:the )?(' +
    place + '(?:, (?:[A-Z]{2}\\b|' + place + '))?)');
  for (const text of names) {
    const match = text.match(locationPattern)?.[1];
    const location = match?.split(/ (?:Since|For|With|And|Call|Today|Contact|Service[s]?)\b/)[0];
    if (location && !/\b(?:Homeowners|Customers|Families|Businesses|Our|Your|Home|Find|Explore|Request|Welcome)\b/i.test(location)) return location;
  }
  return plainXrayCopy(page?.raw?.offices?.[0]?.role).replace(/ office$/i, '');
}

function usable(value) {
  return typeof value === 'string' && !bracketed.test(value) && plainXrayCopy(value) !== '';
}

export function inferXrayCopy(pages, overview, hints = {}) {
  const page = pages.find(item => item.url === overview.homepageUrl) || pages.find(item => item.url === overview.loadedUrl);
  const host = new URL(overview.homepageUrl || overview.loadedUrl || overview.requestedUrl).hostname.replace(/^www\./, '');
  const {headline: rawHeadline, intro: rawIntro} = page?.content || {};
  const title = plainXrayCopy(page?.title);
  const h1 = plainXrayCopy(rawHeadline);
  const intro = plainXrayCopy(rawIntro);
  const description = plainXrayCopy(page?.raw?.metaDescription);
  const samples = [h1, title, intro, description,
    ...(page?.raw?.mainExcerpts || []).slice(0, 12).map(item => plainXrayCopy(item.text)),
    ...pages.filter(item => item.group === 'Services & products').slice(0, 4)
      .map(item => plainXrayCopy(item.content?.headline || item.title))];
  const evidence = samples.join(' ');
  const titleParts = title.split(/\s*[|·–—]\s*|\s+-\s+/).map(part => part.replace(/\s+since \d{4}\b.*$/i, '').trim())
    .filter(part => part && part.length <= 55 && !genericHeading.test(part) && !/\b(?:services? in|serving|near me)\b/i.test(part));
  const offer = samples.map(text => offers.find(([pattern]) => pattern.test(text))).find(Boolean);
  const brand = plainXrayCopy(page?.raw?.siteName) ||
    (usable(hints.business_name) && evidence.toLowerCase().includes(hints.business_name.toLowerCase()) ? hints.business_name.trim() : '') ||
    titleParts.find(part => evidence.toLowerCase().split(part.toLowerCase()).length > 2 &&
      (!offer || !offer[0].test(part.split(' ')[0]))) || titleParts[0] || host;
  const statedLocation = usable(hints.detected_location) &&
    !/\b(?:unconfirmed|unknown|unspecified)\b/i.test(hints.detected_location) &&
    evidence.toLowerCase().includes(hints.detected_location.toLowerCase()) ? hints.detected_location.trim() : '';
  const location = statedLocation || serviceArea(page, samples);
  const original = h1 || title || 'Homepage headline unavailable';
  const businessName = brand.slice(0, 120);
  const existingAction = (page?.raw?.mainLinks || []).map(link => plainXrayCopy(link.label))
    .find(label => /^(?:book|schedule|request|reserve|shop|view (?:our )?menu)\b/i.test(label) && label.length <= 32);
  const cta = offer?.[3] || existingAction || 'Get in Touch';
  const offerTitle = offer?.[2];
  const scope = offerTitle && location ? offerTitle + ' in ' + location : offerTitle;
  const serviceHeading = [h1, ...(page?.content?.subheadings || []).map(value => plainXrayCopy(value))]
    .find(value => value && value.length <= 100 && !genericHeading.test(value) &&
      /\b(?:services?|repairs?|installation|design|care|classes|lessons|products|appointments|tours|shop|supplies)\b/i.test(value));
  const headline = scope || serviceHeading || 'Get in touch with ' + businessName;
  const supportingCopy = [intro, description].find(value => value.length >= 28 && value.length <= 175 &&
    !genericHeading.test(value) && value.toLowerCase() !== headline.toLowerCase() &&
    (!offer || offer[0].test(value)));
  return {
    business_name: businessName,
    detected_industry: offer?.[1] || 'Industry unconfirmed',
    detected_location: location || 'Local service area unconfirmed',
    hero_rewrite: {
      current_headline_summary: original,
      upgraded_headline: headline,
      upgraded_subheadline: supportingCopy || (offerTitle
        ? 'Contact ' + businessName + ' to ask about ' + offerTitle.toLowerCase() + ' and availability.'
        : 'Contact ' + businessName + ' to ask about your options and next steps.'),
      upgraded_cta_text: cta,
    },
    ai_search_simulation: {
      query_example: scope ? 'Where can I find ' + scope.charAt(0).toLowerCase() + scope.slice(1) + '?' : 'What does ' + businessName + ' offer, and how can I get in touch?',
      current_ai_confidence: location && offer ? 'medium' : 'low',
      current_ai_snippet: 'I’d check what ' + businessName + ' offers and how to get in touch.',
      missing_signals: ['Main offer and service area', 'Verified customer proof'],
      upgraded_ai_snippet: scope ? businessName + ' offers ' + scope.charAt(0).toLowerCase() + scope.slice(1) + '. Contact the business about availability.'
        : 'Check ' + businessName + ' for details on what it offers and how to get in touch.',
    },
  };
}

export function repairXrayCopy(xray, pages, overview) {
  const fallback = inferXrayCopy(pages, overview, xray);
  const pick = (value, defaultValue) => usable(value) ? plainXrayCopy(value) : defaultValue;
  return {
    ...xray,
    business_name: pick(xray.business_name, fallback.business_name),
    detected_industry: pick(xray.detected_industry, fallback.detected_industry),
    detected_location: pick(xray.detected_location, fallback.detected_location),
    hero_rewrite: Object.fromEntries(Object.entries(fallback.hero_rewrite)
      .map(([key, value]) => [key, pick(xray.hero_rewrite?.[key], value)])),
    ai_search_simulation: {
      ...fallback.ai_search_simulation, ...xray.ai_search_simulation,
      ...Object.fromEntries(['query_example', 'current_ai_snippet', 'upgraded_ai_snippet']
        .map(key => [key, pick(xray.ai_search_simulation?.[key], fallback.ai_search_simulation[key])])),
      missing_signals: Array.isArray(xray.ai_search_simulation?.missing_signals)
        ? xray.ai_search_simulation.missing_signals.map((value, index) => pick(value, fallback.ai_search_simulation.missing_signals[index] || 'Clear next step'))
        : fallback.ai_search_simulation.missing_signals,
    },
  };
}

export function containsXrayBrackets(value) {
  if (typeof value === 'string') return bracketed.test(value);
  return Boolean(value && typeof value === 'object' && Object.values(value).some(containsXrayBrackets));
}

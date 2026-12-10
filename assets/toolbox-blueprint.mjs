import {estimate} from '../estimate-reference/estimator.mjs';

const maxQuotedPages = 10;

export const pageOptions = ['Services', 'About', 'Contact', 'Service areas', 'Gallery', 'FAQ', 'Menu', 'Shop'];
export const goalOptions = ['Receive inquiries', 'Explain my services', 'Get bookings', 'Take online orders', 'Sell products'];
export const capabilityOptions = [
  {id: 'form', title: 'Detailed estimate requests', detail: 'Ask customers for the details you need before you reply.'},
  {id: 'scheduling', title: 'Online booking calendar', detail: 'Let customers book with one staff member.'},
  {id: 'existing_embed', title: 'Connect an existing booking or ordering tool', detail: 'Use one ready-to-install tool you already pay for.'},
  {id: 'payment', title: 'Payments or deposits', detail: 'Offer fixed-price payment or deposit options.'},
  {id: 'analytics', title: 'See what brings in inquiries', detail: 'Measure visits and important actions, such as form submissions.'},
  {id: 'crm', title: 'Send inquiries to your customer records', detail: 'Connect new inquiries to a supported system you already use.'},
  {id: 'store', title: 'Sell products online', detail: 'Start with up to 10 products and standard shipping.'},
  {id: 'custom_integration', title: 'Connect other tools or request custom features', detail: 'Tell Jacob how the pieces need to work together.'},
];

export function quoteBlueprint(catalog, {pages, features, extraPages, goal}) {
  const selectedPages = ['Home', ...pages];
  const count = selectedPages.length + extraPages;
  const capabilities = capabilityOptions.filter(item => features.has(item.id));
  const items = new Map(catalog.items.map(item => [item.id, item]));
  const larger = count > maxQuotedPages;
  const additionalPages = Math.max(0, count - catalog.page_limit);
  const pageRate = items.get('page');
  const canPricePages = additionalPages === 0 || pageRate && pageRate.price_kind === 'fixed' && pageRate.available_for_new_projects !== false;
  const custom = [];
  if (larger) custom.push('Website with more than ' + maxQuotedPages + ' pages');
  else if (!canPricePages) custom.push('Pricing for additional pages');
  if (goal === 'Get bookings' && !features.has('scheduling') && !features.has('existing_embed')) custom.push('How customers should book');
  if (goal === 'Take online orders') custom.push('How customers should place orders');
  if ((pages.has('Shop') || goal === 'Sell products') && !features.has('store')) custom.push('What the shop needs to sell');

  const selections = [{id: 'essential', quantity: 1}];
  if (!larger && canPricePages && additionalPages) selections.push({id: 'page', quantity: additionalPages});
  for (const capability of capabilities) {
    const item = items.get(capability.id);
    if (item?.price_kind === 'custom' || !item || item.available_for_new_projects === false) {
      custom.push(capability.title);
    } else if (item.requires_any?.length && !item.requires_any.some(id => features.has(id) || id === 'essential')) {
      custom.push(capability.title + ' · confirm what it connects to');
    } else if (capability.id === 'existing_embed' && features.has('scheduling')) {
      custom.push('Confirm whether the existing tool and new calendar serve separate needs');
    } else if (capability.id === 'payment' && features.has('store')) {
      custom.push('Confirm whether standalone deposits are needed alongside store payments');
    } else {
      selections.push({id: capability.id, quantity: 1});
    }
  }

  const prices = !larger && canPricePages && items.has('essential') ? estimate(catalog, selections) : null;
  const estimateSummary = {
    status: prices ? (custom.length ? 'partial' : 'starting_at') : 'custom_quote',
    currency: 'USD',
    build_min: prices?.setup ?? null,
    monthly_min: prices?.monthly ?? null,
    items_to_scope: custom,
  };
  return {selectedPages, count, capabilities, prices, larger, estimateSummary};
}

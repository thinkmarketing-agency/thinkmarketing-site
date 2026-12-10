import {attrs} from './site-links.mjs';

export const platformNames = {
  wordpress: 'WordPress',
  squarespace: 'Squarespace',
  wix: 'Wix',
  shopify: 'Shopify',
  webflow: 'Webflow',
  custom: 'Platform unconfirmed',
};

export function detectPlatform({text = '', headers = {}} = {}) {
  const markup = text.replace(/<!--[\s\S]*?-->/g, '');
  const tags = markup.match(/<[a-z][^>]*>/gi) || [];
  const pageTags = tags.filter(tag => /^<(?:html|body|div|main|section|meta|script|link|img|source)\b/i.test(tag));
  const generators = pageTags
    .filter(tag => /^<meta\b/i.test(tag))
    .map(attrs)
    .filter(meta => meta.name?.toLowerCase() === 'generator')
    .map(meta => meta.content?.trim().toLowerCase() || '');
  const assetUrls = pageTags.filter(tag => /^<(?:script|link|img|source)\b/i.test(tag)).flatMap(tag => {
    const {src, href, srcset} = attrs(tag);
    return [src, href, ...(srcset || '').split(',').map(value => value.trim().split(/\s+/)[0])].filter(Boolean);
  });
  const hasAsset = pattern => assetUrls.some(url => pattern.test(url));
  const hasHost = hostname => assetUrls.some(value => {
    if (!/^(?:https?:)?\/\//i.test(value)) return false;
    try {
      const host = new URL(value, 'https://example.org').hostname;
      return host === hostname || host.endsWith('.' + hostname);
    } catch {
      return false;
    }
  });
  const scriptCode = [...markup.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(match => match[1]).join('\n');
  const header = name => Object.entries(headers).some(([key, value]) => key.toLowerCase() === name && Boolean(value));
  const declared = Object.keys(platformNames).find(id => id !== 'custom' &&
    generators.some(generator => generator === id || generator.startsWith(id + ' ')));
  const detected_platform = declared ||
    (header('x-wix-request-id') && 'wix') ||
    (pageTags.some(tag => /^<html\b/i.test(tag) && attrs(tag)['data-wf-site']) && 'webflow') ||
    (/\bShopify\.theme\s*=/i.test(scriptCode) && 'shopify') ||
    (/<!--\s*This is Squarespace\b/i.test(text) && 'squarespace') ||
    (hasAsset(/\/wp-(?:content|includes)\//i) && 'wordpress') ||
    (hasHost('static.squarespace.com') && 'squarespace') ||
    (hasHost('static.wixstatic.com') && 'wix') ||
    (hasHost('cdn.shopify.com') && 'shopify') ||
    (hasHost('website-files.com') && 'webflow') ||
    'custom';

  const has_page_builder = detected_platform === 'wordpress' && (
    hasAsset(/(?:\/|[-_.])(?:elementor|divi|wpbakery|js_composer)(?:\/|[-_.?])/i) ||
    pageTags.some(tag => /\b(?:data-elementor-type|elementor-[\w-]+|et_pb_[\w-]+|wpb_[\w-]+|wpbakery)\b/i.test(tag)) ||
    generators.some(generator => /^(?:elementor|divi|wpbakery)\b/i.test(generator))
  );
  return {detected_platform, has_page_builder};
}

const defaultCopy = {
  wordpress: ['Make the site easier to run',
    'Keep the parts that work for customers. If updates take too much time or money, compare what you pay today with a simpler setup before rebuilding.'],
  squarespace: ['Turn a tidy site into more inquiries',
    'Start with a clearer offer and a simpler way to get in touch. Improving the pages you have can keep costs predictable if the site still fits your needs.'],
  wix: ['Make it easier for visitors to get in touch',
    'Try a clearer first screen and a shorter path to an inquiry. You can usually test those changes within your current setup before paying for a move.'],
  shopify: ['Help more shoppers take the next step',
    'Clarify what you sell and why people should buy from you. Improving the storefront can preserve the checkout and order tools your team already uses.'],
  webflow: ['Put the next step front and center',
    'Build on the design you have by making key pages easier to scan and update. Compare the cost of those edits with a rebuild only if you need room to grow.'],
  custom: ['Start with what customers need to see',
    'A clearer offer and a simpler way to get in touch are good first steps. Confirm how the site is managed before budgeting for larger changes.'],
};

export function defaultPlatformInsight(platform) {
  const detected_platform = platform?.detected_platform ?? 'custom';
  const [headline, owner_takeaway] = defaultCopy[detected_platform];
  return {
    detected_platform, display_name: platformNames[detected_platform], headline, owner_takeaway,
    recommended_path: 'conversion_and_ai_upgrade',
  };
}

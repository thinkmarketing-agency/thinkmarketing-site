import {platformNames} from '../server/audit-platform.mjs';
import {allow, sameOrigin, body, json} from '../server/jasper.mjs';

const text = (value, max) => typeof value === 'string' && value.length <= max;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validPhone = phone => text(phone, 50) && /^[+0-9(). -]+$/.test(phone) && phone.replace(/\D/g, '').length >= 7;
const validAddress = address => text(address, 512) && URL.canParse(address) && ['http:', 'https:'].includes(new URL(address).protocol);
const validPlatform = platform => typeof platform === 'string' && Object.hasOwn(platformNames, platform);
const validFixes = fixes => Array.isArray(fixes) && fixes.length <= 12 && fixes.every(fix => fix && text(fix.id, 50) &&
  text(fix.title, 320) && text(fix.phase, 100) && (fix.reason === undefined || text(fix.reason, 320)) && (fix.starting_price === undefined || text(fix.starting_price, 100)));
const validHero = hero => hero && ['current_headline_summary', 'upgraded_headline', 'upgraded_subheadline', 'upgraded_cta_text']
  .every(key => text(hero[key], 320));
const validScore = score => score === null || Number.isFinite(score) && score >= 1 && score <= 10;
const validPath = path => ['full_modern_rebuild', 'conversion_and_ai_upgrade'].includes(path);

function validRoadmap(roadmap, email) {
  return validAddress(roadmap.scanned_url) && validScore(roadmap.clarity_score) &&
    (roadmap.detected_platform === undefined || validPlatform(roadmap.detected_platform)) &&
    (roadmap.recommended_path === undefined || validPath(roadmap.recommended_path)) &&
    validFixes(roadmap.selected_fixes) && validHero(roadmap.hero_rewrite) &&
    text(roadmap.note, 1000) && text(roadmap.phone, 50) && roadmap.email === email && JSON.stringify(roadmap).length <= 8192;
}

function validEstimate(estimate) {
  if (!estimate || estimate.currency !== 'USD' || !Array.isArray(estimate.items_to_scope) ||
      estimate.items_to_scope.length > 20 || !estimate.items_to_scope.every(item => text(item, 320))) return false;
  const numbers = [estimate.build_min, estimate.monthly_min];
  if (['custom_quote', 'no_selection'].includes(estimate.status)) return numbers.every(value => value === null);
  return ['starting_at', 'partial'].includes(estimate.status) &&
    numbers.every(value => Number.isSafeInteger(value) && value >= 0);
}

function validFoundations(foundation) {
  return foundation && (foundation.is_think_built === undefined || typeof foundation.is_think_built === 'boolean') &&
    (foundation.build_credit === undefined || foundation.build_credit === 'Built by Think Marketing') &&
    (foundation.checked_url === undefined || validAddress(foundation.checked_url)) &&
    Array.isArray(foundation.checks) && foundation.checks.length <= 4 && foundation.checks.every(check =>
      check && ['tracking', 'metadata', 'crawl', 'conversion'].includes(check.id) &&
      ['found', 'missing', 'attention'].includes(check.status) && text(check.title, 100) && text(check.detail, 1000));
}

function validBrief(brief, tool, email) {
  if (!brief || Array.isArray(brief) || !text(brief.name, 100) || !brief.name.trim() ||
      !text(brief.note, 1000) || !text(brief.phone, 50) || brief.phone && !validPhone(brief.phone) ||
      brief.email !== email || !email && !brief.phone || !validEstimate(brief.estimate) ||
      JSON.stringify(brief).length > 12000) return false;
  if (tool === 'audit') {
    return brief.starting_path === 'existing_website' && validAddress(brief.scanned_url) &&
      validPlatform(brief.detected_platform) && validFixes(brief.selected_fixes) &&
      (brief.under_the_hood === undefined || validFoundations(brief.under_the_hood)) &&
      (brief.hero_rewrite === undefined || validHero(brief.hero_rewrite) && validScore(brief.clarity_score)) &&
      (brief.recommended_path === undefined || validPath(brief.recommended_path)) &&
      (brief.rebuild_option === undefined || brief.detected_platform === 'wordpress' &&
        brief.recommended_path === 'full_modern_rebuild' && validEstimate(brief.rebuild_option)) &&
      (brief.additional_issue === undefined || text(brief.additional_issue, 320));
  }
  return brief.starting_path === 'new_website' && text(brief.business_name, 100) && text(brief.goal, 100) &&
    Array.isArray(brief.requested_pages) && brief.requested_pages.length <= 20 &&
    brief.requested_pages.every(page => text(page, 100)) &&
    Number.isInteger(brief.additional_pages) && brief.additional_pages >= 0 && brief.additional_pages <= 100 &&
    Array.isArray(brief.requested_capabilities) && brief.requested_capabilities.length <= 20 &&
    brief.requested_capabilities.every(item => item && text(item.id, 50) && text(item.title, 100));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, {error: 'Use POST.'});
  try {
    if (!sameOrigin(req)) return json(res, 403, {error: 'Open the Marketing Toolbox to send an inquiry.'});
  } catch {
    return json(res, 403, {error: 'Invalid origin.'});
  }
  if (!allow(req, 'toolbox-inquiry', 4)) {
    return json(res, 429, {error: 'Please try again later or use the contact page.'});
  }

  let data;
  try { data = await body(req, 48000); }
  catch { return json(res, 400, {error: 'Invalid request.'}); }
  const {email, summary, consent, companyWebsite, tool, roadmap, brief} = data || {};
  if (companyWebsite || consent !== true || !['audit', 'plan'].includes(tool) ||
      !text(email, 254) || (email ? !emailPattern.test(email) : brief === undefined) ||
      typeof summary !== 'string' || !summary.trim() || summary.length > 12000) {
    return json(res, 400, {error: 'Enter valid contact details and confirm that you want to share this result.'});
  }

  if (brief !== undefined && !validBrief(brief, tool, email)) {
    return json(res, 400, {error: 'Check your name and contact details, then try sending again.'});
  }
  if (roadmap !== undefined && (tool !== 'audit' || !roadmap || !validRoadmap(roadmap, email))) {
    return json(res, 400, {error: 'Your roadmap could not be read. Please scan your site again.'});
  }

  const from = process.env.TOOLBOX_FROM_EMAIL || process.env.JASPER_FROM_EMAIL;
  const to = process.env.TOOLBOX_TO_EMAIL || process.env.JASPER_TO_EMAIL || 'thinkmarketingbend@gmail.com';
  if (!process.env.RESEND_API_KEY || !from) {
    return json(res, 503, {error: 'Online delivery is unavailable. You can download your result and share it by email.'});
  }

  const attachment = brief ?? roadmap;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        from, to: [to], ...(email ? {reply_to: email} : {}),
        subject: tool === 'audit' ? 'Marketing Toolbox: website audit inquiry' : 'Marketing Toolbox: website plan inquiry',
        attachments: attachment ? [{
          filename: brief ? 'project-summary.json' : 'roadmap.json',
          content: Buffer.from(JSON.stringify(attachment, null, 2)).toString('base64'),
        }] : undefined,
        text: `${email ? 'Reply email: ' + email + '\n' : ''}${brief?.phone ? 'Phone: ' + brief.phone + '\n' : ''}\nVisitor-shared Toolbox result (preliminary):\n${summary}`,
      }),
    });
    if (response.ok) return json(res, 200, {ok: true});
  } catch {
    // Preserve the form in the browser if delivery fails.
  }
  return json(res, 503, {error: 'Your inquiry could not be sent. Your result is still here.'});
}

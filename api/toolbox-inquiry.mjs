import {allow, sameOrigin, body, json} from '../server/jasper.mjs';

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
  const {email, summary, consent, companyWebsite, tool} = data || {};
  if (companyWebsite || consent !== true || !['audit', 'plan'].includes(tool) ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof summary !== 'string' || !summary.trim() || summary.length > 12000) {
    return json(res, 400, {error: 'Enter a valid reply email and confirm that you want to share this result.'});
  }

  const from = process.env.TOOLBOX_FROM_EMAIL || process.env.JASPER_FROM_EMAIL;
  const to = process.env.TOOLBOX_TO_EMAIL || process.env.JASPER_TO_EMAIL || 'thinkmarketingbend@gmail.com';
  if (!process.env.RESEND_API_KEY || !from) {
    return json(res, 503, {error: 'Online delivery is unavailable. You can download your result and share it by email.'});
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        from, to: [to], reply_to: email,
        subject: tool === 'audit' ? 'Marketing Toolbox: website audit inquiry' : 'Marketing Toolbox: website plan inquiry',
        text: `Reply to: ${email}\n\nVisitor-shared Toolbox result (preliminary):\n${summary}`,
      }),
    });
    if (response.ok) return json(res, 200, {ok: true});
  } catch {
    // Preserve the form in the browser if delivery fails.
  }
  return json(res, 503, {error: 'Your inquiry could not be sent. Your result is still here.'});
}

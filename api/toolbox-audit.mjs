import {allow, sameOrigin, body, json} from '../server/jasper.mjs';
import {auditSite} from '../server/site-audit.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, {error: 'Use POST.'});
  try {
    if (!sameOrigin(req)) return json(res, 403, {error: 'Open the Marketing Toolbox to run a scan.'});
  } catch {
    return json(res, 403, {error: 'Invalid origin.'});
  }
  if (!allow(req, 'toolbox-audit', 8) || !allow({headers: {}}, 'toolbox-audit-total', 150)) {
    return json(res, 429, {error: 'The scan limit has been reached. Please try again later.'});
  }

  let target;
  let area = '';
  try {
    const {url, area: inputArea} = await body(req, 2048);
    if (typeof inputArea === 'string') area = inputArea.trim().slice(0, 100);
    if (typeof url !== 'string' || url.length > 512) throw Error();
    const input = url.trim();
    target = new URL(input.includes('://') ? input : 'https://' + input);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        target.port || !target.hostname.includes('.')) throw Error();
    // Scans inspect page content, without potentially private tracking or session parameters.
    target.search = '';
    target.hash = '';
  } catch {
    return json(res, 400, {error: 'Enter a public website address, such as example.com.'});
  }

  try {
    const report = await auditSite(target.href, AbortSignal.timeout(10000), undefined, {includeInventory: true, area});
    if (report.error) {
      return json(res, 422, {error: report.error, httpStatus: report.httpStatus});
    }
    return json(res, 200, {
      inventory: report.inventory,
      pages: report.siteReview.pages,
      unavailable: report.siteReview.unavailable,
      duplicateTitles: report.siteReview.duplicateTitles,
      robots: report.robots,
      sitemap: report.sitemap,
      crawl: report.grades.indexabilitySignals,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return json(res, 503, {error: 'The scan could not finish. Check the address or try again in a moment.'});
  }
}

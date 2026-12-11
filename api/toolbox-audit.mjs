import {detectPlatform} from '../server/audit-platform.mjs';
import {auditRubric} from '../server/audit-rubric.mjs';
import {summarizeAudit, summarizeXray} from '../server/audit-summary.mjs';
import {captureHomepage} from '../server/audit-snapshot.mjs';
import {allow, sameOrigin, body, json} from '../server/jasper.mjs';
import {auditSite} from '../server/site-audit.mjs';

const streamType = 'application/x-ndjson';
const errorMessage = 'The scan could not finish. Check the address or try again in a moment.';

function publicAddress(address) {
  const url = new URL(address);
  url.search = '';
  url.hash = '';
  return url.href;
}

export function createAuditHandler({scan = auditSite, capture = captureHomepage, summarize = summarizeAudit, xray = summarizeXray} = {}) {
  return async function handler(req, res) {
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
      if (typeof url !== 'string' || url.length > 512 || !url.trim()) throw Error();
      const input = url.trim();
      target = new URL(input.includes('://') ? input : 'https://' + input);
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
          target.port || !target.hostname.includes('.')) throw Error();
      target = publicAddress(target);
    } catch {
      return json(res, 400, {error: 'Enter a public website address, such as example.com.'});
    }

    const streaming = String(req.headers.accept || '').includes(streamType);
    const connection = new AbortController();
    const close = () => connection.abort();
    res.once?.('close', close);
    const open = () => !connection.signal.aborted && !res.destroyed && !res.writableEnded;
    const emit = (type, data) => {
      if (streaming && open()) res.write(JSON.stringify({type, data}) + '\n');
    };
    if (streaming) {
      res.statusCode = 200;
      res.setHeader('Content-Type', streamType + '; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    }
    try {
      const signal = AbortSignal.any([connection.signal, AbortSignal.timeout(10000)]);
      const report = await scan(target, signal, undefined, {
        includeInventory: true, area, onProgress: event => emit('progress', event),
      });
      if (!open()) return;
      emit('progress', {stage: 'rubric'});
      const rubric = auditRubric(report, {area});
      const checkedAt = new Date().toISOString();
      if (report.error) {
        const partial = {
          overview: {requestedUrl: target, loadedUrl: publicAddress(report.inspectedUrl || target),
            httpStatus: report.httpStatus ?? null, homepageUrl: null, attempted: 1, inspected: 0, error: report.error},
          inventory: {discovered: 0, listedInSitemap: 0, qualifyingCount: 'at-least', listed: 0, groups: []},
          detected_platform: detectPlatform().detected_platform, pages: [], rubric, xray: await xray({...report, overview: {loadedUrl: target}}, rubric), narrative: {type: 'scanner', observations: []}, checkedAt,
        };
        if (!streaming) return json(res, 200, partial);
        emit('report', partial);
        emit('done');
        return res.end();
      }

      const overview = report.overview;
      overview.loadedUrl = publicAddress(overview.loadedUrl);
      if (overview.homepageUrl) overview.homepageUrl = publicAddress(overview.homepageUrl);
      const modelKey = process.env.OPENAI_API_KEY;
      const captureKey = process.env.SCREENSHOTONE_ACCESS_KEY;
      const pending = {snapshot: Boolean(overview.homepageUrl && captureKey), narrative: false};
      const summary = await summarize(report, rubric);
      const payload = {
        detected_platform: report.platform?.detected_platform,
        foundations: report.foundations && {checked_url: report.foundations.checked_url, checks: report.foundations.checks},
        overview, rubric, narrative: summary, pending, xrayPending: Boolean(modelKey),
        xray: await xray(report, rubric),
        inventory: report.inventory, pages: report.siteReview.pages, unavailable: report.siteReview.unavailable,
        duplicateTitles: report.siteReview.duplicateTitles, robots: report.robots, sitemap: report.sitemap,
        crawl: report.grades.indexabilitySignals, checkedAt,
      };
      emit('report', payload);
      const [snapshot, mobileSnapshot] = pending.snapshot ? await Promise.all(
        ['desktop', 'mobile'].map(device => capture(overview.homepageUrl, captureKey, undefined, connection.signal, device)
          .then(value => { emit(device === 'mobile' ? 'mobile-snapshot' : 'snapshot', value); return value; })),
      ) : [null, null];
      const assessment = modelKey ? await xray(report, rubric, {
        key: modelKey, model: process.env.TOOLBOX_XRAY_MODEL, desktop: snapshot, mobile: mobileSnapshot, signal: connection.signal,
      }) : payload.xray;
      if (!open()) return;
      if (!streaming) return json(res, 200, {
        ...payload, overview: {...overview, snapshot, mobileSnapshot}, xray: assessment, xrayPending: false,
        pending: {snapshot: false, narrative: false},
      });
      if (modelKey) emit('xray', assessment);
      emit('done');
      return res.end();
    } catch {
      if (!open()) return;
      if (!streaming) return json(res, 503, {error: errorMessage});
      emit('error', {error: errorMessage});
      return res.end();
    } finally {
      res.removeListener?.('close', close);
    }
  };
}

export default createAuditHandler();

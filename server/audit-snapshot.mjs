const maxImageBytes = 600 * 1024;
const renderBudget = 12500;

export async function captureHomepage(url, key, fetchImage = fetch, signal, device = 'desktop') {
  if (!url || !key) return {status: 'unavailable', reason: 'not_available'};
  const mobile = device === 'mobile';
  const deadline = AbortSignal.timeout(renderBudget);
  const captureSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    const response = await fetchImage('https://api.screenshotone.com/take', {
      method: 'POST', redirect: 'error', signal: captureSignal,
      headers: {'Content-Type': 'application/json', 'X-Access-Key': key},
      body: JSON.stringify({
        url, format: 'jpeg', viewport_width: mobile ? 390 : 1280, viewport_height: mobile ? 844 : 760,
        ...(mobile ? {device_scale_factor: 1, viewport_mobile: true, viewport_has_touch: true} : {}),
        image_width: mobile ? 390 : 960, image_quality: 73, block_trackers: true, cache: false, timeout: 10,
      }),
    });
    if (!response.ok || !response.body || !/^image\/jpeg\b/i.test(response.headers.get('content-type') || '')) {
      const type = response.headers.get('content-type') || '';
      if (type.includes('application/json')) {
        const {error} = await response.json().catch(() => ({})) || {};
        if (error?.code === 'timeout_error') return {status: 'unavailable', reason: 'timeout'};
      } else {
        await response.body?.cancel();
      }
      return {status: 'unavailable', reason: 'provider'};
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxImageBytes) return {status: 'unavailable', reason: 'image'};
      chunks.push(chunk);
    }
    const image = Buffer.concat(chunks);
    if (image.length < 3 || image[0] !== 255 || image[1] !== 216 || image[2] !== 255) return {status: 'unavailable', reason: 'image'};
    return {status: 'captured', jpeg: image.toString('base64')};
  } catch {
    return {status: 'unavailable', reason: deadline.aborted ? 'timeout' : 'provider'};
  }
}

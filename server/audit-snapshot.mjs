const maxImageBytes = 600 * 1024;

export async function captureHomepage(url, key, fetchImage = fetch, signal) {
  if (!url || !key) return {status: 'unavailable'};
  try {
    const response = await fetchImage('https://api.screenshotone.com/take', {
      method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500),
      headers: {'Content-Type': 'application/json', 'X-Access-Key': key},
      body: JSON.stringify({
        url, format: 'jpeg', viewport_width: 1280, viewport_height: 760,
        image_width: 960, image_quality: 73, block_trackers: true, cache: false,
      }),
    });
    if (!response.ok || !response.body || !/^image\/jpeg\b/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel();
      return {status: 'unavailable'};
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxImageBytes) return {status: 'unavailable'};
      chunks.push(chunk);
    }
    const image = Buffer.concat(chunks);
    if (image.length < 3 || image[0] !== 255 || image[1] !== 216 || image[2] !== 255) return {status: 'unavailable'};
    return {status: 'captured', jpeg: image.toString('base64')};
  } catch {
    return {status: 'unavailable'};
  }
}

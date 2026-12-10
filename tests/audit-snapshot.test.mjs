import test from 'node:test';
import assert from 'node:assert/strict';
import {captureHomepage} from '../server/audit-snapshot.mjs';

test('captures a bounded JPEG with server-side authentication and no redirect', async () => {
  const jpeg = Buffer.from([255, 216, 255, 217]);
  const result = await captureHomepage('https://example.org/', 'test-key', async (url, request) => {
    assert.equal(url, 'https://api.screenshotone.com/take');
    assert.equal(request.headers['X-Access-Key'], 'test-key');
    assert.equal(request.redirect, 'error');
    assert.equal(JSON.parse(request.body).url, 'https://example.org/');
    return new Response(jpeg, {headers: {'Content-Type': 'image/jpeg'}});
  });
  assert.deepEqual(result, {status: 'captured', jpeg: jpeg.toString('base64')});
});

test('screenshot configuration or provider failures leave the HTML report usable', async () => {
  const shouldNotFetch = () => assert.fail('A missing key should skip capture');
  assert.deepEqual(await captureHomepage('https://example.org/', '', shouldNotFetch), {status: 'unavailable'});
  assert.deepEqual(await captureHomepage('https://example.org/', 'test', async () =>
    new Response('<html>Error</html>', {headers: {'Content-Type': 'text/html'}})), {status: 'unavailable'});
});

test('requests a real mobile viewport with mobile layout and touch emulation', async () => {
  let options;
  await captureHomepage('https://example.org/', 'test-key', async (_url, request) => {
    options = JSON.parse(request.body);
    return new Response(null, {status: 503});
  }, undefined, 'mobile');
  assert.equal(options.viewport_width, 390);
  assert.equal(options.viewport_height, 844);
  assert.equal(options.viewport_mobile, true);
  assert.equal(options.viewport_has_touch, true);
});

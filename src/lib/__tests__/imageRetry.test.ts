import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getClientImageConcurrency,
  getClientImageRetryLimit,
  isRetryableImageError,
  sanitizeUpstreamErrorMessage,
} from '../../app/workspace/_shared/imageRetry';

test('client image retry settings use safe defaults and clamp env overrides', () => {
  assert.equal(getClientImageRetryLimit(undefined), 2);
  assert.equal(getClientImageRetryLimit('9'), 3);
  assert.equal(getClientImageRetryLimit('-1'), 0);
  assert.equal(getClientImageConcurrency(undefined), 2);
  assert.equal(getClientImageConcurrency('9'), 4);
  assert.equal(getClientImageConcurrency('0'), 1);
});

test('client image retry only retries transient image failures', () => {
  assert.equal(isRetryableImageError(Object.assign(new Error('rate limited'), { status: 429 })), true);
  assert.equal(isRetryableImageError(Object.assign(new Error('upstream 502'), { status: 502 })), true);
  assert.equal(isRetryableImageError(Object.assign(new Error('接口已返回，但没有拿到图片'), { status: 502 })), true);
  assert.equal(isRetryableImageError(Object.assign(new Error('AbortError'), { name: 'AbortError' })), true);
  assert.equal(isRetryableImageError(Object.assign(new Error('organization must be verified'), { status: 400 })), false);
  assert.equal(isRetryableImageError(Object.assign(new Error('unauthorized'), { status: 401 })), false);
});

test('client image error messages redact likely secrets and stay short', () => {
  const message = sanitizeUpstreamErrorMessage(
    'provider said sk-test_SECRETSECRETSECRETSECRET and x-goog-api-key=GOOGLESECRETGOOGLESECRETGOOGLESECRET'
  );
  assert.match(message, /provider said/);
  assert.doesNotMatch(message, /sk-test_SECRET/);
  assert.doesNotMatch(message, /GOOGLESECRET/);
  assert.ok(message.length <= 520);
});

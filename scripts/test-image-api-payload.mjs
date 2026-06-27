import assert from 'node:assert/strict';

const {
  getEditImageFieldName,
  isOfficialOpenAIBaseUrl,
  resolveImageModelForProvider,
} = await import('../src/lib/imageApiPayload.ts');

assert.equal(getEditImageFieldName(0), 'image');
assert.equal(getEditImageFieldName(1), 'image');
assert.equal(getEditImageFieldName(2), 'image[]');
assert.equal(getEditImageFieldName(4), 'image[]');

assert.equal(isOfficialOpenAIBaseUrl('https://api.openai.com/v1'), true);
assert.equal(isOfficialOpenAIBaseUrl('https://yunwu.ai/v1'), false);
assert.equal(resolveImageModelForProvider('gpt-image-2-all', 'https://api.openai.com/v1'), 'gpt-image-2');
assert.equal(resolveImageModelForProvider('gpt-image-2-all', 'https://yunwu.ai/v1'), 'gpt-image-2-all');
assert.equal(resolveImageModelForProvider('gpt-image-2-2026-04-21', 'https://api.openai.com/v1'), 'gpt-image-2-2026-04-21');

console.log('image API payload helpers: 9 checks passed');

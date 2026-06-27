import assert from 'node:assert/strict';

const {
  IMAGE_SIZE_BY_RATIO,
  deriveRequestedImageSize,
  isOpenAIImageSizeShapeValid,
} = await import('../src/lib/imageSize.ts');

for (const [base, byRatio] of Object.entries(IMAGE_SIZE_BY_RATIO)) {
  for (const [ratio, size] of Object.entries(byRatio)) {
    assert.equal(
      isOpenAIImageSizeShapeValid(size),
      true,
      `${base} ${ratio} produced invalid OpenAI image size ${size}`
    );
  }
}

assert.equal(deriveRequestedImageSize('1024x1024', '9:16'), '768x1360');
assert.equal(deriveRequestedImageSize('2048x2048', '16:9'), '2736x1536');
assert.equal(deriveRequestedImageSize('auto', '1:1'), 'auto');
assert.equal(isOpenAIImageSizeShapeValid('768x1365'), false);

console.log('image size rules: 19 checks passed');

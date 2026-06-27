import assert from 'node:assert/strict';

const { normalizeImageResults, summarizeImageResponseError } = await import('../src/lib/imageResponses.ts');

const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

const cases = [
  {
    name: 'parses OpenAI Images API b64_json data',
    input: {
      data: [
        {
          b64_json: tinyPng,
          revised_prompt: 'clean ecommerce product shot',
        },
      ],
    },
    expectedUrl: `data:image/png;base64,${tinyPng}`,
  },
  {
    name: 'parses OpenAI Responses image_generation_call result',
    input: {
      output: [
        {
          type: 'image_generation_call',
          result: tinyPng,
        },
      ],
    },
    expectedUrl: `data:image/png;base64,${tinyPng}`,
  },
  {
    name: 'parses nested Responses message image_url',
    input: {
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_image',
              image_url: { url: 'https://example.com/render.png' },
            },
          ],
        },
      ],
    },
    expectedUrl: 'https://example.com/render.png',
  },
];

for (const testCase of cases) {
  const images = normalizeImageResults(testCase.input);
  assert.equal(images[0]?.url, testCase.expectedUrl, testCase.name);
}

const noImages = normalizeImageResults({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'done' }] }] });
assert.deepEqual(noImages, []);

assert.equal(
  summarizeImageResponseError({
    errors: [
      "待修改图 1：Duplicate parameter: 'image'. Use image[]=<value> for multiple images.",
    ],
  }),
  "待修改图 1：Duplicate parameter: 'image'. Use image[]=<value> for multiple images."
);

assert.equal(
  summarizeImageResponseError({
    images: [{ url: '', label: '第 1 张：生成失败 - 上游负载已饱和，请稍后再试' }],
  }),
  '第 1 张：生成失败 - 上游负载已饱和，请稍后再试'
);

console.log(`image response normalizer: ${cases.length + 3} checks passed`);

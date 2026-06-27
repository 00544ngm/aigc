import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUsageLogPrompt, parseUsageLogQuery } from '../usageLogDetails';

test('buildUsageLogPrompt keeps user prompt, negative prompt, and actual upstream prompts', () => {
  const text = buildUsageLogPrompt({
    module: 'batch',
    rawPrompt: '产品保持白底，高级质感',
    negativePrompt: '不要文字水印',
    sentPrompts: [
      { label: '主图', prompt: '产品保持白底，高级质感\n\n负向要求：不要文字水印' },
      { label: '侧面图', prompt: '侧面图单独要求\n\n负向要求：不要文字水印' },
    ],
  });

  assert.ok(text);
  assert.match(text!, /模块：batch/);
  assert.match(text!, /用户提示词/);
  assert.match(text!, /产品保持白底/);
  assert.match(text!, /负向提示词/);
  assert.match(text!, /不要文字水印/);
  assert.match(text!, /实际发送给上游/);
  assert.match(text!, /主图/);
});

test('parseUsageLogQuery supports admin filters without changing defaults', () => {
  const filters = parseUsageLogQuery(
    new URLSearchParams('username=zhangsan&action=batch&onlyFailed=true&startDate=2026-06-01&endDate=2026-06-24&days=300')
  );

  assert.equal(filters.username, 'zhangsan');
  assert.equal(filters.action, 'batch');
  assert.equal(filters.onlyFailed, true);
  assert.equal(filters.startIso, '2026-06-01T00:00:00.000Z');
  assert.equal(filters.endIso, '2026-06-24T23:59:59.999Z');
  assert.equal(filters.days, 90);
});

test('parseUsageLogQuery falls back to the existing 30 day window', () => {
  const filters = parseUsageLogQuery(new URLSearchParams());

  assert.equal(filters.days, 30);
  assert.equal(filters.username, '');
  assert.equal(filters.action, '');
  assert.equal(filters.onlyFailed, false);
  assert.ok(filters.startIso);
});

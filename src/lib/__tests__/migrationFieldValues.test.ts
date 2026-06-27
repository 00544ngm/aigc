import test from 'node:test';
import assert from 'node:assert/strict';
import { nullableCsvValue, requiredCsvValue, requiredNonBlankCsvValue } from '../../../scripts/migrationFieldValues';

test('nullable CSV fields convert only whole null literals to SQL null', () => {
  assert.equal(nullableCsvValue('', 'profiles.api_group_id'), null);
  assert.equal(nullableCsvValue(' null ', 'profiles.api_group_id'), null);
  assert.equal(nullableCsvValue('NULL', 'profiles.api_group_id'), null);
  assert.equal(nullableCsvValue('some null text', 'usage_logs.result_url'), 'some null text');
  assert.equal(nullableCsvValue('{"x":null}', 'usage_logs.metadata'), '{"x":null}');
});

test('required CSV fields reject blank and whole null literals', () => {
  assert.equal(requiredCsvValue('zyt', 'profiles.username'), 'zyt');
  assert.throws(() => requiredCsvValue(' null ', 'profiles.username'), /required field/);
  assert.throws(() => requiredCsvValue('NULL', 'usage_logs.action'), /required field/);
  assert.equal(requiredCsvValue('', 'cross_border_templates.negative_prompt'), '');
  assert.throws(() => requiredNonBlankCsvValue('', 'profiles.id'), /required field/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../password';
import { signAuthToken, verifyAuthToken } from '../authToken';

test('password hashes verify the original password and reject a different password', async () => {
  const hash = await hashPassword('Aa4453287');

  assert.notEqual(hash, 'Aa4453287');
  assert.equal(await verifyPassword('Aa4453287', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('auth tokens round-trip the signed user and reject tampering', async () => {
  const secret = 'test-secret';
  const token = signAuthToken(
    { id: '11111111-1111-4111-8111-111111111111', username: 'admin' },
    secret,
    60
  );

  assert.deepEqual(verifyAuthToken(token, secret), {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'admin',
  });

  const tampered = token.replace(/.$/, token.endsWith('a') ? 'b' : 'a');
  assert.equal(verifyAuthToken(tampered, secret), null);
});

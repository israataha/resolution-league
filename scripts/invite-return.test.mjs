import assert from 'node:assert/strict';
import test from 'node:test';
import { destination, loginReturn, launchInvite } from '../src/auth/login-return.ts';

test('only validated invite paths survive sign-in', () => {
  for (const invalid of [null, ['/invite/code'], '//other', '/invite/a/b', '/invite/a?redirect=x', '/invite/%2F']) {
    assert.equal(destination(invalid), '/');
  }
  assert.equal(destination('/i/Ab_c-12'), '/invite/Ab_c-12');
});

test('cold callback restores the invite; simultaneous browser completion validates the token once', async () => {
  let value = null;
  const store = { read: async () => value, write: async v => { value = v; } };
  const validations = [];
  const create = () => loginReturn(store, async (token, account) => { validations.push([token, account]); });
  await create().begin('person.test', '/invite/abc');
  const remounted = create();
  assert.deepEqual(await Promise.all([remounted.finish('token'), remounted.finish('token')]), ['/invite/abc', '/invite/abc']);
  assert.deepEqual(validations, [['token', 'person.test']]);
  assert.equal(value, null);
  await assert.rejects(create().finish('token'));
  await remounted.begin('other.test', undefined);
  assert.equal(await remounted.finish('another'), '/');
});

test('only native Expo Go invite launch URLs restore an initial destination', () => {
  assert.equal(launchInvite('exp://demo.test/--/invite/abc-1'), '/invite/abc-1');
  assert.equal(launchInvite('exps://demo.test/--/i/abc_2'), '/invite/abc_2');
  for (const url of [null, 'broken', 'exp://demo.test/', 'exp://demo.test/--/auth?token=test',
    'exp://demo.test/--/invite/a%2Fb', 'https://external.test/--/invite/abc']) {
    assert.equal(launchInvite(url), null);
  }
});

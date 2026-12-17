import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesKeyword, fillTemplate, hmacSha256Hex } from '../src/util.js';

test('keyword matches whole word in any case', () => {
  const kw = ['sampler'];
  for (const t of ['SAMPLER', 'sampler', 'Sampler please!', 'can I get the sampler?', 'sampler🔥', 'Sampler\nthanks', '#sampler'])
    assert.equal(matchesKeyword(t, kw), true, t);
  for (const t of ['samplers', 'resampler', '@sampler', '', null, 'free sample'])
    assert.equal(matchesKeyword(t, kw), false, String(t));
});

test('template fills url and newlines', () => {
  assert.equal(fillTemplate('a {url}\\nb', { SAMPLER_URL: 'https://x.test' }), 'a https://x.test\nb');
});

test('hmac matches known value', async () => {
  // echo -n 'hello' | openssl dgst -sha256 -hmac 'key'
  assert.equal(await hmacSha256Hex('key', 'hello'), '9307b3b915efb5171ff14d8cb55fbcc798c6c0ef1456d66ded1a6aa723a58b7b');
});

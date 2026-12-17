import test from 'node:test';
import assert from 'node:assert/strict';
import { processPayload, extractComments, validSignature, verifyWebhook } from '../src/meta.js';
import { hmacSha256Hex } from '../src/util.js';
import { baseEnv, mockFetch } from './helpers.js';

function connected(env) {
  env.BOT_STATE.map.set('meta:page_token', 'PAGE_TOKEN');
  env.BOT_STATE.map.set('meta:page_id', '111');
  env.BOT_STATE.map.set('meta:ig_user_id', '999');
  return env;
}

const igPayload = (text, fromId = '555', id = 'c1') => ({
  object: 'instagram',
  entry: [{ id: '999', time: 1, changes: [{ field: 'comments', value: { id, text, from: { id: fromId, username: 'fan' }, media: { id: 'm1' } } }] }],
});

const fbPayload = (message, fromId = '777', comment_id = '111_222') => ({
  object: 'page',
  entry: [{ id: '111', time: 1, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id, post_id: '111_1', message, from: { id: fromId, name: 'Fan' } } }] }],
});

test('instagram keyword comment gets a private reply and a public reply', async () => {
  const env = connected(baseEnv());
  const f = mockFetch(() => ({ body: { id: 'ok' } }));
  try {
    const r = await processPayload(env, igPayload('SAMPLER please'));
    assert.equal(r.length, 1);
    assert.equal(r[0].ok, true);
    assert.equal(f.calls.length, 2);
    assert.match(f.calls[0].url, /graph\.facebook\.com\/v23\.0\/999\/messages$/);
    assert.deepEqual(JSON.parse(f.calls[0].init.body), {
      recipient: { comment_id: 'c1' },
      message: { text: "Here's your free Cruuz sampler: https://cruuzmanagement.com/free" },
    });
    assert.equal(f.calls[0].init.headers.authorization, 'Bearer PAGE_TOKEN');
    assert.match(f.calls[1].url, /\/c1\/replies$/);
  } finally { f.restore(); }
});

test('facebook keyword comment gets a private reply via the page', async () => {
  const env = connected(baseEnv());
  const f = mockFetch(() => ({ body: { id: 'ok' } }));
  try {
    await processPayload(env, fbPayload('sampler'));
    assert.match(f.calls[0].url, /\/111\/messages$/);
    assert.equal(JSON.parse(f.calls[0].init.body).recipient.comment_id, '111_222');
    assert.match(f.calls[1].url, /\/111_222\/comments$/);
  } finally { f.restore(); }
});

test('same comment delivered twice is answered once', async () => {
  const env = connected(baseEnv());
  const f = mockFetch(() => ({ body: { id: 'ok' } }));
  try {
    await processPayload(env, igPayload('sampler'));
    await processPayload(env, igPayload('sampler'));
    assert.equal(f.calls.filter((c) => c.url.endsWith('/messages')).length, 1);
  } finally { f.restore(); }
});

test('ignores own comments, other words, and edits', async () => {
  const env = connected(baseEnv());
  const f = mockFetch(() => ({ body: {} }));
  try {
    await processPayload(env, igPayload('sampler', '999'));
    await processPayload(env, igPayload('nice video'));
    await processPayload(env, fbPayload('sampler', '111'));
    const edited = fbPayload('sampler');
    edited.entry[0].changes[0].value.verb = 'edited';
    await processPayload(env, edited);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test('failed DM is released so a webhook retry can try again', async () => {
  const env = connected(baseEnv());
  let fail = true;
  const f = mockFetch(() => (fail ? { status: 400, body: { error: { message: 'nope' } } } : { body: { id: 'ok' } }));
  try {
    const r1 = await processPayload(env, igPayload('sampler'));
    assert.equal(r1[0].ok, false);
    fail = false;
    const r2 = await processPayload(env, igPayload('sampler'));
    assert.equal(r2[0].ok, true);
  } finally { f.restore(); }
});

test('dry run sends nothing', async () => {
  const env = connected(baseEnv({ DRY_RUN: 'true' }));
  const f = mockFetch(() => ({ body: {} }));
  try {
    const r = await processPayload(env, igPayload('sampler'));
    assert.equal(r[0].ok, true);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test('not connected: nothing sent, comment not claimed', async () => {
  const env = baseEnv();
  const f = mockFetch(() => ({ body: {} }));
  try {
    await processPayload(env, igPayload('sampler'));
    assert.equal(f.calls.length, 0);
    assert.equal(env.BOT_STATE.map.size, 0);
  } finally { f.restore(); }
});

test('extractComments handles empty/odd payloads', () => {
  assert.deepEqual(extractComments({}, {}), []);
  assert.deepEqual(extractComments({ object: 'page', entry: [{ changes: [{ field: 'feed' }] }] }, {}), []);
});

test('signature check', async () => {
  const env = { META_APP_SECRET: 's3cret' };
  const body = JSON.stringify(igPayload('sampler'));
  const good = new Request('https://x.test', { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=' + (await hmacSha256Hex('s3cret', body)) } });
  const bad = new Request('https://x.test', { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=deadbeef' } });
  assert.equal(await validSignature(good, body, env), true);
  assert.equal(await validSignature(bad, body, env), false);
});

test('webhook verify handshake', async () => {
  const env = { META_VERIFY_TOKEN: 'tok' };
  const ok = verifyWebhook(new URL('https://x.test/webhooks/meta?hub.mode=subscribe&hub.verify_token=tok&hub.challenge=42'), env);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '42');
  const no = verifyWebhook(new URL('https://x.test/webhooks/meta?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=42'), env);
  assert.equal(no.status, 403);
});

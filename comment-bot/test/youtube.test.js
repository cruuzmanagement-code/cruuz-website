import test from 'node:test';
import assert from 'node:assert/strict';
import { pickComments, runYouTube } from '../src/youtube.js';
import { baseEnv, mockFetch } from './helpers.js';

const thread = (id, text, publishedAt, author = 'UCfan') => ({
  id: 't' + id,
  snippet: { topLevelComment: { id, snippet: { textOriginal: text, publishedAt, videoId: 'v1', authorChannelId: { value: author }, authorDisplayName: 'Fan' } } },
});

test('pickComments stops at cursor and skips own and non-matching', () => {
  const items = [
    thread('c4', 'SAMPLER', '2026-12-17T10:04:00Z'),
    thread('c3', 'sampler', '2026-12-17T10:03:00Z', 'UCme'),
    thread('c2', 'great', '2026-12-17T10:02:00Z'),
    thread('c1', 'sampler', '2026-12-17T10:00:00Z'),
  ];
  const r = pickComments(items, { cursor: '2026-12-17T10:01:00Z', channelId: 'UCme', keywords: ['sampler'] });
  assert.deepEqual(r.picked.map((c) => c.commentId), ['c4']);
  assert.equal(r.reachedCursor, true);
});

test('runYouTube replies to new keyword comments and advances cursor', async () => {
  const env = baseEnv({ YOUTUBE_CLIENT_ID: 'id', YOUTUBE_CLIENT_SECRET: 'sec' });
  env.BOT_STATE.map.set('yt:refresh_token', 'rt');
  env.BOT_STATE.map.set('yt:channel_id', 'UCme');
  env.BOT_STATE.map.set('yt:cursor', '2026-12-17T10:00:00Z');
  const f = mockFetch((url) => {
    if (url.includes('oauth2.googleapis.com/token')) return { body: { access_token: 'at' } };
    if (url.includes('/commentThreads?')) return { body: { items: [thread('c2', 'sampler pls', '2026-12-17T10:05:00Z'), thread('c1', 'sampler', '2026-12-17T09:00:00Z')] } };
    if (url.includes('/comments?part=snippet')) return { body: { id: 'r1' } };
  });
  try {
    const r = await runYouTube(env);
    assert.deepEqual(r, { found: 1, sent: 1, failed: 0 });
    const post = f.calls.find((c) => c.url.includes('/comments?part=snippet'));
    assert.deepEqual(JSON.parse(post.init.body), { snippet: { parentId: 'c2', textOriginal: "Here's your free sampler: https://cruuzmanagement.com/free" } });
    assert.equal(post.init.headers.authorization, 'Bearer at');
    assert.equal(env.BOT_STATE.map.get('yt:cursor'), '2026-12-17T10:05:00Z');

    // Second run: same comment again, no new reply.
    const r2 = await runYouTube(env);
    assert.equal(r2.sent, 0);
  } finally { f.restore(); }
});

test('runYouTube keeps cursor when a reply fails', async () => {
  const env = baseEnv({ YOUTUBE_CLIENT_ID: 'id', YOUTUBE_CLIENT_SECRET: 'sec' });
  env.BOT_STATE.map.set('yt:refresh_token', 'rt');
  env.BOT_STATE.map.set('yt:channel_id', 'UCme');
  env.BOT_STATE.map.set('yt:cursor', '2026-12-17T10:00:00Z');
  const f = mockFetch((url) => {
    if (url.includes('token')) return { body: { access_token: 'at' } };
    if (url.includes('/commentThreads?')) return { body: { items: [thread('c2', 'sampler', '2026-12-17T10:05:00Z')] } };
    return { status: 403, body: { error: { message: 'quota' } } };
  });
  try {
    const r = await runYouTube(env);
    assert.equal(r.failed, 1);
    assert.equal(env.BOT_STATE.map.get('yt:cursor'), '2026-12-17T10:00:00Z');
    assert.equal(env.BOT_STATE.map.has('done:youtube:c2'), false);
  } finally { f.restore(); }
});

test('runYouTube skips when not set up', async () => {
  assert.deepEqual(await runYouTube(baseEnv()), { skipped: 'not configured' });
});

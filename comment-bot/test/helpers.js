export function fakeKV() {
  const m = new Map();
  return {
    map: m,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
  };
}

export function baseEnv(over = {}) {
  return {
    BOT_STATE: fakeKV(),
    KEYWORDS: 'sampler',
    SAMPLER_URL: 'https://cruuzmanagement.com/free',
    DM_TEXT: "Here's your free Cruuz sampler: {url}",
    META_PUBLIC_REPLY_TEXT: 'Sent you a DM with the link 📩',
    YOUTUBE_REPLY_TEXT: "Here's your free sampler: {url}",
    GRAPH_API_VERSION: 'v23.0',
    DRY_RUN: 'false',
    ...over,
  };
}

/** Replaces global fetch; records calls; responder(url, init) returns {status, body}. */
export function mockFetch(responder) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const { status = 200, body = {} } = (await responder(url, init)) || {};
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

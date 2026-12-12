import assert from 'node:assert/strict';
import { onOrder, sendDue, emailFor, unsubToken, unsubscribe, DAYS } from '../nurture.js';
import { handleEvent } from '../worker.js';
const store = new Map();
const KV = { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k),
  list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
const env = { SYNC_KV: KV, NURTURE_ENABLED: 'true', NURTURE_CODE: 'LAUNCH20', NURTURE_CODE_ENDS: '2027-02-01T05:00:00Z', NURTURE_CODE_ENDS_LABEL: '31 January 2027',
  PORTAL_URL: 'https://polar.sh/cruuz-management/portal', SLUG_BY_PRODUCT: JSON.stringify({ CC: 'complete-collection', SAMP: 'free-sampler' }) };
const sent = []; const mailer = async (to, subject, html) => sent.push({ to, subject, html });
const day = 86400000, t0 = Date.parse('2026-12-15T12:00:00Z');
let n = 0; const ok = (m) => console.log('PASS', ++n, m);
const order = (o) => ({ id: 'o' + Math.random(), product_id: 'SAMP', net_amount: 0, customer: { email: 'Ana@Example.com', name: 'Ana Brown' }, custom_field_data: {}, ...o });

assert.equal(await onOrder(order({}), env, t0), null); assert.equal(store.size, 0);
ok('no tick, no subscription');
assert.equal(await onOrder(order({ custom_field_data: { email_tips: true } }), env, t0), 'subscribed');
assert.ok(store.has('sub:ana@example.com'));
ok('ticked box subscribes (email stored lower-case)');

let r = await sendDue(env, mailer, 'https://w', t0); assert.equal(r.sent, 1); assert.equal(sent[0].subject, emailFor(0, {}, env).subject);
assert.ok(sent[0].html.includes('Hi Ana,')); assert.ok(sent[0].html.includes('/unsubscribe?e=Ana%40Example.com&t='));
r = await sendDue(env, mailer, 'https://w', t0 + 3600000); assert.equal(r.sent, 0);
ok('email 1 sent straight away, with first name and unsubscribe link; nothing again an hour later');

r = await sendDue(env, mailer, 'https://w', t0 + 2 * day); assert.equal(sent.at(-1).subject, 'Busy is not the same as profitable');
r = await sendDue(env, mailer, 'https://w', t0 + 5 * day); assert.equal(sent.at(-1).subject, 'Sales are not profit');
ok('emails 2 and 3 on days 2 and 5');

r = await sendDue(env, mailer, 'https://w', t0 + 9 * day); const last = sent.at(-1);
assert.equal(last.subject, 'Everything in one place'); assert.ok(last.html.includes('LAUNCH20'));
assert.equal((await sendDue(env, mailer, 'https://w', t0 + 30 * day)).sent, 0); assert.equal(sent.length, 4);
ok('email 4 on day 9 with the launch code; series stops after 4');

assert.ok(!emailFor(3, {}, env, Date.parse('2027-03-01')).body.join('').includes('LAUNCH20'));
ok('code left out once it has expired');

// buyer of the Complete Collection skips the offer email
store.clear(); sent.length = 0;
await onOrder(order({ product_id: 'CC', net_amount: 6900, custom_field_data: { email_tips: true }, customer: { email: 'b@x.com', name: '' } }), env, t0);
for (const d of DAYS) await sendDue(env, mailer, 'https://w', t0 + d * day);
assert.deepEqual(sent.map((s) => s.subject), ['Your vending sampler: where to start', 'Busy is not the same as profitable', 'Sales are not profit']);
assert.ok(sent[0].html.includes('Hi there,'));
ok('Complete Collection owner never gets the offer email');

// later purchase recorded on existing subscriber
store.clear(); sent.length = 0;
await onOrder(order({ custom_field_data: { email_tips: true }, customer: { email: 'c@x.com' } }), env, t0);
assert.equal(await onOrder(order({ product_id: 'CC', net_amount: 6900, customer: { email: 'C@x.com' } }), env, t0 + day), 'updated');
assert.deepEqual(JSON.parse(store.get('sub:c@x.com')).bought, ['complete-collection']);
ok('a later purchase by a subscriber is remembered');

// unsubscribe
const tok = await unsubToken('c@x.com', env);
let res = await unsubscribe(new URL('https://w/unsubscribe?e=c@x.com&t=bad'), env); assert.ok((await res.text()).includes('not valid'));
res = await unsubscribe(new URL(`https://w/unsubscribe?e=c@x.com&t=${tok}`), env); assert.ok((await res.text()).includes('You are unsubscribed'));
assert.equal((await sendDue(env, mailer, 'https://w', t0 + 30 * day)).sent, 0);
ok('unsubscribe needs the right token and stops all further email');

// sending failure retries next run; disabled flag sends nothing
store.clear(); sent.length = 0;
await onOrder(order({ custom_field_data: { email_tips: true }, customer: { email: 'd@x.com' } }), env, t0);
let fail = true; const flaky = async (...a) => { if (fail) throw new Error('down'); return mailer(...a); };
r = await sendDue(env, flaky, 'https://w', t0); assert.equal(r.errors, 1); assert.equal(JSON.parse(store.get('sub:d@x.com')).step, 0);
fail = false; r = await sendDue(env, flaky, 'https://w', t0 + 3600000); assert.equal(r.sent, 1);
assert.equal((await sendDue({ ...env, NURTURE_ENABLED: 'false' }, mailer, 'https://w', t0 + 9 * day)).disabled, true);
ok('a failed send is retried next hour; switched-off series sends nothing');

// webhook path: free sampler order with tick subscribes, sale still skipped
store.clear();
const z = { get: async () => ({}), post: async () => { throw new Error('no zoho writes expected'); } };
const out = await handleEvent({ type: 'order.paid', data: order({ custom_field_data: { email_tips: true }, customer: { email: 'e@x.com' } }) }, env, z, async () => 160);
assert.equal(out.skipped, 'free order'); assert.equal(out.tips, 'subscribed');
ok('free sampler webhook subscribes and records nothing in Zoho Books');
console.log(`${n} checks passed`);

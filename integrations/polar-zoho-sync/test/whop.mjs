// Whop -> Zoho Books checks. Run: node test/whop.mjs
import assert from 'node:assert/strict';
import { verifyPolarSignature, recordSale } from '../worker.js';
import { handleWhopEvent, toOrder, cents } from '../whop.js';

const kv = new Map();
const env = { SYNC_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, ZOHO_CUSTOMER_ID: 'CUST',
  ZOHO_POLAR_BALANCE_ACCOUNT_ID: 'PBAL', ZOHO_WHOP_BALANCE_ACCOUNT_ID: 'WBAL', ZOHO_FEE_ACCOUNT_ID: 'FEE', WHOP_MODE: 'sandbox',
  WHOP_PRODUCT_MAP: JSON.stringify({ prod_profit: 'ITEM_PROFIT' }) };
function mockZoho() {
  const db = { invoices: [], creditnotes: [], calls: [] };
  return { db,
    async get(path, q) { db.calls.push(['GET', path, q]);
      if (path === '/invoices') return { invoices: db.invoices.filter((i) => i.reference_number === q.reference_number) };
      if (path === '/creditnotes') return { creditnotes: db.creditnotes.filter((n) => n.reference_number.startsWith(q.reference_number_startswith)) }; },
    async post(path, b) { db.calls.push(['POST', path, b]);
      const total = (b.line_items || []).reduce((s, l) => s + l.rate * l.quantity, 0);
      if (path === '/invoices') { const inv = { invoice_id: 'INV' + db.invoices.length, total, ...b }; db.invoices.push(inv); return { invoice: inv }; }
      if (path === '/creditnotes') { const n = { creditnote_id: 'CN' + db.creditnotes.length, total, ...b }; db.creditnotes.push(n); return { creditnote: n }; }
      if (path === '/expenses') return { expense: { expense_id: 'EXP' } };
      return {}; } };
}
const fx = async () => 157.5;
const M = (a) => ({ amount: a, currency: 'usd', decimals: 2 });
const pay = { id: 'pay_123', status: 'paid', currency: 'usd', total: M('29.00'), tax: M('0.00'), amount_after_fees: M('27.92'),
  refunded_amount: M('0.00'), paid_at: '2026-12-17T10:00:00Z', line_items: [{ product_id: 'prod_profit', label: 'Profit Calculator', quantity: 1 }] };
let n = 0; const ok = (m) => console.log('PASS', ++n, m);

assert.equal(cents(M('10.00')), 1000); assert.equal(cents(19.99), 1999); assert.equal(cents(undefined), 0);
ok('Money objects and plain numbers convert to cents');

{ const o = toOrder(pay, env);
  assert.equal(o.net_amount, 2900); assert.equal(o.platform_fee_amount, 108); assert.equal(o.product_id, 'prod_profit');
  const taxed = toOrder({ ...pay, total: M('31.32'), tax: M('2.32'), amount_after_fees: M('27.92') }, env);
  assert.equal(taxed.net_amount, 2900); assert.equal(taxed.tax_amount, 232); assert.equal(taxed.platform_fee_amount, 108);
  const selfTax = toOrder({ ...pay, total: M('31.32'), tax: M('2.32'), amount_after_fees: M('30.24') }, { WHOP_TAX_REMITTED: 'false' });
  assert.equal(selfTax.platform_fee_amount, 108);
  ok('Whop payment -> net US$29.00, fee US$1.08 (with and without Whop remitting tax)');
}
{ const z = mockZoho();
  const r = await handleWhopEvent({ type: 'payment.succeeded', data: pay }, env, z, fx);
  assert.equal(r.recorded, 'sale'); assert.equal(r.total_jmd, 4567.5);
  const inv = z.db.invoices[0]; assert.equal(inv.reference_number, 'whop:pay_123'); assert.equal(inv.line_items[0].item_id, 'ITEM_PROFIT');
  const p = z.db.calls.find((c) => c[1] === '/customerpayments')[2]; assert.equal(p.account_id, 'WBAL'); assert.equal(p.payment_mode, 'Whop');
  const e = z.db.calls.find((c) => c[1] === '/expenses')[2]; assert.equal(e.paid_through_account_id, 'WBAL'); assert.equal(e.amount, 170.1);
  ok('payment.succeeded -> invoice whop:pay_123, payment into Whop Balance, JMD 170.10 Whop fee');
  const r2 = await handleWhopEvent({ type: 'payment.succeeded', data: pay }, env, z, fx);
  assert.equal(r2.skipped, 'already recorded'); assert.equal(z.db.invoices.length, 1);
  ok('repeat delivery creates nothing');
  const refunded = { ...pay, refunded_amount: M('29.00'), refunded_at: '2026-12-18T10:00:00Z' };
  const r3 = await handleWhopEvent({ type: 'refund.created', data: { id: 'rf_1', payment: { id: 'pay_123' } } }, env, z, fx, async (id) => { assert.equal(id, 'pay_123'); return refunded; });
  assert.equal(r3.recorded, 'refund'); assert.equal(r3.total_jmd, 4567.5);
  const rf = z.db.calls.find((c) => c[1] === '/creditnotes/CN0/refunds')[2]; assert.equal(rf.from_account_id, 'WBAL'); assert.equal(rf.refund_mode, 'Whop');
  const r4 = await handleWhopEvent({ type: 'refund.updated', data: { id: 'rf_1', payment: { id: 'pay_123' } } }, env, z, fx, async () => refunded);
  assert.equal(r4.skipped, 'refund already recorded');
  ok('refund -> credit note + refund out of Whop Balance, booked once');
}
{ const z = mockZoho();
  await assert.rejects(handleWhopEvent({ type: 'payment.succeeded', data: pay }, { ...env, ZOHO_WHOP_BALANCE_ACCOUNT_ID: '' }, z, fx), /Whop is not set/);
  assert.equal(z.db.calls.length, 0);
  await assert.rejects(handleWhopEvent({ type: 'refund.created', data: { id: 'rf', payment_id: 'pay_1' } }, env, z, fx), /WHOP_API_KEY/);
  assert.equal((await handleWhopEvent({ type: 'membership.activated', data: { id: 'm' } }, env, z, fx)).skipped, 'membership.activated');
  assert.equal((await handleWhopEvent({ type: 'payment.succeeded', data: { ...pay, id: 'pay_free', total: M('0.00'), amount_after_fees: M('0.00') } }, env, z, fx)).skipped, 'free order');
  ok('missing Whop Balance account or API key fails loudly (so Whop retries); other events and free orders skipped');
}
{ // Polar bookings are unchanged by the provider split
  const z = mockZoho();
  await recordSale({ id: 'po1', net_amount: 2900, platform_fee_amount: 195, product: { name: 'X' } }, env, z, fx);
  assert.equal(z.db.invoices[0].reference_number, 'polar:po1');
  assert.equal(z.db.calls.find((c) => c[1] === '/customerpayments')[2].account_id, 'PBAL');
  ok('Polar orders still go to polar:<id> and Polar Balance');
}
{ // Whop's published test vector (docs.whop.com/developer/guides/webhooks)
  const secret = 'ws_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const body = '{"id":"msg_bQPHmO2eBnHYtWWuxAN9K3Xd","type":"payment.succeeded","api_version":"v1"}';
  const h = new Headers({ 'webhook-id': 'msg_bQPHmO2eBnHYtWWuxAN9K3Xd', 'webhook-timestamp': '1786381404', 'webhook-signature': 'v1,046B11XXOpx7zrQSTM+XYW8FwYZ+NqHCuvMDAF5Wr/A=' });
  assert.equal(await verifyPolarSignature(h, body, secret, 1786381404), true);
  assert.equal(await verifyPolarSignature(h, body + ' ', secret, 1786381404), false);
  ok("Whop's signature test vector verifies; tampered body rejected");
}
console.log(`${n} checks passed`);

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleEvent, verifyPolarSignature } from '../worker.js';
import { createHmac } from 'node:crypto';

const kvStore = new Map();
const env = { SYNC_KV: { get: async (k) => kvStore.get(k) ?? null, put: async (k, v) => kvStore.set(k, v) }, ZOHO_CUSTOMER_ID: 'CUST', ZOHO_POLAR_BALANCE_ACCOUNT_ID: 'BAL', ZOHO_FEE_ACCOUNT_ID: 'FEE', POLAR_MODE: 'sandbox',
  PRODUCT_MAP: JSON.stringify({ '70d2c610-628a-49cb-849f-45435ebc6e7f': 'ITEM_KIT' }) };
const orders = JSON.parse(readFileSync(process.argv[2])).items;
const paidOrder = orders.find((o) => o.net_amount === 2900);
const freeOrder = orders.find((o) => o.net_amount === 0);

function mockZoho() {
  const db = { invoices: [], creditnotes: [], calls: [] };
  return { db,
    async get(path, q) { db.calls.push(['GET', path, q]);
      if (path === '/invoices') return { code: 0, invoices: db.invoices.filter((i) => i.reference_number.includes(q.reference_number)) };
      if (path === '/creditnotes') return { code: 0, creditnotes: db.creditnotes.filter((n) => n.reference_number.startsWith(q.reference_number_startswith)) };
    },
    async post(path, b) { db.calls.push(['POST', path, b]);
      if (path === '/invoices') { const total = b.line_items.reduce((s, l) => s + l.rate * l.quantity, 0); const inv = { invoice_id: 'INV' + db.invoices.length, total, ...b }; db.invoices.push(inv); return { code: 0, invoice: inv }; }
      if (path === '/creditnotes') { const total = b.line_items.reduce((s, l) => s + l.rate * l.quantity, 0); const n = { creditnote_id: 'CN' + db.creditnotes.length, total, ...b }; db.creditnotes.push(n); return { code: 0, creditnote: n }; }
      if (path === '/expenses') return { code: 0, expense: { expense_id: 'EXP' } };
      return { code: 0 };
    } };
}
const fx = async () => 157.5;
let n = 0; const ok = (m) => console.log('PASS', ++n, m);

// 1. paid order -> invoice, sent, payment, fee expense
{ const z = mockZoho();
  const r = await handleEvent({ type: 'order.paid', data: { ...paidOrder, refunded_amount: 0 } }, env, z, fx);
  assert.equal(r.recorded, 'sale'); assert.equal(r.total_jmd, 4567.5);
  const posts = z.db.calls.filter((c) => c[0] === 'POST').map((c) => c[1]);
  assert.deepEqual(posts, ['/invoices', '/invoices/INV0/status/sent', '/customerpayments', '/expenses']);
  const inv = z.db.calls[1][2]; assert.equal(inv.line_items[0].item_id, 'ITEM_KIT'); assert.equal(inv.reference_number, 'polar:' + paidOrder.id);
  const pay = z.db.calls.find((c) => c[1] === '/customerpayments')[2]; assert.equal(pay.account_id, 'BAL'); assert.equal(pay.amount, 4567.5);
  const exp = z.db.calls.find((c) => c[1] === '/expenses')[2]; assert.equal(exp.amount, 307.13); assert.equal(exp.account_id, 'FEE'); assert.equal(exp.paid_through_account_id, 'BAL');
  assert.ok(exp.description.length <= 100);
  ok('paid $29 order -> JMD 4,567.50 invoice + payment into Polar Balance + JMD 307.13 fee expense');
  // 2. repeat delivery is ignored
  const r2 = await handleEvent({ type: 'order.paid', data: paidOrder }, env, z, fx);
  assert.equal(r2.skipped, 'already recorded'); assert.equal(z.db.invoices.length, 1);
  ok('repeat webhook delivery creates nothing');
  // 3. full refund
  const r3 = await handleEvent({ type: 'order.refunded', data: paidOrder }, env, z, fx);
  assert.equal(r3.recorded, 'refund'); assert.equal(r3.total_jmd, 4567.5);
  const rf = z.db.calls.find((c) => c[1] === '/creditnotes/CN0/refunds')[2]; assert.equal(rf.from_account_id, 'BAL');
  ok('refund -> credit note + refund out of Polar Balance');
  const r4 = await handleEvent({ type: 'order.refunded', data: paidOrder }, env, z, fx);
  assert.equal(r4.skipped, 'refund already recorded');
  ok('repeat refund delivery creates nothing');
}
// 5. partial refunds book only the difference
{ const z = mockZoho();
  await handleEvent({ type: 'order.refunded', data: { ...paidOrder, refunded_amount: 1000 } }, env, z, fx);
  await handleEvent({ type: 'order.refunded', data: { ...paidOrder, refunded_amount: 2900 } }, env, z, fx);
  assert.deepEqual(z.db.creditnotes.map((c) => c.total), [1575, 2992.5]);
  ok('partial refund US$10 then rest US$19 -> two credit notes, no double counting');
}
// 6. free order skipped; unknown product falls back to a named line; other events ignored
{ const z = mockZoho();
  assert.equal((await handleEvent({ type: 'order.paid', data: freeOrder }, env, z, fx)).skipped, 'free order');
  const other = { ...paidOrder, id: 'x', product_id: 'unknown', product: { name: 'New Product' }, platform_fee_amount: 0 };
  await handleEvent({ type: 'order.paid', data: other }, env, z, fx);
  assert.equal(z.db.invoices[0].line_items[0].name, 'New Product'); assert.equal(z.db.invoices[0].line_items[0].item_id, undefined);
  assert.ok(!z.db.calls.some((c) => c[1] === '/expenses'));
  assert.equal((await handleEvent({ type: 'checkout.created', data: { id: 'c' } }, env, z, fx)).skipped, 'checkout.created');
  ok('free order skipped, unmapped product still recorded by name, zero fee skips expense, other events ignored');
}
// 7. signature verification (Standard Webhooks, as Polar signs)
{ const secret = 'polar_whs_test123'; const body = JSON.stringify({ type: 'order.paid' }); const id = 'msg_1'; const ts = '1765500000';
  const sig = createHmac('sha256', Buffer.from(secret, 'utf8')).update(`${id}.${ts}.${body}`).digest('base64');
  const h = (s) => new Headers({ 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': s });
  assert.equal(await verifyPolarSignature(h('v1,' + sig), body, secret, 1765500010), true);
  assert.equal(await verifyPolarSignature(h('v1,bad ' + 'v1,' + sig), body, secret, 1765500010), true);
  assert.equal(await verifyPolarSignature(h('v1,' + sig), body + ' ', secret, 1765500010), false);
  assert.equal(await verifyPolarSignature(h('v1,' + sig), body, secret, 1765509999), false);
  assert.equal(await verifyPolarSignature(h('v1,' + sig), body, 'wrong', 1765500010), false);
  const ws = 'whsec_' + Buffer.from('k3y-bytes-0123456789').toString('base64');
  const sig2 = createHmac('sha256', Buffer.from('k3y-bytes-0123456789')).update(`${id}.${ts}.${body}`).digest('base64');
  assert.equal(await verifyPolarSignature(h('v1,' + sig2), body, ws, 1765500010), true);
  const sig3 = createHmac('sha256', Buffer.from(ws, 'utf8')).update(`${id}.${ts}.${body}`).digest('base64');
  assert.equal(await verifyPolarSignature(h('v1,' + sig3), body, ws + '\n', 1765500010), true);
  ok('signature: valid accepted (both key styles, stray whitespace), tampered body / stale timestamp / wrong secret rejected');
}
// 8. fee arrives later in order.updated -> recorded once
{ kvStore.clear(); const z = mockZoho();
  const late = { ...paidOrder, id: 'late1', platform_fee_amount: 0, paid: true };
  await handleEvent({ type: 'order.paid', data: late }, env, z, fx);
  assert.ok(!z.db.calls.some((c) => c[1] === '/expenses'));
  const r = await handleEvent({ type: 'order.updated', data: { ...late, platform_fee_amount: 395 } }, env, z, fx);
  assert.equal(r.recorded, 'fee');
  await handleEvent({ type: 'order.updated', data: { ...late, platform_fee_amount: 395 } }, env, z, fx);
  assert.equal(z.db.calls.filter((c) => c[1] === '/expenses').length, 1); assert.equal(z.db.invoices.length, 1);
  assert.equal((await handleEvent({ type: 'order.updated', data: { ...late, id: 'unpaid', paid: false } }, env, z, fx)).skipped, 'order.updated');
  ok('fee filled in later by order.updated is booked once; unpaid updates ignored');
}
console.log(`${n} checks passed`);

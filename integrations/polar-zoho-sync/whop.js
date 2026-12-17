// Whop (backup checkout) -> Zoho Books.
//
// Whop's webhooks carry a payment object. It is converted to the Polar-shaped order the
// sale and refund bookkeeping in worker.js already understands, and booked against the
// "Whop Balance" account instead of "Polar Balance". References use `whop:<payment id>`,
// so repeat deliveries are ignored the same way as for Polar.
//
//   payment.succeeded          -> invoice + payment into Whop Balance + Whop fee expense
//   refund.created / .updated  -> the payment is re-read from Whop's API, then a credit
//                                 note + refund for whatever has not been booked yet
//
// The tips-email opt-in is Polar-only: Whop's checkout has no custom tick box.

import { recordSale, recordRefund, usdToJmd } from './worker.js';

// Whop amounts are Money objects ({ amount: "10.00", ... }) in major units; older API
// versions send plain numbers. Returns whole cents.
export function cents(m) {
  if (m === null || m === undefined) return 0;
  const v = typeof m === 'object' ? m.amount : m;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

// Whop payment -> Polar-shaped order.
export function toOrder(pay, env = {}) {
  let total = cents(pay.total);
  let tax = cents(pay.tax);
  let after = cents(pay.amount_after_fees);
  let refunded = cents(pay.refunded_amount);
  // Store prices are in US$. If Whop ever settles in another currency, scale to its US$ total.
  const currency = String(pay.currency || (typeof pay.total === 'object' && pay.total?.currency) || 'usd').toLowerCase();
  if (currency !== 'usd' && pay.usd_total !== undefined && total) {
    const k = cents(pay.usd_total) / total;
    [total, tax, after, refunded] = [total, tax, after, refunded].map((v) => Math.round(v * k));
  }
  // With Whop's "collect and remit" tax option, Whop keeps the tax, so it is not part of
  // what we receive. Set WHOP_TAX_REMITTED = "false" if you remit tax yourself.
  const remitted = String(env.WHOP_TAX_REMITTED ?? 'true') !== 'false';
  const net = Math.max(0, total - tax);
  const fee = pay.amount_after_fees === undefined ? 0 : Math.max(0, (remitted ? net : total) - after);
  const item = (pay.line_items || [])[0] || {};
  return {
    id: pay.id,
    invoice_number: pay.id,
    created_at: pay.paid_at || pay.created_at,
    modified_at: pay.refunded_at || pay.updated_at,
    net_amount: net,
    tax_amount: tax,
    platform_fee_amount: fee,
    refunded_amount: refunded,
    product_id: item.product_id || pay.product_id || pay.product?.id,
    product: { name: item.label || pay.product?.title || pay.product?.name || 'Digital product' },
  };
}

async function fetchPayment(id, env) {
  if (!env.WHOP_API_KEY) throw new Error('WHOP_API_KEY is not set, so the refunded payment cannot be read');
  const r = await fetch(`https://api.whop.com/api/v1/payments/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${env.WHOP_API_KEY}` },
  });
  if (!r.ok) throw new Error(`Whop GET payment ${id}: ${r.status}`);
  return r.json();
}

export async function handleWhopEvent(event, env, zoho, fx = usdToJmd, getPayment = fetchPayment) {
  const data = event?.data;
  if (!data?.id) return { skipped: 'no data' };
  if (event.type === 'payment.succeeded') {
    return recordSale(toOrder(data, env), env, zoho, fx, 'whop');
  }
  if (event.type === 'refund.created' || event.type === 'refund.updated') {
    const payId = data.payment?.id || data.payment_id;
    if (!payId) return { skipped: 'refund without payment id' };
    const pay = await getPayment(payId, env);
    return recordRefund(toOrder(pay, env), env, zoho, fx, 'whop');
  }
  return { skipped: event.type };
}

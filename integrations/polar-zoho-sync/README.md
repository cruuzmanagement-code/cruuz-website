# Polar / Whop → Zoho Books sale sync

A Cloudflare Worker (`polar-zoho-sync`, https://polar-zoho-sync.cruuzmanagement.workers.dev) that records every Polar order in Zoho Books.

| Polar event | What is written in Zoho Books (JMD) |
|---|---|
| `order.paid` (amount > 0) | Invoice to "Polar Store Sales" (item = product), marked sent, paid into **Polar Balance**; Polar fee as an expense to **Polar Platform Fees** paid from Polar Balance |
| `order.refunded` | Credit note + refund out of Polar Balance (partial refunds book only the difference) |
| free orders, other events | skipped |

* Amounts are converted from US$ at the day's USD→JMD rate (open.er-api.com, fallback jsDelivr currency API). The US$ amount and rate are written on each line, because the Zoho Free plan only allows JMD records.
* Each record's reference holds the Polar order id (`polar:<id>`, refunds `r:<id>:<cents>`), so repeat deliveries are ignored.
* A failed write returns HTTP 500 and Polar retries the delivery.
* Payouts: when Polar pays out, record a transfer from Polar Balance to your bank in Zoho Books for the JMD that arrived; any difference goes to Exchange Gain or Loss.

## Whop (backup checkout)
`whop.js` books Whop sales the same way, into a **Whop Balance** account (`whop:<payment id>` references):
`payment.succeeded` → invoice + payment + Whop fee expense; `refund.created` / `refund.updated` → the payment is re-read from Whop's API, then credit note + refund. Tips opt-in is Polar-only.

To turn it on:
1. In Zoho Books, create a bank-type account **Whop Balance** and put its id in `ZOHO_WHOP_BALANCE_ACCOUNT_ID` (optional `ZOHO_WHOP_FEE_ACCOUNT_ID`; defaults to the Polar fee account).
2. Set `WHOP_PRODUCT_MAP` (Whop product id → Zoho item id) and `WHOP_MODE`.
3. In Whop, create a webhook to `https://polar-zoho-sync.cruuzmanagement.workers.dev/whop/webhook` with `payment.succeeded`, `refund.created`, `refund.updated`. Secrets: `WHOP_WEBHOOK_SECRET` (the `ws_…` value) and `WHOP_API_KEY` (read payments).
4. `WHOP_TAX_REMITTED` defaults to `"true"` (Whop collects and pays tax, so tax isn't counted as ours). Set `"false"` if you remit tax yourself.
5. Check the first sandbox sale and refund in Zoho: Whop's refund webhook shape was written from its docs, not yet seen live.

## Settings
Plain settings are in `wrangler.toml`. Secrets (Cloudflare dashboard → Workers → polar-zoho-sync → Settings → Variables and Secrets):
`POLAR_WEBHOOK_SECRET`, `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`.
Zoho sign-in is stored in the `polar-zoho-sync` KV namespace after opening `/zoho/connect` once.

## Going live
Set `POLAR_MODE = "production"`, replace `PRODUCT_MAP` with the production Polar product ids, create the production webhook (events `order.paid`, `order.updated`, `order.refunded`) and put its secret in `POLAR_WEBHOOK_SECRET`.

## Tests
`node test/run.mjs test/sample-orders.json` (sale, fee, refund, partial refund, duplicates, signature), `node test/whop.mjs` (Whop sale, fee, refund, duplicates, Whop's signature test vector) and `node test/oauth.mjs` (Zoho sign-in flow).

## Notes from the first live sandbox test (2026-12-12)
* Polar signs with the full `whsec_…` secret; the worker accepts both key styles.
* Polar fills in its fee a moment after payment, so the endpoint also listens to `order.updated`; the fee is booked once (marker `fee:<order id>` in KV).

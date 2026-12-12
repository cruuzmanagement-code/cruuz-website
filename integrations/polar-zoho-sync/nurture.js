// Email tips series for customers who tick "email me tips" at checkout.
// Subscribers are kept in KV (sub:<email>). An hourly cron sends each email when it is due,
// from info@ through the Zoho Mail API. Every email has a one-click unsubscribe link.

const SITE = 'https://cruuzmanagement.com';
export const DAYS = [0, 2, 5, 9]; // days after sign-up for emails 1 to 4
const COMPLETE = 'complete-collection';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const firstName = (n) => (String(n || '').trim().split(/\s+/)[0] || '').slice(0, 40);

// ---------- Copy ----------
export function emailFor(step, sub, env, now = Date.now()) {
  const hi = sub.name ? `Hi ${esc(firstName(sub.name))},` : 'Hi there,';
  const code = env.NURTURE_CODE && (!env.NURTURE_CODE_ENDS || now < Date.parse(env.NURTURE_CODE_ENDS)) ? env.NURTURE_CODE : '';
  const p = (t) => `<p style="margin:0 0 14px">${t}</p>`;
  const btn = (href, label) => `<p style="margin:18px 0 22px"><a href="${href}" style="background:#006B60;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600;display:inline-block">${label}</a></p>`;
  const li = (items) => `<ul style="margin:0 0 14px;padding-left:20px">${items.map((i) => `<li style="margin:0 0 6px">${i}</li>`).join('')}</ul>`;
  const utm = (path, n) => `${SITE}${path}?utm_source=email&utm_medium=tips&utm_campaign=welcome-${n}`;

  const emails = [
    {
      subject: 'Your vending sampler: where to start',
      body: [
        p(hi),
        p('Thanks for grabbing the free sampler. Here is the order I would fill the four sheets in, because each one feeds the next:'),
        li([
          '<b>Startup cost worksheet.</b> Put a real number on everything before you buy, including the cash reserve most first budgets forget.',
          '<b>Location go or no-go sheet.</b> Score a spot on what you can actually see there, not on a hunch.',
          '<b>Par level planner.</b> Decide how much of each product a machine should hold, so restocks are quick and nothing sits too long.',
          '<b>Monthly profit snapshot.</b> After your first month, see what the machine earned once every cost is out.',
        ]),
        p('Lost the download? Your order page always has it.'),
        btn(env.PORTAL_URL || `${SITE}/contact/`, 'Open my downloads'),
        p('Over the next week or so I will send three short emails with the lessons that save new operators the most money. Reply any time if you have a question.'),
      ],
    },
    {
      subject: 'Busy is not the same as profitable',
      body: [
        p(hi),
        p('The most expensive mistake in vending is a machine in the wrong place. A spot can be busy and still sell very little, because the people walking past are not the people who buy.'),
        p('Before you pitch a location, stand there for an hour and note:'),
        li([
          'Who is there, and do they stay long enough to want a snack or a drink?',
          'What else sells food or drinks within a short walk?',
          'When is the place quiet, and is it open on weekends?',
          'Where would the machine go, and is there power and room to restock it?',
          'Who actually decides, and what would they want in return?',
        ]),
        p('The <b>Location Prospect Tracker</b> turns these notes into a score you can compare across sites, and the <b>Location Pitch Kit</b> helps you ask the owner with a clear, professional proposal.'),
        btn(utm('/products/location-prospect-tracker/', 2), 'See the Location Prospect Tracker'),
      ],
    },
    {
      subject: 'Sales are not profit',
      body: [
        p(hi),
        p('A machine that takes in a good amount each month can still lose money. Sales only become profit after every layer of cost comes off:'),
        li([
          'What you paid for the products, including the ones that expire.',
          'The commission you pay the location.',
          'Card reader and processing fees.',
          'Fuel and time for restocking and collecting cash.',
          'Repairs, parts and the machine itself paying itself back.',
        ]),
        p('Your sampler has a one-page monthly snapshot for this. When you run more than one machine, the <b>Profit Calculator</b> does it per machine, product and location, so you can see which ones are worth keeping and which ones to move.'),
        btn(utm('/products/profit-calculator/', 3), 'See the Profit Calculator'),
      ],
    },
    {
      subject: 'Everything in one place',
      skip: (s) => (s.bought || []).includes(COMPLETE),
      body: [
        p(hi),
        p('If the sampler has been useful, the <b>Complete Collection</b> is the full set: all nine planners, calculators and logs, covering startup, locations, money and day-to-day operations.'),
        p(`It is $69, compared with $148 if you bought each one separately. Every file comes as a fillable PDF and a printable PDF, and the calculators also come as Excel workbooks.${code ? ` Use code <b>${esc(code)}</b> at checkout for 20% off until ${esc(env.NURTURE_CODE_ENDS_LABEL || 'the offer ends')}.` : ''}`),
        btn(utm('/bundles/', 4), 'See the Complete Collection'),
        p('This is the last email in this series. I will only write again when there is something genuinely useful to share.'),
      ],
    },
  ];
  return emails[step];
}

function wrap(body, unsubUrl, env) {
  const address = env.MAIL_POSTAL_ADDRESS ? `<br>${esc(env.MAIL_POSTAL_ADDRESS)}` : '';
  return `<!doctype html><html><body style="margin:0;background:#F7F7F2;padding:24px 12px"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px 26px;font:16px/1.55 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#152637">
<p style="margin:0 0 20px;font-weight:800;letter-spacing:.08em;font-size:13px;color:#006B60">CRUUZ MANAGEMENT</p>
${body.join('\n')}
<p style="margin:22px 0 0">Cruuz Management<br><a href="${SITE}" style="color:#006B60">cruuzmanagement.com</a></p>
</div><p style="max-width:560px;margin:14px auto 0;font:12px/1.5 Arial,sans-serif;color:#526678;text-align:center">You are getting this because you ticked "email me practical vending business tips" at checkout on cruuzmanagement.com.<br><a href="${unsubUrl}" style="color:#526678">Unsubscribe</a> with one click.${address}</p></body></html>`;
}

// ---------- Subscribers ----------
const key = (email) => 'sub:' + String(email).trim().toLowerCase();

export async function onOrder(order, env, now = Date.now()) {
  if (!env.SYNC_KV) return null;
  const email = order.customer?.email;
  if (!email) return null;
  const slug = env.SLUG_BY_PRODUCT ? JSON.parse(env.SLUG_BY_PRODUCT)[order.product_id] : null;
  const existing = JSON.parse((await env.SYNC_KV.get(key(email))) || 'null');
  const optedIn = order.custom_field_data?.email_tips === true;
  if (!existing && !optedIn) return null;
  const sub = existing || { email, name: order.customer?.name || order.billing_name || '', joined: now, step: 0, unsubscribed: false, bought: [] };
  if (slug && order.net_amount > 0 && !sub.bought.includes(slug)) sub.bought.push(slug);
  await env.SYNC_KV.put(key(email), JSON.stringify(sub));
  return existing ? 'updated' : 'subscribed';
}

async function unsubKey(env) {
  let k = await env.SYNC_KV.get('unsub_key');
  if (!k) { k = crypto.randomUUID() + crypto.randomUUID(); await env.SYNC_KV.put('unsub_key', k); }
  return k;
}
export async function unsubToken(email, env) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(await unsubKey(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(String(email).toLowerCase())));
  return [...mac.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function unsubscribe(url, env) {
  const email = url.searchParams.get('e') || '', t = url.searchParams.get('t') || '';
  const page = (msg) => new Response(`<!doctype html><meta name=viewport content="width=device-width"><title>Unsubscribe</title><body style="font-family:system-ui;max-width:520px;margin:15vh auto;padding:0 20px"><h1>${msg}</h1><p><a href="${SITE}">Back to cruuzmanagement.com</a></p>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  if (!email || t !== (await unsubToken(email, env))) return page('That link is not valid.');
  const raw = await env.SYNC_KV.get(key(email));
  if (raw) { const s = JSON.parse(raw); s.unsubscribed = true; await env.SYNC_KV.put(key(email), JSON.stringify(s)); }
  return page('You are unsubscribed. You will not get any more tips emails.');
}

// ---------- Sending (hourly cron) ----------
export async function sendDue(env, mailer, origin, now = Date.now()) {
  if (env.NURTURE_ENABLED !== 'true' || !env.SYNC_KV) return { sent: 0, disabled: true };
  let cursor, sent = 0, errors = 0;
  do {
    const page = await env.SYNC_KV.list({ prefix: 'sub:', cursor });
    for (const { name } of page.keys) {
      const sub = JSON.parse((await env.SYNC_KV.get(name)) || 'null');
      if (!sub || sub.unsubscribed) continue;
      while (sub.step < DAYS.length && now >= sub.joined + DAYS[sub.step] * 86400000) {
        const mail = emailFor(sub.step, sub, env, now);
        if (!(mail.skip && mail.skip(sub))) {
          const unsubUrl = `${origin}/unsubscribe?e=${encodeURIComponent(sub.email)}&t=${await unsubToken(sub.email, env)}`;
          try { await mailer(sub.email, mail.subject, wrap(mail.body, unsubUrl, env)); sent++; }
          catch (e) { errors++; console.error('tips email failed', sub.step, e?.message); break; }
        }
        sub.step++;
        await env.SYNC_KV.put(name, JSON.stringify(sub));
        break; // at most one email per subscriber per run
      }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return { sent, errors };
}

// Zoho Mail sender, using the same Zoho sign-in as the books sync.
export function zohoMailer(env, accessToken) {
  return async (to, subject, html) => {
    const server = (await env.SYNC_KV.get('zoho_accounts_server')) || 'https://accounts.zoho.com';
    const mailHost = server.replace('accounts.', 'mail.');
    const token = await accessToken();
    let accountId = await env.SYNC_KV.get('zoho_mail_account');
    if (!accountId) {
      const a = await (await fetch(`${mailHost}/api/accounts`, { headers: { Authorization: `Zoho-oauthtoken ${token}` } })).json();
      accountId = a?.data?.[0]?.accountId;
      if (!accountId) throw new Error('No Zoho Mail account available: ' + JSON.stringify(a?.status || a));
      await env.SYNC_KV.put('zoho_mail_account', String(accountId));
    }
    const r = await fetch(`${mailHost}/api/accounts/${accountId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Zoho-oauthtoken ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromAddress: env.NURTURE_FROM || 'Cruuz Management <info@cruuzmanagement.com>', toAddress: to, subject, content: html, mailFormat: 'html', askReceipt: 'no' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j?.status?.code !== 200) throw new Error('Zoho Mail send failed: ' + (j?.status?.description || r.status));
  };
}

# Comment-to-sampler bot: setup

When someone comments **SAMPLER** (any case, as its own word):

| Platform  | What happens |
|-----------|--------------|
| Instagram | They get a DM with the sampler link, and the bot replies "Sent you a DM with the link 📩" under the comment. |
| Facebook  | The same, on your Page's posts and reels. |
| YouTube   | The bot replies under the comment with the link (YouTube has no DMs). Checked every 10 minutes. |
| TikTok    | Not automated yet. Pin a comment: "Free sampler 👉 cruuzmanagement.com/free". |

The bot is already deployed at **https://cruuz-comment-bot.cruuzmanagement.workers.dev**. It does nothing until you connect your accounts below.

Plan on about 45 minutes for everything, plus Meta's review wait.

---

## 1. Add four secrets in Cloudflare (5 min)

Cloudflare dashboard → **Workers & Pages** → **cruuz-comment-bot** → **Settings** → **Variables and Secrets** → **Add**. Choose type **Secret** for each:

| Name | Value |
|------|-------|
| `ADMIN_KEY` | A long random password you make up. It unlocks the bot's control page, so keep it in your password manager. |
| `META_VERIFY_TOKEN` | Any random word you make up, e.g. `cruuz-hook-7421`. You'll paste it into Meta in step 2. |
| `META_APP_SECRET` | From step 2.5 below. |
| `YOUTUBE_CLIENT_SECRET` | From step 3.4 below. |

You'll also edit two existing **Text** variables: `META_APP_ID` (step 2.5) and `YOUTUBE_CLIENT_ID` (step 3.4).

Your control page is `https://cruuz-comment-bot.cruuzmanagement.workers.dev/?key=YOUR_ADMIN_KEY`. It shows what's connected and has the connect buttons.

---

## 2. Instagram + Facebook (20 min, then Meta review)

**2.1 Instagram account type.** In the Instagram app: Settings → **Account type and tools** → switch to a **Professional account** (Business or Creator). Then link it to your Cruuz Facebook Page (Settings → Accounts Center, or Page settings → Linked accounts).

**2.2 Allow tools to send messages.** Instagram app → Settings → **Messages and story replies** → **Message controls** → **Connected tools** → turn on **Allow access to messages**. Without this, Instagram blocks the DMs.

**2.3 Create the Meta app.** Go to [developers.facebook.com/apps](https://developers.facebook.com/apps), log in with the Facebook account that manages the Cruuz Page, and click **Create app**. Name it "Cruuz Comment Bot". When it asks for a use case or app type, choose **Business** (or the Messenger + Instagram messaging use cases if those are offered). Attach your business portfolio if you have one.

**2.4 Add the products.** In the app dashboard, add **Facebook Login for Business**, **Messenger**, **Instagram** (the "API setup with Facebook login" option) and **Webhooks**.

**2.5 Fill in the basics.** **App settings → Basic**:
- **Privacy Policy URL:** `https://cruuz-comment-bot.cruuzmanagement.workers.dev/privacy`
- Copy the **App ID** into the Cloudflare `META_APP_ID` text variable.
- Click **Show** on **App secret** and paste it into the Cloudflare `META_APP_SECRET` secret.

**2.6 Login redirect.** **Facebook Login for Business → Settings → Valid OAuth Redirect URIs:**
`https://cruuz-comment-bot.cruuzmanagement.workers.dev/meta/callback`

**2.7 Webhooks.** **Webhooks** in the left menu. Do this twice, once with **Page** selected in the dropdown and once with **Instagram**:
- **Callback URL:** `https://cruuz-comment-bot.cruuzmanagement.workers.dev/webhooks/meta`
- **Verify token:** the `META_VERIFY_TOKEN` you made in step 1
- Then subscribe to the field **`feed`** (Page) or **`comments`** (Instagram).

**2.8 Connect.** Open your control page, click **Connect Facebook + Instagram**, approve everything, and make sure your Cruuz Page is ticked. You should see "Connected ✅" with your Page and Instagram handle.

**2.9 Test.** While the app is in **Development** mode, Meta only lets it answer people who have a role on the app. Add a second account under **App roles → Roles → Testers**. Comment `SAMPLER` from that account on one of your posts. The DM should arrive within a few seconds.

**2.10 Go live for everyone (App Review).** Before the bot can answer the public, Meta needs to approve **Advanced Access** for these permissions: `pages_messaging`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_engagement`, `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`. Go to **App Review → Permissions and Features**, request each one, and complete **Business Verification** if Meta asks for it. Review is free and usually takes a few days to two weeks. Then switch the app to **Live**.

For each permission, Meta asks how you'll use it. You can paste this:

> Cruuz Management uses this app only on its own Facebook Page and Instagram professional account. When a person comments the keyword "SAMPLER" on one of our posts or reels, the app receives the comment through webhooks and sends that person one private reply (Meta's Private Replies feature) containing a link to our free sampler at cruuzmanagement.com/free, then posts a short public reply saying we've sent a DM. It sends one message per comment and never starts conversations on its own. We store only the comment id, for 60 days, to avoid sending duplicates.

Meta also wants a short screen recording: comment SAMPLER from a test account and show the DM arriving.

---

## 3. YouTube (15 min)

**3.1 Google Cloud project.** Go to [console.cloud.google.com](https://console.cloud.google.com), signed in with the Google account that owns the YouTube channel. Create a project named "cruuz-comment-bot".

**3.2 Turn on the API.** **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.

**3.3 Consent screen.** **Google Auth Platform** (or **OAuth consent screen**): choose **External**, app name "Cruuz Comment Bot", and your email. Under **Audience**, click **Publish app** so it's **In production**. This matters: in "Testing" mode Google signs the bot out every 7 days. You don't need Google's verification for your own use. When you connect in step 3.5, Google shows "Google hasn't verified this app". Click **Advanced → Go to Cruuz Comment Bot**.

**3.4 Credentials.** **Credentials → Create credentials → OAuth client ID → Web application.**
- **Authorized redirect URI:** `https://cruuz-comment-bot.cruuzmanagement.workers.dev/youtube/callback`
- Copy the **Client ID** into the Cloudflare `YOUTUBE_CLIENT_ID` text variable, and the **Client secret** into the `YOUTUBE_CLIENT_SECRET` secret.

**3.5 Connect.** Open your control page, click **Connect YouTube**, and choose the channel (pick the brand account if your channel is one). You should see "Connected ✅" with the channel name.

**3.6 Test.** Comment `SAMPLER` on one of your videos from another account, then click **Check now** on the control page. The reply shows up under the comment.

YouTube's free quota is 10,000 units a day. Checking every 10 minutes uses about 150 and each reply uses 50, so the bot can make roughly 190 replies a day. When the quota runs out, replies wait until the next day.

---

## Changing the wording or keyword

Edit these text variables in Cloudflare (Settings → Variables and Secrets). The change applies right away:

- `KEYWORDS`: comma-separated, e.g. `sampler,free`
- `SAMPLER_URL`: where people are sent
- `DM_TEXT`: the Instagram/Facebook DM. `{url}` becomes the link.
- `META_PUBLIC_REPLY_TEXT`: the public "check your DMs" reply. Leave it empty to skip.
- `YOUTUBE_REPLY_TEXT`: the YouTube reply
- `DRY_RUN`: set to `true` to pause sending. The bot then only logs what it would do.

## Checking what it did

Cloudflare → cruuz-comment-bot → **Logs** (turn on **Workers Logs** if asked). Each send logs `dm_sent` or `youtube_reply_sent`, and each failure logs `dm_failed` or `youtube_reply_failed` with Meta's or Google's reason.

## Good to know

- Instagram and Facebook allow **one DM per comment, within 7 days** of the comment. If the person replies to the DM, you can chat normally from your inbox.
- Each comment gets answered once, even if Meta sends the same event twice.
- The bot ignores your own comments, so it never answers itself.
- **TikTok:** auto-DMs from comments aren't available in the US. Public comment replies need TikTok's Business API approval. Once that's approved, it can be added here.

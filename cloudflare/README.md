# Bank alerts by email with Cloudflare (no Postmark)

Cloudflare Email Routing receives mail for your domain and runs
`email-worker.js`, which passes each raw email to KoboPath's
`POST /api/inbound/raw`. KoboPath reads the alert and records the transaction.

Users' addresses look like `alerts+<code>@yourdomain`.

## 1. Put the domain on Cloudflare
1. Sign up at cloudflare.com (free) → **Add a domain** → enter it → choose the **Free** plan.
2. Cloudflare shows two **nameservers**. In Namecheap → **Domain List** → your
   domain → **Manage** → **Nameservers** → **Custom DNS**, enter both and save.
3. Wait until Cloudflare says the domain is **Active** (minutes to a few hours).

## 2. Create the worker
1. Cloudflare → **Workers & Pages** → **Create** → **Create Worker** → name it
   `kobopath-email` → **Deploy**.
2. **Edit code**, replace everything with `email-worker.js`, then **Deploy**.
3. Worker → **Settings** → **Variables and Secrets** → add:
   - `KOBOPATH_URL` (text) = `https://<your-api>.vercel.app/api/inbound/raw`
   - `KOBOPATH_SECRET` (**Secret**) = a long random string of letters and numbers

## 3. Turn on Email Routing
1. Your domain → **Email** → **Email Routing** → **Get started / Enable**, and
   let Cloudflare add the DNS records it asks for.
2. **Routing rules** → **Catch-all address** → **Edit** → action **Send to a
   Worker** → `kobopath-email` → **Save**, and make sure it's **enabled**.

## 4. Tell the API
In Vercel (the API project) → Environments → Production, add:
- `INBOUND_ADDRESS` = `alerts@yourdomain`
- `INBOUND_WEBHOOK_SECRET` (**Secret**) = the same value as `KOBOPATH_SECRET`

Redeploy. The **Bank alerts** page now shows each user's address and the
Gmail setup steps.

## Troubleshooting
- Worker → **Logs** (Observability) shows each email and KoboPath's answer.
  `401` means the two secrets don't match.
- Email Routing → **Activity log** shows whether mail reached the worker.

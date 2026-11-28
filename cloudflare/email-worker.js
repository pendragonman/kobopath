// KoboPath bank-alert email worker for Cloudflare Email Routing.
//
// Cloudflare receives mail for your domain (e.g. alerts+<code>@kobopath.me),
// runs this worker, and the worker passes the raw email to KoboPath, which
// reads the alert and records the transaction.
//
// Set two variables on the worker (Settings → Variables and Secrets):
//   KOBOPATH_URL     https://<your-api>.vercel.app/api/inbound/raw
//   KOBOPATH_SECRET  the same value as INBOUND_WEBHOOK_SECRET on the API (type: Secret)

const MAX_BYTES = 2 * 1024 * 1024; // alerts are small; skip huge attachments

export default {
  async email(message, env) {
    if (!env.KOBOPATH_URL || !env.KOBOPATH_SECRET) {
      console.error("KOBOPATH_URL or KOBOPATH_SECRET is not set on this worker");
      return;
    }
    if (message.rawSize > MAX_BYTES) {
      console.log(`Skipping a ${message.rawSize}-byte email (too large for an alert)`);
      return;
    }

    const raw = await new Response(message.raw).text();
    const response = await fetch(env.KOBOPATH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Basic " + btoa("cloudflare:" + env.KOBOPATH_SECRET),
      },
      body: JSON.stringify({ to: message.to, from: message.from, raw }),
    });

    if (!response.ok) {
      // Shown in the worker's logs; the email is not bounced back to Gmail.
      console.error(`KoboPath answered ${response.status}: ${await response.text()}`);
    }
  },
};

import nodemailer from "nodemailer";

// Sends through Resend from your own domain when RESEND_API_KEY and
// MAIL_FROM are set in Vercel (better inbox placement, no Gmail daily cap);
// otherwise through the Gmail account, as before.
const useResend = Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

const transporter = useResend
  ? nodemailer.createTransport({
      host: "smtp.resend.com",
      port: 465,
      secure: true,
      auth: { user: "resend", pass: process.env.RESEND_API_KEY },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    })
  : nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });

// The address emails come from, e.g. "hello@kobopath.me" (or the Gmail one).
const FROM_ADDRESS = useResend ? process.env.MAIL_FROM.replace(/^.*<([^>]+)>.*$/, "$1").trim() : process.env.GMAIL_USER;
const from = (name = "KoboPath") => `"${name}" <${FROM_ADDRESS}>`;
// Replies go to a real inbox, not into the bank-alert catch-all.
const REPLY_TO = process.env.SUPPORT_EMAIL || process.env.GMAIL_USER || undefined;

export function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function sendVerificationEmail(to, name, code) {
  await transporter.sendMail({
    from: from(),
    to,
    subject: `Your verification code: ${code}`,
    text: `Hi ${name},\n\nYour KoboPath verification code is: ${code}\n\nThis code expires in 15 minutes.`,
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h2>Verify your email</h2>
        <p>Hi ${name},</p>
        <p>Your KoboPath verification code is:</p>
        <p style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #0f766e;">${code}</p>
        <p style="color: #6b7280; font-size: 14px;">This code expires in 15 minutes.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(to, name, link) {
  await transporter.sendMail({
    from: from(),
    to,
    subject: "Reset your KoboPath password",
    text: `Hi ${name},\n\nSomeone asked to reset the password for your KoboPath account.\n\nSet a new password here: ${link}\n\nThis link expires in 30 minutes. If you didn't request it, you can safely ignore this email — your password will not change.`,
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h2>Reset your password</h2>
        <p>Hi ${name},</p>
        <p>Someone asked to reset the password for your KoboPath account.</p>
        <p style="margin: 24px 0;">
          <a href="${link}" style="background: #0f766e; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">Set a new password</a>
        </p>
        <p style="color: #6b7280; font-size: 14px;">This link expires in 30 minutes.</p>
        <p style="color: #6b7280; font-size: 14px;">If you didn't request it, you can safely ignore this email — your password will not change.</p>
        <p style="color: #9ca3af; font-size: 12px; word-break: break-all;">Or paste this into your browser: ${link}</p>
      </div>
    `,
  });
}

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// A message from the Support page, sent to KoboPath's own inbox. Replying
// goes straight to the person who wrote it.
export async function sendSupportMessage({ name, email, topic, message, userId }) {
  const inbox = REPLY_TO;
  await transporter.sendMail({
    from: from("KoboPath Support"),
    to: inbox,
    replyTo: email,
    subject: `[Support] ${topic}: ${String(message).slice(0, 60).replace(/\s+/g, " ")}`,
    text: `From: ${name} <${email}>${userId ? ` (account ${userId})` : " (not signed in)"}\nTopic: ${topic}\n\n${message}`,
    html: `<div style="font-family: sans-serif; max-width: 560px;">
      <p><strong>From:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;${userId ? ` · account ${escapeHtml(userId)}` : " · not signed in"}</p>
      <p><strong>Topic:</strong> ${escapeHtml(topic)}</p>
      <p style="white-space: pre-wrap;">${escapeHtml(message)}</p>
    </div>`,
  });
}

// A KoboPath email to one person (weekly summary, bill reminder).
export async function sendUserEmail({ to, subject, text, html, unsubscribeUrl }) {
  await transporter.sendMail({
    from: from(),
    to,
    subject,
    text,
    html,
    replyTo: REPLY_TO,
    headers: unsubscribeUrl
      ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      : undefined,
  });
}

export default transporter;

// IncluMV · Supabase "Send Email" auth hook.
// Supabase calls this instead of sending its own email. It checks the signature,
// builds the IncluMV email (with the teacher's name and school) and sends it through Gmail.
// Secrets (Edge Functions → Secrets): SEND_EMAIL_HOOK_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import nodemailer from "npm:nodemailer@6.9.16";
import { Buffer } from "node:buffer";
import { buildEmail } from "./emails.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status: number, message: string) => json(status, { error: { http_code: status, message } });

const LOGO_URL = "https://inclumv.inclumv.workers.dev/email-logo.png";
let logo: Buffer | null = null;
async function getLogo() {
  if (logo) return logo;
  try { const r = await fetch(LOGO_URL); if (r.ok) logo = Buffer.from(await r.arrayBuffer()); } catch (_e) { /* send without logo */ }
  return logo;
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function mailer() {
  if (transport) return transport;
  transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465, // port 587 is blocked for Edge Functions; 465 uses SSL
    secure: true,
    auth: { user: Deno.env.get("GMAIL_USER"), pass: (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "") },
  });
  return transport;
}

function plainText(action: string, token: string) {
  if (action === "recovery") return `Your IncluMV password reset code is ${token}`;
  if (action === "email_change") return `Your IncluMV email change code is ${token}`;
  return `Your IncluMV code is ${token}`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return fail(405, "Only POST");
  const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  const brevo = Deno.env.get("BREVO_API_KEY"); // when set, emails go through Brevo instead of Gmail
  const brevoFrom = Deno.env.get("BREVO_SENDER") || user;
  if (!secret || (!brevo && (!user || !pass))) return fail(500, "Email is not set up yet: add SEND_EMAIL_HOOK_SECRET and either BREVO_API_KEY + BREVO_SENDER or GMAIL_USER + GMAIL_APP_PASSWORD in Edge Function secrets.");

  const payload = await req.text();
  let data: any;
  try {
    data = new Webhook(secret.replace(/^v1,whsec_/, "")).verify(payload, Object.fromEntries(req.headers));
  } catch (_e) {
    return fail(401, "Signature check failed");
  }

  const u = data.user || {};
  const e = data.email_data || {};
  const md = u.user_metadata || {};
  const from = `IncluMV <${user}>`;
  const sends: Array<{ to: string; token: string }> = [];
  if (e.email_action_type === "email_change") {
    if (e.token && u.email) sends.push({ to: u.email, token: e.token });
    if (e.token_new && u.new_email) sends.push({ to: u.new_email, token: e.token_new });
  } else if (u.email && e.token) {
    sends.push({ to: u.email, token: e.token });
  }
  if (!sends.length) return fail(400, "Nothing to send");

  // Supabase waits at most 5 seconds for this hook. Connecting to Gmail can take longer,
  // so answer straight away and send the email in the background.
  const viaBrevo = async () => {
    for (const s of sends) {
      const m = buildEmail({ action: e.email_action_type, token: s.token, name: md.name, school: md.school, logo: LOGO_URL });
      try {
        const r = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: { "api-key": brevo!, "Content-Type": "application/json", accept: "application/json" },
          body: JSON.stringify({ sender: { name: "IncluMV", email: brevoFrom }, to: [{ email: s.to }], subject: m.subject, htmlContent: m.html, textContent: m.text }),
        });
        const out = await r.text();
        if (r.ok) console.log("sent via brevo", e.email_action_type, out); else console.error("brevo failed", r.status, out);
      } catch (err) {
        console.error("brevo failed", (err as Error)?.message);
      }
    }
  };
  const job = brevo ? viaBrevo() : (async () => {
    for (const s of sends) {
      const m = buildEmail({ action: e.email_action_type, token: s.token, name: md.name, school: md.school });
      try {
        // Plain text only: simple emails like this land in the inbox, not Spam.
        const info = await mailer().sendMail({ from, to: s.to, subject: m.subject, text: plainText(e.email_action_type, s.token) });
        console.log("sent", e.email_action_type, info?.messageId || "");
      } catch (err) {
        transport = null;
        console.error("send failed", (err as Error)?.message);
      }
    }
  })();
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(job);
  else await job;
  return json(200, {});
});

// IncluMV · owner phone notifications (Web Push).
// Called only by the database (imv_private.push_send through pg_net). It encrypts each message
// and hands it to Apple / Google push. It works only with IncluMV's own VAPID key pair: the private key
// comes from the database vault in the request and must match the public key below.
import webpush from "npm:web-push@3.6.7";
import { createECDH } from "node:crypto";
import { Buffer } from "node:buffer";

const PUBLIC_KEY = "BMbxVTCC8UebLakiG24343Fk7CcT92Xy9go8ONKNA-FkJVAHuL21wHj_xecTdoAQHQygXavNcuFgbrjxRrIdQs4";
const SUBJECT = "https://inclumv.inclumv.workers.dev";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function keyMatches(priv: string) {
  try { const e = createECDH("prime256v1"); e.setPrivateKey(Buffer.from(priv, "base64url")); return e.getPublicKey().toString("base64url") === PUBLIC_KEY; }
  catch (_e) { return false; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Only POST" });
  let d: any; try { d = await req.json(); } catch (_e) { return json(400, { error: "Bad body" }); }
  if (typeof d?.vapid !== "string" || !keyMatches(d.vapid)) return json(401, { error: "Not allowed" });
  const subs = Array.isArray(d.subs) ? d.subs.slice(0, 50) : [];
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, d.vapid);
  const payload = JSON.stringify({ title: String(d.title || "IncluMV").slice(0, 120), body: String(d.body || "").slice(0, 300), url: String(d.url || "/admin.html"), tag: d.tag || undefined });
  const gone: string[] = [], out: unknown[] = [];
  await Promise.all(subs.map(async (s: any) => {
    try { const r = await webpush.sendNotification(s, payload, { TTL: 86400, urgency: "high" }); out.push({ ok: r.statusCode }); }
    catch (e: any) { out.push({ err: e?.statusCode || String(e?.message || e).slice(0, 120) }); if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.endpoint); }
  }));
  if (gone.length && d.hook) {
    const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY");
    if (url && key) { try { await fetch(url + "/rest/v1/rpc/imv_push_gone", { method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ hook: d.hook, endpoints: gone }) }); } catch (_e) { /* ignore */ } }
  }
  return json(200, { sent: out, removed: gone.length });
});

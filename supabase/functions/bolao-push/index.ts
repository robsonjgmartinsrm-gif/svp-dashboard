import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webpush from "npm:web-push@3.6.7";

const site = "https://bolao-lotofacil-amigos.hardyblackbird4.chatgpt.site";
const url = Deno.env.get("SUPABASE_URL")!;
const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const cors = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (body: object, status = 200) => Response.json(body, { status, headers: cors });
const hostname = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)?push\.apple\.com)$/;
function pushAddress(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && !u.hash &&
      hostname.test(u.hostname) && u.pathname !== "/";
  } catch { return false; }
}
async function config() {
  const result = await service.rpc("bolao_push_settings");
  if (result.error) throw new Error("settings");
  return result.data as { publicKey: string | null; privateKey: string | null; dispatch: string };
}
async function publicKey() {
  const current = await config();
  if (current.publicKey) return current.publicKey;
  const next = webpush.generateVAPIDKeys();
  const { data, error } = await service.rpc("bolao_push_settings", {
    new_public: next.publicKey, new_private: next.privateKey,
  });
  if (error || !data?.publicKey) throw new Error("vapid");
  return data.publicKey;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 4800) return json({ error: "size" }, 413);
    const body = JSON.parse(raw);
    if (body.op === "deliver") {
      if (req.headers.has("origin")) return json({ error: "forbidden" }, 403);
      const stamp = req.headers.get("x-bolao-timestamp") ?? "";
      const signature = req.headers.get("x-bolao-signature") ?? "";
      if (!/^\d{10}$/.test(stamp) || !/^[a-f0-9]{64}$/.test(signature) ||
          Math.abs(Date.now() / 1000 - Number(stamp)) > 90) return json({ error: "forbidden" }, 403);
      const keys = await config();
      const text = new TextEncoder();
      const mac = await crypto.subtle.importKey("raw", text.encode(keys.dispatch),
        { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      const digest = Uint8Array.from(signature.match(/../g)!, h => parseInt(h, 16));
      if (!(await crypto.subtle.verify("HMAC", mac, digest, text.encode(stamp)))) return json({ error: "forbidden" }, 403);
      if (!keys.publicKey || !keys.privateKey) return json({ processed: 0 });
      const { data, error } = await service.rpc("bolao_push_claim");
      if (error) throw new Error("claim");
      for (let i = 0; i < data.length; i += 20) {
        await Promise.all(data.slice(i, i + 20).map(async (d) => {
          let outcome = "";
          try {
            if (!pushAddress(d.endpoint)) { outcome = "expired"; return; }
            await webpush.sendNotification(
              { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth_secret } },
              JSON.stringify({ game: d.game_id }),
              { TTL: 86400, timeout: 4500, urgency: "normal",
                topic: d.game_id.replaceAll("-", ""),
                vapidDetails: { subject: site, publicKey: keys.publicKey!, privateKey: keys.privateKey! } },
            );
            outcome = "done";
          } catch (e) {
            const status = (e as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) outcome = "expired";
            // Temporary errors stay queued for bounded retries.
          } finally {
            if (outcome) {
              const { error: completeError } = await service.rpc("bolao_push_complete", {
                game: d.game_id, address: d.endpoint, outcome,
              });
              if (completeError) console.error("Push completion error", completeError.code);
            }
          }
        }));
      }
      return json({ processed: data.length });
    }
    if (req.headers.get("origin") !== site) return json({ error: "origin" }, 403);
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "login" }, 401);
    const { data: { user }, error } = await service.auth.getUser(auth.slice(7));
    if (error || !user?.email_confirmed_at) return json({ error: "login" }, 401);
    if (body.op === "key") return json({ publicKey: await publicKey() });
    if (!["subscribe", "unsubscribe", "status"].includes(body.op) || !pushAddress(body.endpoint)) {
      return json({ error: "subscription" }, 400);
    }
    const result = await service.rpc("bolao_push_device", {
      op: body.op, owner_id: user.id, address: body.endpoint,
      key_p256dh: typeof body.keys?.p256dh === "string" ? body.keys.p256dh : null,
      key_auth: typeof body.keys?.auth === "string" ? body.keys.auth : null,
    });
    if (result.error) throw new Error("device");
    return json({ active: result.data === true });
  } catch (e) {
    if (e instanceof SyntaxError) return json({ error: "json" }, 400);
    console.error("Bolão push operation failed");
    return json({ error: "push" }, 500);
  }
});

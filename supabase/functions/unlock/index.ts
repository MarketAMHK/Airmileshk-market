// AirMilesHK Marketplace — "unlock" Edge Function (see supabase/020_paid_unlock.sql)
// The buyer of an agreed direct deal pays the unlock fee through an Airwallex payment link.
//   POST { action: "create", offer_id }  → buyer only → { url } (or { paid: true })
//   POST { action: "verify", offer_id }  → buyer or seller → { paid: boolean }
// Secrets (Supabase → Edge Functions → Secrets), never in the site files:
//   AIRWALLEX_CLIENT_ID, AIRWALLEX_API_KEY
//   optional: AIRWALLEX_ACCOUNT_ID (if the key is linked to several accounts), AIRWALLEX_ENV=demo (sandbox)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "npm:@supabase/supabase-js@2";

const AW = Deno.env.get("AIRWALLEX_ENV") === "demo" ? "https://api-demo.airwallex.com" : "https://api.airwallex.com";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

let token = "", tokenUntil = 0;
async function awToken(): Promise<string> {
  if (token && Date.now() < tokenUntil) return token;
  const headers: Record<string, string> = {
    "x-client-id": Deno.env.get("AIRWALLEX_CLIENT_ID") ?? "",
    "x-api-key": Deno.env.get("AIRWALLEX_API_KEY") ?? "",
    "Content-Type": "application/json",
  };
  const acct = Deno.env.get("AIRWALLEX_ACCOUNT_ID");
  if (acct) headers["x-login-as"] = acct;
  const r = await fetch(AW + "/api/v1/authentication/login", { method: "POST", headers, body: "{}" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.token) throw new Error("Airwallex login failed (" + r.status + "). Check the keys in Supabase secrets.");
  token = d.token;
  tokenUntil = Date.now() + 25 * 60 * 1000; // tokens last 30 minutes
  return token;
}
async function aw(path: string, init: RequestInit = {}) {
  const r = await fetch(AW + path, {
    ...init,
    headers: { Authorization: "Bearer " + (await awToken()), "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Airwallex error " + r.status + ": " + (d.message ?? d.code ?? "unknown"));
  return d;
}
const ref = (id: string) => "OF-" + id.replace(/-/g, "").slice(0, 4).toUpperCase();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { action, offer_id } = await req.json();
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ error: "Please sign in first." }, 401);
    if (action === "check") { // admin only: tests the Airwallex keys, reveals nothing
      const { data: me } = await asUser.from("profiles").select("is_admin").eq("id", user.id).maybeSingle();
      if (!me?.is_admin) return json({ error: "Admins only." }, 403);
      await awToken();
      return json({ ok: true, env: AW.includes("demo") ? "sandbox" : "live" });
    }
    // Reading through the user's own session applies the normal rules: only the two parties (or an admin) see the deal.
    const { data: o } = await asUser.from("offers")
      .select("id,buyer_id,seller_id,status,total_usd,unlock_status,unlock_fee_usd,unlock_link_id,unlock_url,listing:listings(programme)")
      .eq("id", offer_id).maybeSingle();
    if (!o) return json({ error: "Deal not found." }, 404);
    const paid = o.unlock_status === "paid" || o.unlock_status === "waived";

    if (action === "create") {
      if (o.buyer_id !== user.id) return json({ error: "Only the buyer unlocks contact details." }, 403);
      if (o.status !== "accepted" && o.status !== "completed") return json({ error: "Agree a price first." }, 400);
      if (paid) return json({ paid: true });
      if (o.unlock_status === "pending" && o.unlock_url) return json({ url: o.unlock_url });
      const fee = Number(o.unlock_fee_usd) || Math.max(Math.round(Number(o.total_usd || 0) * 3) / 100, 25);
      // deno-lint-ignore no-explicit-any
      const prog = (o.listing as any)?.programme ?? "deal";
      const link = await aw("/api/v1/pa/payment_links/create", {
        method: "POST",
        body: JSON.stringify({
          amount: fee,
          currency: "USD",
          title: "AirMilesHK Marketplace: contact details for " + prog + " (" + ref(o.id) + ")",
          description: "Unlock fee for deal " + ref(o.id) + ". After paying, return to the deal page to see the seller's contact details.",
          reusable: false,
        }),
      });
      if (!link.url) throw new Error("Airwallex did not return a payment link.");
      const { error } = await service.rpc("set_unlock_link", { p_offer: o.id, p_link: link.id, p_url: link.url });
      if (error) throw new Error(error.message);
      return json({ url: link.url });
    }

    if (action === "verify") {
      if (paid) return json({ paid: true });
      if (!o.unlock_link_id) return json({ paid: false });
      const link = await aw("/api/v1/pa/payment_links/" + encodeURIComponent(o.unlock_link_id));
      if (String(link.status).toUpperCase() === "PAID") {
        const { error } = await service.rpc("mark_unlock_paid", { p_offer: o.id, p_status: "paid" });
        if (error) throw new Error(error.message);
        return json({ paid: true });
      }
      return json({ paid: false });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

// Momentum: раз в минуту (pg_cron) отправляет наступившие напоминания как Web Push.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: rows } = await admin.from("app_secrets").select("name,value")
    .in("name", ["vapid_public", "vapid_private", "vapid_subject", "cron_secret"]);
  const sec: Record<string, string> = Object.fromEntries((rows || []).map((r) => [r.name, r.value]));
  if (!sec.cron_secret || req.headers.get("x-cron-secret") !== sec.cron_secret) {
    return new Response("forbidden", { status: 403 });
  }
  webpush.setVapidDetails(sec.vapid_subject || "mailto:momentum@example.com", sec.vapid_public, sec.vapid_private);
  const now = new Date();
  const since = new Date(now.getTime() - 6 * 3600_000);
  const { data: due } = await admin.from("reminders").select("id,user_id,key,title,body")
    .eq("sent", false).lte("fire_at", now.toISOString()).gte("fire_at", since.toISOString()).limit(200);
  if (!due?.length) return Response.json({ sent: 0 });
  await admin.from("reminders").update({ sent: true }).in("id", due.map((r) => r.id));
  const users = [...new Set(due.map((r) => r.user_id))];
  const { data: subs } = await admin.from("push_subs").select("id,user_id,endpoint,p256dh,auth").in("user_id", users);
  let sent = 0;
  const dead = new Set<number>();
  for (const r of due) {
    for (const s of (subs || []).filter((x) => x.user_id === r.user_id && !dead.has(x.id))) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: r.title, body: r.body, tag: "mom-" + r.key }),
          { TTL: 3600, urgency: "high" },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) dead.add(s.id);
      }
    }
  }
  if (dead.size) await admin.from("push_subs").delete().in("id", [...dead]);
  return Response.json({ sent, due: due.length });
});

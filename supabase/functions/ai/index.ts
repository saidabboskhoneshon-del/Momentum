// Momentum: AI-прокси. Ключ Claude лежит в секрете ANTHROPIC_API_KEY, а не в браузере.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: "Нужно войти в облако" }, 401);
  // Доступ к ключу Claude — только у владельца (первый пользователь, вызвавший функцию).
  const { data: own } = await admin.from("app_secrets").select("value").eq("name", "owner_id").maybeSingle();
  if (!own) await admin.from("app_secrets").insert({ name: "owner_id", value: u.user.id });
  else if (own.value !== u.user.id) return json({ error: "AI доступен только владельцу приложения" }, 403);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "На сервере не задан ключ Claude (ANTHROPIC_API_KEY)" }, 500);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  // Модель выбирает сервер (а не браузер), чтобы расходы были предсказуемыми: по умолчанию дешёвая Haiku.
  const model = Deno.env.get("AI_MODEL") || "claude-haiku-5-5";
  const payload: Record<string, unknown> = {
    model,
    max_tokens: Math.min(2500, Math.max(50, Number(body.max_tokens) || 1000)),
    messages: Array.isArray(body.messages) ? body.messages.slice(-24) : [],
  };
  if (typeof body.system === "string") payload.system = body.system.slice(0, 60000);
  // Запасной режим: при перегрузке/временной ошибке Claude пробуем ещё раз через секунду.
  const call = () => fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(payload),
  });
  let r = await call();
  if ([429, 500, 502, 503, 529].includes(r.status)) {
    await new Promise((res) => setTimeout(res, 1200));
    r = await call();
  }
  const d: any = await r.json().catch(() => null);
  if (!r.ok || !d || d.error) return json({ error: d?.error?.message || ("Claude API: HTTP " + r.status) }, 502);
  const text = (d.content || []).map((b: any) => (b.type === "text" ? b.text : "")).join("");
  return json({ text });
});

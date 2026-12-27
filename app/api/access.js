import { env } from "cloudflare:workers";

export const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff"
};
export const json = (obj, status = 200) => Response.json(obj, { status, headers });

// Server components and API routes use the same platform identity check.
// In production a missing owner setting never grants access.
export async function accessStatus(user, bind = false) {
  if (import.meta.env.DEV === true) return 200;
  const id = user?.userId;
  const email = user?.email;
  if (typeof id !== "string" || !id.trim() || id.includes(",") ||
      typeof email !== "string" || !/^[^@\s,]+@[^@\s,]+$/.test(email)) return 401;
  const owner = env.STRATE_OWNER_EMAIL;
  if (typeof owner !== "string" || email.toLowerCase() !== owner.toLowerCase()) return 403;
  // Only a verified owner write can establish the persistent Site-specific ID.
  const key = "access/owner-v1";
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id));
  const tag = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
  let lock = await env.BUCKET.get(key);
  if (!lock && bind) {
    await env.BUCKET.put(key,tag,{onlyIf:{etagDoesNotMatch:"*"}});
    lock = await env.BUCKET.get(key);
    if (!lock) return 403;
  }
  return !lock || await lock.text() === tag ? 200 : 403;
}

export async function denied(request) {
  const write = request.method !== "GET";
  if (write && (request.headers.get("x-strate") !== "1" ||
      ["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site"))))
    return json({error:"Accès refusé."},403);
  const status = await accessStatus({
    userId: request.headers.get("oai-authenticated-user-id"),
    email: request.headers.get("oai-authenticated-user-email")
  },write);
  if (status === 401) return json({ error: "Connexion ChatGPT requise." }, 401);
  if (status !== 200) {
    return json({ error: "Accès réservé au propriétaire." }, 403);
  }
}

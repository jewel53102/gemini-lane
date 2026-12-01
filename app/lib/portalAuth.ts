/*
 * Basic-auth logins for the OptiMind portal.
 *
 * OPTIMIND_PORTAL_USERS holds one entry per person, so the board knows who made
 * each change:  {"ruby":{"name":"Ruby","sha256":"<hex of password>"}, ...}
 * The original shared login (user "optimind" + OPTIMIND_PORTAL_PASSWORD) keeps
 * working until it is removed from the environment.
 */

export type PortalUser = { id: string; name: string };

type UserEntry = { name?: string; sha256?: string };

const SHARED_USERNAME = "optimind";

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readUsers(): Record<string, UserEntry> {
  const raw = process.env.OPTIMIND_PORTAL_USERS;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** Returns the signed-in person for a Basic auth header, or null. */
export async function portalUserFromHeader(auth: string | null): Promise<PortalUser | null> {
  if (!auth || !auth.startsWith("Basic ")) return null;
  let decoded: string;
  try {
    decoded = atob(auth.slice(6));
  } catch {
    return null;
  }
  const sep = decoded.indexOf(":");
  if (sep === -1) return null;
  const user = decoded.slice(0, sep).trim().toLowerCase();
  const pass = decoded.slice(sep + 1);
  if (!user || !pass) return null;

  const entry = readUsers()[user];
  if (entry && entry.sha256) {
    const hash = await sha256Hex(pass);
    if (safeEqual(hash, entry.sha256.toLowerCase())) {
      return { id: user, name: entry.name || user };
    }
    return null;
  }

  const sharedPass = process.env.OPTIMIND_PORTAL_PASSWORD;
  if (user === SHARED_USERNAME && sharedPass && safeEqual(pass, sharedPass)) {
    return { id: SHARED_USERNAME, name: "Shared login" };
  }
  return null;
}

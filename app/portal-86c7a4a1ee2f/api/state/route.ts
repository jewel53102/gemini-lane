import { NextRequest, NextResponse } from "next/server";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { portalUserFromHeader } from "../../../lib/portalAuth";

/*
 * Shared sprint-board progress for the OptiMind portal (Supabase tables
 * optimind_board_state and optimind_board_log — see supabase/optimind_board.sql).
 *   GET  -> { user, status, checks, recs, log }
 *   POST -> { changes: [{ store, key, value }] }   value null clears the entry
 *        or { replace: { status, checks, recs } } to restore a backup
 * Every change is attributed to the signed-in person in the log table.
 */

export const dynamic = "force-dynamic";

const STATE = "optimind_board_state";
const LOG = "optimind_board_log";

type Store = "status" | "checks" | "recs";
const STORES: Store[] = ["status", "checks", "recs"];
const STATUS_VALUES = new Set(["planned", "progress", "complete", "blocked"]);
const ITEM_KEY = /^(k\d{3,4}|auto-p\d{1,3})$/;
const CHECK_KEY = /^(k\d{3,4}|auto-p\d{1,3})-c\d{1,2}$/;
const REC_KEY = /^\d{1,3}$/;

function db(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function validKey(store: Store, key: string): boolean {
  if (store === "status") return ITEM_KEY.test(key);
  if (store === "checks") return CHECK_KEY.test(key);
  return REC_KEY.test(key);
}

/** Normalise a value for storage; undefined means "invalid", null means "clear". */
function cleanValue(store: Store, value: unknown): string | null | undefined {
  if (value === null || value === false) return null;
  if (store === "checks") return value === true || value === "1" || value === 1 ? "1" : undefined;
  if (typeof value === "string" && STATUS_VALUES.has(value)) return value;
  return undefined;
}

function reply(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(request: NextRequest) {
  const user = await portalUserFromHeader(request.headers.get("authorization"));
  if (!user) return reply({ error: "unauthorized" }, { status: 401 });
  const supabase = db();
  if (!supabase) return reply({ error: "not configured" }, { status: 503 });

  const [state, log] = await Promise.all([
    supabase.from(STATE).select("store,key,value").limit(10000),
    supabase.from(LOG).select("at,user_name,store,key,value,action").order("id", { ascending: false }).limit(50),
  ]);
  if (state.error) {
    console.error("[optimind-state] read failed", state.error.message);
    return reply({ error: "unavailable" }, { status: 503 });
  }
  const out: Record<Store, Record<string, string | boolean>> = { status: {}, checks: {}, recs: {} };
  for (const row of state.data || []) {
    const store = row.store as Store;
    if (!STORES.includes(store)) continue;
    out[store][row.key] = store === "checks" ? true : row.value;
  }
  return reply({ user, ...out, log: log.data || [] });
}

export async function POST(request: NextRequest) {
  const user = await portalUserFromHeader(request.headers.get("authorization"));
  if (!user) return reply({ error: "unauthorized" }, { status: 401 });
  const supabase = db();
  if (!supabase) return reply({ error: "not configured" }, { status: 503 });

  let body: { changes?: unknown; replace?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply({ error: "bad json" }, { status: 400 });
  }
  const now = new Date().toISOString();

  if (body.replace && typeof body.replace === "object") {
    const rep = body.replace as Record<string, Record<string, unknown>>;
    const rows: { store: Store; key: string; value: string; updated_by: string; updated_at: string }[] = [];
    for (const store of STORES) {
      const src = rep[store] && typeof rep[store] === "object" ? rep[store] : {};
      for (const [key, value] of Object.entries(src)) {
        const v = cleanValue(store, value);
        if (validKey(store, key) && v) rows.push({ store, key, value: v, updated_by: user.name, updated_at: now });
      }
    }
    const del = await supabase.from(STATE).delete().in("store", STORES);
    if (del.error) return reply({ error: "unavailable" }, { status: 503 });
    if (rows.length) {
      const ins = await supabase.from(STATE).insert(rows);
      if (ins.error) return reply({ error: "unavailable" }, { status: 503 });
    }
    await supabase.from(LOG).insert({ user_name: user.name, action: "restored a backup" });
    return reply({ ok: true, accepted: rows.length });
  }

  if (!Array.isArray(body.changes)) return reply({ error: "nothing to do" }, { status: 400 });
  if (body.changes.length > 2000) return reply({ error: "too many changes" }, { status: 413 });

  const upserts = new Map<string, { store: Store; key: string; value: string; updated_by: string; updated_at: string }>();
  const deletes: { store: Store; key: string }[] = [];
  const logRows: { user_name: string; store: Store; key: string; value: string | null }[] = [];
  const rejected: unknown[] = [];

  for (const c of body.changes as { store?: Store; key?: string; value?: unknown }[]) {
    const store = c && c.store;
    const key = c && typeof c.key === "string" ? c.key : "";
    if (!store || !STORES.includes(store) || !validKey(store, key)) {
      rejected.push(c);
      continue;
    }
    const v = cleanValue(store, c.value);
    if (v === undefined) {
      rejected.push(c);
      continue;
    }
    const id = store + "|" + key;
    if (v === null) {
      upserts.delete(id);
      deletes.push({ store, key });
    } else {
      upserts.set(id, { store, key, value: v, updated_by: user.name, updated_at: now });
    }
    logRows.push({ user_name: user.name, store, key, value: v });
  }

  if (upserts.size) {
    const r = await supabase.from(STATE).upsert([...upserts.values()], { onConflict: "store,key" });
    if (r.error) {
      console.error("[optimind-state] write failed", r.error.message);
      return reply({ error: "unavailable" }, { status: 503 });
    }
  }
  for (const store of STORES) {
    const keys = deletes.filter((d) => d.store === store && !upserts.has(store + "|" + d.key)).map((d) => d.key);
    if (!keys.length) continue;
    const r = await supabase.from(STATE).delete().eq("store", store).in("key", keys);
    if (r.error) {
      console.error("[optimind-state] delete failed", r.error.message);
      return reply({ error: "unavailable" }, { status: 503 });
    }
  }
  if (logRows.length) await supabase.from(LOG).insert(logRows);
  return reply({ ok: true, accepted: logRows.length, rejected });
}

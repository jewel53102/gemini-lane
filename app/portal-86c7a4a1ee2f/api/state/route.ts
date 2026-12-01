import { NextRequest, NextResponse } from "next/server";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { portalUserFromHeader } from "../../../lib/portalAuth";

/*
 * Shared sprint-board progress for the OptiMind portal (Supabase tables
 * optimind_board_state, optimind_board_log and optimind_board_cards — see
 * supabase/optimind_board.sql).
 *   GET  -> { user, status, checks, recs, cards, log }
 *   POST -> { changes: [{ store, key, value }] }   value null clears the entry
 *        or { replace: { status, checks, recs } } to restore a backup
 *        or { addCard: { col, title, desc, tag, doneWhen } }  -> { card }
 *        or { editCard: { id, title, desc, tag, doneWhen: [text | {text, link, note}] } }
 *        or { moveCard: { id, col, title } }
 *        or { deleteCard: "<card id>", title }
 *        or { addSprint | editSprint: { id, theme, bigRock, goal, meetings, cost, start, end } }
 *        or { deleteSprint: "<sprint id>" }   (only sprints created in the browser, once empty)
 * Deleting a card from the original plan (k001–k999, defined in js/data.js) stores a
 * tombstone row in optimind_board_cards; GET lists those ids under "hidden".
 * Editing one stores its new text in a row with the same id (col "-"); GET lists
 * those under "edits". Moving any card stores a row with id "place:<card id>" whose
 * col is the column it now sits in; GET lists those under "places".
 * Every change is attributed to the signed-in person in the log table.
 */

export const dynamic = "force-dynamic";

const STATE = "optimind_board_state";
const LOG = "optimind_board_log";
const CARDS = "optimind_board_cards";
const CARD_COLS = "id,col,title,description,tag,done_when,created_by,created_at";
const COL_ID = /^(\d{2}|B\d{1,2}|BL)$/;
const FIRST_BROWSER_CARD = 1001; // cards added in the browser are k1001, k1002 …
const SPRINTS_T = "optimind_board_sprints";
const SPRINT_COLS = "id,theme,big_rock,goal,meetings,cost,start_date,end_date,created_by,created_at";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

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

  const [state, log, cards, sprints] = await Promise.all([
    supabase.from(STATE).select("store,key,value").limit(10000),
    supabase.from(LOG).select("at,user_name,store,key,value,action").order("id", { ascending: false }).limit(50),
    supabase.from(CARDS).select(CARD_COLS + ",deleted_at").order("created_at", { ascending: true }).limit(2000),
    supabase.from(SPRINTS_T).select(SPRINT_COLS).is("deleted_at", null).order("start_date", { ascending: true }).limit(200),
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
  if (cards.error) console.error("[optimind-state] cards read failed", cards.error.message);
  const rows = (cards.data || []) as unknown as ({ id: string; deleted_at: string | null } & Record<string, unknown>)[];
  const live = rows.filter((r) => !r.deleted_at && /^k\d{4}$/.test(r.id)).map(({ deleted_at, ...r }) => { void deleted_at; return r; });
  const hidden = rows.filter((r) => r.deleted_at && /^k\d{3}$/.test(r.id)).map((r) => r.id);
  const edits = rows.filter((r) => !r.deleted_at && /^k\d{3}$/.test(r.id)).map(({ deleted_at, ...r }) => { void deleted_at; return r; });
  const places = rows.filter((r) => !r.deleted_at && r.id.startsWith("place:"))
    .map((r) => ({ id: r.id.slice(6), col: r.col, at: r.created_at, by: r.created_by }));
  if (sprints.error) console.error("[optimind-state] sprints read failed", sprints.error.message);
  return reply({ user, ...out, cards: live, hidden, edits, places, sprints: sprints.data || [], log: log.data || [] });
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
  const b = body as { addCard?: unknown; deleteCard?: unknown };

  if (b.addCard && typeof b.addCard === "object") {
    const c = b.addCard as { col?: unknown; title?: unknown; desc?: unknown; tag?: unknown; doneWhen?: unknown };
    const col = typeof c.col === "string" ? c.col : "";
    const title = typeof c.title === "string" ? c.title.trim() : "";
    const desc = typeof c.desc === "string" ? c.desc.trim() : "";
    const tag = typeof c.tag === "string" && c.tag.trim() ? c.tag.trim() : "New";
    const steps = Array.isArray(c.doneWhen)
      ? c.doneWhen.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean)
      : [];
    if (!COL_ID.test(col) || !title || title.length > 200 || desc.length > 2000 || tag.length > 40 ||
        steps.length > 20 || steps.some((x) => x.length > 500)) {
      return reply({ error: "invalid card" }, { status: 400 });
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      // highest browser-added id so far (k1001 … k9999 sort correctly as text)
      const last = await supabase.from(CARDS).select("id").like("id", "k____").order("id", { ascending: false }).limit(1);
      let next = FIRST_BROWSER_CARD;
      for (const row of last.data || []) {
        const n = Number(String(row.id).slice(1));
        if (Number.isFinite(n) && n >= next) next = n + 1;
      }
      const row = { id: "k" + next, col, title, description: desc, tag, done_when: steps, created_by: user.name };
      const ins = await supabase.from(CARDS).insert(row).select(CARD_COLS).single();
      if (!ins.error) {
        await supabase.from(LOG).insert({ user_name: user.name, key: row.id, action: "added card: " + title.slice(0, 120) + " (" + col + ")" });
        return reply({ ok: true, card: ins.data });
      }
      if (ins.error.code !== "23505") {
        console.error("[optimind-state] add card failed", ins.error.message);
        return reply({ error: "unavailable" }, { status: 503 });
      }
    }
    return reply({ error: "busy, try again" }, { status: 409 });
  }

  const e = (body as { editCard?: unknown }).editCard;
  if (e && typeof e === "object") {
    const c = e as { id?: unknown; title?: unknown; desc?: unknown; tag?: unknown; doneWhen?: unknown };
    const id = typeof c.id === "string" ? c.id : "";
    const title = typeof c.title === "string" ? c.title.trim() : "";
    const desc = typeof c.desc === "string" ? c.desc.trim() : "";
    const tag = typeof c.tag === "string" && c.tag.trim() ? c.tag.trim() : "New";
    const raw = Array.isArray(c.doneWhen) ? c.doneWhen : [];
    const steps: (string | { text: string; link?: string; note?: string })[] = [];
    for (const st of raw) {
      if (typeof st === "string") { if (st.trim()) steps.push(st.trim()); continue; }
      if (!st || typeof st !== "object") continue;
      const o = st as { text?: unknown; link?: unknown; note?: unknown };
      const text = typeof o.text === "string" ? o.text.trim() : "";
      if (!text) continue;
      const step: { text: string; link?: string; note?: string } = { text };
      if (typeof o.link === "string" && /^[\w./#-]{1,300}$/.test(o.link)) step.link = o.link;
      if (typeof o.note === "string" && o.note.length <= 1000) step.note = o.note;
      steps.push(step);
    }
    if (!/^k\d{3,4}$/.test(id) || !title || title.length > 200 || desc.length > 2000 || tag.length > 40 ||
        steps.length > 20 || steps.some((x) => (typeof x === "string" ? x : x.text).length > 500)) {
      return reply({ error: "invalid card" }, { status: 400 });
    }
    const existing = await supabase.from(CARDS).select("id,deleted_at").eq("id", id).maybeSingle();
    if (existing.error) return reply({ error: "unavailable" }, { status: 503 });
    if (existing.data && existing.data.deleted_at) return reply({ error: "card was deleted" }, { status: 404 });
    let res;
    if (/^k\d{4}$/.test(id)) {
      if (!existing.data) return reply({ error: "not found" }, { status: 404 });
      res = await supabase.from(CARDS).update({ title, description: desc, tag, done_when: steps }).eq("id", id).select(CARD_COLS).single();
    } else {
      // a card from the original plan: store the edited version alongside it
      res = await supabase.from(CARDS).upsert(
        { id, col: "-", title, description: desc, tag, done_when: steps, created_by: user.name, deleted_at: null },
        { onConflict: "id" },
      ).select(CARD_COLS).single();
    }
    if (res.error) {
      console.error("[optimind-state] edit card failed", res.error.message);
      return reply({ error: "unavailable" }, { status: 503 });
    }
    await supabase.from(LOG).insert({ user_name: user.name, key: id, action: "edited card: " + title.slice(0, 120) });
    return reply({ ok: true, card: res.data });
  }

  const sp = body as { addSprint?: unknown; editSprint?: unknown; deleteSprint?: unknown };
  if ((sp.addSprint && typeof sp.addSprint === "object") || (sp.editSprint && typeof sp.editSprint === "object")) {
    const isAdd = !!sp.addSprint;
    const x = (isAdd ? sp.addSprint : sp.editSprint) as Record<string, unknown>;
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const id = str(x.id, 2);
    const row = {
      theme: str(x.theme, 120),
      big_rock: str(x.bigRock, 500),
      goal: str(x.goal, 2000),
      meetings: str(x.meetings, 200) || "TBD",
      cost: Math.round(Number(x.cost)),
      start_date: str(x.start, 10),
      end_date: str(x.end, 10),
    };
    if (!/^\d{2}$/.test(id) || !row.theme || !ISO_DATE.test(row.start_date) || !ISO_DATE.test(row.end_date) ||
        row.end_date < row.start_date || !Number.isFinite(row.cost) || row.cost < 0 || row.cost > 1000000) {
      return reply({ error: "invalid sprint" }, { status: 400 });
    }
    let res;
    if (isAdd) {
      res = await supabase.from(SPRINTS_T).insert({ id, ...row, created_by: user.name }).select(SPRINT_COLS).single();
      if (res.error && res.error.code === "23505") return reply({ error: "that sprint number exists" }, { status: 409 });
    } else {
      res = await supabase.from(SPRINTS_T).update(row).eq("id", id).is("deleted_at", null).select(SPRINT_COLS).single();
    }
    if (res.error) {
      console.error("[optimind-state] sprint save failed", res.error.message);
      return reply({ error: "unavailable" }, { status: 503 });
    }
    await supabase.from(LOG).insert({ user_name: user.name, key: "sprint " + id, action: (isAdd ? "created" : "edited") + " Sprint " + id + ": " + row.theme.slice(0, 100) });
    return reply({ ok: true, sprint: res.data });
  }

  if (typeof sp.deleteSprint === "string") {
    const id = sp.deleteSprint;
    if (!/^\d{2}$/.test(id)) return reply({ error: "bad sprint id" }, { status: 400 });
    const [added, placed] = await Promise.all([
      supabase.from(CARDS).select("id").eq("col", id).is("deleted_at", null).like("id", "k____").limit(1),
      supabase.from(CARDS).select("id").eq("col", id).is("deleted_at", null).like("id", "place:%").limit(1),
    ]);
    if ((added.data || []).length || (placed.data || []).length) {
      return reply({ error: "move or delete the sprint's cards first" }, { status: 409 });
    }
    const del = await supabase.from(SPRINTS_T).update({ deleted_at: now }).eq("id", id).is("deleted_at", null).select("id,theme");
    if (del.error) return reply({ error: "unavailable" }, { status: 503 });
    if (!del.data || !del.data.length) return reply({ error: "not found" }, { status: 404 });
    // let the number be reused later
    await supabase.from(SPRINTS_T).update({ id: id + "-deleted-" + Date.now() }).eq("id", id);
    await supabase.from(LOG).insert({ user_name: user.name, key: "sprint " + id, action: "deleted Sprint " + id + ": " + String(del.data[0].theme).slice(0, 100) });
    return reply({ ok: true });
  }

  const mv = (body as { moveCard?: unknown }).moveCard;
  if (mv && typeof mv === "object") {
    const m = mv as { id?: unknown; col?: unknown; title?: unknown };
    const id = typeof m.id === "string" ? m.id : "";
    const col = typeof m.col === "string" ? m.col : "";
    const label = typeof m.title === "string" ? m.title.slice(0, 200) : id;
    if (!/^k\d{3,4}$/.test(id) || !COL_ID.test(col)) return reply({ error: "invalid move" }, { status: 400 });
    const card = await supabase.from(CARDS).select("deleted_at").eq("id", id).maybeSingle();
    if (card.data && card.data.deleted_at) return reply({ error: "card was deleted" }, { status: 404 });
    const up = await supabase.from(CARDS).upsert(
      { id: "place:" + id, col, title: label, created_by: user.name, created_at: now, deleted_at: null },
      { onConflict: "id" },
    ).select("id,col,created_at,created_by").single();
    if (up.error) {
      console.error("[optimind-state] move card failed", up.error.message);
      return reply({ error: "unavailable" }, { status: 503 });
    }
    await supabase.from(LOG).insert({ user_name: user.name, key: id, value: col, action: "moved card: " + label.slice(0, 120) + " → " + col });
    return reply({ ok: true, place: { id, col, at: up.data.created_at, by: up.data.created_by } });
  }

  if (typeof b.deleteCard === "string") {
    const id = b.deleteCard;
    const given = (body as { title?: unknown }).title;
    const label = typeof given === "string" ? given.slice(0, 200) : id;
    if (/^k\d{4}$/.test(id)) {
      // added in the browser: mark deleted
      const upd = await supabase.from(CARDS).update({ deleted_at: now }).eq("id", id).is("deleted_at", null).select("id,title");
      if (upd.error) return reply({ error: "unavailable" }, { status: 503 });
      if (!upd.data || !upd.data.length) return reply({ error: "not found" }, { status: 404 });
    } else if (/^k\d{3}$/.test(id)) {
      // from the original plan: record a tombstone so the board hides it
      const up = await supabase.from(CARDS).upsert(
        { id, col: "-", title: label, created_by: user.name, deleted_at: now },
        { onConflict: "id" },
      );
      if (up.error) return reply({ error: "unavailable" }, { status: 503 });
    } else {
      return reply({ error: "bad card id" }, { status: 400 });
    }
    await supabase.from(STATE).delete().eq("store", "status").eq("key", id);
    await supabase.from(STATE).delete().eq("store", "checks").like("key", id + "-c%");
    await supabase.from(LOG).insert({ user_name: user.name, key: id, action: "deleted card: " + label.slice(0, 120) });
    return reply({ ok: true });
  }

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

/* =========================================================================
   OPTIMIND DASHBOARD — SHARED APP LOGIC
   Sidebar, status/progress tracking, stats. Progress is shared through the
   portal's api/state endpoint; localStorage is this browser's working copy.
   ========================================================================= */

const LS_STATUS = "optimind_dash_status";   // priority-item id -> status
const LS_CHECKS = "optimind_dash_checks";   // checkbox id -> true/false
const LS_RECS   = "optimind_dash_recstatus"; // rec number -> status

const STATUS_LABELS = { planned: "Planned", progress: "In Progress", complete: "Complete", blocked: "Blocked" };
const STATUS_CLASS   = { planned: "st-planned", progress: "st-progress", complete: "st-complete", blocked: "st-blocked" };

/* Cards carry a permanent id (k001, k002 …), so saved progress follows a card
   wherever it moves. colId is a sprint id, a buffer id, or "BL" for the Backlog. */
function cardsFor(colId) {
  if (colId === "BL") return (typeof BACKLOG !== "undefined" && BACKLOG.priorities) || [];
  const col = SPRINTS.concat(BUFFERS).filter(function (c) { return c.id === colId; })[0];
  return (col && col.priorities) || [];
}
function priorityId(colId, pIdx) {
  const p = cardsFor(colId)[pIdx];
  return p && p.id ? p.id : "s" + colId + "-p" + pIdx;
}
function checkId(colId, pIdx, cIdx) { return priorityId(colId, pIdx) + "-c" + cIdx; }
function automationId(aIdx) { return "auto-p" + aIdx; }
function automationCheckId(aIdx, cIdx) { return "auto-p" + aIdx + "-c" + cIdx; }

function loadJSON(key) {
  try { return JSON.parse(localStorage.getItem(key) || "{}"); }
  catch (e) { return {}; }
}
function saveJSON(key, obj) {
  try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
}

function getStatus(id) {
  const store = loadJSON(LS_STATUS);
  return store[id] || "planned";
}
function setStatus(id, status) {
  const store = loadJSON(LS_STATUS);
  store[id] = status;
  saveJSON(LS_STATUS, store);
  queueSharedChange("status", id, status);
}
function getCheck(id) {
  const store = loadJSON(LS_CHECKS);
  return !!store[id];
}
function setCheck(id, val) {
  const store = loadJSON(LS_CHECKS);
  if (val) store[id] = true; else delete store[id];
  saveJSON(LS_CHECKS, store);
  queueSharedChange("checks", id, val ? true : null);
}
function getRecStatus(n) {
  const store = loadJSON(LS_RECS);
  return store[n] || "planned";
}
function setRecStatus(n, status) {
  const store = loadJSON(LS_RECS);
  store[n] = status;
  saveJSON(LS_RECS, store);
  queueSharedChange("recs", String(n), status);
}

/* ---------- One-time migration: Nov 2026 Sprint 05 reshuffle ----------
   Status/check ids are index-based, so moving items between sprints would
   otherwise leave saved progress attached to the wrong card. Rate sheet +
   contract permanent links were merged and moved (with Migration Part 2,
   FloDesk domain verification and blog email blasts) into Buffer B1; the podcast blast went to
   Sprint 07. Remaps saved keys once per browser. */
(function migrateSprint05Reshuffle() {
  const FLAG = "optimind_dash_mig_2026_11_s05";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  function moveItem(from, to, checkMap) {
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(checkMap).forEach(function (c) {
      const k = from + "-c" + c;
      if (k in oldCk) ck[to + "-c" + checkMap[c]] = oldCk[k];
    });
  }
  function same(n) { const m = {}; for (let i = 0; i < n; i++) m[i] = i; return m; }
  Object.keys(oldSt).concat(Object.keys(oldCk)).forEach(function (k) {
    if (k.indexOf("s05-") === 0) { delete st[k]; delete ck[k]; }
  });
  // Combined permanent-links item: rate sheet's one check goes last; contracts' status wins.
  moveItem("s05-p0", "sB1-p0", { 0: 7 });
  moveItem("s05-p1", "sB1-p0", { 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 });
  moveItem("s05-p3", "sB1-p1", same(10));
  moveItem("s05-p6", "sB1-p2", same(10));
  moveItem("s05-p2", "s05-p0", same(10));
  moveItem("s05-p5", "s05-p1", same(10));
  moveItem("s05-p7", "sB1-p3", same(10));
  moveItem("s05-p4", "s07-p12", same(10));
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Define the operations dashboard — Part 1" moved from
   Sprint 06 (index 10) to Buffer B1 (index 6); Sprint 06's index 11 shifts up. */
(function migrateOpsDashboardPart1() {
  const FLAG = "optimind_dash_mig_2026_11_s06_opsdash";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  [["s06-p10", "sB1-p6"], ["s06-p11", "s06-p10"]].forEach(function (pair) {
    const from = pair[0], to = pair[1];
    delete st[from];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(from + "-c") === 0) delete ck[k]; });
  });
  [["s06-p10", "sB1-p6"], ["s06-p11", "s06-p10"]].forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: Sprint 09's "Parent session adherence tracking" (index 0)
   merged into Sprint 08's "Create a system around Parent Sessions" (index 5);
   Sprint 09's remaining items shift up one. */
(function migrateParentSessionsMerge() {
  const FLAG = "optimind_dash_mig_2026_11_s09_parent";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  Object.keys(oldSt).concat(Object.keys(oldCk)).forEach(function (k) {
    if (k.indexOf("s09-") === 0) { delete st[k]; delete ck[k]; }
  });
  function moveItem(from, to, checkMap) {
    if (from in oldSt && !(to in oldSt)) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") !== 0) return;
      const c = k.slice(from.length + 2);
      const nc = checkMap ? checkMap[c] : c;
      if (nc !== undefined) ck[to + "-c" + nc] = oldCk[k];
    });
  }
  moveItem("s09-p0", "s08-p5", { 0: 2, 1: 3 });
  moveItem("s09-p1", "s09-p0");
  moveItem("s09-p2", "s09-p1");
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Update the Contracts and the Welcome Email functionality"
   moved from Buffer B1 (index 7, last) to Sprint 06 (index 11, last). */
(function migrateContractsWelcomeEmail() {
  const FLAG = "optimind_dash_mig_2026_11_s06_contracts";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const from = "sB1-p7", to = "s06-p11";
  if (from in st) { st[to] = st[from]; delete st[from]; }
  Object.keys(ck).forEach(function (k) {
    if (k.indexOf(from + "-c") !== 0) return;
    ck[to + k.slice(from.length)] = ck[k];
    delete ck[k];
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Define the operations dashboard — Part 1"
   moved back from Buffer B1 (index 6, last) to Sprint 06 (index 12, last). */
(function migrateOpsDashboardPart1Back() {
  const FLAG = "optimind_dash_mig_2026_11_s06_opsdash_back";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const from = "sB1-p6", to = "s06-p12";
  if (from in st) { st[to] = st[from]; delete st[from]; }
  Object.keys(ck).forEach(function (k) {
    if (k.indexOf(from + "-c") !== 0) return;
    ck[to + k.slice(from.length)] = ck[k];
    delete ck[k];
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Cancellation & billing tracking document" moved from
   Sprint 06 (index 4) to Sprint 07 (index 13, last); Sprint 06's later items
   shift up one. */
(function migrateCancellationBilling() {
  const FLAG = "optimind_dash_mig_2026_11_s07_cancelbilling";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s06-p4", "s07-p13"]];
  for (let i = 5; i <= 12; i++) pairs.push(["s06-p" + i, "s06-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Independent backup, tested" moved from Sprint 06
   (index 1) to Sprint 08 (index 6, last); Sprint 06's later items shift up one. */
(function migrateIndependentBackup() {
  const FLAG = "optimind_dash_mig_2026_11_s08_backup";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s06-p1", "s08-p6"]];
  for (let i = 2; i <= 12; i++) pairs.push(["s06-p" + i, "s06-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Birthday tracking — clients & employees (manual, phase 1)"
   moved from Sprint 06 (index 0) to Sprint 07 (index 14, last); Sprint 06's
   later items shift up one. */
(function migrateBirthdayTracking() {
  const FLAG = "optimind_dash_mig_2026_11_s07_birthday";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s06-p0", "s07-p14"]];
  for (let i = 1; i <= 11; i++) pairs.push(["s06-p" + i, "s06-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Cancellation & billing tracking document" moved on from
   Sprint 07 (index 13) to Sprint 08 (index 7, last); Sprint 07's index 14
   shifts up one. */
(function migrateCancellationBillingS08() {
  const FLAG = "optimind_dash_mig_2026_11_s08_cancelbilling";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s07-p13", "s08-p7"], ["s07-p14", "s07-p13"]];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Capture outreach efforts for each resource" moved from
   Sprint 06 (index 4) to Sprint 08 (index 8, last); Sprint 06's later items
   shift up one. */
(function migrateOutreachCapture() {
  const FLAG = "optimind_dash_mig_2026_11_s08_outreach";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s06-p4", "s08-p8"]];
  for (let i = 5; i <= 10; i++) pairs.push(["s06-p" + i, "s06-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Set up 6-month lead nurture email workflow" moved from
   Sprint 06 (index 4) to Sprint 09 (index 2, last); Sprint 06's later items
   shift up one. */
(function migrateLeadNurture() {
  const FLAG = "optimind_dash_mig_2026_11_s09_nurture";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s06-p4", "s09-p2"]];
  for (let i = 5; i <= 9; i++) pairs.push(["s06-p" + i, "s06-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Create a system around Parent Sessions" moved from
   Sprint 08 (index 5) to Sprint 07 (index 14, last); Sprint 08's later items
   shift up one. */
(function migrateParentSessionsS07() {
  const FLAG = "optimind_dash_mig_2026_11_s07_parentsessions";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s08-p5", "s07-p14"]];
  for (let i = 6; i <= 8; i++) pairs.push(["s08-p" + i, "s08-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: Sprint 07's "Automate parent-session reminders & reschedule
   follow-ups" (index 0) and "Create a system around Parent Sessions" (index 14,
   last) merged into one card at index 0. The two overlapping step pairs count as
   checked only if both were. */
(function migrateParentSessionsMergeS07() {
  const FLAG = "optimind_dash_mig_2026_11_s07_parentmerge";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const A = "s07-p0", B = "s07-p14";
  const a = oldSt[A] || "planned", b = oldSt[B] || "planned";
  delete st[A]; delete st[B];
  Object.keys(oldCk).forEach(function (k) {
    if (k.indexOf(A + "-c") === 0 || k.indexOf(B + "-c") === 0) delete ck[k];
  });
  const merged = a === b ? a : (a === "blocked" || b === "blocked") ? "blocked" : "progress";
  if (merged !== "planned") st[A] = merged;
  function was(id, c) { return !!oldCk[id + "-c" + c]; }
  [was(B, 0), was(B, 1), was(A, 0), was(A, 2) && was(B, 2), was(A, 1) && was(B, 3),
   was(B, 4), was(A, 3), was(B, 5), was(B, 6)].forEach(function (on, i) {
    if (on) ck[A + "-c" + i] = true;
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: from Sprint 06, "Claude onboarding — retire Gamma" (index 4)
   moved to the end of Sprint 07 and "Define the operations dashboard — Part 1"
   (index 7) moved to Sprint 07 just ahead of Part 2. "Move SOPs into Monday —
   Part 1" was rescoped to linking only; its two surviving steps keep their checks. */
(function migrateNov24Batch2() {
  const FLAG = "optimind_dash_mig_2026_11_s06_s07_batch2";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const moves = [
    ["s06-p4", "s07-p15"], ["s06-p5", "s06-p4", { 1: 0, 5: 3 }], ["s06-p6", "s06-p5"],
    ["s06-p7", "s07-p10"], ["s06-p8", "s06-p6"], ["s06-p9", "s06-p7"],
    ["s07-p10", "s07-p11"], ["s07-p11", "s07-p12"], ["s07-p12", "s07-p13"], ["s07-p13", "s07-p14"]
  ];
  moves.forEach(function (m) {
    delete st[m[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(m[0] + "-c") === 0) delete ck[k]; });
  });
  moves.forEach(function (m) {
    if (m[0] in oldSt) st[m[1]] = oldSt[m[0]];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(m[0] + "-c") !== 0) return;
      const c = k.slice(m[0].length + 2);
      const nc = m[2] ? m[2][c] : c;
      if (nc !== undefined) ck[m[1] + "-c" + nc] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time cleanup: Buffer B1's "Link SOPs into Monday" (index 6, last) was removed
   as a duplicate of Sprint 06's "Move SOPs into Monday — Part 1". */
(function removeBufferLinkSops() {
  const FLAG = "optimind_dash_mig_2026_11_b1_rm_linksops";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  delete st["sB1-p6"];
  Object.keys(ck).forEach(function (k) { if (k.indexOf("sB1-p6-c") === 0) delete ck[k]; });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Set up permanent links for the rate sheet and contracts"
   moved from Buffer B1 (index 0) to Sprint 06 (index 8, last); B1's later items
   shift up one. */
(function migratePermanentLinksS06() {
  const FLAG = "optimind_dash_mig_2026_11_s06_permlinks";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["sB1-p0", "s06-p8"]];
  for (let i = 1; i <= 6; i++) pairs.push(["sB1-p" + i, "sB1-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Define the operations dashboard — Part 2" moved from
   Sprint 07 (index 11) to the end of Sprint 08; "Choose automation tool, map
   workflows" (Sprint 08 index 0) to the end of Sprint 09; "Basic analytics &
   channel tracking" (Sprint 08 index 2) to the end of Sprint 10. */
(function migrateNov24Batch4() {
  const FLAG = "optimind_dash_mig_2026_11_s07_s10_batch4";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [
    ["s07-p11", "s08-p6"], ["s08-p0", "s09-p3"], ["s08-p2", "s10-p4"],
    ["s07-p12", "s07-p11"], ["s07-p13", "s07-p12"], ["s07-p14", "s07-p13"], ["s07-p15", "s07-p14"],
    ["s08-p1", "s08-p0"], ["s08-p3", "s08-p1"], ["s08-p4", "s08-p2"],
    ["s08-p5", "s08-p3"], ["s08-p6", "s08-p4"], ["s08-p7", "s08-p5"]
  ];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: from Sprint 08, "Move SOPs into Monday — Part 3" (index 1)
   moved to the end of Sprint 06 and "Independent backup, tested" (index 3) to the
   end of Sprint 10; Sprint 08's other items shift up. */
(function migrateNov24Batch5() {
  const FLAG = "optimind_dash_mig_2026_11_s08_batch5";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [
    ["s08-p1", "s06-p9"], ["s08-p3", "s10-p5"],
    ["s08-p2", "s08-p1"], ["s08-p4", "s08-p2"], ["s08-p5", "s08-p3"], ["s08-p6", "s08-p4"]
  ];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: Sprint 07's indexes 6–8 (self-service card updates,
   QuickBooks tier review, quarterly P&L review) were deleted; later items shift
   up three. */
(function migrateSprint07Deletions() {
  const FLAG = "optimind_dash_mig_2026_11_s07_deletions";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  for (let i = 6; i <= 14; i++) {
    delete st["s07-p" + i];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf("s07-p" + i + "-c") === 0) delete ck[k]; });
  }
  for (let i = 9; i <= 14; i++) {
    const from = "s07-p" + i, to = "s07-p" + (i - 3);
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  }
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Build the cold-lead pre-qualification funnel" moved from
   Sprint 07 (index 6) to the end of Sprint 09; Sprint 07's later items shift up. */
(function migrateColdLeadFunnel() {
  const FLAG = "optimind_dash_mig_2026_11_s09_coldlead";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s07-p6", "s09-p4"]];
  for (let i = 7; i <= 11; i++) pairs.push(["s07-p" + i, "s07-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: deleted "Bookkeeping decision-making" (Sprint 05 index 0),
   "Choose automation tool, map workflows" (Sprint 09 index 3) and "Evaluate the
   billing & recurring-invoice workflow" (Sprint 12 index 0); later items shift up. */
(function migrateBookkeepingDeletions() {
  const FLAG = "optimind_dash_mig_2026_11_bookkeeping_deletions";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s05-p0", null], ["s09-p3", null], ["s12-p0", null], ["s09-p4", "s09-p3"]];
  for (let i = 1; i <= 5; i++) pairs.push(["s05-p" + i, "s05-p" + (i - 1)]);
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (!to) return;
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* One-time migration: "Cancellation & billing tracking document" (Sprint 08
   index 2) deleted; later items shift up one. */
(function migrateCancellationBillingDeleted() {
  const FLAG = "optimind_dash_mig_2026_11_s08_rm_cancelbilling";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  const pairs = [["s08-p2", null], ["s08-p3", "s08-p2"], ["s08-p4", "s08-p3"]];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (!to) return;
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

(function migrateSplitMigrationCardAndBufferMoves() {
  const FLAG = "optimind_dash_mig_2026_11_split_migration_b1_moves";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  // "Finish the migration…" split into new cards; SOPs Part 1 and Permissions moved to Buffer 1; SOPs Part 3 deleted.
  const pairs = [
    ["s06-p3", null], ["s06-p4", "sB1-p7"], ["s06-p5", "s06-p3"], ["s06-p6", "sB1-p8"],
    ["s06-p7", "s06-p4"], ["s06-p8", "s06-p5"], ["s06-p9", null]
  ];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (!to) return;
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

(function migrateS06MovesToB1AndS08() {
  const FLAG = "optimind_dash_mig_2026_11_s06_to_b1_s08";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  const st = loadJSON(LS_STATUS), ck = loadJSON(LS_CHECKS);
  const oldSt = Object.assign({}, st), oldCk = Object.assign({}, ck);
  // Advocacy tracking to Sprint 08; curriculum schedule to Buffer 1; permanent links card deleted.
  const pairs = [
    ["s06-p0", "s08-p4"], ["s06-p1", "s06-p0"], ["s06-p2", "s06-p1"], ["s06-p3", "s06-p2"],
    ["s06-p4", "sB1-p9"], ["s06-p5", null]
  ];
  pairs.forEach(function (pair) {
    delete st[pair[0]];
    Object.keys(oldCk).forEach(function (k) { if (k.indexOf(pair[0] + "-c") === 0) delete ck[k]; });
  });
  pairs.forEach(function (pair) {
    const from = pair[0], to = pair[1];
    if (!to) return;
    if (from in oldSt) st[to] = oldSt[from];
    Object.keys(oldCk).forEach(function (k) {
      if (k.indexOf(from + "-c") === 0) ck[to + k.slice(from.length)] = oldCk[k];
    });
  });
  saveJSON(LS_STATUS, st); saveJSON(LS_CHECKS, ck);
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* ---------- One-time conversion: position keys -> permanent card ids ----------
   Runs after every older migration above, so this browser's keys match the last
   position-based layout (Nov 30, 2026) before they are renamed to card ids. */
const LEGACY_CARD_IDS = {"s01-p0":"k001","s01-p1":"k002","s01-p2":"k003","s01-p3":"k004","s01-p4":"k005","s02-p0":"k006","s02-p1":"k007","s02-p2":"k008","s02-p3":"k009","s02-p4":"k010","s02-p5":"k011","s02-p6":"k012","s03-p0":"k013","s03-p1":"k014","s03-p2":"k015","s03-p3":"k016","s03-p4":"k017","s03-p5":"k018","s04-p0":"k019","s04-p1":"k020","s04-p2":"k021","s04-p3":"k022","s04-p4":"k023","s04-p5":"k024","s05-p0":"k025","s05-p1":"k026","s05-p2":"k027","s05-p3":"k028","s05-p4":"k029","s06-p0":"k030","s06-p1":"k031","s06-p2":"k032","s06-p3":"k033","s06-p4":"k034","s07-p0":"k035","s07-p1":"k036","s07-p2":"k037","s07-p3":"k038","s07-p4":"k039","s07-p5":"k040","s07-p6":"k041","s07-p7":"k042","s07-p8":"k043","s07-p9":"k044","s07-p10":"k045","s07-p11":"k046","s07-p12":"k047","s07-p13":"k048","s07-p14":"k049","s08-p0":"k050","s08-p1":"k051","s08-p2":"k052","s08-p3":"k053","s08-p4":"k054","s09-p0":"k055","s09-p1":"k056","s09-p2":"k057","s09-p3":"k058","s10-p0":"k059","s10-p1":"k060","s10-p2":"k061","s10-p3":"k062","s10-p4":"k063","s10-p5":"k064","s11-p0":"k065","s11-p1":"k066","s11-p2":"k067","s11-p3":"k068","s11-p4":"k069","sB1-p0":"k070","sB1-p1":"k071","sB1-p2":"k072","sB1-p3":"k073","sB1-p4":"k074","sB1-p5":"k075","sB1-p6":"k076","sB1-p7":"k077","sB1-p8":"k078","sB1-p9":"k079"};

function legacyToCardKey(key) {
  const m = /^(s[0-9A-Z]+-p\d+)(-c\d+)?$/.exec(key);
  if (!m || !LEGACY_CARD_IDS[m[1]]) return null;
  return LEGACY_CARD_IDS[m[1]] + (m[2] || "");
}

(function convertToCardIds() {
  const FLAG = "optimind_dash_mig_2026_11_card_ids";
  try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
  [LS_STATUS, LS_CHECKS].forEach(function (storeKey) {
    const src = loadJSON(storeKey), out = {};
    Object.keys(src).forEach(function (k) {
      if (/^s[0-9A-Z]+-p\d+/.test(k)) {
        const nk = legacyToCardKey(k);
        if (nk && src[k]) out[nk] = src[k];
      } else if (src[k]) {
        out[k] = src[k];
      }
    });
    saveJSON(storeKey, out);
  });
  try { localStorage.setItem(FLAG, "1"); } catch (e) {}
})();

/* ---------- Shared progress (everyone sees the same board) ---------- */
const SYNC_URL = "api/state";
const LS_PENDING = "optimind_dash_pending";      // changes not yet saved to the shared board
const LS_UPLOADED = "optimind_dash_uploaded_v1"; // this browser's old progress has been shared
const SYNC_STORES = { status: LS_STATUS, checks: LS_CHECKS, recs: LS_RECS };
let SHARED_USER = null;
let syncInFlight = null;

/* ---------- Cards added or deleted in the browser ----------
   Added cards (k1001 …) and the ids of deleted cards come from the shared board
   and are merged into SPRINTS / BUFFERS / BACKLOG, so every page sees them. */
const LS_CARDS = "optimind_dash_cards"; // { cards: [...], hidden: [...] } last seen on the shared board

function escapeHTML(v) {
  return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function boardColumns() {
  const cols = SPRINTS.concat(BUFFERS).map(function (c) { return { id: c.id, obj: c }; });
  if (typeof BACKLOG !== "undefined") cols.push({ id: "BL", obj: BACKLOG });
  return cols;
}
function stepFromStored(st) {
  if (typeof st === "string") return escapeHTML(st);
  const o = { text: escapeHTML(st.text) };
  if (st.link) o.link = escapeHTML(st.link);
  if (st.note) o.note = escapeHTML(st.note);
  return o;
}
function applyBoardCards(data) {
  const cards = (data && data.cards) || [], hidden = (data && data.hidden) || [];
  const edits = {}, places = {};
  ((data && data.edits) || []).forEach(function (e) { edits[e.id] = e; });
  ((data && data.places) || []).forEach(function (pl) { places[pl.id] = pl; });
  const cols = boardColumns();
  // every card with the column it started in: original-plan cards first, in plan order
  const all = [];
  cols.forEach(function (c) {
    const col = c.obj;
    if (!col.__static) col.__static = (col.priorities || []).slice();
    col.__static.forEach(function (p, i) {
      if (hidden.indexOf(p.id) !== -1) return;
      const e = edits[p.id];
      const card = !e ? p : {
        id: p.id, edited: true, editedBy: e.created_by || "",
        title: escapeHTML(e.title), desc: escapeHTML(e.description || ""), tag: escapeHTML(e.tag || "New"),
        doneWhen: (e.done_when || []).map(stepFromStored)
      };
      all.push({ card: card, home: c.id, order: [0, i, ""] });
    });
  });
  cards.forEach(function (k) {
    all.push({
      card: {
        id: k.id, custom: true, createdBy: k.created_by || "",
        title: escapeHTML(k.title), desc: escapeHTML(k.description || ""), tag: escapeHTML(k.tag || "New"),
        doneWhen: (k.done_when || []).map(stepFromStored)
      },
      home: k.col, order: [1, 0, k.created_at || ""]
    });
  });
  // a moved card sits in its new column, after the cards already there
  all.forEach(function (x) {
    const pl = places[x.card.id];
    x.col = x.home;
    if (pl && pl.col !== x.home) { x.col = pl.col; x.order = [1, 0, pl.at || ""]; x.card.movedBy = pl.by || ""; }
  });
  cols.forEach(function (c) {
    const mine = all.filter(function (x) { return x.col === c.id; });
    mine.sort(function (a, b) {
      return (a.order[0] - b.order[0]) || (a.order[1] - b.order[1]) || (a.order[2] < b.order[2] ? -1 : a.order[2] > b.order[2] ? 1 : 0);
    });
    c.obj.priorities = mine.map(function (x) { return x.card; });
    c.obj.priorities.forEach(function (p, i) {
      p.badge = c.id === "BL" ? "Backlog" : ordinal(i + 1) + " Priority";
    });
  });
}
/* ---------- Sprints created in the browser ---------- */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDateRange(a, b) {
  const pa = a.split("-").map(Number), pb = b.split("-").map(Number);
  const da = MONTHS[pa[1] - 1] + " " + pa[2], db = MONTHS[pb[1] - 1] + " " + pb[2];
  return pa[0] === pb[0] ? da + " – " + db + ", " + pb[0] : da + ", " + pa[0] + " – " + db + ", " + pb[0];
}
function applyBoardSprints(list) {
  if (!SPRINTS.__static) SPRINTS.__static = SPRINTS.slice();
  const staticIds = SPRINTS.__static.map(function (x) { return x.id; });
  const extra = (list || []).filter(function (r) { return staticIds.indexOf(r.id) === -1; }).map(function (r) {
    return {
      id: r.id, custom: true, createdBy: r.created_by || "", raw: r,
      dates: fmtDateRange(r.start_date, r.end_date), start: r.start_date, end: r.end_date,
      theme: escapeHTML(r.theme), bigRock: escapeHTML(r.big_rock || ""), goal: escapeHTML(r.goal || ""),
      meetings: escapeHTML(r.meetings || "TBD"), cost: Number(r.cost) || 0, priorities: []
    };
  });
  const all = SPRINTS.__static.concat(extra).sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  SPRINTS.length = 0;
  all.forEach(function (x) { SPRINTS.push(x); });
}
function applyBoard(data) {
  applyBoardSprints((data && data.sprints) || []);
  applyBoardCards(data);
}
function nextSprintId() {
  let max = 0;
  SPRINTS.forEach(function (s) { const n = Number(s.id); if (n > max) max = n; });
  return (max + 1 < 10 ? "0" : "") + (max + 1);
}
/* Suggested dates for a new sprint: the day after the last sprint or buffer ends, two weeks long. */
function nextSprintDates() {
  let last = "";
  SPRINTS.concat(BUFFERS).forEach(function (c) { if (c.end > last) last = c.end; });
  const d = new Date(last + "T12:00:00");
  d.setDate(d.getDate() + 1);
  const e = new Date(d); e.setDate(e.getDate() + 13);
  const iso = function (x) { return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  return { start: iso(d), end: iso(e) };
}
function saveBoardSprint(isNew, fields) {
  const body = {};
  body[isNew ? "addSprint" : "editSprint"] = fields;
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body)
  }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); })
    .catch(function () { return { ok: false, body: {} }; })
    .then(function (res) {
      if (!res.ok || !res.body.sprint) return res.body.error || "Couldn't save — check your connection and try again";
      const cache = loadCardsCache();
      cache.sprints = (cache.sprints || []).filter(function (x) { return x.id !== res.body.sprint.id; }).concat([res.body.sprint]);
      try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
      applyBoard(cache);
      return "";
    });
}
function deleteBoardSprint(id) {
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ deleteSprint: id })
  }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); })
    .catch(function () { return { ok: false, body: {} }; })
    .then(function (res) {
      if (!res.ok) return res.body.error || "Couldn't delete — check your connection and try again";
      const cache = loadCardsCache();
      cache.sprints = (cache.sprints || []).filter(function (x) { return x.id !== id; });
      try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
      applyBoard(cache);
      return "";
    });
}

function loadCardsCache() {
  try { return JSON.parse(localStorage.getItem(LS_CARDS) || "null") || { cards: [], hidden: [], edits: [], places: [], sprints: [] }; }
  catch (e) { return { cards: [], hidden: [], edits: [], places: [], sprints: [] }; }
}
applyBoard(loadCardsCache());

/* A column takes new cards until its last day has passed; the Backlog always does. */
function columnIsOpen(colId) {
  if (colId === "BL") return true;
  const col = SPRINTS.concat(BUFFERS).filter(function (c) { return c.id === colId; })[0];
  if (!col || !col.end) return false;
  const d = new Date(), today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return col.end >= today;
}

function addBoardCard(card) {
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ addCard: card })
  }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (res) {
    if (!res || !res.card) return false;
    const cache = loadCardsCache();
    cache.cards = (cache.cards || []).filter(function (k) { return k.id !== res.card.id; }).concat([res.card]);
    try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
    applyBoard(cache);
    return true;
  });
}

/* Plain text of a card field as shown (for filling the edit form). */
function plainText(html) {
  const d = document.createElement("div");
  d.innerHTML = html == null ? "" : String(html);
  return d.textContent;
}
function findCard(id) {
  let found = null;
  boardColumns().forEach(function (c) { (c.obj.priorities || []).forEach(function (p) { if (p.id === id) found = p; }); });
  return found;
}

/* Save new text for a card. Each new step is matched to an old one (same text, or
   else the same position), so its checkmark, document link and note carry over. */
function editBoardCard(id, fields) {
  const card = findCard(id);
  if (!card) return Promise.resolve(false);
  const oldSteps = (card.doneWhen || []).map(function (st) {
    return typeof st === "string" ? { text: plainText(st) } : { text: plainText(st.text), link: st.link ? plainText(st.link) : "", note: st.note ? plainText(st.note) : "" };
  });
  const newTexts = (fields.doneWhen || []).map(function (t) { return String(t).trim(); }).filter(Boolean);
  const used = {}, from = [];
  newTexts.forEach(function (t, j) {
    let i = -1;
    oldSteps.forEach(function (o, k) { if (i === -1 && !used[k] && o.text === t) i = k; });
    from[j] = i;
    if (i !== -1) used[i] = true;
  });
  newTexts.forEach(function (t, j) {
    if (from[j] === -1 && j < oldSteps.length && !used[j]) { from[j] = j; used[j] = true; }
  });
  const steps = newTexts.map(function (t, j) {
    const o = from[j] === -1 ? null : oldSteps[from[j]];
    if (o && (o.link || o.note)) {
      const step = { text: t };
      if (o.link) step.link = o.link;
      if (o.note) step.note = o.note;
      return step;
    }
    return t;
  });
  const wasChecked = oldSteps.map(function (_, i) { return getCheck(id + "-c" + i); });
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ editCard: { id: id, title: fields.title, desc: fields.desc, tag: fields.tag, doneWhen: steps } })
  }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (res) {
    if (!res || !res.card) return false;
    const cache = loadCardsCache();
    if (/^k\d{4}$/.test(id)) {
      cache.cards = (cache.cards || []).map(function (k) { return k.id === id ? res.card : k; });
    } else {
      cache.edits = (cache.edits || []).filter(function (e) { return e.id !== id; }).concat([res.card]);
    }
    try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
    applyBoard(cache);
    // move checkmarks to the steps' new positions
    const n = Math.max(oldSteps.length, newTexts.length);
    for (let j = 0; j < n; j++) {
      const want = j < newTexts.length && from[j] !== -1 ? wasChecked[from[j]] : false;
      if (want !== getCheck(id + "-c" + j)) setCheck(id + "-c" + j, want);
    }
    return true;
  });
}

/* Columns a card can be moved into: sprints that haven't ended, then the Backlog. */
function moveTargets() {
  const out = [];
  SPRINTS.forEach(function (s) {
    if (columnIsOpen(s.id)) out.push({ id: s.id, label: "Sprint " + s.id + " (" + s.dates.replace(/, 20\d\d/g, "") + ")" });
    BUFFERS.forEach(function (b) {
      const next = (Number(s.id) + 1 < 10 ? "0" : "") + (Number(s.id) + 1);
      if (b.position === "Between Sprint " + s.id + " and Sprint " + next && columnIsOpen(b.id)) {
        out.push({ id: b.id, label: "Buffer " + b.id.replace(/^B/, "") + " (" + b.dates.replace(/, 20\d\d/g, "") + ")" });
      }
    });
  });
  out.sort(function (a, b) {
    const ca = SPRINTS.concat(BUFFERS).filter(function (c) { return c.id === a.id; })[0];
    const cb = SPRINTS.concat(BUFFERS).filter(function (c) { return c.id === b.id; })[0];
    return ca.start < cb.start ? -1 : 1;
  });
  out.push({ id: "BL", label: "Backlog" });
  return out;
}

function moveBoardCard(id, col, title) {
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ moveCard: { id: id, col: col, title: title } })
  }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (res) {
    if (!res || !res.place) return false;
    const cache = loadCardsCache();
    cache.places = (cache.places || []).filter(function (pl) { return pl.id !== id; }).concat([res.place]);
    try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
    applyBoard(cache);
    return true;
  });
}

function deleteBoardCard(id, title) {
  return fetch(SYNC_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ deleteCard: id, title: title })
  }).then(function (r) { return r.ok; }).catch(function () { return false; }).then(function (ok) {
    if (!ok) return false;
    const cache = loadCardsCache();
    cache.cards = (cache.cards || []).filter(function (k) { return k.id !== id; });
    cache.edits = (cache.edits || []).filter(function (e) { return e.id !== id; });
    if (/^k\d{3}$/.test(id) && (cache.hidden || []).indexOf(id) === -1) cache.hidden = (cache.hidden || []).concat([id]);
    try { localStorage.setItem(LS_CARDS, JSON.stringify(cache)); } catch (e) {}
    applyBoard(cache);
    return true;
  });
}

function loadPending() {
  try { const a = JSON.parse(localStorage.getItem(LS_PENDING) || "[]"); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function savePending(list) {
  try { localStorage.setItem(LS_PENDING, JSON.stringify(list)); } catch (e) {}
}

function queueSharedChange(store, key, value) {
  const list = loadPending().filter(function (c) { return !(c.store === store && c.key === key); });
  list.push({ store: store, key: key, value: value });
  savePending(list);
  flushPending().then(function (ok) {
    if (!ok) toast("Saved on this computer — couldn't reach the shared board, will retry");
  });
}

function postChanges(body) {
  return fetch(SYNC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body)
  }).then(function (r) { return r.ok; }).catch(function () { return false; });
}

function flushPending() {
  const list = loadPending();
  if (!list.length) return Promise.resolve(true);
  return postChanges({ changes: list }).then(function (ok) {
    if (ok) {
      // keep anything queued while this request was in flight
      const sent = JSON.stringify(list);
      const now = loadPending().filter(function (c) { return sent.indexOf(JSON.stringify(c)) === -1; });
      savePending(now);
    }
    return ok;
  });
}

/* Pull the shared board into this browser. The first time a browser syncs, any
   progress it has that the shared board doesn't is uploaded rather than lost. */
function syncFromServer() {
  if (syncInFlight) return syncInFlight;
  syncInFlight = flushPending().then(function () {
    return fetch(SYNC_URL, { credentials: "same-origin", cache: "no-store" });
  }).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }).then(function (server) {
    SHARED_USER = server.user || null;
    let firstUpload = false;
    try { firstUpload = !localStorage.getItem(LS_UPLOADED); } catch (e) {}
    const uploads = [];
    if (firstUpload) {
      Object.keys(SYNC_STORES).forEach(function (store) {
        const local = loadJSON(SYNC_STORES[store]), remote = server[store] || {};
        Object.keys(local).forEach(function (k) {
          if (!local[k] || k in remote) return;
          if (store !== "checks" && local[k] === "planned") return;
          uploads.push({ store: store, key: k, value: store === "checks" ? true : local[k] });
          remote[k] = store === "checks" ? true : local[k];
        });
        server[store] = remote;
      });
    }
    const done = uploads.length ? postChanges({ changes: uploads }) : Promise.resolve(true);
    return done.then(function (ok) {
      if (firstUpload && ok) { try { localStorage.setItem(LS_UPLOADED, "1"); } catch (e) {} }
      let changed = false;
      if (Array.isArray(server.cards)) {
        const nextCards = { cards: server.cards, hidden: server.hidden || [], edits: server.edits || [], places: server.places || [], sprints: server.sprints || [] };
        if (JSON.stringify(nextCards) !== JSON.stringify(loadCardsCache())) {
          changed = true;
          try { localStorage.setItem(LS_CARDS, JSON.stringify(nextCards)); } catch (e) {}
          applyBoard(nextCards);
        }
      }
      Object.keys(SYNC_STORES).forEach(function (store) {
        const before = JSON.stringify(loadJSON(SYNC_STORES[store]));
        const next = server[store] || {};
        // re-apply anything still waiting to be saved, so it isn't overwritten
        loadPending().forEach(function (c) {
          if (c.store !== store) return;
          if (c.value === null) delete next[c.key]; else next[c.key] = c.value;
        });
        if (JSON.stringify(next) !== before) changed = true;
        saveJSON(SYNC_STORES[store], next);
      });
      showSharedStatus(true);
      if (changed) {
        if (typeof window.onBoardSynced === "function") window.onBoardSynced();
        else {
          // Pages that draw once on load: reload to show the shared progress (at most every 15s)
          let last = 0;
          try { last = Number(sessionStorage.getItem("optimind_dash_sync_reload") || 0); } catch (e) {}
          if (Date.now() - last > 15000) {
            try { sessionStorage.setItem("optimind_dash_sync_reload", String(Date.now())); } catch (e) {}
            location.reload();
          }
        }
      }
      return changed;
    });
  }).catch(function () {
    showSharedStatus(false);
    return false;
  }).then(function (changed) {
    syncInFlight = null;
    return changed;
  });
  return syncInFlight;
}

function showSharedStatus(ok) {
  const el = document.getElementById("sb-date");
  if (!el) return;
  el.textContent = ok
    ? "Shared board" + (SHARED_USER && SHARED_USER.name ? " · signed in as " + SHARED_USER.name : "")
    : "Offline — changes save on this computer";
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () { syncFromServer(); });
  // Another tab of this browser saved a change: redraw this one too
  window.addEventListener("storage", function (e) {
    if ([LS_STATUS, LS_CHECKS, LS_RECS, LS_CARDS].indexOf(e.key) === -1) return;
    if (e.key === LS_CARDS) applyBoard(loadCardsCache());
    clearTimeout(window.__boardStorageTimer);
    window.__boardStorageTimer = setTimeout(function () {
      if (typeof window.onBoardSynced === "function") window.onBoardSynced();
    }, 300);
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") syncFromServer();
  });
  setInterval(function () {
    if (document.visibilityState === "visible") syncFromServer();
  }, 60000);
}

/* ---------- Backup / Restore ---------- */
const BACKUP_KEYS = [LS_STATUS, LS_CHECKS, LS_RECS, "optimind_dash_sopchecks", "optimind_dash_onboardchecks", "optimind_dash_clients", "optimind_dash_clientdocs", "optimind_dash_docmeta"];

function backupData() {
  const payload = { app: "optimind-dashboard", version: 1, exportedAt: new Date().toISOString(), data: {} };
  BACKUP_KEYS.forEach(function (k) { payload.data[k] = loadJSON(k); });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "optimind-dashboard-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast("Backup downloaded");
}

function restoreData(file) {
  const reader = new FileReader();
  reader.onload = function () {
    let payload;
    try { payload = JSON.parse(reader.result); }
    catch (e) { toast("Restore failed — not a valid backup file"); return; }
    if (!payload || typeof payload.data !== "object") { toast("Restore failed — not a valid backup file"); return; }
    [LS_STATUS, LS_CHECKS].forEach(function (k) {
      const src = payload.data[k];
      if (!src || typeof src !== "object") return;
      const out = {};
      Object.keys(src).forEach(function (key) {
        const nk = /^s[0-9A-Z]+-p\d+/.test(key) ? legacyToCardKey(key) : key;
        if (nk && src[key]) out[nk] = src[key];
      });
      payload.data[k] = out;
    });
    BACKUP_KEYS.forEach(function (k) {
      if (payload.data[k] !== undefined) saveJSON(k, payload.data[k]);
    });
    savePending([]);
    postChanges({ replace: { status: loadJSON(LS_STATUS), checks: loadJSON(LS_CHECKS), recs: loadJSON(LS_RECS) } })
      .then(function (ok) {
        toast(ok ? "Restore complete — shared board updated, reloading" : "Restored on this computer only — couldn't reach the shared board");
        setTimeout(function () { location.reload(); }, 900);
      });
  };
  reader.onerror = function () { toast("Restore failed — could not read file"); };
  reader.readAsText(file);
}

function handleRestoreInput(input) {
  if (input.files && input.files[0]) {
    if (confirm("This will overwrite the shared sprint, checklist and recommendation status for everyone with the backup file. Continue?")) {
      restoreData(input.files[0]);
    }
  }
  input.value = "";
}

/* ---------- Stats ---------- */
function computeStats() {
  let totalItems = 0, completeItems = 0, inProgressItems = 0, blockedItems = 0;
  let totalChecks = 0, doneChecks = 0;
  let totalCost = 0;

  SPRINTS.forEach(function (sprint) {
    totalCost += sprint.cost;
    sprint.priorities.forEach(function (p, pIdx) {
      totalItems++;
      const pid = priorityId(sprint.id, pIdx);
      const st = getStatus(pid);
      if (st === "complete") completeItems++;
      if (st === "progress") inProgressItems++;
      if (st === "blocked") blockedItems++;
      (p.doneWhen || []).forEach(function (_, cIdx) {
        totalChecks++;
        if (getCheck(checkId(sprint.id, pIdx, cIdx))) doneChecks++;
      });
    });
  });

  BUFFERS.forEach(function (b) {
    totalCost += b.cost;
    (b.priorities || []).forEach(function (p, pIdx) {
      totalItems++;
      const st = getStatus(priorityId(b.id, pIdx));
      if (st === "complete") completeItems++;
      if (st === "progress") inProgressItems++;
      if (st === "blocked") blockedItems++;
      (p.doneWhen || []).forEach(function (_, cIdx) {
        totalChecks++;
        if (getCheck(checkId(b.id, pIdx, cIdx))) doneChecks++;
      });
    });
  });

  const backlogItems = (typeof BACKLOG !== "undefined" && BACKLOG.priorities) ? BACKLOG.priorities.length : 0;

  let recsComplete = 0;
  RECOMMENDATIONS.forEach(function (r) {
    if (getRecStatus(r.n) === "complete") recsComplete++;
  });

  const todayStr = new Date().toISOString().slice(0, 10);
  let currentSprint = null;
  for (let i = 0; i < SPRINTS.length; i++) {
    if (todayStr >= SPRINTS[i].start && todayStr <= SPRINTS[i].end) { currentSprint = SPRINTS[i]; break; }
  }
  let currentBuffer = null;
  if (!currentSprint) {
    for (let i = 0; i < BUFFERS.length; i++) {
      if (todayStr >= BUFFERS[i].start && todayStr <= BUFFERS[i].end) { currentBuffer = BUFFERS[i]; break; }
    }
  }
  if (!currentSprint && !currentBuffer) {
    if (todayStr < SPRINTS[0].start) currentSprint = null;
    else if (todayStr > SPRINTS[SPRINTS.length - 1].end) currentSprint = null;
    else currentSprint = SPRINTS[SPRINTS.length - 1];
  }

  return {
    totalItems: totalItems, completeItems: completeItems, inProgressItems: inProgressItems, blockedItems: blockedItems,
    totalChecks: totalChecks, doneChecks: doneChecks,
    totalCost: totalCost, currentSprint: currentSprint, currentBuffer: currentBuffer,
    recsTotal: RECOMMENDATIONS.length, recsComplete: recsComplete, backlogItems: backlogItems
  };
}

/* ---------- Sidebar / topbar ---------- */
function initChrome(activePage, title, sub) {
  document.querySelectorAll(".sb-item").forEach(function (el) {
    if (el.dataset.page === activePage) el.classList.add("active");
  });
  const t = document.getElementById("topbar-title");
  if (t) t.textContent = title || "";
  const s = document.getElementById("topbar-sub");
  if (s) { s.textContent = sub || ""; s.style.display = sub ? "" : "none"; }
  const dateEl = document.getElementById("topbar-date");
  if (dateEl) dateEl.textContent = new Date().toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const sbDate = document.getElementById("sb-date");
  if (sbDate) sbDate.textContent = "OptiMind Educational Strategies";
}

function fmtMoney(n) { return "$" + n.toLocaleString("en-US"); }

function toast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2200);
}

function sidebarHTML(active) {
  function item(page, href, label, icon) {
    const cls = "sb-item" + (page === active ? " active" : "");
    return '<a class="' + cls + '" href="' + href + '" data-page="' + page + '">' + icon + label + '</a>';
  }
  const ico = {
    overview: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5" stroke-width="2"/><rect x="14" y="3" width="7" height="7" rx="1.5" stroke-width="2"/><rect x="3" y="14" width="7" height="7" rx="1.5" stroke-width="2"/><rect x="14" y="14" width="7" height="7" rx="1.5" stroke-width="2"/></svg>',
    sprints: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 3v2m6-2v2M4 8h16M5 6h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1z"/></svg>',
    leads: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>',
    diagnostic: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14"/></svg>',
    automation: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/></svg>',
    recommendations: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>',
    clientresources: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 5.5C4 4.67 4.67 4 5.5 4H11a2 2 0 012 2v14a2 2 0 00-2-2H4V5.5zM20 5.5c0-.83-.67-1.5-1.5-1.5H13a2 2 0 00-2 2v14a2 2 0 012-2h7V5.5z"/></svg>',
    sops: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 7h6m-6 4h6"/></svg>',
    archive: '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7.5V6a1 1 0 011-1h16a1 1 0 011 1v1.5M3 7.5h18M3 7.5V18a1 1 0 001 1h16a1 1 0 001-1V7.5M10 12h4"/></svg>'
  };
  return '' +
    '<aside class="sidebar">' +
    '  <div class="sb-brand"><div class="sb-logo">OptiMind</div><div class="sb-sub">Engagement Dashboard</div></div>' +
    '  <nav class="sb-nav">' +
    '    <div class="sb-label">Command</div>' +
    item("overview", "index.html", "Overview", ico.overview) +
    item("sprints", "sprints.html", "Sprints", ico.sprints) +
    item("leads", "leads.html", "Lead Workflow", ico.leads) +
    item("automation", "automation.html", "Automation", ico.automation) +
    item("sops", "sops.html", "SOPs", ico.sops) +
    item("archive", "archive.html", "Archive", ico.archive) +
    item("clientresources", "client-resources.html", "Client Resources", ico.clientresources) +
    '  </nav>' +
    '  <div class="sb-actions">' +
    '    <button class="sb-action-btn" onclick="backupData()" title="Download a backup of sprint, checklist and recommendation status">&#8681; Backup</button>' +
    '    <button class="sb-action-btn" onclick="document.getElementById(\'sb-restore-input\').click()" title="Restore status from a backup file">&#8679; Restore</button>' +
    '  </div>' +
    '  <input type="file" id="sb-restore-input" accept="application/json" style="display:none" onchange="handleRestoreInput(this)">' +
    '  <div class="sb-footer" id="sb-date">OptiMind Educational Strategies</div>' +
    '</aside>';
}

function mountSidebar(active) {
  const mount = document.getElementById("sidebar-mount");
  if (mount) mount.outerHTML = sidebarHTML(active);
}

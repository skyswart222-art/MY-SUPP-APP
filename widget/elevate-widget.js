// Elevate: "Up next" home-screen widget for Scriptable (iPhone). Free.
// Name this script "Elevate" in Scriptable. Run it once inside Scriptable to sign in.
// It reads the copy of today's timeline that the Elevate app saves to your account,
// and the Done buttons leave a note that the app ticks off next time it opens.
// Your password is never stored: only the sign-in token, in the iPhone Keychain.

const SUPABASE_URL = "https://cpqhnpotcnhwcqyhgofd.supabase.co";
const SUPABASE_KEY = "sb_publishable_34RJjpZIQwUcwmgC7qduog_racdgn_e"; // public key, same as the app's config.js
const KC_SESSION = "elevate.widget.session";
const KC_APPURL = "elevate.widget.appurl";
const APP_URL = "https://my-supp-app.vercel.app"; // tapping the widget opens this (change it from the script's menu)
const MISSED_AFTER_MIN = 120; // something not ticked 2 hours after its time counts as missed and drops off "Now"

// ---------- Look (matches the app's dark ember theme, and its light theme) ----------
const dyn = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const C = {
  bg: dyn("#f7f6f3", "#1c1c1e"), bg2: dyn("#f3e9e1", "#2a1f19"),
  ink: dyn("#1b1a17", "#f5f4f1"), muted: dyn("#6e6a62", "#a3a19b"), line: dyn("#e4e1dc", "#333335"),
  sunk: dyn("#ebe9e5", "#2c2c2e"), accent: dyn("#f2540f", "#ff6a2b"), accentInk: dyn("#ffffff", "#1a0800"),
  ok: dyn("#1f9d5c", "#4fd18b"),
  kind: { meal: dyn("#1f9d5c", "#4fd18b"), supp: dyn("#c98400", "#ffb020"), comp: dyn("#d63a5a", "#ff5d7a"), train: dyn("#1668e3", "#3d95ff"),
          sleep: dyn("#7b3fe4", "#a66bff"), habit: dyn("#138a96", "#7fd6e0"), skin: dyn("#c2558f", "#f08cc0") },
};
const F = {
  serif: (n) => new Font("Georgia", n),
  label: (n) => Font.semiboldSystemFont(n),
  body: (n) => Font.mediumSystemFont(n),
  small: (n) => Font.systemFont(n),
  mono: (n) => Font.mediumMonospacedSystemFont(n),
};

// ---------- Small helpers ----------
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const mins = (t) => { const [h, m] = String(t).split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const fmt = (t, ampm = true) => { const [h, m] = t.split(":").map(Number); return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)}${ampm ? (h < 12 ? " AM" : " PM") : ""}`; };
const inTxt = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`);
const kc = (k) => (Keychain.contains(k) ? Keychain.get(k) : null);
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "elevate-widget.json");
function loadCache() { try { return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : {}; } catch (e) { return {}; } }
function saveCache(c) { try { fm.writeString(cachePath, JSON.stringify(c)); } catch (e) {} }

// ---------- Account ----------
async function call(path, { method = "GET", body = null, token = null, headers = {} } = {}) {
  const r = new Request(SUPABASE_URL + path);
  r.method = method;
  r.headers = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers };
  if (body) r.body = JSON.stringify(body);
  r.timeoutInterval = 15;
  let data = null;
  try { const txt = await r.loadString(); data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
  const status = r.response ? r.response.statusCode : 0;
  return { ok: status >= 200 && status < 300, status, data };
}
function keepSession(d) {
  const s = { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + (d.expires_in || 3600) * 1000, uid: d.user && d.user.id };
  Keychain.set(KC_SESSION, JSON.stringify(s));
  return s;
}
async function session() {
  const raw = kc(KC_SESSION); if (!raw) return null;
  let s; try { s = JSON.parse(raw); } catch (e) { return null; }
  if (s.exp - Date.now() > 5 * 60 * 1000) return s;
  const r = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } });
  if (r.ok && r.data && r.data.access_token) return keepSession(r.data);
  if (r.status === 400 || r.status === 401) { Keychain.remove(KC_SESSION); return null; }
  return s; // offline: try the old one, the cached copy is shown if it fails
}
async function signIn() {
  const a = new Alert();
  a.title = "Sign in to Elevate";
  a.message = "Use the same email and password as the app. Your password isn't saved on this phone.";
  a.addTextField("Email");
  a.addSecureTextField("Password");
  a.addAction("Sign in"); a.addCancelAction("Cancel");
  if ((await a.presentAlert()) === -1) return null;
  const r = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email: a.textFieldValue(0).trim(), password: a.textFieldValue(1) } });
  if (!r.ok || !r.data || !r.data.access_token) {
    const e = new Alert(); e.title = "Couldn't sign in"; e.message = (r.data && (r.data.error_description || r.data.msg)) || "Check your email and password, and your connection."; e.addAction("OK"); await e.presentAlert();
    return null;
  }
  return keepSession(r.data);
}

// ---------- Data ----------
async function fetchAll(s) {
  const cache = loadCache();
  if (!s) return { ...cache, offline: true };
  const [snap, ticks] = await Promise.all([
    call("/rest/v1/user_docs?select=data&path=eq.widget&doc_id=eq.today", { token: s.access }),
    call("/rest/v1/user_docs?select=data&path=eq.widget%2Fticks", { token: s.access }),
  ]);
  await sendOutbox(s, cache);
  if (!snap.ok) { saveCache(cache); return { ...cache, offline: true }; }
  cache.snap = snap.data && snap.data[0] ? snap.data[0].data : null;
  // Done taps the app hasn't picked up yet, from this phone or the account
  const pend = cache.pending || {};
  if (ticks.ok && ticks.data) for (const row of ticks.data) if (row.data && row.data.key) pend[`${row.data.date}|${row.data.key}`] = row.data.at || 1;
  const keep = ymd(new Date(Date.now() - 86400000));
  for (const k of Object.keys(pend)) if (k.slice(0, 10) < keep) delete pend[k];
  cache.pending = pend;
  saveCache(cache);
  return cache;
}
async function sendOutbox(s, cache) {
  // Done taps that haven't reached the account yet (no signal when tapped) go now
  const box = cache.outbox || [];
  if (!s || !box.length) return;
  const r = await call("/rest/v1/user_docs", { method: "POST", token: s.access, headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: box.map((x) => ({ path: "widget/ticks", doc_id: x.id, data: { date: x.date, key: x.key, at: x.at } })) });
  if (r.ok) cache.outbox = [];
}
async function tick(date, key) {
  const cache = loadCache(), at = new Date().toISOString();
  cache.pending = { ...(cache.pending || {}), [`${date}|${key}`]: at };
  cache.outbox = [...(cache.outbox || []), { id: `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date, key, at }];
  await sendOutbox(await session(), cache);
  saveCache(cache);
  return !(cache.outbox || []).length;
}

// ---------- What's now and next ----------
function plan(cache, now = new Date()) {
  const snap = cache.snap; if (!snap || !snap.days) return null;
  const d0 = ymd(now), d1 = ymd(new Date(now.getTime() + 86400000)), pend = cache.pending || {};
  const mark = (date, list) => (list || []).map((x) => ({ ...x, date, done: x.done || !!pend[`${date}|${x.key}`] }));
  const items = mark(d0, snap.days[d0]);
  if (!snap.days[d0]) return { stale: true };
  const t = hm(now), n = mins(t);
  const open = items.filter((x) => !x.done && !x.skip);
  const due = open.filter((x) => x.t <= t && n - mins(x.t) <= MISSED_AFTER_MIN);
  const missed = open.filter((x) => x.t <= t && n - mins(x.t) > MISSED_AFTER_MIN).length;
  const later = open.filter((x) => x.t > t);
  const tickable = items.filter((x) => x.tk);
  const base = { items, train: snap.date === d0 ? snap.train || [] : [], done: tickable.filter((x) => x.done).length, total: tickable.length, missed,
    doses: snap.date === d0 ? snap.doses : null };
  if (due.length) return { ...base, mode: "now", cur: due[0], next: [...due.slice(1), ...later] };
  if (later.length) return { ...base, mode: "next", cur: later[0], next: later.slice(1), inMin: mins(later[0].t) - n };
  const tmr = mark(d1, snap.days[d1]).filter((x) => !x.done && !x.skip);
  return { ...base, mode: tmr.length ? "tomorrow" : "clear", cur: tmr[0] || null, next: tmr.slice(1) };
}
function refreshAt(p, now = new Date()) {
  let at = now.getTime() + 15 * 60000;
  const n = mins(hm(now));
  for (const x of (p && p.items) || []) {
    if (x.done) continue;
    const m = mins(x.t), cand = [m - n, m + MISSED_AFTER_MIN - n + 1].filter((d) => d > 0);
    for (const d of cand) at = Math.min(at, now.getTime() + d * 60000);
  }
  return new Date(Math.max(at, now.getTime() + 60000));
}

// ---------- Drawing ----------
const tickURL = (x) => `scriptable:///run/${encodeURIComponent(Script.name())}?done=${encodeURIComponent(x.key)}&date=${x.date}`;
function appURL() { return kc(KC_APPURL) || APP_URL; }
function text(stack, s, font, color, lines = 1) { const t = stack.addText(String(s)); t.font = font; t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = 0.75; return t; }
function bg(w) { const g = new LinearGradient(); g.colors = [C.bg2, C.bg, C.bg]; g.locations = [0, 0.55, 1]; g.startPoint = new Point(1, 0); g.endPoint = new Point(0, 1); w.backgroundGradient = g; }
function header(p) {
  if (p.mode === "now") return [`NOW · ${fmt(p.cur.t, false)}`, C.accent];
  if (p.mode === "next") return [`UP NEXT · ${inTxt(p.inMin).toUpperCase()}`, C.accent];
  if (p.mode === "tomorrow") return [`TOMORROW · ${fmt(p.cur.t)}`, C.muted];
  return ["ALL DONE", C.ok];
}
const subLine = (x) => [x.sub, x.chips && x.chips.length ? "+ " + x.chips.map((c) => c.n).join(", ") : ""].filter(Boolean).join(" · ");
function bar(stack, color, h) { const b = stack.addStack(); b.size = new Size(3, h); b.backgroundColor = color; b.cornerRadius = 1.5; return b; }
function sym(name, color, size) { const s = SFSymbol.named(name); s.applyFont(Font.systemFont(size)); const i = s.image; return { i, color }; }
function nextRow(stack, x, withTick) {
  const r = stack.addStack(); r.centerAlignContent(); r.spacing = 7;
  bar(r, C.kind[x.k] || C.muted, 24);
  const c = r.addStack(); c.layoutVertically();
  const top = c.addStack(); top.spacing = 5; top.bottomAlignContent();
  text(top, fmt(x.t, false), F.mono(10.5), C.muted);
  text(top, x.title, F.body(12.5), C.ink);
  const sl = subLine(x); if (sl) text(c, sl, F.small(10), C.muted);
  if (withTick && x.tk) {
    r.addSpacer();
    const s = sym(x.done ? "checkmark.circle.fill" : "circle", x.done ? C.ok : C.muted, 17);
    const im = r.addImage(s.i); im.tintColor = s.color; im.imageSize = new Size(19, 19);
    if (!x.done) im.url = tickURL(x);
  }
  return r;
}
function chipRow(stack, x, max) {
  if (!x.chips || !x.chips.length) return;
  const r = stack.addStack(); r.spacing = 5;
  for (const ch of x.chips.slice(0, max)) {
    const c = r.addStack(); c.backgroundColor = C.sunk; c.cornerRadius = 9; c.setPadding(3, 6, 3, 8); c.centerAlignContent(); c.spacing = 4;
    const s = sym(ch.d ? "checkmark.circle.fill" : "circle", ch.d ? C.ok : C.muted, 10); const im = c.addImage(s.i); im.tintColor = s.color; im.imageSize = new Size(11, 11);
    text(c, ch.n, F.small(11), C.ink);
  }
  if (x.chips.length > max) text(r, `+${x.chips.length - max}`, F.small(11), C.muted);
}
function doneBtn(stack, x) {
  const b = stack.addStack(); b.backgroundColor = C.accent; b.cornerRadius = 13; b.setPadding(6, 12, 6, 13); b.centerAlignContent(); b.spacing = 5;
  const s = sym("checkmark", C.accentInk, 11); const im = b.addImage(s.i); im.tintColor = C.accentInk; im.imageSize = new Size(11, 11);
  text(b, x.chips && x.chips.length ? "Done, all of it" : "Done", F.label(12.5), C.accentInk);
  b.url = tickURL(x);
}
function message(w, title, body) {
  bg(w); w.setPadding(14, 15, 14, 15);
  text(w, "ELEVATE", F.label(10), C.accent);
  w.addSpacer(6);
  text(w, title, F.serif(19), C.ink, 2);
  w.addSpacer(4);
  text(w, body, F.small(11.5), C.muted, 3);
  w.addSpacer();
  w.url = `scriptable:///run/${encodeURIComponent(Script.name())}`;
}

function small(w, p) {
  bg(w); w.setPadding(14, 15, 13, 15); w.url = appURL();
  const [h, hc] = header(p);
  text(w, h, F.label(10), hc);
  w.addSpacer(7);
  if (!p.cur) { text(w, "Nothing left today", F.serif(22), C.ink, 2); w.addSpacer(); return; }
  text(w, p.cur.title, F.serif(22), C.ink, 2);
  const sl = subLine(p.cur); if (sl) { w.addSpacer(3); text(w, sl, F.small(11), C.muted, 2); }
  w.addSpacer();
  const n = p.next[0];
  if (n) {
    const r = w.addStack(); r.centerAlignContent(); r.spacing = 6;
    const dot = r.addStack(); dot.size = new Size(7, 7); dot.cornerRadius = 3.5; dot.backgroundColor = C.kind[n.k] || C.muted;
    text(r, n.title, F.small(11.5), C.ink); r.addSpacer(); text(r, fmt(n.t, false), F.mono(10.5), C.muted);
  }
}

function medium(w, p) {
  bg(w); w.setPadding(14, 15, 14, 15); w.url = appURL();
  const row = w.addStack(); row.spacing = 10;
  const L = row.addStack(); L.layoutVertically(); L.size = new Size(165, 0);
  const [h, hc] = header(p);
  const hr = L.addStack(); hr.spacing = 7; text(hr, h, F.label(10), hc); if (p.cur) text(hr, p.cur.tag.split(" + ")[0].split(" · ")[0].toUpperCase(), F.label(10), C.muted);
  L.addSpacer(6);
  if (!p.cur) { text(L, "All done. Nice work.", F.serif(22), C.ink, 2); }
  else {
    text(L, p.cur.title, F.serif(24), C.ink, 2);
    L.addSpacer(5);
    if (p.cur.chips && p.cur.chips.length) chipRow(L, p.cur, 2); else if (p.cur.sub) text(L, p.cur.sub, F.small(11.5), C.muted);
  }
  L.addSpacer();
  if (p.cur && p.cur.tk && p.mode !== "tomorrow") doneBtn(L, p.cur);
  else text(L, `${p.done} of ${p.total} done today`, F.small(11), C.muted);
  const div = row.addStack(); div.size = new Size(1, 128); div.backgroundColor = C.line;
  const R = row.addStack(); R.layoutVertically(); R.spacing = 8;
  text(R, p.mode === "tomorrow" ? "THEN" : "UP NEXT", F.label(10), C.muted);
  const list = p.next.slice(0, 3);
  if (!list.length) text(R, p.mode === "clear" ? "Lights out next" : "Nothing else today", F.small(11.5), C.muted);
  for (const x of list) nextRow(R, x, false);
  R.addSpacer();
}

function large(w, p) {
  bg(w); w.setPadding(16, 16, 14, 16); w.url = appURL();
  const now = new Date();
  const top = w.addStack(); top.bottomAlignContent();
  const tl = top.addStack(); tl.layoutVertically();
  text(tl, now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }).toUpperCase(), F.label(10), C.muted);
  text(tl, "Today", F.serif(28), C.ink);
  top.addSpacer();
  if (p.train && p.train.length) { text(top, p.train.join(" + "), F.label(12), C.kind.train); top.addSpacer(8); }
  text(top, `${p.done}/${p.total}`, F.mono(13), C.accent);
  w.addSpacer(8);
  const tr = w.addStack(); tr.size = new Size(280, 4); tr.cornerRadius = 2; tr.backgroundColor = C.sunk; tr.layoutHorizontally();
  const fill = tr.addStack(); fill.size = new Size(Math.max(4, Math.round(280 * (p.total ? p.done / p.total : 0))), 4); fill.backgroundColor = C.accent; fill.cornerRadius = 2; tr.addSpacer();
  w.addSpacer(10);
  // Now card
  const card = w.addStack(); card.layoutVertically(); card.backgroundColor = C.sunk; card.cornerRadius = 16; card.setPadding(10, 12, 10, 12);
  const [h, hc] = header(p);
  const ch = card.addStack(); text(ch, h, F.label(10), hc); ch.addSpacer(); if (p.cur) text(ch, p.cur.tag.toUpperCase(), F.label(9.5), C.kind[p.cur.k] || C.muted);
  card.addSpacer(4);
  if (p.cur) {
    const tr2 = card.addStack(); tr2.centerAlignContent();
    const tt = tr2.addStack(); tt.layoutVertically();
    text(tt, p.cur.title, F.serif(22), C.ink, 1);
    if (p.cur.sub) text(tt, p.cur.sub, F.small(11), C.muted);
    tr2.addSpacer(8);
    if (p.cur.tk && p.mode !== "tomorrow") doneBtn(tr2, p.cur);
    if (p.cur.chips && p.cur.chips.length) { card.addSpacer(6); chipRow(card, p.cur, 3); }
  } else text(card, "All done. Nice work.", F.serif(22), C.ink);
  w.addSpacer(10);
  const L = w.addStack(); L.layoutVertically(); L.spacing = 7;
  for (const x of p.next.slice(0, 5)) nextRow(L, x, p.mode !== "tomorrow");
  if (p.missed) { w.addSpacer(6); text(w, `${p.missed} earlier ${p.missed === 1 ? "item" : "items"} not ticked off`, F.small(10.5), C.muted); }
  w.addSpacer();
}

function rect(w, p) {
  w.url = appURL();
  const [h] = header(p);
  text(w, h, F.label(11), Color.white());
  text(w, p.cur ? p.cur.title : "All done today", F.label(15), Color.white());
  const sl = p.cur ? subLine(p.cur) : ""; if (sl) text(w, sl, F.small(12), new Color("#ffffff", 0.75));
}
function circle(w, p) {
  w.url = appURL();
  const [a, b] = p.doses || [p.done, p.total];
  const d = new DrawContext(); d.size = new Size(120, 120); d.opaque = false; d.respectScreenScale = true;
  const ring = (frac, alpha) => {
    const path = new Path(), cx = 60, cy = 60, r = 52, steps = Math.max(2, Math.round(80 * frac));
    for (let i = 0; i <= steps; i++) { const ang = -Math.PI / 2 + 2 * Math.PI * frac * (i / steps); const pt = new Point(cx + r * Math.cos(ang), cy + r * Math.sin(ang)); i ? path.addLine(pt) : path.move(pt); }
    d.addPath(path); d.setStrokeColor(new Color("#ffffff", alpha)); d.setLineWidth(10); d.strokePath();
  };
  ring(1, 0.25); if (b && a) ring(Math.min(1, a / b), 1);
  d.setFont(Font.semiboldMonospacedSystemFont(26)); d.setTextColor(Color.white()); d.setTextAlignedCenter();
  d.drawTextInRect(`${a}/${b}`, new Rect(0, 30, 120, 34));
  d.setFont(Font.semiboldSystemFont(13)); d.drawTextInRect(p.doses ? "DOSES" : "DONE", new Rect(0, 66, 120, 20));
  w.addImage(d.getImage()).centerAlignImage();
}
function inline(w, p) {
  w.url = appURL();
  const lead = p.train && p.train.length ? `${p.train.join(" + ")} day` : "Rest day";
  text(w, p.cur ? `${lead} · ${p.mode === "now" ? "Now" : "Next"}: ${p.cur.title} ${fmt(p.cur.t, false)}` : `${lead} · all done`, F.small(12), Color.white());
}

function build(family, p) {
  const w = new ListWidget();
  if (p === "signin") { message(w, "Sign in to see your day", "Tap here, then sign in with your Elevate email and password."); return w; }
  if (!p) { message(w, "Open Elevate once", "Your day shows here after the app has been opened on this account with the widget update."); return w; }
  if (p.stale) { message(w, "Open Elevate to update", "The widget shows the timeline the app last saved. Open the app once today and it'll catch up."); return w; }
  if (family === "accessoryRectangular") rect(w, p);
  else if (family === "accessoryCircular") circle(w, p);
  else if (family === "accessoryInline") inline(w, p);
  else if (family === "small") small(w, p);
  else if (family === "large" || family === "extraLarge") large(w, p);
  else medium(w, p);
  w.refreshAfterDate = refreshAt(p);
  return w;
}

// ---------- Run ----------
async function main() {
  const q = args.queryParameters || {};
  const family = config.widgetFamily || "medium";
  // Run from the "Tick off now" Shortcut (Scriptable's Run Script action, Run In App off): ticks off what the widget shows, in the background
  const sp = String(args.shortcutParameter || (args.plainTexts && args.plainTexts[0]) || "").trim().toLowerCase();
  if (sp === "done" || sp === "tick") {
    const s = await session();
    if (!s) { Script.setShortcutOutput("Open Scriptable and run Elevate to sign in first."); return; }
    const p = plan(await fetchAll(s));
    if (!p || p.stale || !p.cur || p.mode === "tomorrow" || p.mode === "clear" || !p.cur.tk) { Script.setShortcutOutput("Nothing to tick off right now."); return; }
    const ok = await tick(p.cur.date, p.cur.key);
    Script.setShortcutOutput(ok ? `Done: ${p.cur.title}` : `Done: ${p.cur.title}. Saved on this phone, it'll send when you have signal.`);
    return;
  }
  if (q.done && q.date) {
    // Tapped Done on the widget
    const ok = await tick(q.date, q.done);
    const cache = await fetchAll(await session());
    const w = build("medium", plan(cache));
    if (!ok) { const a = new Alert(); a.title = "Saved on this phone"; a.message = "Couldn't reach your account just now. The widget shows it as done, and it's sent to the app the next time the widget refreshes with signal."; a.addAction("OK"); await a.presentAlert(); }
    await w.presentMedium();
    return;
  }
  if (config.runsInWidget || config.runsInAccessoryWidget) {
    const s = await session();
    const cache = s ? await fetchAll(s) : null;
    Script.setWidget(build(family, !s ? "signin" : plan(cache)));
    return;
  }
  // Opened inside Scriptable
  let s = await session();
  if (!s) { s = await signIn(); if (!s) return; }
  const a = new Alert();
  a.title = "Elevate widget";
  a.message = "You're signed in. Add the widget from your home screen: hold the screen, tap Edit, Add Widget, Scriptable, then pick this script.";
  ["Preview medium", "Preview small", "Preview large", "Set the app's web address", "Sign out"].forEach((x) => a.addAction(x));
  a.addCancelAction("Close");
  const i = await a.presentSheet();
  if (i < 0) return;
  if (i === 3) {
    const u = new Alert(); u.title = "App web address"; u.message = "Tapping the widget opens this address. Leave it empty to use " + APP_URL + ".";
    u.addTextField(APP_URL, kc(KC_APPURL) || ""); u.addAction("Save"); u.addCancelAction("Cancel");
    if ((await u.presentAlert()) === 0) { const v = u.textFieldValue(0).trim(); if (v) Keychain.set(KC_APPURL, v); else if (Keychain.contains(KC_APPURL)) Keychain.remove(KC_APPURL); }
    return;
  }
  if (i === 4) { Keychain.remove(KC_SESSION); saveCache({}); return; }
  const cache = await fetchAll(s);
  const fam = ["medium", "small", "large"][i];
  const w = build(fam, plan(cache));
  await (fam === "small" ? w.presentSmall() : fam === "large" ? w.presentLarge() : w.presentMedium());
}

await main();
Script.complete();

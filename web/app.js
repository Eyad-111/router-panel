/* لوحة الراوتر السهلة — واجهة الموقع
 * الكلام مع الراوتر بيعدي بطريقة من الاتنين:
 *  - وضع العلامة (bookmark): inject.js بيفتح اللوحة جوه صفحة الراوتر نفسها، واللوحة بتكلم الراوتر مباشرة (Direct تحت).
 *  - البرنامج الصغير (server.py) من خلال:
 *      POST /api/read   {page, luas}                 -> بيانات الصفحة
 *      POST /api/write  {page, lua, action, fields}  -> تنفيذ تغيير على الراوتر
 * The whole file is wrapped in a function so it never clashes with the router page's own globals.
 */
(() => {
"use strict";

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
  }
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

const normMac = (m) => String(m || "").trim().toLowerCase().replace(/-/g, ":");
const isMac = (m) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(normMac(m));
const isIp = (s) => /^(\d{1,3}\.){3}\d{1,3}$/.test(String(s).trim()) && String(s).split(".").every((x) => +x <= 255);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toast(msg, kind = "") {
  const t = h("div", { class: "toast " + kind }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), kind === "bad" ? 6500 : 3500);
}

function spinner() { return h("div", { class: "spinner" }); }

// repaint a list without a jump: rows already shown stay still, only new ones fade in (rows carry data-key)
function swapList(box, rows) {
  const had = new Set([...box.children].map((c) => c.dataset.key).filter(Boolean));
  const first = !had.size;
  rows.forEach((r, i) => {
    if (r.dataset && r.dataset.key && !had.has(r.dataset.key)) {
      r.classList.add("enter");
      if (first) r.style.animationDelay = Math.min(i, 8) * 30 + "ms";
    }
  });
  box.replaceChildren(...rows);
}

// one set of line icons (Lucide shapes), all drawn with the same stroke from style.css
const ICON_PATHS = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  devices: '<rect x="2" y="4" width="14" height="10" rx="2"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1.5"/>',
  block: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M12 20h.01"/>',
  wifiOff: '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M5 12.86a10 10 0 0 1 5.17-2.69M19 12.86a10 10 0 0 0-2.01-1.52M2 8.82a15 15 0 0 1 4.18-2.65M22 8.82a15 15 0 0 0-11.29-3.76M2 2l20 20"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  smartphone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  tablet: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M12 18h.01"/>',
  tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>',
  laptop: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
  gamepad: '<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="2"/>',
  printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  router: '<rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6.01 18H6M10.01 18H10M15 10v4M17.84 7.17a4 4 0 0 0-5.66 0M20.66 4.34a8 8 0 0 0-11.31 0"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ports: '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 8.7 5 8.7-5"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  wallet: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  sparkles: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  back: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
  chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
  pie: '<path d="M21 12c.55 0 1-.45.95-1A10 10 0 0 0 13 2.05c-.55-.05-1 .4-1 .95v8a1 1 0 0 0 1 1z"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
/* How much a device has used, if the router says so. Home routers rarely do; when one does, the counter sits in
 * the device's row under a name like BytesSent / RxBytes / TotalTraffic. Returns bytes, or null when there is none. */
function devBytes(r) {
  if (!r || typeof r !== "object") return null;
  let tot = null, rx = null, tx = null;
  for (const [k, v] of Object.entries(r)) {
    if (!/byte|octet|traffic|flow/i.test(k) || /rate|thrpt|speed|limit|max|time|switch|enable|unit/i.test(k)) continue;
    if (v === "" || v === null || typeof v === "object") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) continue;
    if (/total|sum|all/i.test(k)) tot = n;
    else if (/rx|recv|receiv|down|in(?![a-z])|^in/i.test(k)) rx = (rx || 0) + n;
    else if (/tx|sent|send|up|out/i.test(k)) tx = (tx || 0) + n;
  }
  return tot !== null ? tot : rx !== null || tx !== null ? (rx || 0) + (tx || 0) : null;
}
const svgOf = (name) => `<svg viewBox="0 0 24 24">${ICON_PATHS[name] || ""}</svg>`;
const ICONS = new Proxy({}, { get: (_, k) => svgOf(k) });
const ic = (name, cls = "") => h("span", { class: "ic " + cls, "aria-hidden": "true", html: svgOf(name) });

// numbers on the home cards count up from 0 when the page opens
function countUp(el) {
  const end = Number(el.textContent);
  if (!Number.isFinite(end) || end <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return el;
  const t0 = performance.now(), dur = 700;
  el.textContent = "0";
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    el.textContent = String(Math.round(end * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return el;
}

function modal(build) {
  return new Promise((resolve) => {
    const card = $("#modalCard");
    card.replaceChildren();
    const close = (v) => { $("#modal").classList.add("hidden"); resolve(v); };
    build(card, close);
    $("#modal").classList.remove("hidden");
    const first = card.querySelector("input,select,button.primary,button.danger");
    if (first) setTimeout(() => first.focus(), 30);
  });
}

function confirmBox({ title, text, ok = "تأكيد", danger = false, typeToConfirm = null }) {
  return modal((card, close) => {
    let input = null;
    const okBtn = h("button", { class: "btn " + (danger ? "danger" : "primary"), onclick: () => close(true) }, ok);
    if (typeToConfirm) {
      okBtn.disabled = true;
      input = h("input", { placeholder: typeToConfirm, oninput: () => { okBtn.disabled = input.value.trim() !== typeToConfirm; } });
    }
    card.append(...[
      h("h3", null, title),
      text ? h("p", { class: "muted", style: "margin:0 0 12px" }, text) : null,
      typeToConfirm ? h("label", null, `اكتب "${typeToConfirm}" للتأكيد`, input) : null,
      h("div", { class: "form-actions" }, okBtn, h("button", { class: "btn ghost", onclick: () => close(false) }, "إلغاء")),
    ].filter(Boolean));
  });
}

function formBox({ title, text, fields, ok = "حفظ" }) {
  // fields: [{name,label,value,placeholder,ltr}]
  return modal((card, close) => {
    const inputs = {};
    const form = h("form", { onsubmit: (e) => { e.preventDefault(); const out = {}; for (const f of fields) out[f.name] = inputs[f.name].value.trim(); close(out); } });
    form.append(h("h3", null, title));
    if (text) form.append(h("p", { class: "muted", style: "margin:0 0 12px" }, text));
    const grid = h("div", { class: "grid", style: "gap:12px" });
    for (const f of fields) {
      inputs[f.name] = h("input", { value: f.value ?? "", placeholder: f.placeholder || "", class: f.ltr ? "ltr-in" : "" });
      grid.append(h("label", null, f.label, inputs[f.name]));
    }
    form.append(grid, h("div", { class: "form-actions" },
      h("button", { class: "btn primary", type: "submit" }, ok),
      h("button", { class: "btn ghost", type: "button", onclick: () => close(null) }, "إلغاء")));
    card.append(form);
  });
}

function switchEl(checked, onchange, label) {
  const inp = h("input", { type: "checkbox" });
  inp.checked = !!checked;
  if (onchange) inp.addEventListener("change", () => onchange(inp.checked, inp));
  return h("label", { class: "switch" }, inp, h("span", { class: "track" }), label ? h("span", null, label) : null);
}

// strength: true adds a strength meter, and a "make a strong password" button when the field can be edited
function pwInput(value, attrs = {}) {
  const { strength, ...rest } = attrs;
  const inp = h("input", Object.assign({ type: "password", value: value ?? "", autocomplete: "off", class: "ltr-in" }, rest));
  const eye = h("button", { type: "button", class: "eye", "aria-label": "إظهار", html: ICONS.eye, onclick: () => { inp.type = inp.type === "password" ? "text" : "password"; } });
  const field = h("div", { class: "pw" }, inp, eye);
  if (!strength) { field.input = inp; return field; }
  const wrap = h("div", null, field, strengthMeter(inp, !rest.readonly));
  wrap.input = inp;
  return wrap;
}

async function busy(btn, fn) {
  const old = btn ? [...btn.childNodes] : [];   // keep the icon, not just the text
  if (btn) { btn.disabled = true; btn.replaceChildren(h("span", { class: "btn-spin" }), "جاري التنفيذ…"); }
  try { return await fn(); }
  catch (e) { if (e.message !== "login") toast(e.message || String(e), "bad"); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.replaceChildren(...old); } }
}

/* ================= API ================= */
// The page is either served by server.py itself (http://localhost:8080, the PC's LAN address,
// or https://<PC IP>:8443), or opened from GitHub Pages. From GitHub it talks to server.py:
// on the PC at http://localhost:8080, on a phone at https://<PC IP>:8443 (from the phone link).
// Bookmark mode: inject.js opened the panel inside the router's own page, so it talks to the router directly.
const DIRECT = !!window.RP_DIRECT;
const HOSTED = !DIRECT && location.protocol === "https:" && !/^[\d.]+(:\d+)?$/.test(location.host);
(() => {   // the phone link carries ?helper=<PC IP>:<port>
  const q = new URLSearchParams(location.search).get("helper");
  if (HOSTED && q && /^\d{1,3}(\.\d{1,3}){3}:\d{2,5}$/.test(q)) {
    localStorage.setItem("rpHelper", "https://" + q);
    history.replaceState(null, "", location.pathname + location.hash);
  }
})();
const API = HOSTED ? (localStorage.getItem("rpHelper") || "http://localhost:8080") : "";
const VIA_PHONE_LINK = API.startsWith("https://");
let TOKEN = HOSTED ? (localStorage.getItem("rpToken") || "") : "";
function setToken(t) { if (!HOSTED) return; TOKEN = t || ""; if (TOKEN) localStorage.setItem("rpToken", TOKEN); else localStorage.removeItem("rpToken"); }
const NO_HELPER = !HOSTED ? "السيرفر المحلي مش شغال. شغّل start.bat تاني."
  : VIA_PHONE_LINK
    ? "مش قادر أوصل للبرنامج على الكمبيوتر. لو دي أول مرة، دوس على الرابط اللي تحت ووافق (Advanced وبعدين Proceed). واتأكد إن الموبايل على واي فاي البيت والكمبيوتر شغال."
    : "البرنامج الصغير مش شغال على الكمبيوتر ده. دبل كليك على install.bat مرة واحدة (أو start.bat). ولو كروم سألك تسمح بالوصول للشبكة، اختار Allow.";
function showNoHelper() {
  showLogin(NO_HELPER);
  if (VIA_PHONE_LINK) { $("#trustLink").href = API + "/trust"; $("#trustBox").classList.remove("hidden"); }
}
/* ---------- SHA-256 (pure JS: crypto.subtle is missing on http:// router pages) ---------- */
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
const utf8 = (s) => (typeof s === "string" ? new TextEncoder().encode(s) : s);
const toHex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
function sha256hex(str) { return toHex(sha256(utf8(str))); }
function hmac256(key, msg) {
  let k = utf8(key); const m = utf8(msg);
  if (k.length > 64) k = sha256(k);
  const ip = new Uint8Array(64 + m.length), op = new Uint8Array(96);
  for (let i = 0; i < 64; i++) { ip[i] = (k[i] || 0) ^ 0x36; op[i] = (k[i] || 0) ^ 0x5c; }
  ip.set(m, 64); op.set(sha256(ip), 64);
  return sha256(op);
}
function pbkdf2sha256(pw, salt, iter) {   // one 32-byte block is all the routers ask for
  const s = new Uint8Array(salt.length + 4); s.set(salt); s[salt.length + 3] = 1;
  let u = hmac256(pw, s); const out = u.slice();
  for (let i = 1; i < iter; i++) { u = hmac256(pw, u); for (let j = 0; j < 32; j++) out[j] ^= u[j]; }
  return out;
}
function md5hex(str) {
  const b = utf8(str), n = (((b.length + 8) >> 6) + 1) << 4, w = new Int32Array(n);
  for (let i = 0; i < b.length; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
  w[b.length >> 2] |= 0x80 << ((b.length % 4) * 8); w[n - 2] = b.length * 8;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => (Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let o = 0; o < n; o += 16) {
    let [a, bb, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4; let f, g;
      if (r === 0) { f = (bb & c) | (~bb & d); g = i; } else if (r === 1) { f = (d & bb) | (~d & c); g = (5 * i + 1) % 16; }
      else if (r === 2) { f = bb ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (bb | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = bb;
      const x = (a + f + K[i] + w[o + g]) | 0, s = S[r * 4 + (i % 4)];
      bb = (bb + ((x << s) | (x >>> (32 - s)))) | 0; a = t;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + bb) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map((x) => toHex([x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255])).join("");
}
function sha256(bytes) {
  const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total); m.set(bytes); m[len] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 4, (len * 8) >>> 0); dv.setUint32(total - 8, Math.floor(len / 0x20000000));
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Int32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = (w[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, k] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
  }
  const out = new Uint8Array(32), odv = new DataView(out.buffer);
  H.forEach((x, i) => odv.setUint32(i * 4, x >>> 0));
  return out;
}

/* ---------- Direct: the same router protocol as server.py, run in the browser on the router's own page ---------- */
const Direct = (() => {
  const NAME_RE = /^[A-Za-z0-9_]{1,80}$/;
  const QUERY_RE = /^(\w{1,40}=[\w\-]{0,40}(&\w{1,40}=[\w\-]{0,40}){0,5})?$/;
  const SKIP_LUAS = /Query_AccessDevice|Prevent|Upgrade_Query|Diagnosis\w*Req|queryDir|template_token/;
  const TMP_RE = /_sessionTmpToken\s*=\s*["']([^"']*)["']/;
  const ACTIONS = ["Apply", "Delete", "Restart", "Reset"];
  const XHR = { "X-Requested-With": "XMLHttpRequest" };
  const FORM = "application/x-www-form-urlencoded";
  class Lost extends Error {}
  class RouterErr extends Error {}
  let loggedIn = false, user = "", chain = Promise.resolve();
  // the router only answers data requests for the page loaded last, so one request at a time
  const locked = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  const dec = (s) => s.replace(/\\x([0-9a-fA-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16)));
  async function req(method, path, body, headers) {
    const r = await fetch(path, { method, body, headers: headers || {}, credentials: "same-origin", cache: "no-store" });
    return r.text();
  }
  function parseXml(text) {
    const res = { status: "", errType: "", errParam: "", objs: {} };
    const doc = new DOMParser().parseFromString(text, "text/xml");
    const root = doc.documentElement;
    if (!root || doc.getElementsByTagName("parsererror").length) { res.status = "BAD_RESPONSE"; res.raw = text.slice(0, 300); return res; }
    for (const child of root.children) {
      const tag = child.tagName;
      if (tag === "IF_ERRORSTR") res.status = child.textContent.trim();
      else if (tag === "IF_ERRORTYPE") res.errType = child.textContent.trim();
      else if (tag === "IF_ERRORPARAM") res.errParam = child.textContent.trim();
      else if (tag.startsWith("IF_")) continue;
      else {
        const items = [];
        for (const inst of child.children) {
          if (inst.tagName !== "Instance") continue;
          const o = {}; let key = null;
          for (const e of inst.children) {
            if (e.tagName === "ParaName") key = e.textContent;
            else if (e.tagName === "ParaValue" && key !== null) { o[key] = e.textContent; key = null; }
          }
          items.push(o);
        }
        res.objs[tag] = items;
      }
    }
    return res;
  }
  async function loadPage(page) {
    if (!NAME_RE.test(page)) throw new RouterErr("bad page name");
    const html = await req("GET", `/getpage.lua?pid=123&nextpage=${page}_t.lp&Menu3Location=0&_=${Date.now()}`, undefined, XHR);
    const m = html.match(TMP_RE);
    if (!m || html.includes("Frm_Username")) { loggedIn = false; throw new Lost(); }
    return [dec(m[1]), html];
  }
  function splitName(name) {
    const i = name.indexOf("?");
    const base = i < 0 ? name : name.slice(0, i), query = i < 0 ? "" : name.slice(i + 1);
    if (!NAME_RE.test(base) || !QUERY_RE.test(query)) throw new RouterErr("bad lua name");
    return [base, query];
  }
  async function getLua(name) {
    const [base, query] = splitName(name);
    const text = await req("GET", `/common_page/${base}_lua.lua?${query ? query + "&" : ""}_=${Date.now()}`, undefined, XHR);
    const res = parseXml(text);
    if (res.status === "SessionTimeout") throw new Lost();
    return res;
  }
  const read = (page, names) => locked(async () => {
    const [, html] = await loadPage(page);
    const auto = !names || !names.length;
    if (auto) {
      names = [];
      for (const m of html.matchAll(/common_page\/(\w+?)_lua\.lua(\?[\w=&\-]*)?/g)) {
        const pairs = (m[2] || "").replace(/^\?/, "").split("&").filter((p) => /^\w+=[\w\-]+$/.test(p));
        const n = m[1] + (pairs.length ? "?" + pairs.join("&") : "");
        if (!names.includes(n) && !SKIP_LUAS.test(m[1])) names.push(n);
      }
    }
    const out = {};
    let timeouts = 0;
    for (const n of names) {
      try { out[n] = await getLua(n); }
      catch (e) {
        // some status files answer SessionTimeout on their own while the session is fine (seen on the H188A);
        // when the panel found the files itself, note it and check the session once at the end
        if (e instanceof Lost && !auto) throw e;
        if (e instanceof Lost) timeouts++;
        out[n] = { status: "ERROR", error: e instanceof Lost ? "SessionTimeout" : e.message, objs: {} };
      }
    }
    if (timeouts) await loadPage(page);
    return out;
  });
  const write = (page, name, action, fields) => locked(async () => {
    if (!ACTIONS.includes(action)) throw new RouterErr("bad action");
    const [base, query] = splitName(name);
    const [token] = await loadPage(page);
    const parts = ["IF_ACTION=" + action];
    for (const [k, v] of fields) {
      if (!/^[A-Za-z0-9_:\-]{1,80}$/.test(String(k))) throw new RouterErr("bad field name: " + k);
      parts.push(k + "=" + encodeURIComponent(v == null ? "" : String(v)));
    }
    parts.push("_sessionTOKEN=" + token);
    const body = parts.join("&");
    let text;
    try {
      text = await req("POST", `/common_page/${base}_lua.lua` + (query ? "?" + query : ""), body,
        Object.assign({ "Content-Type": FORM + "; charset=UTF-8", Check: sha256hex(body) }, XHR));
    } catch (e) {
      if (action === "Restart" || action === "Reset") { loggedIn = false; return { status: "SUCC", note: "rebooting", objs: {} }; }
      throw e;
    }
    const res = parseXml(text);
    if (res.status === "SessionTimeout") throw new Lost();
    if (action === "Restart" || action === "Reset") loggedIn = false;
    return res;
  });
  // The shape of a settings page: the data files it loads and the form fields it shows (ids, names, choices; never
  // values). Used to learn pages the panel doesn't drive yet, such as Traffic Policing, from the user's own router.
  const formInfo = (page) => locked(async () => {
    const [, html] = await loadPage(page);
    const luas = [...new Set([...html.matchAll(/common_page\/(\w+?)_lua\.lua/g)].map((m) => m[1]))];
    const doc = new DOMParser().parseFromString(html, "text/html");
    const fields = [...doc.querySelectorAll("input,select,textarea")]
      .filter((e) => (e.id || e.name) && e.type !== "password" && !/token|sess|pass/i.test(e.id + e.name))
      .slice(0, 120)
      .map((e) => {
        const f = { tag: e.tagName.toLowerCase(), type: e.getAttribute("type") || "", id: e.id || "", name: e.getAttribute("name") || "" };
        if (e.tagName === "SELECT") f.options = [...e.options].slice(0, 20).map((o) => o.value + "=" + o.textContent.trim().slice(0, 30));
        return f;
      });
    return { page, luas, fields };
  });
  // the router lets one admin in at a time
  const BUSY = "Another user is configuring";
  const BUSY_MSG = "الراوتر بيسمح لحد واحد بس يبقى داخل، وفيه جهاز تاني داخل دلوقتي (أو جلسة قديمة لسه مفتوحة). " +
    "اعمل خروج من صفحة الراوتر أو اللوحة على الجهاز التاني، أو استنى 5 دقايق لحد ما الراوتر يقفل الجلسة القديمة لوحده، وبعدين جرب تاني.";
  // short description of a page we did not expect (title, size, first words), to diagnose other models
  function pageInfo(html) {
    const ent = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&nbsp;/g, " ");
    const title = ent(((html.match(/<title[^>]*>([^<]*)/i) || [])[1] || "-").trim());
    const text = ent(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    return `${title} · ${html.length} · ${text.slice(0, 140)}`;
  }
  // Log off the session this browser holds. The home page carries the header's token and the
  // embedded sub-page's token; the router's own LogOff() uses the last one, so try them from the end.
  async function logOff(html) {
    const toks = [...new Set([...html.matchAll(new RegExp(TMP_RE.source, "g"))].map((m) => dec(m[1])))].reverse();
    let tok = toks[0] || "";
    for (const t of toks) {
      const chk = await req("GET", `/common_page/template_token_check.lua?sessToken=${encodeURIComponent(t)}`, undefined, XHR);
      const r = chk.match(/<CHECK_RESULT>([^<]*)/);
      if (r && r[1] === "SUCC") { tok = t; break; }
    }
    await req("POST", "/", `IF_LogOff=1&sess_token=${encodeURIComponent(tok)}`, { "Content-Type": FORM });
  }
  async function logOffStale(html) {
    try { await logOff(html); } catch (e) { /* best effort */ }
  }
  const login = (u, pw) => locked(async () => {
    loggedIn = false;
    let html = await req("GET", "/");
    if (!html.includes("Frm_Username")) {
      // this browser may already be signed in to the router page
      try { await loadPage("ManagDiag_LoginTimeout"); loggedIn = true; user = u; return; } catch (e) { /* not signed in */ }
      // a stale session (e.g. kicked out when another device signed in): log it off and look again
      await logOffStale(html);
      html = await req("GET", "/");
      if (html.includes(BUSY)) throw new RouterErr(BUSY_MSG);
      if (!html.includes("Frm_Username")) {
        throw new RouterErr("الراوتر مرجعش صفحة الدخول. لو صفحة الراوتر أو اللوحة مفتوحة على جهاز تاني، اعمل خروج منها، واقفل التابة دي وافتح صفحة الراوتر من جديد وجرب تاني. " +
          "لو فضلت المشكلة، ابعت صورة الرسالة دي. (" + pageInfo(html) + ")");
      }
    }
    const m = html.match(/addParameter\("_sessionTOKEN",\s*"([^"]+)"\)/);
    const xml = await req("GET", "/function_module/login_module/login_page/logintoken_lua.lua", undefined, XHR);
    const d = new DOMParser().parseFromString(xml, "text/xml");
    const rnd = (d.getElementsByTagName("parsererror").length ? xml.replace(/<[^>]+>/g, "") : d.documentElement.textContent).trim();
    const f = new URLSearchParams([["Username", u], ["Password", sha256hex(pw + rnd)], ["action", "login"]]);
    if (m) f.append("_sessionTOKEN", m[1]);
    await req("POST", "/", f.toString(), { "Content-Type": FORM });
    html = await req("GET", "/");
    if (html.includes(BUSY)) { await logOffStale(html); throw new RouterErr(BUSY_MSG); }
    if (html.includes("Frm_Username")) {
      const err = html.match(/var login_err_msg = "([^"]*)"/);
      const lock = html.match(/DiaplayLockTime = "(\d+)"/);
      let msg = (err && err[1]) || "اسم المستخدم أو كلمة السر غلط";
      if (lock && +lock[1] > 0) msg += ` (الراوتر قافل الدخول لمدة ${lock[1]} ثانية)`;
      throw new RouterErr(msg);
    }
    loggedIn = true; user = u;
  });
  const logout = () => locked(async () => {
    try {
      const html = await req("GET", "/");
      if (TMP_RE.test(html) && !html.includes("Frm_Username")) await logOff(html);
    } finally { loggedIn = false; }
  });
  const check = () => locked(async () => {
    try { await loadPage("ManagDiag_LoginTimeout"); loggedIn = true; } catch (e) { loggedIn = false; }
    return loggedIn;
  });
  // keep the router session alive while the panel is open
  setInterval(() => { if (loggedIn) locked(() => loadPage("ManagDiag_LoginTimeout").catch(() => { loggedIn = false; })); }, 45000);

  async function handle(path, b) {
    try {
      if (path === "status") {
        const ok = await check();
        return [200, { loggedIn: ok, user: ok ? user : "", router: location.host, links: {}, version: "direct" }];
      }
      if (path === "login") {
        const u = String(b.username || "").trim(), pw = String(b.password || "");
        if (!u || !pw) return [400, { error: "اكتب اسم المستخدم وكلمة السر" }];
        await login(u, pw);
        return [200, { ok: true, user: u, token: "" }];
      }
      if (!loggedIn) return [401, { error: "login" }];
      if (path === "logout") { await logout(); return [200, { ok: true }]; }
      if (path === "read") return [200, { luas: await read(String(b.page || ""), b.luas ? b.luas.map(String) : null) }];
      if (path === "form") return [200, await formInfo(String(b.page || ""))];
      if (path === "write") {
        const res = await write(String(b.page || ""), String(b.lua || ""), String(b.action || "Apply"),
          (b.fields || []).map(([k, v]) => [String(k), v == null ? "" : String(v)]));
        if (res.status !== "SUCC") return [200, { ok: false, error: res.status || "فشل", errParam: res.errParam || "", result: res }];
        return [200, { ok: true, result: res }];
      }
      return [404, { error: "not found" }];
    } catch (e) {
      if (e instanceof Lost) { loggedIn = false; return [401, { error: "login", message: "انتهت جلسة الراوتر، سجل دخول تاني" }]; }
      if (e instanceof RouterErr) return [400, { error: e.message }];
      return [502, { error: "مش قادر أوصل للراوتر: " + (e.message || e) }];
    }
  }
  return {
    async fetch(path, body) {
      const [st, j] = await handle(path, body || {});
      return new Response(JSON.stringify(j), { status: st, headers: { "Content-Type": "application/json" } });
    },
  };
})();

/* ---------- other router families (bookmark mode only) ----------
 * inject.js looks at the router's page and sets window.RP_FAMILY. "zte" (ZXHN H188A/H168N v3) uses the
 * full panel above; every other family gets a driver with a small common set of actions and the simple views. */
const FAMILY = DIRECT ? String(window.RP_FAMILY || "zte") : "zte";
const DRIVERS = {};
let DRV = null;
class DrvLost extends Error {}
let dchain = Promise.resolve();
const dlock = (fn) => { const p = dchain.then(fn, fn); dchain = p.catch(() => {}); return p; };
// every driver call goes through here: one request at a time, and a lost session sends you to the login screen
async function dcall(fn) {
  try { return await dlock(fn); }
  catch (e) {
    if (e instanceof DrvLost) { showLogin("انتهت جلسة الراوتر، سجل دخول تاني"); throw new Error("login"); }
    throw e;
  }
}
// small HTTP helper for drivers: same-origin, no cache
async function rq(method, path, body, headers) {
  const r = await fetch(path, { method, body, headers: headers || {}, credentials: "same-origin", cache: "no-store" });
  const text = await r.text();
  return { status: r.status, text, url: r.url, headers: r.headers };
}
async function drvFetch(path, b) {
  let st = 200, j;
  try {
    if (path === "status") {
      const ok = await dlock(() => DRV.check()).catch(() => false);
      j = { loggedIn: ok, router: location.host, links: {}, version: "direct" };
    } else if (path === "login") {
      const u = String(b.username || "").trim(), pw = String(b.password || "");
      if (!u || !pw) { st = 400; j = { error: "اكتب اسم المستخدم وكلمة السر" }; }
      else { await dlock(() => DRV.login(u, pw)); j = { ok: true, user: u, token: "" }; }
    } else if (path === "logout") {
      await dlock(() => DRV.logout()).catch(() => {}); j = { ok: true };
    } else { st = 404; j = { error: "not found" }; }
  } catch (e) {
    st = e instanceof DrvLost ? 401 : 400;
    j = { error: e instanceof DrvLost ? "login" : (e.message || String(e)) };
  }
  return new Response(JSON.stringify(j), { status: st, headers: { "Content-Type": "application/json" } });
}

function apiFetch(path, body) {
  if (DIRECT) return DRV ? drvFetch(path, body) : Direct.fetch(path, body);
  const headers = { "Content-Type": "application/json" };
  if (TOKEN) headers["X-Panel-Token"] = TOKEN;
  return fetch(API + "/api/" + path, { method: "POST", headers, body: JSON.stringify(body || {}) });
}

async function call(path, body) {
  let r;
  try {
    r = await apiFetch(path, body);
  } catch (e) {
    throw new Error(NO_HELPER);
  }
  const j = await r.json().catch(() => ({ error: "رد غير مفهوم من السيرفر" }));
  if (r.status === 401) { setToken(""); showLogin(j.message || ""); throw new Error("login"); }
  if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}
const read = async (page, luas) => (await call("read", { page, luas })).luas;

const ERRORS = {
  ParamError: "قيمة غلط في أحد الحقول",
  ParaError: "قيمة غلط في أحد الحقول",
  ExistError: "العنصر ده موجود قبل كده",
  NumberError: "وصلت للحد الأقصى من العناصر",
  BAD_RESPONSE: "الراوتر رد بحاجة مش مفهومة",
};
async function write(page, lua, action, fields, okMsg) {
  const r = await call("write", { page, lua, action, fields });
  if (!r.ok) {
    let msg = ERRORS[r.error] || r.error || "الراوتر رفض التغيير";
    if (r.errParam) msg += ` (${r.errParam})`;
    throw new Error(msg);
  }
  if (okMsg) toast(okMsg, "ok");
  return r;
}
function objs(res, lua, obj) {
  const o = res && res[lua] && res[lua].objs;
  if (!o) return [];
  if (obj) return o[obj] || [];
  const k = Object.keys(o)[0];
  return k ? o[k] : [];
}
async function deleteInst(page, lua, inst, okMsg) {
  const fields = [["_InstID", inst._InstID]];
  for (const [k, v] of Object.entries(inst)) if (k !== "_InstID") fields.push([k, v]);
  return write(page, lua, "Delete", fields, okMsg);
}

/* ================= local names ================= */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const aliases = () => store.get("rp_alias", {});
function setAlias(mac, name) { const a = aliases(); if (name) a[mac] = name; else delete a[mac]; store.set("rp_alias", a); }

function routerName(s, mac) {
  let n = String(s || "").replace(/[^A-Za-z0-9_\-]/g, "").slice(0, 28);
  if (!n) n = "dev_" + normMac(mac).replace(/:/g, "").slice(-6);
  return n;
}

/* ================= labels ================= */
const LABELS = {
  Enable: "مفعّل", ServerEnable: "تشغيل DHCP", IPAddr: "عنوان IP", IPAddress: "عنوان IP",
  SubnetMask: "Subnet Mask", SubMask: "Subnet Mask للتوزيع", MinAddress: "أول IP يتوزع", MaxAddress: "آخر IP يتوزع",
  LeaseTime: "مدة الإيجار (ثانية)", DNSServer1: "DNS أساسي", DNSServer2: "DNS احتياطي", DnsServerSource: "مصدر الـ DNS",
  InternalClient: "IP الجهاز", ESSID: "اسم الشبكة", MaxUserNum: "أقصى عدد أجهزة", Timeout: "خروج تلقائي بعد (دقيقة)",
  Username: "اسم المستخدم", Name: "الاسم", Alias: "الاسم", Protocol: "البروتوكول",
  ExternalPort: "البورت الخارجي", ExternalPortEndRange: "لحد بورت خارجي", InternalPort: "البورت الداخلي", InternalPortEndRange: "لحد بورت داخلي",
  MACAddress: "MAC", MACAddr: "MAC", HostName: "اسم الجهاز", Interface: "الواجهة",
  FirewallLevel: "مستوى الجدار الناري", Level: "المستوى", FilterMode: "نوع الفلترة",
  StartHour: "من ساعة", StartMin: "دقيقة", EndHour: "لحد ساعة", EndMin: "دقيقة", Week: "الأيام",
  Channel: "القناة", BandWidth: "عرض القناة", TxPower: "قوة الإشارة", Band: "التردد",
  Status: "الحالة", Server: "السيرفر", Port: "البورت", Password: "كلمة السر",
  ACLPolicy: "وضع الفلترة", ESSIDHideEnable: "إخفاء الشبكة", RadioStatus: "تشغيل الراديو",
  NtpServer1: "سيرفر الوقت 1", NtpServer2: "سيرفر الوقت 2", NtpServer3: "سيرفر الوقت 3",
  ZoneIndex: "المنطقة الزمنية", CurrentLocalTime: "الوقت الحالي", DMZ: "DMZ",
};
const label = (k) => LABELS[k] || k;
const isSecretKey = (k) => /pass|psk|secret|pwd|keyphrase|wepkey/i.test(k);
const isBoolKey = (k, v) => (v === "0" || v === "1") && /enable|status$|^is|hide|switch|^use|on$/i.test(k);

/* ================= shell ================= */
const VIEWS = {};
let currentView = null;
let autoTimer = null;

/* "Remember me": only when the user ticks it. rpRemember {u, p, router} sits in this browser's storage for this
 * site (inside the router's page that is the router's own address). With it the panel logs in by itself when it
 * opens and when the router's session runs out. One automatic try per opening of the panel, so a changed password
 * can't lock the router; after "خروج" it waits for the user. */
let autoLoginTry = false, autoLoginDone = false;
function remembered() {
  const s = lsGet("rpRemember", null);
  return s && s.p && (DIRECT || !s.router || s.router === $("#lRouter").value.trim()) ? s : null;
}
function showLogin(msg) {
  $("#app").classList.add("hidden");
  $("#login").classList.remove("hidden");
  const e = $("#loginErr");
  if (msg) { e.textContent = msg; e.classList.remove("hidden"); } else e.classList.add("hidden");
  clearInterval(autoTimer);
  const saved = remembered();
  if (saved) {
    $("#lUser").value = saved.u; $("#lPass").value = saved.p;
    $("#lRemember").checked = true; $("#rememberNote").classList.remove("hidden");
    if (!autoLoginDone) {
      autoLoginDone = true; autoLoginTry = true;
      setTimeout(() => $("#loginForm").requestSubmit(), 0);
      return;
    }
  }
  setTimeout(() => $("#lPass").focus(), 50);
}

function showApp() {
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
  route();
}

function route() {
  const hash = location.hash.replace(/^#/, "") || "home";
  const [name, arg] = hash.split("/");
  const view = VIEWS[name] ? name : "home";
  $$(".side a").forEach((a) => a.classList.toggle("active", a.dataset.view === (view === "page" ? "all" : view)));
  $("#side").classList.remove("open"); $("#scrim").classList.remove("open");
  moveInd();
  clearInterval(autoTimer);
  currentView = { name: view, arg };
  const main = $("#main");
  if (!main.rpFill) {   // views pass optional cards as null; never show them as the text "null"
    const orig = main.replaceChildren.bind(main);
    main.replaceChildren = (...kids) => orig(...kids.filter((k) => k !== null && k !== undefined && k !== false));
    main.rpFill = true;
  }
  main.replaceChildren(spinner());
  window.scrollTo(0, 0);
  Promise.resolve(VIEWS[view](main, arg)).catch((e) => {
    if (e.message === "login") return;
    main.replaceChildren(h("div", { class: "card" }, h("h3", null, "حصلت مشكلة"), h("p", { class: "muted" }, e.message),
      h("button", { class: "btn primary", onclick: route }, "حاول تاني")));
  });
}

// the soft block behind the active menu item slides to it instead of jumping
function moveInd() {
  const ind = $(".side-ind"), a = $(".side a.active");
  if (!ind) return;
  if (!a || !a.offsetParent) { ind.style.opacity = "0"; return; }
  ind.style.opacity = "1";
  ind.style.width = a.offsetWidth + "px";
  ind.style.height = a.offsetHeight + "px";
  ind.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`;
}

function pageHead(title, sub, ...actions) {
  return h("div", { class: "page-title" },
    h("div", null, h("h2", null, title), sub ? h("p", null, sub) : null),
    actions.length ? h("div", { class: "row" }, ...actions) : null);
}

/* ================= network model ================= */
const WIFI_NAMES = { SSID1: "واي فاي 2.4", SSID2: "واي فاي 2.4 (إضافية)", SSID5: "واي فاي 5G", SSID6: "واي فاي 5G (إضافية)" };
function connName(alias) {
  if (!alias) return "";
  if (WIFI_NAMES[alias]) return WIFI_NAMES[alias];
  const m = /^LAN(\d)/i.exec(alias);
  return m ? "كابل " + m[1] : alias;
}
function devIcon(d) {
  const n = (d.host || "").toLowerCase();
  const k = /iphone|android|galaxy|redmi|realme|oppo|vivo|xiaomi|huawei|honor|nokia|phone|samsung|poco|infinix|tecno/.test(n) ? "smartphone"
    : /ipad|tab/.test(n) ? "tablet"
    : /tv|bravia|roku|chromecast|firestick|shield/.test(n) ? "tv"
    : /desktop|laptop|pc|macbook|imac|win|thinkpad|lenovo|dell|hp-|asus/.test(n) ? "laptop"
    : /ps4|ps5|playstation|xbox|nintendo/.test(n) ? "gamepad"
    : /printer|epson|canon|brother/.test(n) ? "printer"
    : d.conn && /كابل/.test(d.conn) ? "monitor" : "router";
  return ic(k);
}
const isAlwaysBlock = (r) => r.FilterMode === "NotAllowed" && String(r.Week) === "127" &&
  +r.StartHour === 0 && +r.StartMin === 0 && +r.EndHour === 23 && +r.EndMin === 59;

async function loadNet() {
  const a = await read("Localnet_LocalnetStatusAd", ["Localnet_WLAN_AccessDev", "home_lanDevice", "wlanStatus"]);
  const b = await read("Localnet_LanMgrIpv4", ["Localnet_LanMgrIpv4_DHCPHostInfo", "Localnet_LanMgrIpv4_DHCPStaticRule"]);
  const c = await read("Internet_Parent_Ctrl", ["ParentCtrl"]);
  const d = await read("Localnet_WlanAdvanced", ["Localnet_WlanAdvanced_MACFilterACLPolicy", "Localnet_WlanAdvanced_MACFilterRule"]);

  const map = new Map();
  const get = (mac) => {
    mac = normMac(mac);
    if (!isMac(mac)) return null;
    if (!map.has(mac)) map.set(mac, { mac, ip: "", host: "", conn: "", online: false, statics: [], parent: [], acl: [] });
    return map.get(mac);
  };
  for (const r of [...objs(a, "Localnet_WLAN_AccessDev"), ...objs(a, "home_lanDevice")]) {
    const dv = get(r.MACAddress); if (!dv) continue;
    dv.online = true; dv.ip = r.IPAddress || dv.ip; dv.host = r.HostName || dv.host; dv.conn = connName(r.AliasName);
    dv.wifi = /^SSID/.test(r.AliasName || "");
    const b = devBytes(r); if (b !== null) dv.bytes = (dv.bytes || 0) + b;
    dv.keys = Object.keys(r);
  }
  for (const r of objs(b, "Localnet_LanMgrIpv4_DHCPHostInfo")) {
    const dv = get(r.MACAddr); if (!dv) continue;
    if (!dv.ip) dv.ip = r.IPAddr || ""; if (!dv.host) dv.host = r.HostName || "";
    if (!dv.conn && r.PhyPortName) dv.conn = connName(r.PhyPortName);
  }
  const statics = objs(b, "Localnet_LanMgrIpv4_DHCPStaticRule");
  for (const r of statics) { const dv = get(r.MACAddr || r.MACAddress); if (dv) { dv.statics.push(r); if (!dv.host) dv.host = r.Name || ""; } }
  const parent = objs(c, "ParentCtrl");
  for (const r of parent) { const dv = get(r.ChildId); if (dv) { dv.parent.push(r); if (!dv.host) dv.host = r.Name || ""; } }
  const aclRules = objs(d, "Localnet_WlanAdvanced_MACFilterRule");
  for (const r of aclRules) { const dv = get(r.MACAddress); if (dv) { dv.acl.push(r); if (!dv.host) dv.host = r.Name || ""; } }

  const al = aliases();
  const list = [...map.values()].map((dv) => {
    dv.blocked = dv.parent.some((r) => isAlwaysBlock(r) && r.Enable !== "0");
    dv.scheduled = dv.parent.some((r) => !isAlwaysBlock(r));
    dv.kicked = dv.acl.length > 0;
    dv.name = al[dv.mac] || dv.host || "جهاز بدون اسم";
    return dv;
  });
  list.sort((x, y) => (y.online - x.online) || (y.blocked - x.blocked) || x.name.localeCompare(y.name));
  return {
    list,
    ssids: objs(a, "wlanStatus", "OBJ_WLANAP_ID"),
    parent, statics, aclRules,
    aclPolicy: objs(d, "Localnet_WlanAdvanced_MACFilterACLPolicy"),
  };
}

/* ================= device actions ================= */
async function blockInternet(dv) {
  await write("Internet_Parent_Ctrl", "ParentCtrl", "Apply", [
    ["Enable", "1"], ["_InstID", "-1"], ["ChildId", dv.mac], ["Week", "127"], ["Name", routerName(dv.name, dv.mac)],
    ["StartHour", "0"], ["StartMin", "0"], ["EndHour", "23"], ["EndMin", "59"], ["FilterMode", "NotAllowed"],
  ], `اتقطع النت عن ${dv.name}`);
}
async function unblockInternet(dv) {
  for (const r of dv.parent.filter(isAlwaysBlock)) await deleteInst("Internet_Parent_Ctrl", "ParentCtrl", r);
  toast(`رجع النت لـ ${dv.name}`, "ok");
}
async function kickWifi(dv, net) {
  const usable = net.aclPolicy.filter((p) => p.ACLPolicy === "Disabled" || p.ACLPolicy === "Ban");
  if (!usable.length) throw new Error("كل الشبكات شغالة بـ White List. غيّرها من كل الإعدادات > WLAN Advanced.");
  for (const p of usable) {
    if (dv.acl.some((r) => r.Interface === p._InstID)) continue;
    await write("Localnet_WlanAdvanced", "Localnet_WlanAdvanced_MACFilterRule", "Apply", [
      ["_InstID", "-1"], ["MACAddress", dv.mac], ["Name", routerName(dv.name, dv.mac)], ["Interface", p._InstID],
    ]);
  }
  if (usable.some((p) => p.ACLPolicy === "Disabled")) {
    const f = [["_InstNum", String(net.aclPolicy.length)]];
    net.aclPolicy.forEach((p, i) => {
      f.push(["_InstID_" + i, p._InstID], ["ACLPolicy_" + i, p.ACLPolicy === "Disabled" ? "Ban" : p.ACLPolicy]);
    });
    f.push(["_InstID", ""]);
    await write("Localnet_WlanAdvanced", "Localnet_WlanAdvanced_MACFilterACLPolicy", "Apply", f);
  }
  toast(`${dv.name} اتطرد من الواي فاي ومش هيعرف يدخل تاني`, "ok");
}
async function unkickWifi(dv) {
  for (const r of dv.acl) await deleteInst("Localnet_WlanAdvanced", "Localnet_WlanAdvanced_MACFilterRule", r);
  toast(`${dv.name} يقدر يدخل الواي فاي تاني`, "ok");
}
async function pinIp(dv) {
  const v = await formBox({
    title: "تثبيت IP للجهاز", text: `الجهاز ${dv.name} هياخد نفس الـ IP ده دايمًا.`,
    fields: [{ name: "ip", label: "الـ IP", value: dv.ip, ltr: true }],
  });
  if (!v) return false;
  if (!isIp(v.ip)) throw new Error("الـ IP مكتوب غلط");
  await write("Localnet_LanMgrIpv4", "Localnet_LanMgrIpv4_DHCPStaticRule", "Apply", [
    ["_InstID", "-1"], ["MACAddr", dv.mac], ["IPAddr", v.ip], ["Name", routerName(dv.name, dv.mac)],
  ], "اتثبت الـ IP");
  return true;
}

/* ================= views ================= */
VIEWS.home = async (main) => {
  const [net, dsl] = await Promise.all([loadNet(), read("Internet_AdminInternetStatus_DSL", ["internet_dsl_interface", WAN_LUA]).catch((e) => { if (e.message === "login") throw e; return null; })]);
  const line = objs(dsl, "internet_dsl_interface")[0] || {};
  const wan = activeWan(dsl);
  const up = /up|showtime/i.test(line.Status || "");
  const online = net.list.filter((d) => d.online);
  const ssidOn = net.ssids.filter((s) => s.Enable === "1");
  main.replaceChildren(
    pageHead(greeting(), "ملخص الراوتر في لمحة"),
    homeTop({
      st: { online: up, down: Number(line.Downstream_current_rate) || 0, up: Number(line.Upstream_current_rate) || 0, ip: wan && wan.IPAddress, gen: "DSL" },
      online: online.length, wifi: online.filter((d) => d.wifi).length, cable: online.filter((d) => !d.wifi).length,
      blocked: net.list.filter((d) => d.blocked || d.kicked).length, blockedSub: `${net.list.filter((d) => d.scheduled).length} عليهم مواعيد`,
      ssids: [...new Set(ssidOn.map((s) => s.ESSID))].join(" · ") || "مقفولة", ssidSub: `${ssidOn.length} شغالة`,
    }),
    h("div", { class: "grid cols-2", style: "margin-top:16px" },
      h("div", { class: "card" },
        h("h3", null, "المتصلين دلوقتي", h("a", { class: "btn small sp", href: "#devices" }, "كل الأجهزة")),
        online.length ? h("div", { class: "devices" }, online.slice(0, 6).map((d) => miniDevice(d))) : h("div", { class: "empty" }, "مفيش أجهزة متصلة")),
      h("div", { class: "card" },
        h("h3", null, "اختصارات"),
        h("div", { class: "quick-links" },
          h("a", { class: "btn", href: "#devices" }, [ic("block"), "احظر جهاز"]),
          h("a", { class: "btn", href: "#wifi" }, [ic("key"), "غيّر باسورد الواي فاي"]),
          h("a", { class: "btn", href: "#schedule" }, [ic("clock"), "مواعيد النت للأطفال"]),
          h("a", { class: "btn", href: "#ports" }, [ic("ports"), "افتح بورت"]),
          h("a", { class: "btn", href: "#speed" }, [ic("gauge"), "اختبر سرعة النت"]),
          h("button", { class: "btn danger-ghost", onclick: (e) => doReboot(e.currentTarget) }, [ic("power"), "إعادة تشغيل الراوتر"])))
    ),
    (() => {
      const land = landCard(true);
      return h("div", { class: "grid " + (land ? "cols-2" : ""), style: "margin-top:16px" }, liveCard(), land);
    })()
  );
};

/* ---------- home page building blocks (shared by every router) ---------- */
function greeting() { const hr = new Date().getHours(); return hr < 12 ? "صباح الخير" : hr < 18 ? "أهلاً بيك" : "مساء الخير"; }
function sigBars(n, max = 5) {
  n = Math.max(0, Math.min(max, n | 0));
  return h("span", { class: "sig", title: `${n}/${max}` }, Array.from({ length: max }, (_, i) => h("i", { class: i < n ? "on" : "" })));
}
const fact = (k, v) => h("div", { class: "fact" }, h("span", null, k), h("b", null, v));
const mbpsTxt = (k) => (k ? (Number(k) / 1000).toFixed(1) : "—");
// st: {online, down, up (kbit/s), ip, gen, op, signal (0-5), used (bytes)}; any may be missing, st itself may be null
function netHero(st) {
  const head = h("div", { class: "hero-head" },
    h("span", { class: "hero-label" }, ic("globe"), "الإنترنت"),
    st ? h("span", { class: "status " + (st.online ? "ok" : "bad") }, h("span", { class: "dot" }), st.online ? "متصل" : "مش متصل") : null);
  if (!st) return h("div", { class: "card hero" }, head, h("p", { class: "muted" }, "حالة الخط من صفحة الراوتر الأصلية"));
  const speed = (icon, label, kb) => h("div", { class: "speed" },
    h("span", { class: "speed-label" }, ic(icon), label),
    h("span", { class: "speed-val" }, h("b", { class: "num" }, mbpsTxt(kb)), h("small", null, "ميجا")));
  const facts = [
    st.ip ? fact("IP خارجي", h("span", { class: "mono" }, st.ip)) : null,
    st.gen || st.op ? fact("الشبكة", [st.gen, st.op].filter(Boolean).join(" · ")) : null,
    st.signal ? fact("الإشارة", h("span", { class: "sig-wrap" }, sigBars(st.signal), h("span", { class: "num" }, st.signal + "/5"))) : null,
    st.used ? fact("استهلاك الشهر", h("span", { class: "num" }, GB(st.used) + " جيجا")) : null,
  ].filter(Boolean);
  return h("div", { class: "card hero" + (st.online ? "" : " is-down") }, head,
    h("div", { class: "speeds" }, speed("down", "تحميل", st.down), speed("up", "رفع", st.up)),
    facts.length ? h("div", { class: "facts" }, facts) : null);
}
function miniStat(icon, label, value, sub, cls = "") {
  return h("div", { class: "card stat " + cls },
    h("div", { class: "stat-head" }, h("span", { class: "label" }, label), ic(icon, "stat-ic")),
    value, sub ? h("span", { class: "sub" }, sub) : null);
}
// o: {st, online, wifi, cable, blocked, blockedSub, ssids, ssidSub}
function homeTop(o) {
  return h("div", { class: "bento" },
    netHero(o.st),
    miniStat("devices", "أجهزة متصلة دلوقتي", countUp(h("span", { class: "value num" }, o.online)), `${o.wifi} واي فاي · ${o.cable} كابل`),
    miniStat("wifi", "شبكات الواي فاي", h("span", { class: "value value-text" }, o.ssids), o.ssidSub),
    miniStat("block", "أجهزة محظورة", countUp(h("span", { class: "value num" }, o.blocked)), o.blockedSub, "slim"));
}

function miniDevice(d) {
  return h("div", { class: "device" + (d.blocked ? " blocked" : "") },
    h("div", { class: "ico" }, devIcon(d)),
    h("div", null, h("div", { class: "name" }, d.name, d.blocked ? h("span", { class: "badge bad" }, "محظور") : null),
      h("div", { class: "meta" }, h("span", { class: "mono" }, d.ip), h("span", null, d.conn))),
    h("div", { class: "acts" }));
}

VIEWS.devices = async (main) => {
  const listBox = h("div", { class: "devices" }, spinner());
  const offBox = h("div", { class: "devices" });
  const filter = h("input", { placeholder: "دوّر بالاسم أو الـ IP أو الـ MAC…", oninput: () => paint() });
  const quick = h("input", { placeholder: "مثال: 192.168.1.5 أو MAC", class: "ltr-in" });
  let net = null;

  const quickBtn = h("button", { class: "btn danger", onclick: (e) => busy(e.currentTarget, async () => {
    const q = quick.value.trim();
    if (!q) throw new Error("اكتب IP أو MAC");
    let dv = null;
    if (isMac(q)) dv = net.list.find((d) => d.mac === normMac(q)) || { mac: normMac(q), name: "جهاز " + normMac(q).slice(-5), parent: [], acl: [] };
    else if (isIp(q)) {
      dv = net.list.find((d) => d.ip === q && d.online) || net.list.find((d) => d.ip === q);
      if (!dv) {
        const arp = await read("ManagDiag_arpTable", null).catch(() => ({}));
        for (const lua of Object.values(arp)) for (const arr of Object.values(lua.objs || {})) for (const r of arr) {
          const vals = Object.values(r);
          if (vals.includes(q)) { const m = vals.find(isMac); if (m) dv = { mac: normMac(m), name: "جهاز " + q, parent: [], acl: [] }; }
        }
      }
      if (!dv) throw new Error("مش لاقي جهاز بالـ IP ده على الشبكة دلوقتي");
    } else throw new Error("ده مش IP ولا MAC صحيح");
    if (dv.blocked) { toast("الجهاز ده محظور أصلاً"); return; }
    if (!(await confirmBox({ title: "قطع النت؟", text: `هيتقطع النت عن ${dv.name} (${dv.mac}) لحد ما تفك الحظر.`, ok: "اقطع النت", danger: true }))) return;
    await blockInternet(dv); quick.value = ""; await refresh();
  }) }, "اقطع النت");

  async function refresh() {
    try { net = await loadNet(); paint(); }
    catch (e) { if (e.message !== "login") toast(e.message, "bad"); }
  }

  function paint() {
    if (!net) return;
    const q = filter.value.trim().toLowerCase();
    const match = (d) => !q || [d.name, d.ip, d.mac, d.host].some((x) => String(x || "").toLowerCase().includes(q));
    const on = net.list.filter((d) => d.online && match(d));
    const off = net.list.filter((d) => !d.online && (d.blocked || d.kicked || d.statics.length || d.scheduled) && match(d));
    swapList(listBox, on.length ? on.map(deviceRow) : [h("div", { class: "empty" }, "مفيش أجهزة متصلة")]);
    swapList(offBox, off.length ? off.map(deviceRow) : [h("div", { class: "empty" }, "مفيش")]);
  }

  function deviceRow(d) {
    const badges = [];
    if (d.blocked) badges.push(h("span", { class: "badge bad" }, "النت مقطوع"));
    if (d.kicked) badges.push(h("span", { class: "badge bad" }, "مطرود من الواي فاي"));
    if (d.scheduled) badges.push(h("span", { class: "badge warn" }, "عليه مواعيد"));
    if (d.statics.length) badges.push(h("span", { class: "badge pri" }, "IP ثابت"));
    const act = (txt, cls, fn) => h("button", { class: "btn small " + cls, onclick: (e) => busy(e.currentTarget, async () => { if ((await fn()) !== false) await refresh(); }) }, txt);
    const acts = [];
    if (d.blocked) acts.push(act("رجّع النت", "ok-ghost", () => unblockInternet(d)));
    else acts.push(act("اقطع النت", "danger", async () => {
      if (!(await confirmBox({ title: "قطع النت؟", text: `${d.name} هيفضل متصل بالشبكة بس من غير إنترنت، لحد ما تدوس "رجّع النت".`, ok: "اقطع النت", danger: true }))) return false;
      return blockInternet(d);
    }));
    if (d.kicked) acts.push(act("اسمح بالواي فاي", "ok-ghost", () => unkickWifi(d)));
    else if (d.wifi || !d.online) acts.push(act("اطرده من الواي فاي", "danger-ghost", async () => {
      if (!(await confirmBox({ title: "طرد من الواي فاي؟", text: `${d.name} هيتفصل من الواي فاي ومش هيعرف يدخل تاني، حتى لو معاه الباسورد.`, ok: "اطرده", danger: true }))) return false;
      return kickWifi(d, net);
    }));
    if (d.statics.length) acts.push(act("فك تثبيت الـ IP", "ghost", async () => { for (const r of d.statics) await deleteInst("Localnet_LanMgrIpv4", "Localnet_LanMgrIpv4_DHCPStaticRule", r); toast("اتشال التثبيت", "ok"); }));
    else if (d.ip) acts.push(act("ثبّت الـ IP", "ghost", () => pinIp(d)));
    return h("div", { class: "device" + (d.blocked || d.kicked ? " blocked" : ""), "data-key": d.mac },
      h("div", { class: "ico" }, devIcon(d)),
      h("div", null,
        h("div", { class: "name" }, d.name,
          h("button", { class: "rename", title: "سمّي الجهاز", onclick: async () => {
            const v = await formBox({ title: "اسم الجهاز", text: "الاسم ده بيتحفظ في المتصفح ده بس عشان تعرف الأجهزة.", fields: [{ name: "n", label: "الاسم", value: aliases()[d.mac] || d.host }] });
            if (v) { setAlias(d.mac, v.n); d.name = v.n || d.host || "جهاز بدون اسم"; paint(); }
          } }, ic("pencil")), badges),
        h("div", { class: "meta" },
          d.ip ? h("span", { class: "mono" }, d.ip) : null, h("span", { class: "mono" }, d.mac),
          d.conn ? h("span", null, d.conn) : null, d.host && d.host !== d.name ? h("span", null, d.host) : null)),
      h("div", { class: "acts" }, acts));
  }

  main.replaceChildren(
    pageHead("الأجهزة والحظر", "شوف مين متصل، واقطع النت أو اطرد أي جهاز بضغطة",
      h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, refresh) }, [ic("refresh"), "تحديث"])),
    h("div", { class: "card" },
      h("h3", null, [ic("block"), "حظر سريع بالـ IP أو الـ MAC"]),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:220px" }, quick), quickBtn),
      h("p", { class: "hint", style: "margin-top:8px" }, "الحظر بيتعمل على الـ MAC بتاع الجهاز، فحتى لو الـ IP بتاعه اتغير هيفضل محظور.")),
    h("div", { class: "card" },
      h("h3", null, [h("span", { class: "live" }), "متصلين دلوقتي"]),
      h("div", { style: "margin-bottom:12px" }, filter), listBox),
    h("div", { class: "card" }, h("h3", null, [ic("wifiOff"), "أجهزة مش متصلة عليها قواعد"]), offBox),
    h("div", { class: "note info", style: "margin-top:16px" },
      "\"اقطع النت\" بيخلي الجهاز متصل بالشبكة من غير إنترنت، وبيشتغل على الواي فاي والكابل. \"اطرده من الواي فاي\" بيفصله من الواي فاي خالص.")
  );
  await refresh();
  autoTimer = setInterval(() => { if (!document.hidden && !$("#modal:not(.hidden)")) refresh(); }, 20000);
};

/* ---------------- WiFi ---------------- */
VIEWS.wifi = async (main) => {
  const P = "Localnet_WlanBasicAd";
  const res = await read(P, ["Localnet_WlanBasicAd_OnOff", "Localnet_WlanBasicAd_WlanBasicAdConf", "Localnet_WlanBasicAd_WLANSSIDConf_EncryOption"]);
  const radios = objs(res, "Localnet_WlanBasicAd_OnOff", "OBJ_WLANSETTING_ID");
  const confs = objs(res, "Localnet_WlanBasicAd_WlanBasicAdConf", "OBJ_WLANSETTING_ID");
  const chans = objs(res, "Localnet_WlanBasicAd_WlanBasicAdConf", "OBJ_CHANNEL_ID");
  const aps = objs(res, "Localnet_WlanBasicAd_WLANSSIDConf_EncryOption", "OBJ_WLANAP_ID");
  const psks = objs(res, "Localnet_WlanBasicAd_WLANSSIDConf_EncryOption", "OBJ_WLANPSK_ID");

  async function setRadio(rd, on) {
    const f = [["RadioStatus", ""]];
    radios.forEach((r, i) => f.push(["_InstID_" + i, r._InstID], ["Band_" + i, r.Band], ["RadioStatus_" + i, r._InstID === rd._InstID ? (on ? "1" : "0") : r.RadioStatus]));
    f.push(["_InstID", ""], ["Band", ""]);
    await write(P, "Localnet_WlanBasicAd_OnOff", "Apply", f, on ? `اتشغل واي فاي ${rd.Band}` : `اتقفل واي فاي ${rd.Band}`);
    rd.RadioStatus = on ? "1" : "0";
  }

  function secLabel(ap) {
    if (ap.BeaconType === "None") return "مفتوحة بدون باسورد";
    if (ap.BeaconType === "11i") return "WPA2";
    if (/WPA.*11i|WPAand11i/i.test(ap.BeaconType)) return "WPA/WPA2";
    if (ap.BeaconType === "WPA") return "WPA";
    return ap.BeaconType;
  }

  function ssidCard(ap) {
    const psk = psks.find((p) => p._InstID.startsWith(ap._InstID + ".")) || {};
    const en = switchEl(ap.Enable === "1", null, "الشبكة شغالة");
    const name = h("input", { value: ap.ESSID, maxlength: "32" });
    const pw = pwInput(psk.KeyPassphrase || "", { maxlength: "63", strength: true });
    const hide = switchEl(ap.ESSIDHideEnable === "1", null, "إخفاء اسم الشبكة");
    const max = h("input", { type: "number", min: "1", max: "64", value: ap.MaxUserNum });
    const open = ap.BeaconType === "None";
    const save = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const ess = name.value.trim(), key = pw.input.value;
      if (!ess) throw new Error("اكتب اسم الشبكة");
      if (!open && (key.length < 8 || key.length > 63)) throw new Error("الباسورد لازم من 8 لـ 63 حرف");
      if (!open && /[^\x20-\x7e]/.test(key)) throw new Error("الباسورد لازم حروف إنجليزي وأرقام ورموز بس");
      const changed = ess !== ap.ESSID || key !== (psk.KeyPassphrase || "");
      if (changed && !(await confirmBox({ title: "حفظ إعدادات الشبكة؟", text: "كل الأجهزة المتصلة بالشبكة دي هتفصل، ولازم تدخلها تاني بالاسم أو الباسورد الجديد.", ok: "احفظ" }))) return;
      await write(P, "Localnet_WlanBasicAd_WLANSSIDConf_EncryOption", "Apply", [
        ["Enable", en.querySelector("input").checked ? "1" : "0"], ["_InstID", ap._InstID],
        ["_PSKCONIG", open ? "N" : "Y"], ["_EAPCONIG", "N"],
        ["BeaconType", ap.BeaconType], ["WPAAuthMode", ap.WPAAuthMode], ["11iAuthMode", ap["11iAuthMode"]],
        ["WPAEncryptType", ap.WPAEncryptType], ["11iEncryptType", ap["11iEncryptType"]],
        ["MasterAuthServerIp", ap.MasterAuthServerIp], ["_InstID_PSK", psk._InstID || ap._InstID + ".PSK1"],
        ["ESSID", ess], ["ESSIDHideEnable", hide.querySelector("input").checked ? "1" : "0"],
        ["KeyPassphrase", key], ["Switch_KeyPassType", "0"],
        ["MasterAuthServerPort", ap.MasterAuthServerPort], ["MasterAuthServerSecret", ap.MasterAuthServerSecret],
        ["Switch_ServerSecret", "0"], ["MaxUserNum", max.value],
      ], "اتحفظت إعدادات الشبكة");
      ap.ESSID = ess; psk.KeyPassphrase = key;
    }) }, "حفظ");
    return h("div", { class: "card" },
      h("h3", null, ic("wifi"), ap.ESSID || ap.Alias, h("span", { class: "badge sp" }, ap.Alias), h("span", { class: "badge pri" }, secLabel(ap))),
      h("div", { class: "row", style: "gap:22px;margin-bottom:12px" }, en, hide),
      h("div", { class: "form-grid" },
        h("label", null, "اسم الشبكة", name),
        open ? h("div", { class: "note" }, "الشبكة دي مفتوحة من غير باسورد") : h("label", null, "الباسورد", pw),
        h("label", null, "أقصى عدد أجهزة", max)),
      h("div", { class: "form-actions" }, save));
  }

  function radioAdvanced(rd) {
    const c = confs.find((x) => x._InstID === rd._InstID);
    if (!c) return null;
    const bandChans = chans.filter((x) => x.Band === c.Band);
    const bws = [...new Set(bandChans.map((x) => x.BandWidth))];
    const bw = h("select", null, bws.map((b) => h("option", { value: b, selected: b === c.BandWidth }, b)));
    const ch = h("select");
    const fillCh = () => {
      const row = bandChans.find((x) => x.BandWidth === bw.value) || bandChans[0] || { ChannelList: "" };
      ch.replaceChildren(h("option", { value: "auto" }, "تلقائي (الأفضل)"),
        ...row.ChannelList.split(",").filter(Boolean).map((n) => h("option", { value: n }, n)));
      ch.value = c.AutoChannelEnabled === "1" ? "auto" : (row.ChannelList.split(",").includes(c.Channel) ? c.Channel : "auto");
    };
    bw.addEventListener("change", fillCh); fillCh();
    const tx = h("select", null, ["100%", "80%", "60%", "40%", "20%"].map((t) => h("option", { value: t, selected: t === c.TxPower }, t)));
    const keys = ["_InstID", "BasicDataRates", "OpDataRates", "11nMode", "GreenField", "AutoChannelEnabled", "Band", "Channel", "SideBand", "Standard", "BandWidth", "CardMode", "PowerEnhance", "BeaconInterval", "TxPower"];
    return h("details", { class: "obj" }, h("summary", null, "إعدادات متقدمة للتردد ده (القناة، العرض، القوة)"),
      h("div", { class: "body" },
        h("div", { class: "form-grid" }, h("label", null, "القناة", ch), h("label", null, "عرض القناة", bw), h("label", null, "قوة الإشارة", tx)),
        h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
          if (!(await confirmBox({ title: "تغيير إعدادات الراديو؟", text: "الواي فاي على التردد ده هيفصل ثواني ويرجع.", ok: "غيّر" }))) return;
          const v = Object.assign({}, c, { AutoChannelEnabled: ch.value === "auto" ? "1" : "0", Channel: ch.value === "auto" ? c.Channel : ch.value, BandWidth: bw.value, TxPower: tx.value });
          await write(P, "Localnet_WlanBasicAd_WlanBasicAdConf", "Apply", keys.filter((k) => k in v).map((k) => [k, v[k]]), "اتحفظ");
        }) }, "حفظ"))));
  }

  const sections = radios.map((rd) => {
    const mine = aps.filter((a) => a.WLANViewName === rd._InstID);
    const main1 = mine.slice(0, 1), extra = mine.slice(1);
    return h("section", { style: "margin-bottom:24px" },
      h("div", { class: "row between", style: "margin-bottom:10px" },
        h("h3", { style: "margin:0" }, `تردد ${rd.Band}`),
        switchEl(rd.RadioStatus === "1", async (on, inp) => {
          if (!on && !(await confirmBox({ title: `قفل واي فاي ${rd.Band}؟`, text: "كل الأجهزة المتصلة على التردد ده هتفصل.", ok: "اقفل", danger: true }))) { inp.checked = true; return; }
          try { await setRadio(rd, on); } catch (e) { inp.checked = !on; if (e.message !== "login") toast(e.message, "bad"); }
        }, "الراديو شغال")),
      main1.map(ssidCard),
      extra.length ? h("details", { class: "obj" }, h("summary", null, `شبكات إضافية (${extra.length})`), h("div", { class: "body" }, extra.map(ssidCard))) : null,
      radioAdvanced(rd));
  });

  main.replaceChildren(pageHead("الواي فاي", "اسم الشبكة والباسورد والتشغيل والإخفاء"), ...sections);
};

/* ---------------- Schedules (parental control) ---------------- */
// الراوتر بيخزن الأيام كرقم ثنائي "أحد اتنين تلات أربع خميس جمعة سبت": الأحد = 64 … السبت = 1
const DAYS = [["Su", "الأحد"], ["Mo", "الاتنين"], ["Tu", "التلات"], ["We", "الأربع"], ["Th", "الخميس"], ["Fri", "الجمعة"], ["Sa", "السبت"]];
const dayBit = (i) => 1 << (6 - i);
const weekText = (w) => {
  w = Number(w);
  if (w === 127) return "كل يوم";
  return DAYS.filter((_, i) => w & dayBit(i)).map((d) => d[1]).join("، ") || "—";
};
const pad = (n) => String(n).padStart(2, "0");

VIEWS.schedule = async (main) => {
  const net = await loadNet();
  const nameOf = (mac) => (net.list.find((d) => d.mac === normMac(mac)) || {}).name || mac;
  const rules = net.parent;
  const MODES = { NotAllowed: "قطع النت", BlackList: "حظر مواقع معينة", WhiteList: "مواقع معينة بس" };

  const table = rules.length ? h("div", { class: "table-wrap" }, h("table", null,
    h("thead", null, h("tr", null, ["الجهاز", "الأيام", "الوقت", "النوع", "شغالة", ""].map((t) => h("th", null, t)))),
    h("tbody", null, rules.map((r) => h("tr", null,
      h("td", null, h("b", null, nameOf(r.ChildId)), h("div", { class: "mono muted" }, normMac(r.ChildId))),
      h("td", null, weekText(r.Week)),
      h("td", { class: "mono" }, isAlwaysBlock(r) ? "طول اليوم" : `${pad(r.StartHour)}:${pad(r.StartMin)} ← ${pad(r.EndHour)}:${pad(r.EndMin)}`),
      h("td", null, MODES[r.FilterMode] || r.FilterMode),
      h("td", null, switchEl(r.Enable !== "0", async (on, inp) => {
        try {
          const f = [["_InstID", r._InstID]];
          for (const [k, v] of Object.entries(r)) if (k !== "_InstID") f.push([k, k === "Enable" ? (on ? "1" : "0") : v]);
          await write("Internet_Parent_Ctrl", "ParentCtrl", "Apply", f, on ? "القاعدة اتفعلت" : "القاعدة اتوقفت");
          r.Enable = on ? "1" : "0";
        } catch (e) { inp.checked = !on; if (e.message !== "login") toast(e.message, "bad"); }
      })),
      h("td", null, h("button", { class: "btn small danger-ghost", onclick: (e) => busy(e.currentTarget, async () => {
        if (!(await confirmBox({ title: "مسح القاعدة؟", ok: "امسح", danger: true }))) return;
        await deleteInst("Internet_Parent_Ctrl", "ParentCtrl", r, "اتمسحت"); route();
      }) }, "مسح"))))))) : h("div", { class: "empty" }, "مفيش مواعيد لسه");

  // add form
  const devSel = h("select", null, h("option", { value: "" }, "— اختار جهاز —"),
    net.list.map((d) => h("option", { value: d.mac }, `${d.name} (${d.ip || d.mac})`)), h("option", { value: "manual" }, "اكتب MAC بإيدك…"));
  const macIn = h("input", { class: "ltr-in hidden", placeholder: "aa:bb:cc:dd:ee:ff" });
  devSel.addEventListener("change", () => macIn.classList.toggle("hidden", devSel.value !== "manual"));
  const dayBoxes = DAYS.map(([k, t], i) => { const c = h("input", { type: "checkbox", value: String(dayBit(i)) }); c.checked = true; return h("label", null, c, t); });
  const hourSel = (v) => h("select", null, Array.from({ length: 24 }, (_, i) => h("option", { value: i, selected: i === v }, pad(i))));
  const minSel = (v) => h("select", null, Array.from({ length: 60 }, (_, i) => h("option", { value: i, selected: i === v }, pad(i))));
  const sh = hourSel(0), sm = minSel(0), eh = hourSel(6), em = minSel(0);

  const addBtn = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    let mac = devSel.value === "manual" ? normMac(macIn.value) : devSel.value;
    if (!isMac(mac)) throw new Error("اختار جهاز أو اكتب MAC صحيح");
    const week = dayBoxes.reduce((s, l) => s + (l.querySelector("input").checked ? Number(l.querySelector("input").value) : 0), 0);
    if (!week) throw new Error("اختار يوم واحد على الأقل");
    const start = +sh.value * 60 + +sm.value, end = +eh.value * 60 + +em.value;
    if (end <= start) throw new Error("وقت النهاية لازم بعد وقت البداية (لو عايزها بعد نص الليل اعمل قاعدتين)");
    await write("Internet_Parent_Ctrl", "ParentCtrl", "Apply", [
      ["Enable", "1"], ["_InstID", "-1"], ["ChildId", mac], ["Week", String(week)], ["Name", routerName(nameOf(mac), mac)],
      ["StartHour", sh.value], ["StartMin", sm.value], ["EndHour", eh.value], ["EndMin", em.value], ["FilterMode", "NotAllowed"],
    ], "اتضافت المواعيد");
    route();
  }) }, "إضافة");

  main.replaceChildren(
    pageHead("مواعيد النت", "اقطع النت عن جهاز في أوقات معينة، زي وقت النوم أو المذاكرة"),
    h("div", { class: "card" }, h("h3", null, "القواعد الحالية"), table),
    h("div", { class: "card" }, h("h3", null, [ic("plus"), "قاعدة جديدة: النت يتقطع في الوقت ده"]),
      h("div", { class: "form-grid" }, h("label", null, "الجهاز", devSel, macIn)),
      h("label", { style: "margin-top:12px" }, "الأيام", h("div", { class: "days", style: "margin-top:6px" }, dayBoxes)),
      h("div", { class: "form-grid", style: "margin-top:12px" },
        h("label", null, "من", h("div", { class: "row", style: "flex-wrap:nowrap;direction:ltr" }, sh, ":", sm)),
        h("label", null, "لحد", h("div", { class: "row", style: "flex-wrap:nowrap;direction:ltr" }, eh, ":", em))),
      h("div", { class: "form-actions" }, addBtn))
  );
};

/* ---------------- LAN / DHCP ---------------- */
VIEWS.lan = async (main) => {
  const P = "Localnet_LanMgrIpv4";
  const res = await read(P, ["Localnet_LanMgrIpv4_DHCPBasicCfg", "Localnet_LanMgrIpv4_DHCPStaticRule", "Localnet_LanMgrIpv4_DHCPHostInfo"]);
  const cfg = objs(res, "Localnet_LanMgrIpv4_DHCPBasicCfg", "OBJ_Br0AndDhcpsHosCfg_ID")[0];
  const statics = objs(res, "Localnet_LanMgrIpv4_DHCPStaticRule");
  const hosts = objs(res, "Localnet_LanMgrIpv4_DHCPHostInfo");

  const cfgCard = cfg ? h("div", { class: "card" }, h("h3", null, "إعدادات الشبكة الداخلية و DHCP"),
    smartForm({
      page: P, lua: "Localnet_LanMgrIpv4_DHCPBasicCfg", inst: cfg,
      order: ["ServerEnable", "IPAddr", "SubnetMask", "MinAddress", "MaxAddress", "SubMask", "LeaseTime", "DnsServerSource", "DNSServer1", "DNSServer2"],
      beforeSave: async (v) => {
        if (v.IPAddr !== cfg.IPAddr) return confirmBox({ title: "تغيير IP الراوتر؟", text: `عنوان الراوتر هيبقى ${v.IPAddr}. السيرفر المحلي هيحتاج تشغله تاني بـ --router ${v.IPAddr}.`, ok: "غيّر", danger: true });
        return true;
      },
    })) : null;

  const staticRows = statics.length ? h("div", { class: "table-wrap" }, h("table", null,
    h("thead", null, h("tr", null, ["الاسم", "MAC", "IP", ""].map((t) => h("th", null, t)))),
    h("tbody", null, statics.map((r) => h("tr", null, h("td", null, r.Name), h("td", { class: "mono" }, r.MACAddr), h("td", { class: "mono" }, r.IPAddr),
      h("td", null, h("button", { class: "btn small danger-ghost", onclick: (e) => busy(e.currentTarget, async () => {
        await deleteInst(P, "Localnet_LanMgrIpv4_DHCPStaticRule", r, "اتمسح"); route();
      }) }, "مسح"))))))) : h("div", { class: "empty" }, "مفيش IP ثابت لأي جهاز");

  const sName = h("input", { placeholder: "مثال: laptop" }), sMac = h("input", { class: "ltr-in", placeholder: "aa:bb:cc:dd:ee:ff" }), sIp = h("input", { class: "ltr-in", placeholder: "192.168.1.50" });
  const pick = h("select", { onchange: () => { const x = hosts.find((d) => d.MACAddr === pick.value); if (x) { sMac.value = x.MACAddr; sIp.value = x.IPAddr; sName.value = routerName(x.HostName, x.MACAddr); } } },
    h("option", { value: "" }, "— اختار من الأجهزة —"), hosts.map((d) => h("option", { value: d.MACAddr }, `${d.HostName || "بدون اسم"} (${d.IPAddr})`)));

  main.replaceChildren(
    pageHead("الشبكة و DHCP", "عنوان الراوتر، توزيع الـ IP، وتثبيت IP لجهاز"),
    cfgCard,
    h("div", { class: "card" }, h("h3", null, [ic("pin"), "أجهزة ليها IP ثابت"]), staticRows,
      h("div", { class: "form-grid", style: "margin-top:14px" }, h("label", null, "اختار جهاز", pick), h("label", null, "الاسم (إنجليزي)", sName), h("label", null, "MAC", sMac), h("label", null, "IP", sIp)),
      h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
        if (!isMac(sMac.value)) throw new Error("الـ MAC مكتوب غلط"); if (!isIp(sIp.value)) throw new Error("الـ IP مكتوب غلط");
        await write(P, "Localnet_LanMgrIpv4_DHCPStaticRule", "Apply", [["_InstID", "-1"], ["MACAddr", normMac(sMac.value)], ["IPAddr", sIp.value.trim()], ["Name", routerName(sName.value, sMac.value)]], "اتثبت");
        route();
      }) }, "إضافة"))),
    h("div", { class: "card" }, h("h3", null, "الأجهزة اللي خدت IP من الراوتر"),
      hosts.length ? h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ["الجهاز", "IP", "MAC", "المنفذ", "باقي (ثانية)"].map((t) => h("th", null, t)))),
        h("tbody", null, hosts.map((d) => h("tr", null, h("td", null, d.HostName || "—"), h("td", { class: "mono" }, d.IPAddr), h("td", { class: "mono" }, d.MACAddr), h("td", null, connName(d.PhyPortName)), h("td", { class: "mono" }, d.ExpiredTime))))))
        : h("div", { class: "empty" }, "مفيش"))
  );
};

/* ---------------- Port forwarding & DMZ ---------------- */
VIEWS.ports = async (main) => {
  const pf = await read("Internet_PortForwarding", ["PortForwarding"]);
  const rules = objs(pf, "PortForwarding");
  const dmzRes = await read("Internet_Dmz", ["Ipv4Dmz"]);
  const dmz = objs(dmzRes, "Ipv4Dmz")[0];
  let hosts = [];
  try { hosts = objs(await read("Localnet_LanMgrIpv4", ["Localnet_LanMgrIpv4_DHCPHostInfo"]), "Localnet_LanMgrIpv4_DHCPHostInfo"); } catch (e) { if (e.message === "login") throw e; }

  const PF = (fields, msg) => write("Internet_PortForwarding", "PortForwarding", "Apply", fields, msg);
  const range = (a, b) => (b && b !== a ? `${a}-${b}` : a);
  const list = rules.length ? h("div", { class: "table-wrap" }, h("table", null,
    h("thead", null, h("tr", null, ["الاسم", "البروتوكول", "بورت خارجي", "رايح على", "شغال", ""].map((t) => h("th", null, t)))),
    h("tbody", null, rules.map((r) => h("tr", null,
      h("td", null, r.Alias || "—"), h("td", null, r.Protocol === "BOTH" ? "TCP+UDP" : r.Protocol),
      h("td", { class: "mono" }, range(r.ExternalPort, r.ExternalPortEndRange)),
      h("td", { class: "mono" }, `${r.InternalClient}:${range(r.InternalPort, r.InternalPortEndRange)}`),
      h("td", null, switchEl(r.Enable === "1", async (on, inp) => {
        try {
          const f = [["_InstID", r._InstID]];
          for (const [k, v] of Object.entries(r)) if (k !== "_InstID") f.push([k, k === "Enable" ? (on ? "1" : "0") : v]);
          await PF(f, on ? "اتفعّل" : "اتوقف"); r.Enable = on ? "1" : "0";
        } catch (e) { inp.checked = !on; if (e.message !== "login") toast(e.message, "bad"); }
      })),
      h("td", null, h("button", { class: "btn small danger-ghost", onclick: (e) => busy(e.currentTarget, async () => {
        if (!(await confirmBox({ title: "مسح البورت؟", ok: "امسح", danger: true }))) return;
        await deleteInst("Internet_PortForwarding", "PortForwarding", r, "اتمسح"); route();
      }) }, "مسح"))))))) : h("div", { class: "empty" }, "مفيش بورتات مفتوحة");

  const alias = h("input", { placeholder: "مثال: camera" });
  const proto = h("select", null, h("option", { value: "TCP" }, "TCP"), h("option", { value: "UDP" }, "UDP"), h("option", { value: "BOTH" }, "TCP + UDP"));
  const ext = h("input", { type: "number", min: "1", max: "65535", placeholder: "8080" });
  const extEnd = h("input", { type: "number", min: "1", max: "65535", placeholder: "اختياري" });
  const client = h("input", { class: "ltr-in", placeholder: "192.168.1.50", list: "pfHosts" });
  const inPort = h("input", { type: "number", min: "1", max: "65535", placeholder: "زي الخارجي" });
  const hostsList = h("datalist", { id: "pfHosts" }, hosts.map((d) => h("option", { value: d.IPAddr }, d.HostName || d.MACAddr)));

  const addBtn = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    const e1 = +ext.value, e2 = +(extEnd.value || ext.value), i1 = +(inPort.value || ext.value);
    if (!(e1 >= 1 && e1 <= 65535) || !(e2 >= e1 && e2 <= 65535)) throw new Error("البورت الخارجي غلط");
    if (!isIp(client.value)) throw new Error("اكتب IP الجهاز صح");
    const i2 = i1 + (e2 - e1);
    await PF([["Enable", "1"], ["_InstID", "-1"], ["RemoteHost", ""], ["RemoteHostEndRange", ""], ["AllInterface", ""], ["Interface", ""],
      ["Alias", alias.value.replace(/[^A-Za-z0-9_\-]/g, "").slice(0, 28) || "rule" + e1],
      ["Protocol", proto.value], ["InternalClient", client.value.trim()], ["ExternalPort", String(e1)], ["ExternalPortEndRange", String(e2)],
      ["InternalPort", String(i1)], ["InternalPortEndRange", String(i2)]], "البورت اتفتح");
    route();
  }) }, "افتح البورت");

  main.replaceChildren(
    pageHead("فتح البورتات", "وجّه بورت من النت لجهاز في البيت (كاميرات، سيرفر ألعاب…)"),
    h("div", { class: "card" }, h("h3", null, "البورتات المفتوحة"), list),
    h("div", { class: "card" }, h("h3", null, [ic("plus"), "فتح بورت جديد"]), hostsList,
      h("div", { class: "form-grid" }, h("label", null, "الاسم (إنجليزي)", alias), h("label", null, "البروتوكول", proto),
        h("label", null, "البورت الخارجي", ext), h("label", null, "لحد بورت (لو رينج)", extEnd),
        h("label", null, "IP الجهاز", client), h("label", null, "البورت على الجهاز", inPort)),
      h("div", { class: "form-actions" }, addBtn)),
    dmz ? h("div", { class: "card" }, h("h3", null, "DMZ — افتح كل البورتات لجهاز واحد"),
      h("div", { class: "note", style: "margin-bottom:12px" }, "خلي بالك: الـ DMZ بيكشف الجهاز ده للنت بالكامل."),
      smartForm({ page: "Internet_Dmz", lua: "Ipv4Dmz", inst: dmz, order: ["Enable", "InternalClient"] })) : null
  );
};

/* ---------------- Internet ---------------- */
const WAN_LUA = "Internet_Internet?TypeUplink=1&pageType=1";
const activeWan = (res) => {
  const all = objs(res, WAN_LUA, "ID_WAN_COMFIG");
  return all.find((w) => w.ConnStatus === "Connected" && w.IPAddress) || all.find((w) => w.ConnStatus === "Connected") || null;
};

VIEWS.internet = async (main) => {
  const res = await read("Internet_AdminInternetStatus_DSL", ["internet_dsl_interface", WAN_LUA]);
  const l = objs(res, "internet_dsl_interface")[0] || {};
  const wan = activeWan(res) || {};
  const up = /up|showtime/i.test(l.Status || "");
  const kv = (k, v, unit = "") => h("tr", null, h("th", null, k), h("td", { class: "mono" }, v === undefined || v === "" ? "—" : v + unit));
  const mb = (x) => (x ? (Number(x) / 1000).toFixed(2) + " ميجا" : "—");
  const dur = (s) => { s = Number(s); if (!s) return "—"; const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `${d ? d + " يوم " : ""}${hh} ساعة ${m} دقيقة`; };
  main.replaceChildren(
    pageHead("الإنترنت", "حالة خط الـ DSL وجودة الإشارة",
      h("button", { class: "btn", onclick: route }, [ic("refresh"), "تحديث"])),
    h("div", { class: "grid cols-4" },
      h("div", { class: "card stat" }, h("span", { class: "label" }, "الحالة"), h("span", { class: "value row" }, h("span", { class: "dot " + (up ? "ok" : "bad") }), up ? "متصل" : (l.Status || "—"))),
      h("div", { class: "card stat" }, h("span", { class: "label" }, "سرعة التحميل"), h("span", { class: "value" }, mb(l.Downstream_current_rate)), h("span", { class: "sub" }, "أقصى للخط: " + mb(l.Downstream_max_rate))),
      h("div", { class: "card stat" }, h("span", { class: "label" }, "سرعة الرفع"), h("span", { class: "value" }, mb(l.Upstream_current_rate)), h("span", { class: "sub" }, "أقصى للخط: " + mb(l.Upstream_max_rate))),
      h("div", { class: "card stat" }, h("span", { class: "label" }, "شغال من"), h("span", { class: "value", style: "font-size:18px" }, dur(l.Showtime_start)))),
    h("div", { class: "card", style: "margin-top:16px" }, h("h3", null, "اتصال الإنترنت (WAN)"),
      wan.WANCName ? h("div", { class: "table-wrap" }, h("table", null, h("tbody", null,
        kv("الـ IP الخارجي", wan.IPAddress), kv("البوابة", wan.GateWay), kv("DNS", [wan.DNS1, wan.DNS2].filter((x) => x && x !== "0.0.0.0").join(" ، ")),
        kv("نوع الاتصال", (wan.wantype || "").toUpperCase()), kv("يوزر الـ PPPoE", wan.UserName),
        kv("متصل من", dur(wan.UpTime)), kv("MTU", wan.MTU), kv("اسم الاتصال", wan.WANCName)))) : h("div", { class: "empty" }, "مفيش اتصال WAN شغال")),
    h("div", { class: "card" }, h("h3", null, "تفاصيل الخط"),
      h("div", { class: "table-wrap" }, h("table", null, h("tbody", null,
        kv("نوع الخط", l.Module_type), kv("البروفايل", l.CurrentProfile),
        kv("SNR تحميل (أعلى أحسن)", l.Downstream_noise_margin, " dB"), kv("SNR رفع", l.Upstream_noise_margin, " dB"),
        kv("التوهين تحميل (أقل أحسن)", l.Downstream_attenuation, " dB"), kv("التوهين رفع", l.Upstream_attenuation, " dB"),
        kv("قوة الإشارة تحميل", l.Downstream_power, " dBm"), kv("قوة الإشارة رفع", l.Upstream_power, " dBm"),
        kv("أخطاء CRC تحميل", l.DownCrc_errors), kv("أخطاء CRC رفع", l.UpCrc_errors), kv("أخطاء FEC", l.Fec_errors),
        kv("مرات إعادة الاتصال", l.Link_retrain))))),
    h("div", { class: "card" }, h("h3", null, "إعدادات تانية للإنترنت"),
      h("div", { class: "row" }, [["Internet_Dsl", "WAN"], ["Internet_Ddns", "DDNS"], ["Internet_sntp", "الوقت"], ["Internet_QoS_Basic", "QoS"], ["Internet_UPnP", "UPnP"], ["Internet_IGMP", "Multicast"]]
        .map(([p, t]) => h("a", { class: "btn", href: "#page/" + p }, t))))
  );
};

/* ---------------- System ---------------- */
async function doReboot(btn) {
  if (!(await confirmBox({ title: "إعادة تشغيل الراوتر؟", text: "النت هيقطع حوالي دقيقتين ويرجع لوحده.", ok: "اعمل ريستارت", danger: true }))) return;
  await busy(btn, async () => {
    await write("ManagDiag_DeviceManag", "deviceManag", "Restart", []);
    rebootWait("الراوتر بيعيد التشغيل… استنى دقيقتين وبعدين سجل دخول تاني.");
  });
}
function rebootWait(msg) {
  modal((card) => card.append(h("h3", null, "لحظة"), h("p", { class: "muted" }, msg), spinner()));
  setTimeout(() => { $("#modal").classList.add("hidden"); showLogin("لو الراوتر رجع، سجل دخول تاني."); }, 100000);
}

VIEWS.system = async (main) => {
  const acc = objs(await read("ManagDiag_AccountManag", ["accountManag"]), "accountManag")[0];
  const lt = objs(await read("ManagDiag_LoginTimeout", ["ManagDiag_LoginTimeout"]), "ManagDiag_LoginTimeout")[0];
  const fw = await read("Internet_Security_Firewall", ["FirewallConf"]);
  const fwInst = objs(fw, "FirewallConf")[0];

  const oldPw = pwInput(""), newPw = pwInput(""), newPw2 = pwInput("");
  const accCard = acc ? h("div", { class: "card" }, h("h3", null, [ic("lock"), "باسورد دخول الراوتر"]),
    h("div", { class: "form-grid" }, h("label", null, "اسم المستخدم", h("input", { value: acc.Username, disabled: true })),
      h("label", null, "الباسورد الحالي", oldPw), h("label", null, "الباسورد الجديد", newPw), h("label", null, "تأكيد الجديد", newPw2)),
    h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const a = oldPw.input.value, b = newPw.input.value;
      if (!a) throw new Error("اكتب الباسورد الحالي");
      if (b.length < 8) throw new Error("الباسورد الجديد لازم 8 حروف على الأقل");
      if (b !== newPw2.input.value) throw new Error("الباسورد الجديد مش زي التأكيد");
      if (/[^\x21-\x7e]/.test(b)) throw new Error("استخدم حروف إنجليزي وأرقام ورموز بس");
      await write("ManagDiag_AccountManag", "accountManag", "Apply", [["_InstID", acc._InstID], ["Right", acc.Right], ["Username", acc.Username], ["Password", a], ["NewPassword", b]], "الباسورد اتغير، استخدمه المرة الجاية");
      oldPw.input.value = newPw.input.value = newPw2.input.value = "";
    }) }, "غيّر الباسورد"))) : null;

  let links = {};
  try { links = (await call("status")).links || {}; } catch (e) { if (e.message === "login") throw e; }
  const linkRow = (title, url, note) => h("div", { style: "margin-bottom:10px" }, h("b", null, title), h("div", { class: "row" },
    h("code", null, url), h("button", { class: "btn small", onclick: () => { navigator.clipboard && navigator.clipboard.writeText(url).then(() => toast("اتنسخ", "ok")); } }, "نسخ")),
    note ? h("div", { class: "hint" }, note) : null);
  // the PC's own entry in the router, to pin its IP so the phone link never changes
  let pcDev = null;
  if (links.lanIp) { try { pcDev = (await loadNet()).list.find((d) => d.ip === links.lanIp) || null; } catch (e) { if (e.message === "login") throw e; } }
  const pinRow = !pcDev ? null : pcDev.statics.length
    ? h("div", { class: "hint" }, `IP الكمبيوتر (${links.lanIp}) متثبت، فاللينك مش هيتغير.`)
    : h("div", { class: "row", style: "margin-top:6px" },
        h("span", { class: "hint" }, `IP الكمبيوتر (${links.lanIp}) ممكن يتغير، ولو اتغير لينك الموبايل هيبطل. ثبّته مرة واحدة:`),
        h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => { if (await pinIp(pcDev)) route(); }) }, "ثبّت IP الكمبيوتر"));
  const phoneCard = links.lan ? h("div", { class: "card" }, h("h3", null, [ic("smartphone"), "افتح اللوحة من الموبايل"]),
    links.phone ? linkRow("لينك الموبايل (نفس موقع GitHub):", links.phone,
      "ابعته لموبايلك وافتحه وانت على واي فاي البيت، وضيفه على الشاشة الرئيسية. أول مرة هيطلب منك تفتح رابط تاني وتدوس Advanced وبعدين Proceed، مرة واحدة بس.") : null,
    linkRow(links.phone ? "أو افتح البرنامج على طول:" : "وانت على واي فاي البيت افتح:", links.lan, "الكمبيوتر لازم يكون شغال والبرنامج الصغير شغال عليه."),
    pinRow) : null;

  main.replaceChildren(
    pageHead("الصيانة والأمان"),
    phoneCard,
    h("div", { class: "grid cols-2" },
      h("div", { class: "card" }, h("h3", null, [ic("power"), "إعادة التشغيل"]), h("p", { class: "muted" }, "بيحل مشاكل كتير لما النت يبقى بطيء أو بيقطع."),
        h("button", { class: "btn danger", onclick: (e) => doReboot(e.currentTarget) }, "إعادة تشغيل الراوتر")),
      h("div", { class: "card" }, h("h3", null, [ic("alert"), "ضبط المصنع"]), h("p", { class: "muted" }, "بيمسح كل الإعدادات، وهتحتاج تظبط النت والواي فاي من الأول."),
        h("button", { class: "btn danger-ghost", onclick: async (e) => {
          if (!(await confirmBox({ title: "ضبط المصنع؟", text: "كل حاجة هتتمسح: باسورد الواي فاي، الحظر، البورتات، وإعدادات النت. مفيش رجوع.", ok: "امسح كل حاجة", danger: true, typeToConfirm: "امسح" }))) return;
          await busy(e.currentTarget, async () => { await write("ManagDiag_DeviceManag", "deviceManag", "Reset", []); rebootWait("الراوتر بيرجع لإعدادات المصنع… ده بياخد كام دقيقة. بعدها ادخل بالباسورد اللي على ضهر الراوتر."); });
        } }, "رجّع الراوتر لضبط المصنع"))),
    accCard,
    lt ? h("div", { class: "card" }, h("h3", null, [ic("timer"), "الخروج التلقائي من صفحة الراوتر"]),
      h("p", { class: "muted" }, "اللوحة دي بتفضل داخلة طول ما هي مفتوحة، فالإعداد ده بيفرق بس في صفحة الراوتر الأصلية."),
      smartForm({ page: "ManagDiag_LoginTimeout", lua: "ManagDiag_LoginTimeout", inst: lt, noInstId: true })) : null,
    fwInst ? h("div", { class: "card" }, h("h3", null, [ic("shield"), "الجدار الناري"]), smartForm({ page: "Internet_Security_Firewall", lua: "FirewallConf", inst: fwInst })) : null,
    h("div", { class: "card" }, h("h3", null, "أدوات تانية"),
      h("div", { class: "row" }, [["Internet_Security_SecFilter", "فلترة المواقع والـ IP"], ["Internet_Security_LocalServiceCtl", "التحكم في الخدمات"], ["ManagDiag_LogManag", "السجلات"], ["ManagDiag_arpTable", "جدول ARP"], ["ManagDiag_macTable", "جدول MAC"], ["ManagDiag_RemoteManag", "TR-069"], ["ManagDiag_StatusManag", "معلومات الجهاز"]]
        .map(([p, t]) => h("a", { class: "btn", href: "#page/" + p }, t))))
  );
};

/* ---------------- generic: every page of the router ---------------- */
const CATALOG = [
  ["الإنترنت", [
    ["Internet_AdminInternetStatus_DSL", "حالة الـ DSL"], ["Internet_Dsl", "WAN وإعدادات الخط"], ["Internet_InternetStatus_Internet3GStatus", "3G"],
    ["Internet_QoS_Basic", "QoS عام"], ["Internet_QoS_type", "QoS تصنيف"], ["Internet_QoS_Congestion", "QoS الزحمة"], ["Internet_QoS_speed", "QoS تحديد السرعة"],
    ["Internet_Security_Firewall", "الجدار الناري"], ["Internet_Security_SecFilter", "الفلاتر (مواقع / IP)"], ["Internet_Security_LocalServiceCtl", "التحكم في الخدمات"], ["Internet_Alg", "ALG"],
    ["app_ipmapping_conf", "IP Mapping"], ["Internet_Dmz", "DMZ"], ["Internet_PortForwarding", "Port Forwarding"],
    ["Internet_Parent_Ctrl", "التحكم الأبوي"], ["Internet_Ddns", "DDNS"], ["Internet_sntp", "الوقت SNTP"], ["Internet_PortBinding", "Port Binding"],
    ["Internet_IGMP", "Multicast"], ["Internet_Tunnel_4in6Status", "DSLite"]]],
  ["الشبكة المحلية", [
    ["Localnet_LocalnetStatusAd", "الحالة والأجهزة"], ["Localnet_WlanBasicAd", "WLAN أساسي"], ["Localnet_WlanAdvanced", "WLAN متقدم (فلتر MAC)"],
    ["Localnet_PublicWifi", "Public WiFi"], ["Localnet_LocalWLAN_WDS", "WDS"], ["Localnet_LocalWLAN_WPS", "WPS"], ["Localnet_WLAN_Radar", "WLAN Radar"],
    ["Localnet_LanMgrIpv4", "LAN و DHCP"], ["Localnet_RouteIpv4", "Routing IPv4"], ["Localnet_RouteIpv6", "Routing IPv6"],
    ["Localnet_ftp", "FTP"], ["Internet_UPnP", "UPnP"], ["Localnet_DMS", "DMS"], ["Localnet_Dns_Server", "DNS"]]],
  ["الإدارة والتشخيص", [
    ["ManagDiag_StatusManag", "معلومات الجهاز"], ["ManagDiag_AccountManag", "الحسابات"], ["ManagDiag_LoginTimeout", "مهلة الدخول"],
    ["ManagDiag_DeviceManag", "إدارة النظام"], ["ManagDiag_MirroManag", "Mirror"], ["ManagDiag_RemoteManag", "TR-069"],
    ["ManagDiag_LogManag", "السجلات"], ["ManagDiag_DiagnosisManag", "التشخيص"], ["ManagDiag_arpTable", "جدول ARP"],
    ["ManagDiag_macTable", "جدول MAC"], ["ManagDiag_ipv6switch", "IPv6"], ["ManagDiag_LanManag", "Ethernet WAN"]]],
];
const pageTitle = (p) => { for (const [, items] of CATALOG) for (const [k, t] of items) if (k === p) return t; return p; };

VIEWS.all = async (main) => {
  main.replaceChildren(
    pageHead("كل الإعدادات", "كل صفحة في الراوتر الأصلي موجودة هنا. أي تعديل بيتنفذ على الراوتر على طول."),
    h("div", { class: "note", style: "margin-bottom:16px" }, "الصفحات دي بتعرض إعدادات الراوتر بأسمائها الأصلية. متغيرش حاجة مش فاهمها."),
    h("div", { class: "catalog" }, CATALOG.map(([title, items]) => h("div", { class: "card" }, h("h3", null, title),
      items.map(([p, t]) => h("a", { href: "#page/" + p }, t, h("span", { class: "muted" }, "‹"))))))
  );
};

VIEWS.page = async (main, page) => {
  if (!/^\w+$/.test(page || "")) { location.hash = "#all"; return; }
  const res = await read(page, null);
  const blocks = [];
  for (const [lua, data] of Object.entries(res)) {
    const objsMap = data.objs || {};
    const keys = Object.keys(objsMap);
    if (!keys.length && data.status !== "SUCC") {
      blocks.push(h("div", { class: "card" }, h("h3", null, lua), h("p", { class: "muted" }, "مش متاحة: " + (data.status || data.error || ""))));
      continue;
    }
    const card = h("div", { class: "card" }, h("h3", null, prettyLua(lua)));
    if (!keys.length) card.append(h("div", { class: "empty" }, "مفيش بيانات"));
    for (const obj of keys) {
      const items = objsMap[obj];
      if (!items.length) { card.append(h("div", { class: "empty" }, `${obj}: مفيش عناصر`)); continue; }
      const multi = items.length > 1;
      items.forEach((inst, i) => {
        const title = inst.Alias || inst.Name || inst.ESSID || inst.HostName || inst._InstID || `#${i + 1}`;
        card.append(h("details", { class: "obj", open: !multi }, h("summary", null, title, h("span", { class: "badge" }, obj.replace(/^OBJ_|_ID$/g, ""))),
          h("div", { class: "body" }, smartForm({ page, lua, inst, deletable: multi, onDone: route }))));
      });
      if (multi) {
        const tmpl = {}; for (const k of Object.keys(items[0])) tmpl[k] = k === "_InstID" ? "-1" : "";
        card.append(h("details", { class: "obj" }, h("summary", null, [ic("plus"), "إضافة عنصر جديد"]),
          h("div", { class: "body" }, smartForm({ page, lua, inst: tmpl, isNew: true, onDone: route }))));
      }
    }
    blocks.push(card);
  }
  main.replaceChildren(
    pageHead(pageTitle(page), page, h("a", { class: "btn", href: "#all" }, [ic("back", "ic-flip"), "رجوع"]), h("button", { class: "btn", onclick: route }, [ic("refresh"), "تحديث"])),
    ...(blocks.length ? blocks : [h("div", { class: "card empty" }, "الصفحة دي مفيهاش إعدادات تتقري")])
  );
};
const prettyLua = (l) => l.replace(/^(Localnet|Internet|ManagDiag)_/, "").replace(/_/g, " ");

/* smartForm: يعرض أي عنصر من الراوتر كفورم، ويبعت كل الحقول بنفس ترتيبها مع التعديلات */
function smartForm({ page, lua, inst, order, hide = [], deletable = false, isNew = false, noInstId = false, beforeSave, onDone }) {
  const keys = Object.keys(inst).filter((k) => k !== "_InstID");
  const shown = (order ? [...order.filter((k) => keys.includes(k)), ...keys.filter((k) => !order.includes(k))] : keys).filter((k) => !hide.includes(k));
  const inputs = {};
  const grid = h("div", { class: "kv" });
  for (const k of shown) {
    const v = inst[k] ?? "";
    let ctl;
    if (isBoolKey(k, v)) { ctl = switchEl(v === "1"); inputs[k] = () => (ctl.querySelector("input").checked ? "1" : "0"); grid.append(h("div", null, h("label", null, label(k), h("small", null, k)), ctl)); continue; }
    if (isSecretKey(k)) { ctl = pwInput(v); inputs[k] = () => ctl.input.value; }
    else { ctl = h("input", { value: v, class: /^[\d.:\-a-fA-F]+$/.test(v) ? "ltr-in" : "" }); inputs[k] = () => ctl.value; }
    grid.append(h("label", null, label(k), h("small", null, k), ctl));
  }
  const collect = () => { const v = Object.assign({}, inst); for (const k of shown) v[k] = inputs[k](); return v; };
  const save = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    const v = collect();
    if (beforeSave && !(await beforeSave(v))) return;
    const f = noInstId ? [] : [["_InstID", inst._InstID ?? ""]];
    for (const k of keys) f.push([k, v[k]]);
    await write(page, lua, "Apply", f, isNew ? "اتضاف" : "اتحفظ");
    Object.assign(inst, v);
    if (onDone && isNew) onDone();
  }) }, isNew ? "إضافة" : "حفظ");
  const del = deletable ? h("button", { class: "btn danger-ghost", onclick: (e) => busy(e.currentTarget, async () => {
    if (!(await confirmBox({ title: "مسح العنصر ده؟", ok: "امسح", danger: true }))) return;
    await deleteInst(page, lua, inst, "اتمسح"); if (onDone) onDone();
  }) }, "مسح") : null;
  return h("div", null, grid, h("div", { class: "form-actions" }, save, del));
}

/* ================= drivers ================= */
const MAC_RE = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i;
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const hexToB64 = (hex) => btoa(String.fromCharCode(...hex.match(/../g).map((x) => parseInt(x, 16))));
// first value whose key matches re (case-insensitive), searching nested objects/arrays
function pick(o, re) {
  if (!o || typeof o !== "object") return undefined;
  for (const [k, v] of Object.entries(o)) if (re.test(k) && v !== "" && v !== null && typeof v !== "object") return v;
  for (const v of Object.values(o)) if (v && typeof v === "object") { const r = pick(v, re); if (r !== undefined) return r; }
  return undefined;
}
const truthy = (v) => v === true || v === 1 || /^(1|true|on|enable|enabled|up|connected)$/i.test(String(v));

/* Huawei "HomeGateway" (HG630 V2, HG633, DG8045, HG659, HG8245 new firmware): JSON under /api/, CSRF tokens in
 * <meta name="csrf_param"/"csrf_token">, answers wrapped as while(1); /*{...}*\/.
 * Confirmed from open source: login hash and HostInfo. Status/WiFi read and reboot follow the family's usual paths
 * and fail gracefully if a firmware differs. Changing WiFi and blocking are left out until tested on a real one. */
DRIVERS["huawei-hg"] = (() => {
  let loginPath = null;
  const JSONH = { "Content-Type": "application/json;charset=UTF-8", "X-Requested-With": "XMLHttpRequest" };
  function parse(text) {
    const t = text.trim().replace(/^while\s*\(\s*1\s*\)\s*;?\s*\/\*/, "").replace(/\*\/\s*$/, "").trim();
    try { return JSON.parse(t); } catch { return null; }
  }
  async function csrf() {
    for (const p of ["/html/index.html", "/"]) {
      const r = await rq("GET", p);
      const param = (r.text.match(/name=["']csrf_param["']\s+content=["']([^"']+)/i) || r.text.match(/content=["']([^"']+)["']\s+name=["']csrf_param/i) || [])[1];
      const token = (r.text.match(/name=["']csrf_token["']\s+content=["']([^"']+)/i) || r.text.match(/content=["']([^"']+)["']\s+name=["']csrf_token/i) || [])[1];
      if (param && token) return { csrf_param: param, csrf_token: token };
    }
    throw new Error("مش لاقي مفتاح الأمان في صفحة الراوتر. اقفل التابة وافتح صفحة الراوتر من جديد وجرب تاني.");
  }
  async function getJson(path) {
    const r = await rq("GET", path, undefined, { "X-Requested-With": "XMLHttpRequest" });
    if (r.status === 404) return { missing: true };
    const j = parse(r.text);
    if (j === null) {
      if (/<html|<form/i.test(r.text)) throw new DrvLost();     // got the login page back
      return { missing: true };
    }
    if (j && !Array.isArray(j) && (j.errcode === "1" || /login|session/i.test(String(j.errorCategory || "")))) throw new DrvLost();
    return j;
  }
  async function post(path, data) {
    const c = await csrf();
    const r = await rq("POST", path, JSON.stringify({ csrf: c, data: data || {} }), JSONH);
    return { status: r.status, json: parse(r.text) };
  }
  const ok = (j) => j && (j.errcode === 0 || j.errcode === "0" || /^ok$/i.test(String(j.errorCategory || "")));
  const LOGIN_ERR = {
    user_pass_err: "اسم المستخدم أو كلمة السر غلط",
    Duplicate_login: "فيه حد تاني داخل على الراوتر دلوقتي. اعمل خروج من الجهاز التاني أو استنى 5 دقايق.",
    Three_time_err: "دخلت باسورد غلط كذا مرة، والراوتر قافل الدخول شوية. استنى دقيقة وجرب تاني.",
  };
  return {
    name: "Huawei (HG630 / HG633 / DG8045)",
    beta: true,
    async login(u, pw) {
      const pwHex = sha256hex(pw);
      const variants = [btoa(pwHex), hexToB64(pwHex)];       // base64 of the hex text (web UI), or of the raw bytes
      const paths = loginPath ? [loginPath] : ["/api/system/user_login", "/api/user/login"];
      let lastErr = "";
      for (const variant of variants) {
        for (const path of paths) {
          const c = await csrf();
          const hash = sha256hex(u + variant + c.csrf_param + c.csrf_token);
          const r = await rq("POST", path, JSON.stringify({ csrf: c, data: { UserName: u, Password: hash } }), JSONH);
          if (r.status === 404) continue;
          const j = parse(r.text);
          if (!j) continue;
          loginPath = path;
          if (ok(j)) return;
          const cat = String(j.errorCategory || "");
          lastErr = LOGIN_ERR[cat] || cat || ("errcode " + j.errcode);
          if (cat !== "user_pass_err") throw new Error(lastErr);   // locked or busy: don't keep trying
          break;   // wrong password with this hash style: try the other style once
        }
        if (!loginPath) break;
      }
      if (!loginPath) throw new Error("الراوتر ده رد بطريقة مختلفة على الدخول. دوس العلامة على صفحة الراوتر واختار \"انسخ معلومات الراوتر\" وابعتها.");
      throw new Error(lastErr || "اسم المستخدم أو كلمة السر غلط");
    },
    async logout() {
      for (const p of ["/api/system/user_logout", "/api/user/logout"]) {
        const r = await post(p).catch(() => null);
        if (r && r.status !== 404) return;
      }
    },
    async check() {
      try { const j = await getJson("/api/system/HostInfo"); return Array.isArray(j); } catch { return false; }
    },
    async status() {
      const wan = await getJson("/api/ntwk/wan?type=active");
      const dsl = await getJson("/api/ntwk/dslinfo").catch(() => ({}));
      if (wan.missing && dsl.missing) return null;
      const w = Array.isArray(wan) ? (wan.find((x) => truthy(pick(x, /connectionstatus|status/i))) || wan[0]) : wan;
      return {
        online: truthy(pick(w, /connectionstatus|^status$/i)),
        ip: pick(w, /externalipaddress|ipv4addr|^ipaddress$/i) || "",
        down: Number(pick(dsl, /down\w*curr\w*rate|downstreamcurrrate/i)) || 0,
        up: Number(pick(dsl, /up\w*curr\w*rate|upstreamcurrrate/i)) || 0,
      };
    },
    async devices() {
      const j = await getJson("/api/system/HostInfo");
      if (!Array.isArray(j)) throw new Error("مش قادر أقرا الأجهزة من الراوتر ده");
      return j.map((x) => {
        const l2 = String(x.Layer2Interface || x.InterfaceType || "");
        return {
          mac: normMac(x.MACAddress || ""), ip: x.IPAddress || "", name: x.ActualName || x.HostName || "",
          online: x.Active === undefined ? true : truthy(x.Active),
          wifi: /ssid|wlan|wifi/i.test(l2) ? true : /lan|eth/i.test(l2) ? false : undefined,
          conn: /ssid|wlan|wifi/i.test(l2) ? "واي فاي" : /lan|eth/i.test(l2) ? "كابل" : "",
          blocked: false, bytes: devBytes(x), keys: Object.keys(x),
        };
      }).filter((d) => d.mac || d.ip);
    },
    async wifi() {
      const j = await getJson("/api/ntwk/WlanBasic?showpass=true");
      if (j.missing) return [];
      const arr = Array.isArray(j) ? j : [j];
      return arr.map((x, i) => {
        const band = String(pick(x, /frequencyband|band/i) || "");
        return {
          id: x.ID || i, band: /5/.test(band) ? "واي فاي 5G" : /2\.?4/.test(band) ? "واي فاي 2.4" : "واي فاي " + (i + 1),
          ssid: pick(x, /wifissid|^ssid$|essid/i) || "", enabled: truthy(pick(x, /wifienable|^enable$/i)),
          password: pick(x, /wpapresharedkey|presharedkey|wpakey/i) || "",
        };
      }).filter((w) => w.ssid);
    },
    async reboot() {
      for (const p of ["/api/service/reboot.cgi", "/api/system/reboot"]) {
        const r = await post(p).catch(() => null);
        if (r && r.status !== 404 && (r.json === null || ok(r.json))) return;
      }
      throw new Error("إعادة التشغيل من اللوحة مش متاحة للراوتر ده. اعملها من صفحة الراوتر الأصلية.");
    },
  };
})();

/* Huawei EchoLife / OptiXstar fiber ONT (HG8145V5, EG8145V5, HG8245H, HG8546M): .asp pages,
 * token from /asp/GetRandCount.asp, login.cgi with the password in base64. Confirmed from open source:
 * login and the connected-devices list. Everything else stays in the router's own page for now. */
DRIVERS["huawei-ont"] = (() => {
  const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
  const token = async () => (await rq("POST", "/asp/GetRandCount.asp")).text.replace(/^﻿/, "").trim();
  const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const unesc = (s) => s.replace(/\\x([0-9a-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)));
  async function devList() {
    const r = await rq("POST", "/html/bbsp/common/GetLanUserDevInfo.asp");
    if (!/USERDevice/.test(r.text)) throw new DrvLost();
    const out = [];
    for (const m of r.text.matchAll(/new\s+USERDevice\s*\(([^)]*)\)/g)) {
      const args = [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((a) => unesc(a[1]));
      const mac = args.find((a) => MAC_RE.test(a)) || "";
      const ip = args.find((a) => IP_RE.test(a)) || "";
      const port = args.find((a) => /^(SSID|LAN|ETH)\d*/i.test(a)) || "";
      const name = args[9] && !MAC_RE.test(args[9]) && !IP_RE.test(args[9]) ? args[9]
        : (args.find((a) => a && !MAC_RE.test(a) && !IP_RE.test(a) && !/^(online|offline|\d+|SSID\d*|LAN\d*|ETH\d*|DHCP|static|--)$/i.test(a)) || "");
      out.push({ mac: normMac(mac), ip, name, online: !args.some((a) => /^offline$/i.test(a)),
        wifi: /^SSID/i.test(port) ? true : port ? false : undefined, conn: /^SSID/i.test(port) ? "واي فاي" : port ? "كابل" : "", blocked: false });
    }
    return out.filter((d) => d.mac || d.ip);
  }
  return {
    name: "Huawei فايبر (HG8145V5 / HG8245)",
    beta: true,
    async login(u, pw) {
      document.cookie = "Cookie=body:Language:english:id=-1;path=/";
      const tok = await token();
      if (!tok) throw new Error("الراوتر مرجعش مفتاح الدخول. اقفل التابة وافتح صفحة الراوتر من جديد.");
      const body = new URLSearchParams([["UserName", u], ["PassWord", b64(pw)], ["Language", "english"], ["x.X_HW_Token", tok]]);
      const r = await rq("POST", "/login.cgi", body.toString(), FORM);
      if (!/index\.asp/i.test(r.text + r.url)) {
        if (/locked|lock|try again/i.test(r.text)) throw new Error("الراوتر قافل الدخول شوية بسبب محاولات غلط. استنى دقيقة وجرب تاني.");
        throw new Error("اسم المستخدم أو كلمة السر غلط (أو فيه حد تاني داخل على الراوتر دلوقتي)");
      }
    },
    async logout() {
      const tok = await token().catch(() => "");
      await rq("POST", "/logout.cgi?RequestFile=html/logout.html", "x.X_HW_Token=" + encodeURIComponent(tok), FORM).catch(() => {});
    },
    async check() { try { await devList(); return true; } catch { return false; } },
    devices: devList,
  };
})();

/* Huawei 4G/5G HiLink (B310, B311, B312, B315, B525, B535, B618, E5186, H112/H122 5G CPE): XML under /api/,
 * a rotating __RequestVerificationToken, login either sha256 ("password_type 4") or SCRAM on newer firmware.
 * Follows the open-source huawei-lte-api library; not tested on a real router yet. */
const GB = (b) => (Number(b) / 1073741824).toFixed(1);   // same unit as the plan tracker
// ZTE sends SMS and USSD text as hex UTF-16 ("0645006E" ...); anything else is returned as is
const ucs2 = (s) => (/^([0-9a-f]{4})+$/i.test(s) && s.length >= 4
  ? s.match(/.{4}/g).map((x) => String.fromCharCode(parseInt(x, 16))).join("") : s);
DRIVERS["huawei-lte"] = (() => {
  const XH = { "X-Requested-With": "XMLHttpRequest" };
  let toks = [];
  const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
  // XML -> plain object; repeated tags become arrays
  function toObj(el) {
    const kids = [...el.children];
    if (!kids.length) return el.textContent;
    const o = {};
    for (const k of kids) {
      const v = toObj(k);
      if (k.nodeName in o) { if (!Array.isArray(o[k.nodeName])) o[k.nodeName] = [o[k.nodeName]]; o[k.nodeName].push(v); }
      else o[k.nodeName] = v;
    }
    return o;
  }
  const list = (x) => (x === undefined || x === "" ? [] : Array.isArray(x) ? x : [x]);
  const toXml = (o) => Object.entries(o).map(([k, v]) =>
    Array.isArray(v) ? v.map((x) => `<${k}>${typeof x === "object" ? toXml(x) : esc(x)}</${k}>`).join("")
      : `<${k}>${v && typeof v === "object" ? toXml(v) : esc(v)}</${k}>`).join("");
  function parse(text) {
    const d = new DOMParser().parseFromString(text, "text/xml");
    const root = d.documentElement;
    if (!root || root.nodeName === "parsererror" || d.getElementsByTagName("parsererror").length) return null;
    return { name: root.nodeName, data: toObj(root) };
  }
  function keepTokens(headers) {
    const all = ["__RequestVerificationTokenone", "__RequestVerificationTokentwo", "__RequestVerificationToken"]
      .map((n) => headers.get(n)).filter(Boolean).join("#").split("#").filter(Boolean);
    if (all.length) toks = all;
  }
  // like huawei-lte-api: the csrf_token metas of the home page, else /api/webserver/token, else SesTokInfo
  async function token() {
    if (toks.length > 1) return toks.shift();
    if (toks.length) return toks[0];
    const page = (await rq("GET", "/")).text;
    const metas = [...page.matchAll(/name=["']csrf_token["']\s+content=["']([^"'\s]+)/gi)].map((m) => m[1]);
    if (metas.length) { toks = metas; return token(); }
    let r = parse((await rq("GET", "/api/webserver/token", undefined, XH)).text);
    if (r && r.data.token) return r.data.token;
    r = parse((await rq("GET", "/api/webserver/SesTokInfo", undefined, XH)).text);
    if (r && r.data.TokInfo) return r.data.TokInfo;
    throw new Error("مش لاقي مفتاح الأمان في صفحة الراوتر. اقفل التابة وافتح صفحة الراوتر من جديد وجرب تاني.");
  }
  const code = (r) => (r && r.name === "error" ? String(r.data.code || "") : "");
  async function get(path) {
    const r = await rq("GET", path, undefined, XH);
    keepTokens(r.headers);
    if (r.status === 404) return null;
    const x = parse(r.text);
    if (!x) return null;
    if (code(x) === "100003" || code(x) === "125002") throw new DrvLost();
    return x.name === "error" ? null : x.data;
  }
  async function post(path, body, retry = true) {
    const r = await rq("POST", path, '<?xml version="1.0" encoding="UTF-8"?><request>' + toXml(body) + "</request>",
      { ...XH, "Content-Type": "application/xml", __RequestVerificationToken: await token() });
    keepTokens(r.headers);
    const x = parse(r.text);
    if (retry && /^12500[123]$/.test(code(x))) { toks = []; return post(path, body, false); }
    return x || { name: "response", data: "OK" };
  }
  const LOGIN_ERR = {
    108001: "اسم المستخدم أو كلمة السر غلط", 108002: "اسم المستخدم أو كلمة السر غلط", 108006: "اسم المستخدم أو كلمة السر غلط",
    108003: "فيه حد تاني داخل على الراوتر دلوقتي. اعمل خروج من الجهاز التاني أو استنى 5 دقايق.",
    108007: "دخلت باسورد غلط كذا مرة، والراوتر قافل الدخول شوية. استنى دقيقة وجرب تاني.",
    108010: "دخلت باسورد غلط كذا مرة، والراوتر قافل الدخول شوية. استنى دقيقة وجرب تاني.",
    115002: "الراوتر عايزك تغيّر الباسورد الأول. ادخل صفحة الراوتر الأصلية مرة وغيّره، وبعدين ارجع للوحة.",
    100004: "الراوتر مشغول دلوقتي. استنى ثواني وجرب تاني.",
  };
  const fail = (r) => { const c = code(r); throw new Error(LOGIN_ERR[c] || "الراوتر رفض الدخول (كود " + c + ")"); };
  // returns false when the firmware has no SCRAM (then the older sha256 login is used)
  async function scram(u, pw) {
    const first = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const ch = await post("/api/user/challenge_login", { username: u, firstnonce: first, mode: 1 });
    if (/^10000[23]$/.test(code(ch)) || (!code(ch) && !(ch.data && ch.data.salt && ch.data.iterations && ch.data.servernonce))) return false;
    if (code(ch)) fail(ch);
    const { salt, iterations, servernonce } = ch.data;
    const salted = pbkdf2sha256(utf8(pw), fromHex(salt), Number(iterations));
    const clientKey = hmac256("Client Key", salted);
    const storedKey = sha256(clientKey);
    const sig = hmac256(first + "," + servernonce + "," + servernonce, storedKey);
    const proof = clientKey.map((b, i) => b ^ sig[i]);
    const r = await post("/api/user/authentication_login", { clientproof: toHex(proof), finalnonce: servernonce });
    if (code(r)) fail(r);
    return true;
  }
  return {
    name: "Huawei هوائي 4G (B310 / B311 / B312 / B315 / B525 / B535)",
    beta: true,
    async login(u, pw) {
      const st = (await get("/api/user/state-login")) || {};
      if (String(st.State) === "0") return;                    // already logged in in this browser
      const type = String(st.password_type || "4");
      // newer firmware logs in with SCRAM; older answers "not supported" and takes the sha256 login below
      if (type === "4" && (await scram(u, pw))) return;
      const tok = await token();
      const pass = type === "4" ? btoa(sha256hex(u + btoa(sha256hex(pw)) + tok)) : btoa(unescape(encodeURIComponent(pw)));
      if (toks[0] !== tok) toks.unshift(tok);                  // the same token goes in the header
      const r = await post("/api/user/login", { Username: u, Password: pass, password_type: type });
      if (code(r)) fail(r);
    },
    async logout() { await post("/api/user/logout", { Logout: 1 }).catch(() => {}); toks = []; },
    async check() {
      try { const s = await get("/api/user/state-login"); return !!s && String(s.State) === "0"; } catch { return false; }
    },
    async status() {
      const s = await get("/api/monitoring/status");
      if (!s) return null;
      const t = (await get("/api/monitoring/traffic-statistics").catch(() => null)) || {};
      const plmn = (await get("/api/net/current-plmn").catch(() => null)) || {};
      const month = (await get("/api/monitoring/month_statistics").catch(() => null)) || {};
      const ex = Number(s.CurrentNetworkTypeEx) || 0, nt = Number(s.CurrentNetworkType) || 0;
      const gen = [111, 112, 1011].includes(ex) || ex >= 1000 ? "5G"
        : ex === 101 || nt === 19 ? "4G"
        : (ex >= 41 && ex <= 46) || (ex >= 61 && ex <= 65) || (nt >= 4 && nt <= 12) || nt === 17 || nt === 18 ? "3G"
        : ex || nt ? "2G" : "";
      const sig = Number(s.SignalIcon || s.SignalIconNr || 0) | 0;
      const used = Number(month.CurrentMonthDownload || 0) + Number(month.CurrentMonthUpload || 0);
      const ip = s.WanIPAddress || ((await get("/api/device/information").catch(() => null)) || {}).WanIPAddress || "";
      return {
        online: String(s.ConnectionStatus) === "901",
        ip,
        down: (Number(t.CurrentDownloadRate) * 8) / 1000 || 0,
        up: (Number(t.CurrentUploadRate) * 8) / 1000 || 0,
        gen, op: plmn.ShortName || plmn.FullName || "", signal: sig, used,
      };
    },
    async devices() {
      let hosts = list((((await get("/api/lan/HostInfo")) || {}).Hosts || {}).Host);
      let viaWlan = false;
      if (!hosts.length) { hosts = list((((await get("/api/wlan/host-list")) || {}).Hosts || {}).Host); viaWlan = true; }
      return hosts.map((x) => {
        const wifi = viaWlan || /wireless|wifi|wlan|ssid/i.test(String(x.InterfaceType || x.AssociatedSsid || ""));
        const wired = /ethernet|lan/i.test(String(x.InterfaceType || ""));
        return {
          mac: normMac(x.MacAddress || ""), ip: String(x.IpAddress || "").split(";")[0], name: x.ActualName || x.HostName || "",
          online: x.Active === undefined ? true : truthy(x.Active),
          wifi: wifi ? true : wired ? false : undefined, conn: wifi ? "واي فاي" : wired ? "كابل" : "", blocked: false,
          bytes: devBytes(x), keys: Object.keys(x),
        };
      }).filter((d) => d.mac || d.ip);
    },
    async wifi() {
      // the password lives in security-settings (main network) or multi-security-settings, depending on firmware
      const sec = (await get("/api/wlan/security-settings").catch(() => null)) || {};
      const msec = list((((await get("/api/wlan/multi-security-settings").catch(() => null)) || {}).Ssids || {}).Ssid);
      const m = await get("/api/wlan/multi-basic-settings");
      const ssids = list(m && m.Ssids && m.Ssids.Ssid);
      if (ssids.length) return ssids.map((x, i) => ({
        id: "m" + i, band: ssids.length > 1 ? "واي فاي " + (i + 1) : "واي فاي", ssid: x.WifiSsid || "",
        enabled: truthy(x.WifiEnable),
        password: x.WifiWpapsk || pick(msec[i] || {}, /wpapsk|wpakey/i) || (i === 0 ? sec.WifiWpapsk : "") || "",
      })).filter((w) => w.ssid);
      const b = await get("/api/wlan/basic-settings");
      if (!b) return [];
      return [{ id: "b", band: "واي فاي", ssid: b.WifiSsid || "", enabled: b.WifiEnable === undefined ? true : truthy(b.WifiEnable), password: sec.WifiWpapsk || "" }].filter((w) => w.ssid);
    },
    async rate() {
      const t = (await get("/api/monitoring/traffic-statistics")) || {};
      return { down: (Number(t.CurrentDownloadRate) * 8) / 1000 || 0, up: (Number(t.CurrentUploadRate) * 8) / 1000 || 0 };
    },
    async usage() {
      const m = await get("/api/monitoring/month_statistics");
      if (!m) return null;
      const sd = (await get("/api/monitoring/start_date").catch(() => null)) || {};
      const lim = String(sd.DataLimit || "").match(/^([\d.]+)\s*(GB|MB)$/i);
      return {
        used: Number(m.CurrentMonthDownload || 0) + Number(m.CurrentMonthUpload || 0),
        startDay: Number(sd.StartDay) || 0,
        limitGB: lim ? Number(lim[1]) / (/MB/i.test(lim[2]) ? 1024 : 1) : 0,
      };
    },
    async sms() {
      const x = await post("/api/sms/sms-list", { PageIndex: 1, ReadCount: 20, BoxType: 1, SortType: 0, Ascending: 0, UnreadPreferred: 0 });
      if (code(x)) throw new Error("مش قادر أقرا الرسايل من الراوتر ده (كود " + code(x) + ")");
      return list(x.data && x.data.Messages && x.data.Messages.Message).map((m) => ({
        id: m.Index, from: m.Phone || "", text: m.Content || "", date: m.Date || "", unread: String(m.Smstat) === "0",
      }));
    },
    async readSms(id) { await post("/api/sms/set-read", { Index: id }); },
    async ussd(c) {
      const r = await post("/api/ussd/send", { content: c, codeType: "CodeType", timeout: "" });
      if (code(r)) throw new Error("الراوتر رفض الكود (كود " + code(r) + ")");
      for (let i = 0; i < 20; i++) {
        await sleep(1500);
        const g = await rq("GET", "/api/ussd/get", undefined, XH).then((x) => parse(x.text)).catch(() => null);
        if (g && g.name !== "error" && g.data && g.data.content) return g.data.content;   // while waiting it answers with an error code
      }
      throw new Error("مجاش رد من الشركة. جرب تاني بعد شوية.");
    },
    async reboot() {
      const r = await post("/api/device/control", { Control: 1 });
      if (code(r)) throw new Error("الراوتر رفض إعادة التشغيل (كود " + code(r) + ")");
    },
  };
})();

/* ZTE 4G (MF283, MF286, MF286R/D, MF971, MF920, MC801A): JSON from /goform/goform_get_cmd_process,
 * actions to /goform/goform_set_cmd_process. Login is base64 on old firmware, sha256 with a salt (LD) on newer,
 * and newer firmware wants an AD value on every action. Not tested on a real router yet. */
DRIVERS["zte-4g"] = (() => {
  const FORM = { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" };
  let ver = null, hashAD = md5hex, cfg = null;
  // multi_data=1 always: without it some firmware answers loginfo "ok" for another browser's session
  async function get(cmds) {
    const r = await rq("GET", `/goform/goform_get_cmd_process?isTest=false&cmd=${cmds}&multi_data=1&_=${Date.now()}`, undefined, FORM);
    try { return JSON.parse(r.text); } catch { return {}; }
  }
  // AD = hash(hash(wa_inner_version + cr_version) + RD); md5 on most models, SHA-256 on MC888/MC889
  async function ad() {
    if (ver === null) {
      const v = await get("wa_inner_version,cr_version");
      if (/MC88[89]/.test(v.wa_inner_version || "")) hashAD = (s) => sha256hex(s).toUpperCase();
      ver = v.wa_inner_version ? hashAD(v.wa_inner_version + (v.cr_version || "")) : "";
    }
    if (!ver) return "";
    return hashAD(ver + ((await get("RD")).RD || ""));
  }
  async function set(goformId, params = {}) {
    const a = goformId === "LOGIN" ? "" : await ad();
    const body = new URLSearchParams({ isTest: "false", goformId, ...params, ...(a ? { AD: a } : {}) });
    const r = await rq("POST", "/goform/goform_set_cmd_process", body.toString(), FORM);
    try { return JSON.parse(r.text); } catch { return {}; }
  }
  const okRes = (j) => /^(0|success)$/i.test(String(j.result));
  async function need() { if (!/^ok$/i.test(String((await get("loginfo")).loginfo))) throw new DrvLost(); }
  // the firmware's own config says how it wants the password (WEB_ATTR_IF_SUPPORT_SHA256: "2", "1" or none)
  async function shaMode() {
    if (cfg === null) {
      cfg = "";
      for (const p of ["/js/config/config.js", "/js/config.js"]) {
        const r = await rq("GET", p).catch(() => null);
        const m = r && r.status === 200 && r.text.match(/WEB_ATTR_IF_SUPPORT_SHA256\s*:\s*["']?(\d)/);
        if (m) { cfg = m[1]; break; }
      }
    }
    return cfg;
  }
  const H = (s) => sha256hex(s).toUpperCase();
  const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
  return {
    name: "ZTE هوائي 4G (MF283 / MF286 / MF971)",
    beta: true,
    async login(u, pw) {
      const mode = await shaMode();
      const ld = String((await get("LD")).LD || "");
      // "2" (or a salt with no config found): SHA256(SHA256(pw) + LD), "1": SHA256(base64(pw)), old firmware: base64(pw)
      const pass = mode === "2" || (!mode && ld) ? H(H(pw) + ld.toUpperCase()) : mode === "1" ? H(b64(pw)) : b64(pw);
      const j = await set("LOGIN", { password: pass });
      if (/^(0|4)$/.test(String(j.result))) return;
      if (String(j.result) === "3") throw new Error("كلمة السر غلط");
      if (String(j.result) === "2") throw new Error("فيه حد تاني داخل على الراوتر دلوقتي. اعمل خروج من الجهاز التاني أو استنى 5 دقايق.");
      if (String(j.result) === "1") throw new Error("الراوتر رفض الدخول دلوقتي (ممكن يكون قافل بسبب محاولات غلط). استنى دقيقة وجرب تاني.");
      throw new Error("الراوتر رفض الدخول (كود " + (j.result === undefined ? "?" : j.result) + ")");
    },
    async logout() { await set("LOGOUT").catch(() => {}); },
    async check() { try { await need(); return true; } catch { return false; } },
    async status() {
      await need();
      const s = await get("ppp_status,network_type,signalbar,network_provider,wan_ipaddr,ipv6_wan_ipaddr,realtime_rx_thrpt,realtime_tx_thrpt,monthly_rx_bytes,monthly_tx_bytes,opms_wan_auto_mode,dhcp_wan_status");
      const dhcp = /AUTO_DHCP/i.test(String(s.opms_wan_auto_mode || ""));
      const nt = String(s.network_type || "");
      const gen = /5G|NR/i.test(nt) ? "5G" : /LTE|4G/i.test(nt) ? "4G" : /UMTS|HSPA|WCDMA|3G|HSDPA|HSUPA/i.test(nt) ? "3G" : nt && !/no.?service|limited/i.test(nt) ? "2G" : "";
      const sig = Number(s.signalbar) || 0;
      const used = Number(s.monthly_rx_bytes || 0) + Number(s.monthly_tx_bytes || 0);
      return {
        online: dhcp ? String(s.dhcp_wan_status) === "1" : /connected/i.test(String(s.ppp_status)) && !/disconnect/i.test(String(s.ppp_status)),
        ip: s.wan_ipaddr || "",
        down: (Number(s.realtime_rx_thrpt) * 8) / 1000 || 0,
        up: (Number(s.realtime_tx_thrpt) * 8) / 1000 || 0,
        gen, op: s.network_provider || "", signal: sig, used,
      };
    },
    async devices() {
      await need();
      const w = (await get("station_list")).station_list || [];
      const l = (await get("lan_station_list")).lan_station_list || [];
      const row = (x, wifi) => ({ mac: normMac(x.mac_addr || x.mac || ""), ip: x.ip_addr || x.ip || "", name: x.hostname || x.host_name || "",
        online: true, wifi, conn: wifi ? "واي فاي" : "كابل", blocked: false, bytes: devBytes(x), keys: Object.keys(x) });
      return [...w.map((x) => row(x, true)), ...l.map((x) => row(x, false))].filter((d) => d.mac || d.ip);
    },
    async wifi() {
      await need();
      const s = await get("SSID1,WPAPSK1,WPAPSK1_encode,wifi_onoff_state,RadioOff,m_SSID,m_WPAPSK1,m_WPAPSK1_encode,m_ssid_enable,wifi_chip1_ssid1_ssid,wifi_chip2_ssid1_ssid");
      const pw = (enc, plain) => { if (plain) return plain; try { return enc ? decodeURIComponent(escape(atob(enc))) : ""; } catch { return ""; } };
      const flag = s.wifi_onoff_state !== undefined && s.wifi_onoff_state !== "" ? s.wifi_onoff_state : s.RadioOff;
      const on = flag === undefined || flag === "" ? true : truthy(flag);
      const out = [{ id: "1", band: s.wifi_chip2_ssid1_ssid ? "واي فاي 2.4" : "واي فاي", ssid: s.SSID1 || s.wifi_chip1_ssid1_ssid || "", enabled: on, password: pw(s.WPAPSK1_encode, s.WPAPSK1) }];
      if (s.wifi_chip2_ssid1_ssid && s.wifi_chip2_ssid1_ssid !== out[0].ssid) out.push({ id: "5", band: "واي فاي 5G", ssid: s.wifi_chip2_ssid1_ssid, enabled: on, password: "" });
      if (s.m_SSID && truthy(s.m_ssid_enable)) out.push({ id: "2", band: "شبكة الضيوف", ssid: s.m_SSID, enabled: on, password: pw(s.m_WPAPSK1_encode, s.m_WPAPSK1) });
      return out.filter((x) => x.ssid);
    },
    async rate() {
      const s = await get("realtime_rx_thrpt,realtime_tx_thrpt");
      return { down: (Number(s.realtime_rx_thrpt) * 8) / 1000 || 0, up: (Number(s.realtime_tx_thrpt) * 8) / 1000 || 0 };
    },
    async usage() {
      await need();
      const s = await get("monthly_rx_bytes,monthly_tx_bytes,data_volume_limit_size,data_volume_limit_unit");
      if (s.monthly_rx_bytes === undefined && s.monthly_tx_bytes === undefined) return null;
      const lim = String(s.data_volume_limit_size || "").match(/^(\d+)_(\d+)$/);   // e.g. "140_1024" = 140 GB
      return {
        used: Number(s.monthly_rx_bytes || 0) + Number(s.monthly_tx_bytes || 0), startDay: 0,
        limitGB: lim && /data/i.test(String(s.data_volume_limit_unit || "data")) ? (Number(lim[1]) * Number(lim[2])) / 1024 : 0,
      };
    },
    async sms() {
      await need();
      const r = await rq("GET", "/goform/goform_get_cmd_process?isTest=false&cmd=sms_data_total&page=0&data_per_page=20&mem_store=1&tags=10&order_by=order+by+id+desc&_=" + Date.now(), undefined, FORM);
      let j = {}; try { j = JSON.parse(r.text); } catch {}
      return (j.messages || []).map((m) => ({
        id: m.id, from: String(m.number || ""), text: ucs2(m.content || ""), unread: String(m.tag) === "1",
        date: (() => { const p = String(m.date || "").split(","); return p.length >= 5 ? `20${p[0]}-${p[1]}-${p[2]} ${p[3]}:${p[4]}` : ""; })(),
      }));
    },
    async readSms(id) { await set("SET_MSG_READ", { msg_id: id + ";", tag: "0" }); },
    async ussd(c) {
      const j = await set("USSD_PROCESS", { USSD_operator: "ussd_send", USSD_send_number: c, notCallback: "true" });
      if (!okRes(j)) throw new Error("الراوتر رفض الكود");
      const why = { 1: "مفيش شبكة دلوقتي", 2: "الشركة قفلت الطلب", 3: "الطلب خد وقت طويل ومجاش رد", 4: "الطلب خد وقت طويل ومجاش رد", 10: "جرب تاني بعد شوية", 41: "الراوتر مش بيدعم الأكواد دي", 99: "الراوتر مش بيدعم الأكواد دي" };
      for (let i = 0; i < 30; i++) {
        await sleep(1000);
        const f = String((await get("ussd_write_flag")).ussd_write_flag);
        if (f === "16") return ucs2((await get("ussd_data_info")).ussd_data || "");
        if (why[f]) throw new Error(why[f]);   // 15 (or anything else) = still waiting
      }
      throw new Error("الطلب خد وقت طويل ومجاش رد");
    },
    async reboot() {
      const j = await set("REBOOT_DEVICE");
      if (j.result !== undefined && !okRes(j)) throw new Error("الراوتر رفض إعادة التشغيل");
    },
  };
})();

/* ================= simple views (routers other than the new ZTE) =================
 * Built only on the driver interface:
 *   name, login(u,pw), logout(), check(), status() -> {online, ip, down, up, gen, op, signal, used}
 *   (down/up in kbit/s, gen "4G", op = operator, signal 0-5, used = this month's bytes; any may be missing)
 *   devices() -> [{mac, ip, name, online, wifi, conn, blocked}]
 *   wifi() -> [{id, band, ssid, enabled, password}]      setWifi(id, {ssid, password, enabled})
 *   reboot()      optional: block(dev), unblock(dev) */
const SIMPLE = {};
const soft = (p) => p.catch((e) => { if (e.message === "login") throw e; return null; });
const kb2mb = (k) => (k ? (Number(k) / 1000).toFixed(1) : "—");
function devName(d) { return aliases()[d.mac] || d.name || "جهاز بدون اسم"; }
function simpleDevice(d, actions) {
  const name = devName(d);
  return h("div", { class: "device" + (d.blocked ? " blocked" : ""), "data-key": d.mac || d.ip || name },
    h("div", { class: "ico" }, devIcon({ host: name, conn: d.conn || "" })),
    h("div", null,
      h("div", { class: "name" }, name, d.blocked ? h("span", { class: "badge bad" }, "محظور") : null,
        h("button", { class: "rename", title: "سمّي الجهاز", onclick: async () => {
          const v = await formBox({ title: "اسم الجهاز", text: "الاسم ده بيتحفظ في المتصفح ده بس عشان تعرف الأجهزة.", fields: [{ name: "n", label: "الاسم", value: name }] });
          if (v) { setAlias(d.mac, v.n); route(); }
        } }, ic("pencil"))),
      h("div", { class: "meta" }, d.ip ? h("span", { class: "mono" }, d.ip) : null, d.mac ? h("span", { class: "mono" }, d.mac) : null,
        d.conn ? h("span", null, d.conn) : null)),
    h("div", { class: "acts" }, actions || []));
}

SIMPLE.home = async (main) => {
  const st = DRV.status ? await soft(dcall(() => DRV.status())) : null;
  const devs = (await soft(dcall(() => DRV.devices()))) || [];
  const wl = DRV.wifi ? (await soft(dcall(() => DRV.wifi()))) || [] : [];
  const usage = DRV.usage ? await soft(dcall(() => DRV.usage())) : null;
  const plan = myPlan(usage);
  const online = devs.filter((d) => d.online !== false);
  const on = wl.filter((w) => w.enabled);
  main.replaceChildren(
    pageHead(greeting(), "ملخص الراوتر في لمحة"),
    homeTop({
      st, online: online.length, wifi: online.filter((d) => d.wifi).length, cable: online.filter((d) => d.wifi === false).length,
      blocked: devs.filter((d) => d.blocked).length, blockedSub: DRV.block ? "من صفحة الأجهزة" : "الحظر لسه مش متاح للراوتر ده",
      ssids: [...new Set(on.map((w) => w.ssid))].join(" · ") || (wl.length ? "مقفولة" : "—"),
      ssidSub: DRV.wifi ? `${on.length} شغالة` : "من صفحة الراوتر الأصلية",
    }),
    h("div", { class: "grid cols-2", style: "margin-top:16px" },
      h("div", { class: "card" },
        h("h3", null, "المتصلين دلوقتي", h("a", { class: "btn small sp", href: "#devices" }, "كل الأجهزة")),
        online.length ? h("div", { class: "devices" }, online.slice(0, 6).map((d) => simpleDevice(d))) : h("div", { class: "empty" }, "مفيش أجهزة متصلة")),
      h("div", { class: "card" },
        h("h3", null, "اختصارات"),
        h("div", { class: "quick-links" },
          h("a", { class: "btn", href: "#devices" }, [ic("devices"), "الأجهزة المتصلة"]),
          DRV.wifi ? h("a", { class: "btn", href: "#wifi" }, DRV.setWifi ? [ic("key"), "غيّر باسورد الواي فاي"] : [ic("key"), "اعرف باسورد الواي فاي"]) : null,
          usage || DRV.sms ? h("a", { class: "btn", href: "#plan" }, [ic("package"), "الباقة والرسايل"]) : h("a", { class: "btn", href: "#plan" }, [ic("package"), "الباقة"]),
          h("a", { class: "btn", href: "#speed" }, [ic("gauge"), "اختبر سرعة النت"]),
          DRV.reboot ? h("button", { class: "btn danger-ghost", onclick: (e) => simpleReboot(e.currentTarget) }, [ic("power"), "إعادة تشغيل الراوتر"]) : null,
          h("button", { class: "btn", onclick: leaveToRouter }, [ic("undo"), "صفحة الراوتر الأصلية"])))),
    (() => {
      const side = usage ? (planCard(usage, plan, true) || h("div", { class: "card" }, h("h3", null, [ic("package"), "الباقة"]),
        h("p", { class: "muted" }, "اتصرف الشهر ده: ", h("b", null, (usage.used / 1073741824).toFixed(1) + " جيجا")),
        h("a", { class: "btn primary", href: "#plan" }, "اكتب حجم باقتك عشان تعرف فاضل كام"))) : landCard(true);
      return h("div", { class: "grid " + (side ? "cols-2" : ""), style: "margin-top:16px" }, liveCard(), side);
    })()
  );
  if (usage) planAlert(usage);
};

SIMPLE.devices = async (main) => {
  const listBox = h("div", { class: "devices" }, spinner());
  const offBox = h("div", { class: "devices" });
  const filter = h("input", { placeholder: "دوّر بالاسم أو الـ IP أو الـ MAC…", oninput: () => paint() });
  let devs = [];
  async function refresh() {
    try { devs = await dcall(() => DRV.devices()); paint(); }
    catch (e) { if (e.message !== "login") toast(e.message, "bad"); }
  }
  const act = (txt, cls, fn) => h("button", { class: "btn small " + cls, onclick: (e) => busy(e.currentTarget, async () => { if ((await fn()) !== false) await refresh(); }) }, txt);
  function actions(d) {
    if (!DRV.block || !d.mac) return [];
    if (d.blocked) return [act("رجّع النت", "ok-ghost", async () => { await dcall(() => DRV.unblock(d)); toast(`رجع النت لـ ${devName(d)}`, "ok"); })];
    return [act("احظره", "danger", async () => {
      if (!(await confirmBox({ title: "حظر الجهاز؟", text: `${devName(d)} مش هيعرف يستخدم الراوتر لحد ما تفك الحظر.`, ok: "احظره", danger: true }))) return false;
      await dcall(() => DRV.block(d)); toast(`${devName(d)} اتحظر`, "ok");
    })];
  }
  function paint() {
    const q = filter.value.trim().toLowerCase();
    const match = (d) => !q || [devName(d), d.ip, d.mac].some((x) => String(x || "").toLowerCase().includes(q));
    const on = devs.filter((d) => d.online !== false && match(d));
    const off = devs.filter((d) => d.online === false && d.blocked && match(d));
    swapList(listBox, on.length ? on.map((d) => simpleDevice(d, actions(d))) : [h("div", { class: "empty" }, "مفيش أجهزة متصلة")]);
    swapList(offBox, off.length ? off.map((d) => simpleDevice(d, actions(d))) : [h("div", { class: "empty" }, "مفيش")]);
  }
  main.replaceChildren(
    pageHead("الأجهزة", DRV.block ? "شوف مين متصل، واحظر أي جهاز بضغطة" : "شوف مين متصل بالراوتر",
      h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, refresh) }, [ic("refresh"), "تحديث"])),
    h("div", { class: "card" }, h("h3", null, [h("span", { class: "live" }), "متصلين دلوقتي"]), h("div", { style: "margin-bottom:12px" }, filter), listBox),
    DRV.block ? h("div", { class: "card" }, h("h3", null, [ic("wifiOff"), "أجهزة محظورة مش متصلة"]), offBox) : null,
    DRV.block ? null : h("div", { class: "note info", style: "margin-top:16px" }, "الحظر لسه مش متاح للراوتر ده في اللوحة. تقدر تعمله من صفحة الراوتر الأصلية (من الصيانة > افتح صفحة الراوتر الأصلية).")
  );
  await refresh();
  autoTimer = setInterval(() => { if (!document.hidden && !$("#modal:not(.hidden)")) refresh(); }, 20000);
};

SIMPLE.wifi = async (main) => {
  if (!DRV.wifi) {
    main.replaceChildren(pageHead("الواي فاي", ""), h("div", { class: "card empty" }, "إعدادات الواي فاي للراوتر ده لسه مش متاحة في اللوحة. غيّرها من صفحة الراوتر الأصلية."));
    return;
  }
  const nets = await dcall(() => DRV.wifi());
  const ro = !DRV.setWifi;
  const cards = nets.map((w) => {
    const ssid = h("input", { value: w.ssid || "", maxlength: 32, readonly: ro });
    const pw = pwInput(w.password || "", { minlength: 8, maxlength: 63, readonly: ro, strength: true });
    const en = switchEl(w.enabled, null, "الشبكة شغالة");
    if (ro) en.querySelector("input").disabled = true;
    const save = ro ? null : h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const vals = { ssid: ssid.value.trim(), password: pw.input.value, enabled: en.querySelector("input").checked };
      if (!vals.ssid) throw new Error("اكتب اسم الشبكة");
      if (DRV.wifiPassword !== false && vals.password && vals.password.length < 8) throw new Error("باسورد الواي فاي لازم 8 حروف على الأقل");
      if (!(await confirmBox({ title: "حفظ إعدادات الواي فاي؟", text: "لو انت متصل بالشبكة دي، هتفصل ثواني وتحتاج تدخل بالاسم أو الباسورد الجديد.", ok: "احفظ" }))) return;
      await dcall(() => DRV.setWifi(w.id, vals));
      toast("اتحفظت إعدادات الواي فاي", "ok");
    }) }, "حفظ");
    return h("div", { class: "card" },
      h("h3", null, ic("wifi"), w.band || "واي فاي", h("span", { class: "badge sp " + (w.enabled ? "ok" : "") }, w.enabled ? "شغالة" : "مقفولة")),
      h("div", { class: "form-grid" }, h("label", null, "اسم الشبكة", ssid),
        DRV.wifiPassword === false ? null : h("label", null, "الباسورد", pw)),
      h("div", { style: "margin-top:12px" }, en),
      save ? h("div", { class: "form-actions" }, save) : null);
  });
  main.replaceChildren(pageHead("الواي فاي", "اسم الشبكة والباسورد"),
    ro ? h("div", { class: "note info", style: "margin-bottom:16px" }, "تقدر تشوف اسم الشبكة والباسورد هنا. تغييرهم من اللوحة لسه مش متاح للراوتر ده، غيّرهم من صفحة الراوتر الأصلية.") : null,
    ...(cards.length ? cards : [h("div", { class: "card empty" }, "مش لاقي شبكات واي فاي في الراوتر ده")]));
};

async function simpleReboot(btn) {
  if (!(await confirmBox({ title: "إعادة تشغيل الراوتر؟", text: "النت هيقطع حوالي دقيقتين ويرجع لوحده.", ok: "اعمل ريستارت", danger: true }))) return;
  await busy(btn, async () => {
    await dcall(() => DRV.reboot());
    rebootWait("الراوتر بيعيد التشغيل… استنى دقيقتين وبعدين سجل دخول تاني.");
  });
}

SIMPLE.system = async (main) => {
  main.replaceChildren(
    pageHead("الصيانة", "معلومات الراوتر وإعادة التشغيل"),
    h("div", { class: "grid cols-2" },
      h("div", { class: "card" }, h("h3", null, [ic("info"), "الراوتر"]),
        h("p", null, "النوع: ", h("b", null, DRV.name)),
        h("p", null, "العنوان: ", h("span", { class: "mono" }, location.host)),
        h("div", { class: "note info" }, "الراوتر ده مدعوم في اللوحة بالأساسيات بس. باقي الإعدادات من صفحة الراوتر الأصلية."),
        DRV.beta ? h("div", { class: "note", style: "margin-top:10px" }, "الدعم ده لسه تجريبي ومتجربش على راوتر حقيقي من النوع ده. لو حاجة مشتغلتش، ابعت صورة الرسالة في صفحة الاقتراحات على GitHub.") : null),
      h("div", { class: "card" }, h("h3", null, [ic("wrench"), "أدوات"]),
        h("div", { class: "quick-links" },
          DRV.reboot ? h("button", { class: "btn danger-ghost", onclick: (e) => simpleReboot(e.currentTarget) }, [ic("power"), "إعادة تشغيل الراوتر"]) : null,
          h("button", { class: "btn", onclick: leaveToRouter }, [ic("undo"), "افتح صفحة الراوتر الأصلية"]))))
  );
};

/* ================= extras for every router: speed test, live graph, data plan, SMS, passwords ================= */
const TOOLS = {};
const SPEED = "https://speed.cloudflare.com";
const fmtMb = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// time to reach the internet, in ms (no-cors: only the timing is needed)
async function pingOnce() {
  const t0 = performance.now();
  await fetch(SPEED + "/__down?bytes=0&r=" + Math.random(), { mode: "no-cors", cache: "no-store" });
  return Math.round(performance.now() - t0);
}

// a small line chart; series: arrays of numbers, colors: CSS colors
function drawSpark(cv, series, colors) {
  series = series.map((s) => s.map((v) => (Number.isFinite(v) ? v : 0)));
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600, hh = cv.clientHeight || 120;
  if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = hh * dpr; }
  const c = cv.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, hh);
  const max = Math.max(1e-9, ...series.flat()) * 1.15, n = 60;
  const css = getComputedStyle(document.documentElement);
  c.strokeStyle = css.getPropertyValue("--border"); c.lineWidth = 1;
  for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(0, (hh * i) / 4); c.lineTo(w, (hh * i) / 4); c.stroke(); }
  series.forEach((s, k) => {
    if (s.length < 2) return;
    const x = (i) => w - ((s.length - 1 - i) * w) / (n - 1), y = (v) => hh - 4 - (v / max) * (hh - 10);
    const col = colors[k].startsWith("--") ? css.getPropertyValue(colors[k]).trim() : colors[k];
    c.beginPath(); s.forEach((v, i) => (i ? c.lineTo(x(i), y(v)) : c.moveTo(x(i), y(v))));
    c.strokeStyle = col; c.lineWidth = 2.2; c.lineJoin = "round"; c.stroke();
    c.lineTo(x(s.length - 1), hh); c.lineTo(x(0), hh); c.closePath();
    c.globalAlpha = 0.12; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
  });
}

/* live graph on the home page: the router's own speed if it reports one (4G routers), else the ping */
function liveCard() {
  const cv = h("canvas", { class: "spark" });
  const label = h("div", { class: "sub live-label" }, "بيقيس…");
  const useRate = !!(DRV && DRV.rate);
  // the ping needs an outside connection, which some routers' pages block (inline mode)
  if (window.RP_INLINE && !useRate) return h("div", { class: "card live-card" },
    h("h3", null, ic("activity"), "جودة النت دلوقتي"),
    h("p", { class: "muted", style: "margin:0" }, "صفحة الراوتر ده بتمنع اللوحة تكلم النت من جواها، فالرسم ده مش متاح هنا. اختبار السرعة شغال عادي من شباك صغير."),
    h("div", { class: "form-actions", style: "margin-top:12px" }, h("a", { class: "btn small", href: "#speed" }, [ic("activity"), "اختبار السرعة"])));
  const a = [], b = [];
  let running = false, timer = null, warmed = false;
  const card = h("div", { class: "card live-card" },
    h("h3", null, ic("activity"), useRate ? "سرعة النت دلوقتي" : "جودة النت دلوقتي", h("span", { class: "badge sp ok" }, h("span", { class: "live" }), " مباشر")),
    label, cv,
    h("div", { class: "legend" }, useRate
      ? [h("span", { class: "k1" }, "تحميل"), h("span", { class: "k2" }, "رفع")]
      : [h("span", { class: "k1" }, "البينج (مللي ثانية): كل ما يقل أحسن")]));
  async function tick() {
    if (!card.isConnected) { clearInterval(timer); return; }
    if (document.hidden || running) return;
    running = true;
    try {
      if (useRate) {
        const r = await dcall(() => DRV.rate());
        a.push(r.down / 1000); b.push(r.up / 1000);
        label.textContent = `تحميل ${fmtMb(r.down / 1000)} · رفع ${fmtMb(r.up / 1000)} ميجابت في الثانية`;
      } else {
        if (!warmed) { warmed = true; await pingOnce().catch(() => {}); }   // the first one also opens the connection: too slow to count
        const ms = await pingOnce();
        a.push(ms);
        label.textContent = `البينج ${ms} مللي ثانية · ${ms < 60 ? "ممتاز" : ms < 120 ? "كويس" : ms < 250 ? "مقبول" : "بطيء"}`;
      }
      if (a.length > 60) a.shift();
      if (b.length > 60) b.shift();
      drawSpark(cv, useRate ? [a, b] : [a], ["--primary", "--chart-2"]);
    } catch (e) { if (e.message === "login") clearInterval(timer); else label.textContent = "مش قادر أوصل للنت دلوقتي"; }
    running = false;
  }
  timer = setInterval(tick, 2000);
  setTimeout(tick, 200);
  return card;
}

/* ---------- speed test (Cloudflare's public speed endpoints) ---------- */
async function stDown(sec, onTick) {
  const ctl = new AbortController();
  let bytes = 0, stop = false, base = 0, tBase = 0;
  const t0 = performance.now();
  const worker = async () => {
    while (!stop) {
      const r = await fetch(SPEED + "/__down?bytes=25000000&r=" + Math.random(), { cache: "no-store", signal: ctl.signal });
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done || stop) break; bytes += value.length; }
    }
  };
  const ws = [0, 1, 2, 3].map(() => worker().catch((e) => { if (!stop) throw e; }));
  const rate = () => ((bytes - base) * 8) / ((performance.now() - tBase) / 1000) / 1e6;
  const tk = setInterval(() => {
    if (!tBase && performance.now() - t0 > 1000) { base = bytes; tBase = performance.now(); }   // skip the slow start
    else if (tBase) onTick(rate());
  }, 250);
  const fail = Promise.race(ws.map((p) => p.then(() => new Promise(() => {}))));
  let failed = false;
  await Promise.race([sleep(sec * 1000), fail]).catch(() => { failed = true; }).finally(() => { clearInterval(tk); });
  const out = tBase ? rate() : 0;
  stop = true; ctl.abort();
  if (failed || !bytes) throw new Error("مقدرتش أوصل لسيرفر الاختبار. اتأكد إن النت شغال وجرب تاني.");
  return out;
}
async function stUp(sec, onTick) {
  // XHR, not fetch: its upload progress lets slow lines (where one chunk takes longer than the test) still get a number
  const chunk = new Uint8Array(2 * 1024 * 1024);
  crypto.getRandomValues(chunk.subarray(0, 65536));
  let done = 0, stop = false, base = 0, tBase = 0, errs = 0;
  const live = new Set();
  const t0 = performance.now();
  const sent = () => done + [...live].reduce((a, x) => a + x.sent, 0);
  const worker = () => {
    if (stop) return;
    const x = new XMLHttpRequest(), rec = { x, sent: 0 };
    live.add(rec);
    x.upload.onprogress = (e) => { rec.sent = e.loaded; };
    x.onloadend = () => {
      live.delete(rec);
      if (stop) return;
      if (x.status) { done += chunk.length; worker(); }
      else if (++errs < 10) setTimeout(worker, 400);   // a dropped request: wait a bit and retry
    };
    x.open("POST", SPEED + "/__up?r=" + Math.random());
    x.send(chunk);
  };
  [0, 1, 2].forEach(worker);
  const rate = () => ((sent() - base) * 8) / ((performance.now() - tBase) / 1000) / 1e6;
  const tk = setInterval(() => {
    if (!tBase && performance.now() - t0 > 1000) { base = sent(); tBase = performance.now(); }   // skip the slow start
    else if (tBase) onTick(rate());
  }, 300);
  await sleep(sec * 1000);
  clearInterval(tk);
  const out = tBase ? rate() : 0, any = sent();   // read before abort(): aborting drops the requests from `live`
  stop = true;
  live.forEach((r) => r.x.abort());
  if (!any) throw new Error("مقدرتش أوصل لسيرفر الاختبار. اتأكد إن النت شغال وجرب تاني.");
  return out;
}

// ui: { phase(text), ping(ms, jitter), tick(kind, mbps), down(mbps), up(mbps) }
async function speedHere(ui) {
  ui.phase("بيقيس البينج…");
  await pingOnce().catch(() => {});                          // first one opens the connection
  const ps = [];
  for (let i = 0; i < 8; i++) ps.push(await pingOnce());
  ps.sort((x, y) => x - y);
  const p = ps[Math.floor(ps.length / 2)];
  const jit = Math.round(ps.slice(1).reduce((s, v, i) => s + Math.abs(v - ps[i]), 0) / (ps.length - 1));
  ui.ping(p, jit);
  ui.phase("بيقيس سرعة التحميل…");
  const d = await stDown(8, (v) => ui.tick("down", v));
  ui.down(d);
  ui.phase("بيقيس سرعة الرفع…");
  const u = await stUp(6, (v) => ui.tick("up", v));
  ui.up(u);
  return { d, u, p };
}
/* Routers whose page blocks outside connections (the panel then runs inline, see inject.js): the test runs in a small
 * window from the panel's own site (speed.html) and sends its progress here. Must be called from a click. */
function speedInWindow(ui) {
  return new Promise((ok, bad) => {
    const base = window.RP_BASE || "https://su2sxw2.github.io/router-panel/web/";
    const origin = new URL(base).origin;
    const w = window.open(base + "speed.html", "rpSpeed", "width=440,height=300");
    if (!w) return bad(new Error("المتصفح منع شباك الاختبار. اسمح بالـ popups للصفحة دي (من الأيقونة اللي في آخر خانة العنوان) وجرب تاني."));
    let watch = null;
    const end = () => { removeEventListener("message", onMsg); clearInterval(watch); };
    const onMsg = (e) => {
      if (e.origin !== origin || !e.data || !e.data.rpSpeed) return;
      const m = e.data.rpSpeed;
      if (m.phase) ui.phase(m.phase);
      if (m.ping != null) ui.ping(m.ping, m.jitter);
      if (m.tick != null) ui.tick(m.kind, m.tick);
      if (m.down != null) ui.down(m.down);
      if (m.up != null) ui.up(m.up);
      if (m.error) { end(); bad(new Error(m.error)); }
      if (m.done) { end(); ok(m.done); }
    };
    addEventListener("message", onMsg);
    watch = setInterval(() => { if (w.closed) { end(); bad(new Error("شباك الاختبار اتقفل قبل ما الاختبار يخلص. جرب تاني وسيبه مفتوح.")); } }, 700);
  });
}

TOOLS.speed = async (main) => {
  const big = h("div", { class: "st-num" }, "—");
  const phase = h("div", { class: "st-phase" }, "دوس ابدأ عشان تقيس سرعة النت على الجهاز ده");
  const cell = (label) => { const v = h("b", null, "—"); return [h("div", { class: "st-cell" }, h("span", null, label), v), v]; };
  const [pc, pv] = cell("البينج"), [jc, jv] = cell("التذبذب"), [dc, dv] = cell("التحميل"), [uc, uv] = cell("الرفع");
  const cv = h("canvas", { class: "spark" });
  const trace = [];
  const lastTxt = (l) => l ? `آخر اختبار: تحميل ${fmtMb(l.d)} · رفع ${fmtMb(l.u)} ميجابت · بينج ${l.p} مللي (${new Date(l.t).toLocaleString(PREF.lang === "en" ? "en-GB" : "ar-EG")})` : "";
  const lastBox = h("p", { class: "hint" }, lastTxt(lsGet("rpSpeedLast", null)));
  const start = h("button", { class: "btn primary big", onclick: async () => {
    if (DRV && DRV.usage && !(await confirmBox({ title: "اختبار السرعة بيصرف من الباقة", text: "الاختبار بيحمّل ويرفع بيانات عشان يقيس السرعة، وده ممكن يصرف من 50 لـ 300 ميجا من باقة الراوتر الهوائي.", ok: "ابدأ" }))) return;
    start.disabled = true; trace.length = 0;
    [pv, jv, dv, uv].forEach((x) => (x.textContent = "—"));
    const ui = {
      phase: (t) => { phase.textContent = t; },
      ping: (p, jit) => { pv.textContent = p + " ms"; jv.textContent = jit + " ms"; },
      tick: (kind, v) => { big.textContent = fmtMb(v); trace.push(v); if (trace.length > 60) trace.shift(); drawSpark(cv, [trace], [kind === "up" ? "--chart-2" : "--primary"]); },
      down: (d) => { dv.textContent = fmtMb(d) + " Mbps"; trace.length = 0; },
      up: (u) => { uv.textContent = fmtMb(u) + " Mbps"; },
    };
    try {
      big.textContent = "…";
      if (window.RP_INLINE) phase.textContent = "بيفتح شباك الاختبار…";
      const { d, u, p } = window.RP_INLINE ? await speedInWindow(ui) : await speedHere(ui);
      big.textContent = fmtMb(d);
      phase.textContent = d >= 25 ? "النت سريع: يكفي فيديو 4K وألعاب أونلاين" : d >= 8 ? "النت كويس: يكفي فيديو HD ومكالمات فيديو" : d >= 3 ? "النت مقبول، الفيديو هيشتغل بجودة متوسطة" : "النت بطيء. جرب تقرّب من الراوتر أو تعمل ريستارت";
      const rec = { d, u, p, t: Date.now() };
      lsSet("rpSpeedLast", rec); lastBox.textContent = lastTxt(rec);
    } catch (e) { phase.textContent = e.message || "حصلت مشكلة في الاختبار"; big.textContent = "—"; }
    start.disabled = false; start.textContent = "اختبر تاني";
  } }, "ابدأ الاختبار");
  main.replaceChildren(
    pageHead("اختبار السرعة", "سرعة النت من الجهاز ده للإنترنت"),
    h("div", { class: "card st-card" },
      h("div", { class: "st-gauge" }, big, h("div", { class: "st-unit" }, "ميجابت في الثانية")), phase, cv,
      h("div", { class: "st-grid" }, pc, jc, dc, uc), start, lastBox),
    window.RP_INLINE ? h("div", { class: "note info", style: "margin-top:16px" },
      "صفحة الراوتر ده بتمنع الاتصال بسيرفر الاختبار، فالاختبار هيشتغل في شباك صغير يفتح لوحده لما تدوس ابدأ. سيبه مفتوح لحد ما يخلص.") : "",
    h("div", { class: "note info", style: "margin-top:16px" },
      "النتيجة دي سرعة الجهاز اللي انت عليه، وبتتأثر بالواي فاي. لو عايز تعرف سرعة الخط نفسه، جرب من جهاز قريب من الراوتر أو متوصل بكابل. الاختبار بيستخدم سيرفرات Cloudflare."));
};

/* ---------- WiFi password strength and generator ---------- */
function pwStrength(p) {
  if (!p) return { score: -1, why: "" };
  const low = p.toLowerCase();
  if (/^(12345678|123456789|1234567890|87654321|password\d*|passw0rd|qwerty\w*|11111111|00000000|88888888|iloveyou|admin\d*|abcd1234|a1b2c3d4|wifi\d*|internet\d*|welcome\d*)$/.test(low) || /^(.)\1+$/.test(p))
    return { score: 0, why: "ده من أشهر الباسوردات، أي حد يقدر يخمنه" };
  if (/^(\+?2)?01[0125]\d{8}$/.test(p)) return { score: 0, why: "رقم موبايل، وده من أول حاجة الناس بتجربها" };
  const pool = (/[a-z]/.test(p) ? 26 : 0) + (/[A-Z]/.test(p) ? 26 : 0) + (/\d/.test(p) ? 10 : 0) + (/[^a-zA-Z0-9]/.test(p) ? 33 : 0);
  let bits = p.length * Math.log2(Math.max(pool, 2));
  if (/(0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf)/i.test(p)) bits -= 12;
  if (/^(19|20)\d{2}$|\d{2}[\/.-]\d{2}/.test(p)) bits -= 8;
  if (/^\d+$/.test(p)) return { score: bits < 40 ? 0 : 1, why: "أرقام بس، سهل يتخمن. ضيف حروف" };
  const score = bits < 30 ? 0 : bits < 40 ? 1 : bits < 55 ? 2 : bits < 70 ? 3 : 4;
  const why = p.length < 10 ? "خليه 12 حرف أو أكتر" : pool < 62 ? "خلط حروف كبيرة وصغيرة وأرقام" : "";
  return { score, why };
}
function genPassword() {
  const set = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    const r = crypto.getRandomValues(new Uint32Array(12));
    const s = [...r].map((x) => set[x % set.length]).join("");
    if (/\d/.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s)) return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8);
  }
}
const STRENGTH = ["ضعيف جدًا", "ضعيف", "متوسط", "قوي", "قوي جدًا"];
function strengthMeter(inp, canGen) {
  const bar = h("div", { class: "pw-bar" }, h("i"), h("i"), h("i"), h("i"));
  const txt = h("span", { class: "pw-txt" });
  const box = h("div", { class: "pw-meter" }, bar, txt,
    canGen ? h("button", { type: "button", class: "btn small", onclick: () => { inp.value = genPassword(); inp.type = "text"; upd(); inp.dispatchEvent(new Event("input")); } }, [ic("sparkles"), "اعمل باسورد قوي"]) : null);
  function upd() {
    const s = pwStrength(inp.value);
    box.dataset.s = s.score;
    txt.textContent = s.score < 0 ? "" : "القوة: " + STRENGTH[s.score] + (s.why ? " · " + s.why : "");
  }
  inp.addEventListener("input", upd);
  upd();
  return box;
}

/* ---------- 4G data plan, balance code and SMS ---------- */
// at: the moment the numbers are from (default now); a landline reading is from when the user typed it
function planCycle(day, when) {
  const now = when ? new Date(when) : new Date(), d = Math.max(1, Math.min(31, day | 0 || 1));
  const at = (y, m) => new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
  let start = at(now.getFullYear(), now.getMonth());
  if (start > now) start = at(now.getFullYear(), now.getMonth() - 1);
  const next = at(start.getFullYear(), start.getMonth() + 1);
  const DAY = 86400000;
  return { start, next, elapsed: Math.max(0.5, (now - start) / DAY), left: Math.max(0, (next - now) / DAY), total: (next - start) / DAY };
}
// the plan the user saved, else the data limit set on the router itself
function myPlan(u) {
  const p = lsGet("rpPlan", null);
  if (p && p.gb) return p;
  return u && u.limitGB ? { gb: Math.round(u.limitGB), day: u.startDay || 1, fromRouter: true } : null;
}
function planSummary(u, plan, at) {
  if (!u || !plan || !plan.gb) return null;
  const usedGB = u.used / 1073741824, c = planCycle(plan.day, at);
  const pct = Math.min(100, (usedGB / plan.gb) * 100), leftGB = Math.max(0, plan.gb - usedGB);
  const perDay = usedGB / c.elapsed, proj = perDay * c.total;
  return { usedGB, pct, leftGB, perDay, proj, daysLeft: Math.ceil(c.left), allowance: c.left > 0 ? leftGB / c.left : 0,
    runsOut: perDay > 0 && leftGB / perDay < c.left ? Math.ceil(leftGB / perDay) : null };
}
function planBar(s) {
  return h("div", { class: "plan-bar" + (s.pct >= 90 ? " bad" : s.pct >= 80 ? " warn" : "") }, h("i", { style: `width:${s.pct.toFixed(1)}%` }));
}
// at: when the numbers were read (landline plans are typed in by hand from the ISP's app)
// auto: the numbers follow the router's own counter (landline with automatic tracking on)
function planCard(u, plan, compact, at, auto) {
  const s = planSummary(u, plan, at);
  if (!s) return null;
  if (at) s.daysLeft = Math.ceil(planCycle(plan.day).left);
  const age = at ? Math.floor((Date.now() - at) / 86400000) : 0;
  return h("div", { class: "card" },
    h("h3", null, [ic("package"), "الباقة"], h("a", { class: "btn small sp", href: "#plan" }, compact ? "التفاصيل" : "تعديل")),
    auto ? h("p", { class: "hint", style: "margin:0 0 8px" }, h("span", { class: "live" }), " بيتحدث تلقائي من عداد الراوتر") :
    at ? h("p", { class: age >= 3 ? "note warn" : "hint", style: "margin:0 0 8px" },
      age >= 3 ? `الأرقام دي من ${age} يوم. افتح My WE واكتب المتبقي من جديد عشان الحساب يبقى مظبوط.`
        : "آخر تحديث للمتبقي: " + (age === 0 ? "النهارده" : age === 1 ? "امبارح" : "من يومين")) : null,
    h("div", { class: "plan-big" }, h("b", null, s.usedGB.toFixed(1)), " / ", h("b", null, plan.gb), " جيجا", h("span", { class: "muted" }, ` (${s.pct.toFixed(0)}%)`)),
    planBar(s),
    h("div", { class: "plan-facts" },
      h("span", null, "فاضل ", h("b", null, s.leftGB.toFixed(1)), " جيجا"),
      h("span", null, "التجديد بعد ", h("b", null, s.daysLeft), " يوم"),
      h("span", null, "بتصرف ", h("b", null, s.perDay.toFixed(1)), " جيجا في اليوم")),
    s.runsOut !== null
      ? h("div", { class: "note warn", style: "margin-top:10px" }, `لو كملت بنفس المعدل، الباقة هتخلص بعد حوالي ${s.runsOut} يوم، قبل التجديد. علشان توصل للتجديد خليك على ${s.allowance.toFixed(1)} جيجا في اليوم.`)
      : h("div", { class: "note ok", style: "margin-top:10px" }, `ماشي كويس: لو كملت كده هتصرف حوالي ${s.proj.toFixed(0)} جيجا لحد التجديد.`));
}
function planAlert(u) {
  const s = planSummary(u, myPlan(u));
  if (!s || s.pct < 80) return;
  const key = new Date().toDateString() + (s.pct >= 90 ? "90" : "80");
  if (lsGet("rpPlanAlert", "") === key) return;
  lsSet("rpPlanAlert", key);
  toast(`صرفت ${s.pct.toFixed(0)}% من الباقة. فاضل ${s.leftGB.toFixed(1)} جيجا.`, "bad");
}

/* ---------- landline (DSL / fiber) plan: the router doesn't know the quota, only the ISP does ---------- */
const MY_WE = "https://my.te.eg/";
const GIB = 1073741824;
function landPlan() { const p = lsGet("rpLandPlan", null); return p && p.gb > 0 && p.left >= 0 && p.at ? p : null; }

/* ---------- automatic landline usage from the router's own traffic counters ----------
 * The panel searches the router's status pages for byte counters (read only). A WAN counter is the real thing; if there
 * is none, the Wi-Fi + LAN port counters together are close (traffic between devices at home counts too). Counters only
 * grow (until a reboot, or a wrap at 4 GB on 32-bit ones), so the panel adds up how much they grew since the user last
 * typed in what's left from My WE: left now = typed - grown since. rpLandAuto {src: {kind, label, items}, lasts, since}. */
const AUTO_PAGES = ["Internet_AdminInternetStatus_DSL", "Internet_Dsl", "Localnet_LocalnetStatusAd", "Internet_QoS_Congestion", "ManagDiag_StatusManag"];
const isCounterKey = (k) => /byte|octet/i.test(k) && !/rate|thrpt|speed|limit|max|unit|err|drop|discard/i.test(k);
const landAuto = () => { const a = lsGet("rpLandAuto", null); return a && a.src && a.src.items && a.src.items.length ? a : null; };
async function findCounters() {
  const found = [], keys = {};
  for (const page of AUTO_PAGES) {
    let res;
    try { res = await read(page, null); } catch (e) { if (e.message === "login") throw e; continue; }
    for (const [lua, r] of Object.entries(res || {})) for (const [obj, items] of Object.entries((r && r.objs) || {})) items.forEach((it, i) => {
      keys[`${page} / ${lua} / ${obj}`] = Object.keys(it);
      for (const [k, v] of Object.entries(it)) {
        if (!isCounterKey(k) || !/^\d+$/.test(String(v))) continue;
        found.push({ page, lua, obj, id: it._InstID || String(i), key: k, value: Number(v),
          label: it.WANCName || it.Alias || it.AliasName || it.ESSID || it.Name || it._InstID || obj });
      }
    });
  }
  return { found, keys };
}
// WAN counters if there are any, else every Wi-Fi / LAN counter together
function pickSource(found) {
  const where = (f) => `${f.page} ${f.lua} ${f.obj} ${f.label}`;
  const wan = found.filter((f) => /wan|internet|dsl|ppp/i.test(where(f)) && !/wlan|ssid|lan(?!g)|wifi/i.test(`${f.lua} ${f.obj} ${f.label}`));
  const use = wan.length ? wan : found;
  if (!use.length) return null;
  return { kind: wan.length ? "wan" : "lan", label: [...new Set(use.map((f) => f.label))].slice(0, 3).join(" · "),
    items: use.map(({ page, lua, obj, id, key }) => ({ page, lua, obj, id, key })) };
}
async function readSource(src) {
  const out = {}, byPage = {};
  for (const it of src.items) (byPage[it.page] = byPage[it.page] || new Set()).add(it.lua);
  for (const [page, luas] of Object.entries(byPage)) {
    const res = await read(page, [...luas]);
    for (const it of src.items.filter((x) => x.page === page)) {
      const items = (res[it.lua] && res[it.lua].objs && res[it.lua].objs[it.obj]) || [];
      const row = items.find((r, i) => (r._InstID || String(i)) === it.id);
      if (row && /^\d+$/.test(String(row[it.key]))) out[`${it.page}|${it.lua}|${it.obj}|${it.id}|${it.key}`] = Number(row[it.key]);
    }
  }
  return out;
}
let autoBusy = false;
async function landAutoTick() {
  const a = landAuto();
  if (!a || autoBusy) return a;
  autoBusy = true;
  try {
    const now = await readSource(a.src);
    a.lasts = a.lasts || {};
    for (const [k, v] of Object.entries(now)) {
      const last = a.lasts[k];
      if (last !== undefined) {
        let d = v - last;
        if (d < 0) d = last > 3.5e9 && v < 1e9 ? v + 4294967296 - last : v;   // 32-bit wrap, else the router restarted
        a.since = (a.since || 0) + d;
      }
      a.lasts[k] = v;
    }
    a.at = Date.now();
    lsSet("rpLandAuto", a);
    return a;
  } finally { autoBusy = false; }
}
// what's left right now: the last number typed in, minus what the router counted since
function landLeftNow(p) {
  const a = landAuto();
  return a ? Math.max(0, p.left - (a.since || 0) / GIB) : p.left;
}
function landCard(compact) {
  const p = landPlan();
  if (!p) return null;
  const a = landAuto(), left = landLeftNow(p);
  return planCard({ used: Math.max(0, p.gb - left) * GIB }, p, compact, a ? Date.now() : p.at, !!a);
}
function autoCard(onChange) {
  const box = h("div", { class: "card" });
  const pre = h("pre", { class: "diag-keys hidden", "data-notr": "", dir: "ltr" });
  const copy = h("button", { class: "btn small hidden", onclick: async () => { try { await navigator.clipboard.writeText(pre.textContent); toast("اتنسخت", "ok"); } catch { toast("مقدرتش أنسخ. حدد النص وانسخه بإيدك", "bad"); } } }, "انسخ");
  function paint(msg) {
    const a = landAuto();
    box.replaceChildren(h("h3", null, [ic("activity"), "متابعة الباقة تلقائي"]));
    if (a) {
      box.append(
        h("p", { class: "muted", style: "margin-top:0" }, "اللوحة بتتابع الاستهلاك من عداد الراوتر نفسه، فالمتبقي بيقل لوحده وانت بتستخدم النت."),
        h("div", { class: "plan-facts" },
          h("span", null, "العداد: ", h("b", { "data-notr": "", dir: "ltr" }, a.src.label || "—")),
          h("span", null, a.src.kind === "wan" ? "من خط النت مباشرة" : "من الواي فاي والكابلات (تقريبي)"),
          h("span", null, "اتصرف من آخر مرة كتبت المتبقي ", h("b", { class: "num" }, ((a.since || 0) / GIB).toFixed(2)), " جيجا")),
        h("p", { class: "hint" }, "اكتب المتبقي من My WE كل كام يوم عشان الرقم يفضل مظبوط على رقم الشركة. العداد بيكمّل لحد وانت قافل اللوحة، إلا لو الراوتر اتعمله ريستارت."),
        h("div", { class: "form-actions" }, h("button", { class: "btn ghost", onclick: () => { lsSet("rpLandAuto", null); paint(); onChange(); toast("العداد اتوقف", "ok"); } }, "وقّف المتابعة التلقائية")));
      return;
    }
    const find = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const { found, keys } = await findCounters();
      const src = pickSource(found);
      if (!src) {
        pre.textContent = Object.entries(keys).map(([k, v]) => k + ": " + v.join(", ")).join("\n") || "—";
        paint("none");
        return;
      }
      lsSet("rpLandAuto", { src, lasts: {}, since: 0 });
      await landAutoTick();
      paint(); onChange();
      toast("لقيت عداد في الراوتر، والباقة بقت بتتابع لوحدها", "ok");
    }) }, [ic("activity"), "دوّر على عداد في الراوتر"]);
    box.append(
      h("p", { class: "muted", style: "margin-top:0" }, "اللوحة تقدر تدوّر في صفحات الراوتر على عداد للنت اللي اتصرف. لو لقته، هتتابع الباقة لوحدها بدل ما تكتب المتبقي كل شوية. البحث بيقرا بس ومش بيغيّر أي حاجة في الراوتر."),
      h("div", { class: "form-actions" }, find),
      msg === "none" ? h("div", { class: "note warn", style: "margin-top:12px" }, "ملقتش عداد استهلاك في صفحات الراوتر ده. ابعتلنا أسماء الخانات اللي تحت عشان ندوّر فيها بنفسنا (الأسماء بس، من غير قيم ولا باسوردات).") : "",
      msg === "none" ? h("div", { class: "diag" }, pre, copy) : "");
    if (msg === "none") { pre.classList.remove("hidden"); copy.classList.remove("hidden"); }
  }
  paint();
  box.refresh = () => { if (landAuto()) paint(); };   // after each reading; leaves a "not found" result on screen
  return box;
}
/* ---------- smart speed: the fastest speed that still makes the plan last until renewal ----------
 * speed = (GB left / days left) spread over the hours a day the user is online. Recomputed every time the page opens,
 * so saving data today raises tomorrow's speed and heavy use lowers it. rpSmart {on, hours}. Applying the speed on the
 * router needs that router's speed page; until the panel knows it, the card says what to set by hand and can read the
 * page's layout from the router so it can be added. */
const smartConf = () => Object.assign({ on: false, hours: 6 }, lsGet("rpSmart", {}));
function smartCalc(leftGB, daysLeft, hours) {
  const perDay = leftGB / Math.max(0.5, daysLeft);
  return { perDay, mbps: (perDay * 8000) / (Math.max(1, Math.min(24, hours)) * 3600) };   // GB/day -> megabit/s
}
async function lineMbps() {
  try {
    if (DRV) { const st = DRV.status ? await soft(dcall(() => DRV.status())) : null; return st && st.down ? st.down / 1000 : 0; }
    const r = objs(await read("Internet_AdminInternetStatus_DSL", ["internet_dsl_interface"]), "internet_dsl_interface")[0] || {};
    return Number(r.Downstream_current_rate) / 1000 || 0;
  } catch (e) { if (e.message === "login") throw e; return 0; }
}
// put things the panel changed back the way they were: smart speed off, devices cut by their caps get internet back
async function resetAll() {
  if (!(await confirmBox({ title: "رجّع كل حاجة لطبيعتها؟", text: "أي تحديد سرعة اللوحة حطته هيتشال، والأجهزة اللي اتقطعت بسبب حدود الاستهلاك هيرجعلها النت والحدود هتتشال.", ok: "رجّع" }))) return false;
  lsSet("rpSmart", Object.assign(smartConf(), { on: false }));
  const conf = capConf(), cut = Object.entries(conf).filter(([, c]) => c.cut);
  let devs = [];
  if (cut.length) devs = await capDevices().catch(() => []);
  for (const [mac] of cut) await capRestore(mac, devs).catch((e) => { if (e.message === "login") throw e; });
  lsSet("rpCaps", {});
  toast("رجعت كل حاجة لطبيعتها", "ok");
  return true;
}
// get(): {leftGB, daysLeft, age (days since the numbers were read; 0 when they come from the router)} or null
function smartCard(get) {
  const box = h("div", { class: "card smart" });
  let line = 0;
  const conf = smartConf();
  const hours = h("input", { type: "number", min: "1", max: "24", value: conf.hours, class: "cap-in" });
  const out = h("div");
  const diag = h("div");
  function paint() {
    const d = get(), c = smartConf();
    if (!d) { out.replaceChildren(h("p", { class: "muted" }, "اكتب الباقة والمتبقي الأول، واللوحة هتحسب السرعة المناسبة.")); return; }
    const s = smartCalc(d.leftGB, d.daysLeft, Number(hours.value) || c.hours);
    const enough = line && s.mbps >= line;
    out.replaceChildren(
      h("div", { class: "smart-big" }, h("b", { class: "num" }, s.mbps >= 10 ? s.mbps.toFixed(0) : s.mbps.toFixed(1)), " ميجا"),
      h("div", { class: "plan-facts" },
        h("span", null, "نصيبك في اليوم ", h("b", null, s.perDay.toFixed(1)), " جيجا"),
        h("span", null, "فاضل ", h("b", null, d.leftGB.toFixed(1)), " جيجا في ", h("b", null, Math.ceil(d.daysLeft)), " يوم"),
        line ? h("span", null, "سرعة خطك ", h("b", null, line.toFixed(0)), " ميجا") : null),
      enough ? h("div", { class: "note ok", style: "margin-top:10px" }, "سرعتك الكاملة مش هتخلّص الباقة بدري لو استخدمت النت الساعات دي. مش محتاج تحدد سرعة.")
        : h("div", { class: "note info", style: "margin-top:10px" }, `لو النت فضل على ${s.mbps.toFixed(1)} ميجا، الباقة هتكمل لحد التجديد حتى لو استخدمته ${hours.value || c.hours} ساعة كل يوم. وكل ما توفّر، السرعة دي بتعلى.`),
      d.age >= 3 ? h("div", { class: "note warn", style: "margin-top:10px" }, "المتبقي ده قديم. حدّثه من My WE عشان السرعة تتحسب صح.") : "");
  }
  hours.addEventListener("input", () => { const v = Number(hours.value); if (v >= 1 && v <= 24) lsSet("rpSmart", Object.assign(smartConf(), { hours: v })); paint(); });

  const onBtn = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    if (!get()) throw new Error("اكتب الباقة والمتبقي الأول");
    showApply();
  }) }, [ic("gauge"), "طبّق على الراوتر"]);
  const resetBtn = h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, async () => { if (await resetAll()) { diag.replaceChildren(); paint(); } }) }, [ic("undo"), "رجّع كل حاجة لطبيعتها"]);

  // applying the speed on the router: not wired for any router yet, so explain and offer to read the router's speed page
  function showApply() {
    const d = get(); const s = d ? smartCalc(d.leftGB, d.daysLeft, Number(hours.value) || 6) : null;
    const kbps = s ? Math.max(256, Math.round(s.mbps * 1000)) : 0;
    const zte = !DRV && FAMILY === "zte" && DIRECT;
    const pre = h("pre", { class: "diag-keys hidden", "data-notr": "", dir: "ltr" });
    const copy = h("button", { class: "btn small hidden", onclick: async () => { try { await navigator.clipboard.writeText(pre.textContent); toast("اتنسخت", "ok"); } catch { toast("مقدرتش أنسخ. حدد النص وانسخه بإيدك", "bad"); } } }, "انسخ");
    const readBtn = zte ? h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => {
      const info = {};
      for (const page of ["Internet_QoS_speed", "Internet_QoS_type", "Internet_QoS_Basic"]) {
        const f = await call("form", { page });
        const data = await read(page, null).catch(() => ({}));
        info[page] = { luas: f.luas, fields: f.fields, objects: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Object.fromEntries(Object.entries(v.objs || {}).map(([o, items]) => [o, { count: items.length, keys: Object.keys(items[0] || {}) }]))])) };
      }
      pre.textContent = JSON.stringify(info, null, 1);
      pre.classList.remove("hidden"); copy.classList.remove("hidden");
    }) }, "اقرا صفحة السرعة من الراوتر") : null;
    diag.replaceChildren(h("div", { class: "note warn", style: "margin-top:12px" },
      "اللوحة لسه مش بتعرف تغيّر السرعة في الراوتر ده لوحدها.",
      h("br"), kbps ? `لحد ما ده يتضاف، حط السرعة دي بإيدك: صفحة الراوتر الأصلية > Internet > QoS > Traffic Policing، والسرعة ${kbps} kbps.` : ""),
      zte ? h("div", { class: "diag" },
        h("p", { class: "hint" }, "عشان اللوحة تغيّر السرعة لوحدها، دوس الزرار ده وابعتلنا اللي يظهر. ده شكل صفحة السرعة بس (أسماء الخانات واختياراتها)، من غير باسوردات."),
        h("div", { class: "row" }, readBtn, copy), pre) : "");
  }

  box.append(
    h("h3", null, [ic("gauge"), "السرعة الذكية"]),
    h("p", { class: "muted", style: "margin-top:0" }, "اللوحة بتحسب أعلى سرعة تخلي الباقة تكمل لحد التجديد، على حسب بتستخدم النت كام ساعة في اليوم، وبتعيد الحساب كل يوم."),
    h("div", { class: "row smart-hours" }, h("span", null, "بستخدم النت حوالي"), hours, h("span", null, "ساعة في اليوم")),
    out,
    h("div", { class: "form-actions" }, onBtn, resetBtn),
    diag);
  paint();
  lineMbps().then((m) => { line = m; paint(); }).catch(() => {});
  box.refresh = paint;
  return box;
}

function landPlanPage(main) {
  const p = lsGet("rpLandPlan", null) || {};
  const gb = h("input", { type: "number", min: "1", max: "5000", step: "1", value: p.gb || "", placeholder: "مثلًا 140" });
  const left = h("input", { type: "number", min: "0", max: "5000", step: "0.01", value: p.left !== undefined ? p.left : "", placeholder: "مثلًا 85.5" });
  const day = h("input", { type: "number", min: "1", max: "31", value: p.day || "", placeholder: "مثلًا 1" });
  const empty = () => h("div", { class: "card empty" }, "اكتب حجم الباقة والمتبقي منها، واللوحة هتحسبلك بتصرف قد إيه في اليوم وهتخلص إمتى.");
  const summary = h("div", null, landCard() || empty());
  const box = h("div", { class: "card" },
    h("h3", null, [ic("package"), "باقة النت الأرضي"]),
    h("p", { class: "muted", style: "margin-top:0" }, "الراوتر الأرضي مش بيعرف باقتك، الشركة هي اللي بتعدّ. افتح My WE، شوف المتبقي، واكتبه هنا."),
    h("div", { class: "row", style: "margin-bottom:14px" },
      h("a", { class: "btn primary", href: MY_WE, target: "_blank", rel: "noopener noreferrer" }, [ic("external"), "افتح My WE"]),
      h("span", { class: "hint", style: "margin:0" }, "لو شركتك مش WE، افتح موقع أو تطبيق شركتك.")),
    h("div", { class: "form-grid" },
      h("label", null, "حجم الباقة (جيجا)", gb),
      h("label", null, "المتبقي دلوقتي (جيجا)", left),
      h("label", null, "يوم التجديد في الشهر", day)),
    h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: () => {
      const g = Number(gb.value), l = Number(left.value), d = Number(day.value);
      if (!(g > 0)) { toast("اكتب حجم الباقة بالجيجا", "bad"); return; }
      if (left.value === "" || !(l >= 0) || l > g) { toast("المتبقي لازم يكون رقم من 0 لحد حجم الباقة", "bad"); return; }
      if (!(d >= 1 && d <= 31)) { toast("يوم التجديد من 1 لـ 31", "bad"); return; }
      lsSet("rpLandPlan", { gb: g, left: l, day: d, at: Date.now() });
      const a = landAuto(); if (a) { a.since = 0; lsSet("rpLandAuto", a); }   // the new number already includes everything so far
      summary.replaceChildren(landCard() || empty());
      smart.refresh();
      toast("اتحفظ", "ok");
    } }, "احفظ")),
    h("p", { class: "hint" }, "كل ما تحدّث المتبقي، الحساب بيبقى أدق. الأرقام بتتحفظ في المتصفح ده بس."));
  const smart = smartCard(() => {
    const lp = landPlan();
    return lp ? { leftGB: landLeftNow(lp), daysLeft: planCycle(lp.day).left, age: landAuto() ? 0 : Math.floor((Date.now() - lp.at) / 86400000) } : null;
  });
  const refresh = () => { summary.replaceChildren(landCard() || empty()); smart.refresh(); if (auto) auto.refresh(); };
  const auto = !DRV ? autoCard(refresh) : null;   // the counter search speaks the ZTE landline interface
  main.replaceChildren(pageHead("الباقة", "استهلاك باقة النت الأرضي"), h("div", { class: "grid cols-2" }, box, summary),
    auto ? h("div", { style: "margin-top:16px" }, auto) : null,
    h("div", { style: "margin-top:16px" }, smart));
  autoTimer = setInterval(async () => {
    if (!currentView || currentView.name !== "plan" || !landAuto()) return;
    try { await landAutoTick(); refresh(); } catch {}
  }, 30000);
  if (landAuto()) landAutoTick().then(refresh).catch(() => {});
}

TOOLS.plan = async (main) => {
  if (!DRV || !(DRV.usage || DRV.sms || DRV.ussd)) return landPlanPage(main);
  const u = DRV.usage ? await soft(dcall(() => DRV.usage())) : null;
  let plan = myPlan(u);
  const gb = h("input", { type: "number", min: "1", max: "5000", step: "1", value: plan ? plan.gb : "", placeholder: "مثلًا 140" });
  const day = h("input", { type: "number", min: "1", max: "31", value: plan ? plan.day : "", placeholder: "مثلًا 15" });
  const summary = h("div", null, planCard(u, plan) || h("div", { class: "empty" }, u ? "اكتب حجم باقتك ويوم التجديد، واللوحة هتحسبلك فاضل كام وهتخلص إمتى." : "الراوتر ده مش بيقول الاستهلاك."));
  const smart = DRV.usage ? smartCard(() => {
    const s = planSummary(u, plan);
    return s ? { leftGB: s.leftGB, daysLeft: planCycle(plan.day).left, age: 0 } : null;
  }) : null;
  const planBox = DRV.usage ? h("div", { class: "card" },
    h("h3", null, [ic("package"), "عداد الباقة"]),
    u ? h("p", { class: "muted", style: "margin-top:0" }, "اتصرف الشهر ده حسب عداد الراوتر: ", h("b", null, (u.used / 1073741824).toFixed(2) + " جيجا")) : null,
    h("div", { class: "form-grid" }, h("label", null, "حجم الباقة (جيجا)", gb), h("label", null, "يوم التجديد في الشهر", day)),
    h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: () => {
      const g = Number(gb.value), d = Number(day.value);
      if (!(g > 0)) { toast("اكتب حجم الباقة بالجيجا", "bad"); return; }
      if (!(d >= 1 && d <= 31)) { toast("يوم التجديد من 1 لـ 31", "bad"); return; }
      plan = { gb: g, day: d }; lsSet("rpPlan", plan);
      summary.replaceChildren(planCard(u, plan) || "");
      if (smart) smart.refresh();
      toast("اتحفظت الباقة", "ok");
    } }, "احفظ")),
    h("p", { class: "hint" }, "الحساب ده من عداد الراوتر، والعداد بيبدأ من يوم معين في الشهر متظبط في صفحة الراوتر. لو الرقم مختلف عن رسالة الشركة، اعتمد على رسالة الشركة.")) : null;

  // balance / quota code (USSD)
  let ussdBox = null;
  if (DRV.ussd) {
    const codeIn = h("input", { class: "ltr-in", value: lsGet("rpUssd", ""), placeholder: "*000#", maxlength: "40" });
    const out = h("div", { class: "ussd-out hidden", "data-notr": "", dir: "auto" });
    const send = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const c = codeIn.value.trim();
      if (!/^[*#0-9]{3,40}$/.test(c)) throw new Error("الكود لازم يكون أرقام و * و # بس، زي *000#");
      lsSet("rpUssd", c);
      out.classList.add("hidden");
      const txt = await dcall(() => DRV.ussd(c));
      out.textContent = txt; out.classList.remove("hidden");
    }) }, "ابعت");
    ussdBox = h("div", { class: "card" },
      h("h3", null, [ic("wallet"), "اعرف رصيدك أو الباقة"]),
      h("p", { class: "muted", style: "margin-top:0" }, "اكتب كود الاستعلام بتاع شركتك (مكتوب في رسايل الشركة أو على موقعها)، والرد هيظهر هنا."),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:160px" }, codeIn), send), out);
  }

  // SMS inbox
  let smsBox = null;
  if (DRV.sms) {
    const listEl = h("div", { class: "sms-list" }, spinner());
    const load = async () => {
      try {
        const msgs = await dcall(() => DRV.sms());
        listEl.replaceChildren(...(msgs.length ? msgs.map((m) => {
          const el = h("div", { class: "sms" + (m.unread ? " unread" : "") },
            h("div", { class: "sms-head" }, h("b", { "data-notr": "", dir: "ltr" }, m.from || "—"), m.unread ? h("span", { class: "badge pri" }, "جديدة") : null, h("span", { class: "muted mono" }, m.date)),
            h("div", { class: "sms-text", "data-notr": "", dir: "auto" }, m.text));
          if (m.unread && DRV.readSms) el.addEventListener("click", () => { dcall(() => DRV.readSms(m.id)).then(() => { el.classList.remove("unread"); const b = el.querySelector(".badge"); if (b) b.remove(); }).catch(() => {}); });
          return el;
        }) : [h("div", { class: "empty" }, "مفيش رسايل")]));
      } catch (e) { if (e.message !== "login") listEl.replaceChildren(h("div", { class: "empty" }, e.message)); }
    };
    smsBox = h("div", { class: "card" }, h("h3", null, [ic("mail"), "الرسايل"], h("button", { class: "btn small sp", onclick: (e) => busy(e.currentTarget, load) }, [ic("refresh"), "تحديث"])),
      h("p", { class: "hint", style: "margin-top:0" }, "رسايل الشريحة اللي في الراوتر، زي رسايل الشركة عن الباقة. دوس على الرسالة الجديدة عشان تتعلم إنها اتقرت."), listEl);
    load();
  }
  main.replaceChildren(pageHead("الباقة والرسايل", "استهلاك الباقة ورصيدك ورسايل الشريحة"),
    planBox ? h("div", { class: "grid cols-2" }, planBox, summary) : null,
    smart, ussdBox, smsBox);
};

/* ---------- per-device monthly data caps ----------
 * The router only reports each device's running byte counter (when it reports one at all). The panel adds up the
 * growth of that counter per device for the month and cuts the device off when it passes its cap, so it counts and
 * enforces only while the panel is open somewhere. Kept in this browser: rpCaps {mac: {gb, name, cut, warned}},
 * rpDevUse {cycle, devs: {mac: {used, last}}}, rpCapDay (the day the month starts). */
const capConf = () => lsGet("rpCaps", {});
const capDay = () => lsGet("rpCapDay", 0) || (landPlan() || lsGet("rpPlan", null) || {}).day || 1;
const hasBytes = (d) => d.bytes !== null && d.bytes !== undefined;
async function capDevices() {
  if (DRV) return ((await dcall(() => DRV.devices())) || []).map((d) => ({ ...d, name: devName(d) }));
  const list = (await loadNet()).list;
  // a per-device counter table the deep scan found somewhere else in the router (rpDevSrc {page, lua, obj, macKey, keys})
  const src = lsGet("rpDevSrc", null);
  if (src) {
    try {
      const rows = objs(await read(src.page, [src.lua]), src.lua, src.obj);
      const by = new Map(rows.map((r) => [normMac(r[src.macKey]), src.keys.reduce((s, k) => s + (Number(r[k]) || 0), 0)]));
      for (const d of list) if (!hasBytes(d) && by.has(normMac(d.mac))) d.bytes = by.get(normMac(d.mac));
    } catch (e) { if (e.message === "login") throw e; }
  }
  return list;
}
async function capCut(d) {
  if (DRV) { if (!DRV.block) return false; await dcall(() => DRV.block(d)); return true; }
  await blockInternet(d);
  return true;
}
async function capRestore(mac, devs) {
  if (DRV) {
    if (!DRV.unblock) return false;
    await dcall(() => DRV.unblock((devs || []).find((x) => x.mac === mac) || { mac }));
    return true;
  }
  const dv = (await loadNet()).list.find((x) => x.mac === mac);
  if (dv) await unblockInternet(dv);
  return true;
}
let capBusy = false;
async function capTick(devs) {
  if (capBusy) return null;
  capBusy = true;
  try {
    devs = devs || await capDevices();
    const conf = capConf();
    const cyc = planCycle(capDay()).start.toDateString();
    let u = lsGet("rpDevUse", null);
    if (!u || u.cycle !== cyc) {           // a new month: counts start over, and devices we cut get the internet back
      let restored = 0;
      for (const [mac, c] of Object.entries(conf)) {
        c.warned = false;
        if (c.cut && await capRestore(mac, devs).catch((e) => { if (e.message === "login") throw e; return false; })) { c.cut = false; restored++; }
      }
      const old = (u && u.devs) || {};
      u = { cycle: cyc, devs: {} };
      for (const [m, e] of Object.entries(old)) u.devs[m] = { used: 0, last: e.last, day: e.day, dayUsed: e.dayUsed, name: e.name };
      if (restored) toast("شهر جديد: الأجهزة اللي اتقطعت بسبب الحد رجعلها النت", "ok");
    }
    const today = new Date().toDateString();
    if (!u.since) u.since = Date.now();
    for (const d of devs) {
      if (!hasBytes(d) || !d.mac) continue;
      const e = u.devs[d.mac];
      if (!e) { u.devs[d.mac] = { used: 0, last: d.bytes, day: today, dayUsed: 0, name: d.name }; continue; }   // first time we see it: count from now on
      const add = d.bytes >= e.last ? d.bytes - e.last : d.bytes;      // smaller than last time: the router restarted its count
      e.used += add;
      if (e.day !== today) { e.day = today; e.dayUsed = 0; }
      e.dayUsed = (e.dayUsed || 0) + add;
      e.last = d.bytes;
      if (d.name) e.name = d.name;                                     // so devices that left still have a name on the usage page
    }
    lsSet("rpDevUse", u);
    for (const [mac, c] of Object.entries(conf)) {
      const e = u.devs[mac];
      if (!e || c.cut || !(c.gb > 0) || e.used < c.gb * GIB) continue;
      const d = devs.find((x) => x.mac === mac) || { mac, name: c.name };
      const who = c.name || d.name || mac;
      try {
        if (await capCut(d)) { c.cut = true; toast(`${who} خلّص الـ ${c.gb} جيجا بتوعه، والنت اتقطع عنه لحد الشهر الجاي`, "bad"); }
        else if (!c.warned) { c.warned = true; toast(`${who} عدّى الـ ${c.gb} جيجا، بس الراوتر ده مش بيسمح للوحة تقطع النت`, "bad"); }
      } catch (err) { if (err.message === "login") throw err; }   // try again on the next round
    }
    lsSet("rpCaps", conf);
    return u;
  } finally { capBusy = false; }
}

function capNoCount(devs) {
  const keys = [...new Set(devs.flatMap((d) => d.keys || []))];
  const pre = h("pre", { class: "diag-keys", "data-notr": "", dir: "ltr" }, keys.length ? keys.join(", ") : "—");
  return h("div", { class: "card" },
    h("h3", null, [ic("info"), "راوترك مش بيقول كل جهاز صرف قد إيه"]),
    h("p", { class: "muted", style: "margin-top:0" }, "علشان اللوحة تحدد استهلاك جهاز، لازم الراوتر نفسه يعدّ استهلاك كل جهاز لوحده. الراوتر ده بيدّي اسم الجهاز والـ IP بس، من غير عداد استهلاك، فاللوحة مش هتقدر تعرف كل جهاز صرف كام. وأي رقم هتطلعه هيبقى تخمين."),
    h("p", { class: "muted" }, "اللي تقدر تعمله على راوترك دلوقتي:"),
    h("div", { class: "quick-links" },
      !DRV ? h("a", { class: "btn", href: "#schedule" }, [ic("clock"), "مواعيد النت للأطفال"]) : null,
      !DRV || DRV.block ? h("a", { class: "btn", href: "#devices" }, [ic("block"), "احظر جهاز"]) : null,
      h("a", { class: "btn", href: "#plan" }, [ic("package"), "تابع الباقة كلها"])),
    h("details", { class: "diag" },
      h("summary", null, "بيانات للمطوّر"),
      h("p", { class: "hint" }, "دي أسماء الخانات اللي الراوتر بيبعتها عن كل جهاز (الأسماء بس، من غير أي قيم). لو ابعتها لينا نشوف إذا كان فيه عداد مستخبي."),
      pre,
      h("button", { class: "btn small", onclick: async () => { try { await navigator.clipboard.writeText(pre.textContent); toast("اتنسخت", "ok"); } catch { toast("مقدرتش أنسخ. حدد النص وانسخه بإيدك", "bad"); } } }, "انسخ")));
}

TOOLS.caps = async (main) => {
  let devs = await capDevices();
  if (!devs.some(hasBytes)) {
    main.replaceChildren(pageHead("حدود الاستهلاك", "حدد لكل جهاز أقصى استهلاك في الشهر"), capNoCount(devs));
    return;
  }
  const canCut = DRV ? !!DRV.block : true;
  let u = (await capTick(devs)) || lsGet("rpDevUse", { devs: {} });
  const listEl = h("div", { class: "devices" });
  const usedOf = (mac) => (u.devs[mac] ? u.devs[mac].used : 0);
  const save = (conf) => lsSet("rpCaps", conf);
  const act = (txt, cls, fn) => h("button", { class: "btn small " + cls, onclick: (e) => busy(e.currentTarget, async () => { await fn(); paint(); }) }, txt);

  function row(mac) {
    const conf = capConf(), c = conf[mac];
    const d = devs.find((x) => x.mac === mac) || { mac, name: c ? c.name : mac, online: false };
    const used = usedOf(mac), pct = c ? Math.min(100, (used / (c.gb * GIB)) * 100) : 0;
    const inp = h("input", { type: "number", min: "0.1", step: "0.1", value: c ? c.gb : "", placeholder: "جيجا", class: "cap-in" });
    const acts = [inp, act("احفظ", "primary", async () => {
      const g = Number(inp.value);
      if (!(g > 0)) throw new Error("اكتب الحد بالجيجا، زي 10");
      const cf = capConf();
      cf[mac] = { ...(cf[mac] || {}), gb: g, name: d.name, warned: false };
      if (cf[mac].cut && used < g * GIB && await capRestore(mac, devs)) cf[mac].cut = false;
      save(cf); toast(`الحد بتاع ${d.name} بقى ${g} جيجا في الشهر`, "ok");
    })];
    if (c) acts.push(act("شيل الحد", "ghost", async () => {
      const cf = capConf();
      if (cf[mac].cut) await capRestore(mac, devs);
      delete cf[mac]; save(cf); toast(`اتشال الحد عن ${d.name}`, "ok");
    }));
    if (c && c.cut) acts.push(act("صفّر العداد ورجّع النت", "ok-ghost", async () => {
      const uu = lsGet("rpDevUse", u); if (uu.devs[mac]) uu.devs[mac].used = 0; lsSet("rpDevUse", uu); u = uu;
      const cf = capConf();
      if (await capRestore(mac, devs)) cf[mac].cut = false;
      save(cf); toast(`رجع النت لـ ${d.name}`, "ok");
    }));
    return h("div", { class: "device cap-row" + (c && c.cut ? " blocked" : ""), "data-key": mac },
      h("div", { class: "ico" }, devIcon({ host: d.name, conn: d.conn || "" })),
      h("div", { class: "cap-main" },
        h("div", { class: "name" }, d.name,
          c && c.cut ? h("span", { class: "badge bad" }, "اتقطع") : d.online === false ? h("span", { class: "badge" }, "مش متصل") : null),
        h("div", { class: "meta" }, h("span", null, "الشهر ده: ", h("b", { class: "num" }, (used / GIB).toFixed(2)), c ? ` من ${c.gb} جيجا` : " جيجا"),
          hasBytes(d) || !d.online ? null : h("span", null, "الراوتر مش بيعدّ للجهاز ده")),
        c ? planBar({ pct }) : null),
      h("div", { class: "acts" }, acts));
  }
  function paint() {
    if (listEl.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;   // don't wipe what's being typed
    const conf = capConf();
    const macs = [...new Set([...devs.filter((d) => d.mac && d.online !== false).map((d) => d.mac), ...Object.keys(conf)])];
    macs.sort((a, b) => (!!conf[b] - !!conf[a]) || usedOf(b) - usedOf(a));
    swapList(listEl, macs.length ? macs.map(row) : [h("div", { class: "empty", "data-key": "none" }, "مفيش أجهزة متصلة")]);
  }

  const dayIn = h("input", { type: "number", min: "1", max: "31", value: capDay(), class: "cap-in" });
  main.replaceChildren(
    pageHead("حدود الاستهلاك", "حدد لكل جهاز أقصى استهلاك في الشهر، ولو عداه النت يقف عنده"),
    h("div", { class: "note info" }, "اللوحة هي اللي بتعدّ وبتقطع، فلازم تفضل مفتوحة على جهاز (كمبيوتر سايبه شغال مثلًا). لو اتقفلت، الحد مش هيتطبق لحد ما تفتحها تاني."),
    canCut ? null : h("div", { class: "note warn", style: "margin-top:10px" }, "الراوتر ده مش بيسمح للوحة تقطع النت، فهتنبهك بس لما جهاز يعدّي الحد."),
    h("div", { class: "card", style: "margin-top:16px" },
      h("h3", null, [ic("pie"), "الأجهزة"],
        h("span", { class: "sp row cap-day" }, h("span", { class: "muted" }, "الشهر بيبدأ يوم"), dayIn,
          h("button", { class: "btn small", onclick: () => {
            const v = Number(dayIn.value);
            if (!(v >= 1 && v <= 31)) { toast("اليوم من 1 لـ 31", "bad"); return; }
            if (v === capDay()) return;
            lsSet("rpCapDay", v); toast("اتحفظ. عداد الشهر بيبدأ من الأول على اليوم الجديد", "ok");
          } }, "احفظ"))),
      h("p", { class: "hint", style: "margin-top:0" }, "اكتب الحد بالجيجا جنب أي جهاز ودوس احفظ. أول مرة اللوحة تشوف جهاز، بتبدأ تعدّ له من اللحظة دي."),
      listEl));
  paint();
  autoTimer = setInterval(async () => {
    if (!currentView || currentView.name !== "caps") return;
    try { devs = await capDevices(); const nu = await capTick(devs); if (nu) u = nu; paint(); } catch {}
  }, 30000);
};

/* ---------- deep scan: every page of the router (read only) for usage counters hidden somewhere ----------
 * A web page can't see other devices' traffic; only the router counts it. Many routers keep counters the menus don't
 * show: per device (a table with MAC addresses), or per cable port / Wi-Fi network. The scan reads every page in
 * CATALOG and keeps what it finds: rpDevSrc (per device, merged in capDevices) or rpIfSrc (per port / Wi-Fi). */
const isWanItem = (f) => /wan|internet|dsl|ppp/i.test(`${f.lua} ${f.obj} ${f.label}`) && !/wlan|ssid|lan(?!g)|wifi|eth/i.test(`${f.lua} ${f.obj} ${f.label}`);
async function deepScan(onStep) {
  const pages = [...new Set(CATALOG.flatMap(([, items]) => items.map(([p]) => p)))];
  const dev = [], ifs = [], report = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    onStep(i + 1, pages.length);
    let res;
    try { res = await read(page, null); } catch (e) { if (e.message === "login") throw e; continue; }
    for (const [lua, r] of Object.entries(res || {})) for (const [obj, items] of Object.entries((r && r.objs) || {})) {
      if (!items.length) continue;
      const keys = [...new Set(items.flatMap((it) => Object.keys(it)))];
      const counters = keys.filter((k) => isCounterKey(k) && items.some((it) => /^\d+$/.test(String(it[k] ?? ""))));
      const macKey = keys.find((k) => items.some((it) => MAC_RE.test(String(it[k] || ""))));
      report.push(`${page} / ${lua} / ${obj} [${items.length}]: ${keys.join(", ")}`);   // field names only, never values
      if (!counters.length) continue;
      if (macKey) dev.push({ page, lua, obj, macKey, keys: counters });
      else items.forEach((it, idx) => counters.forEach((key) => ifs.push({ page, lua, obj, id: it._InstID || String(idx), key,
        label: it.Alias || it.AliasName || it.ESSID || it.SSID || it.Name || it.InterfaceName || it.WANCName || it._InstID || obj })));
    }
  }
  return { dev, ifs, report };
}
const ifSrc = () => { const s = lsGet("rpIfSrc", null); return s && s.items && s.items.length ? s : null; };
const ifLabel = (l) => { const en = PREF.lang === "en";   // the label sits in a data-notr element, so pick the language here
  return /ssid|wlan|wifi|wl\d/i.test(l) ? (en ? "Wi-Fi " : "واي فاي ") + l : /lan|eth|port/i.test(l) ? (en ? "Cable " : "كابل ") + l : l; };
// per port / Wi-Fi network: growth of each counter, per month and per day. rpIfUse {cycle, lasts, ifs: {id: {used, day, dayUsed, label}}}
let ifBusy = false;
async function ifTick() {
  const s = ifSrc();
  if (!s || ifBusy) return null;
  ifBusy = true;
  try {
    const now = await readSource(s);
    const cyc = planCycle(capDay()).start.toDateString(), today = new Date().toDateString();
    let u = lsGet("rpIfUse", null);
    if (!u || u.cycle !== cyc) u = { cycle: cyc, lasts: (u && u.lasts) || {},
      ifs: Object.fromEntries(Object.entries((u && u.ifs) || {}).map(([k, e]) => [k, { ...e, used: 0 }])) };
    u.lasts = u.lasts || {};
    for (const it of s.items) {
      const k = `${it.page}|${it.lua}|${it.obj}|${it.id}|${it.key}`, v = now[k];
      if (v === undefined) continue;
      const g = `${it.page}|${it.lua}|${it.obj}|${it.id}`;
      const e = u.ifs[g] = u.ifs[g] || { used: 0, day: today, dayUsed: 0, label: it.label };
      const last = u.lasts[k];
      if (last !== undefined) {
        let d = v - last;
        if (d < 0) d = last > 3.5e9 && v < 1e9 ? v + 4294967296 - last : v;   // 32-bit wrap, else the router restarted
        e.used += d;
        if (e.day !== today) { e.day = today; e.dayUsed = 0; }
        e.dayUsed = (e.dayUsed || 0) + d;
      }
      u.lasts[k] = v;
    }
    lsSet("rpIfUse", u);
    return u;
  } finally { ifBusy = false; }
}
function ifUsageCard() {
  const list = h("div", { class: "devices" });
  const el = h("div", { class: "card", style: "margin-top:16px" },
    h("h3", null, [ic("chart"), "حسب الكابل والواي فاي"],
      h("button", { class: "btn small ghost sp", onclick: () => { lsSet("rpIfSrc", null); lsSet("rpIfUse", null); route(); } }, "وقّف")),
    h("p", { class: "hint", style: "margin-top:0" }, "الراوتر ده بيعدّ لكل كابل ولكل شبكة واي فاي، مش لكل جهاز. الجهاز اللي لوحده على كابل ده استهلاكه بالظبط، والواي فاي بيبقى مجموع كل الأجهزة اللي عليه."),
    list);
  const gb = (b) => { const g = b / GIB; return g >= 100 ? g.toFixed(0) : g >= 10 ? g.toFixed(1) : g.toFixed(2); };
  function paint() {
    const u = lsGet("rpIfUse", null), today = new Date().toDateString();
    const rows = Object.entries((u && u.ifs) || {}).map(([k, e]) => ({ k, e, day: e.day === today ? e.dayUsed || 0 : 0 }));
    rows.sort((a, b) => b.e.used - a.e.used);
    const top = Math.max(1, ...rows.map((r) => r.e.used));
    swapList(list, rows.length ? rows.map(({ k, e, day }) => h("div", { class: "device cap-row", "data-key": k },
      h("div", { class: "ico" }, devIcon({ host: e.label, conn: /ssid|wlan|wifi/i.test(e.label) ? "واي فاي" : "كابل" })),
      h("div", { class: "cap-main" },
        h("div", { class: "name", "data-notr": "" }, ifLabel(e.label)),
        h("div", { class: "meta" }, h("span", null, "النهارده ", h("b", { class: "num" }, gb(day)), " جيجا"), h("span", null, "الشهر ده ", h("b", { class: "num" }, gb(e.used)), " جيجا")),
        planBar({ pct: (e.used / top) * 100 })))) : [h("div", { class: "empty", "data-key": "none" }, "بيبدأ يعدّ… ارجع بعد شوية.")]);
  }
  paint();
  return { el, paint };
}
function scanCard() {
  const out = h("div");
  const prog = h("p", { class: "hint" });
  const run = h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    const { dev, ifs, report } = await deepScan((i, n) => { prog.textContent = `بيدوّر… صفحة ${i} من ${n}`; });
    prog.textContent = "";
    const lan = ifs.filter((f) => !isWanItem(f)), wan = ifs.filter(isWanItem);
    if (dev.length) { lsSet("rpDevSrc", dev[0]); toast("لقيت عداد لكل جهاز! الصفحة هتبدأ تعدّ لكل جهاز", "ok"); route(); return; }
    if (lan.length) { lsSet("rpIfSrc", { items: lan }); lsSet("rpIfUse", null); await ifTick().catch(() => {}); toast("لقيت عدادات للكابلات والواي فاي", "ok"); route(); return; }
    const pre = h("pre", { class: "diag-keys", "data-notr": "", dir: "ltr" }, report.join("\n") || "—");
    out.replaceChildren(
      h("div", { class: "note warn", style: "margin-top:12px" }, "دوّرت في كل صفحات الراوتر وملقتش عداد لكل جهاز ولا لكل كابل أو واي فاي. يعني الراوتر ده فعلًا مش بيعدّ غير النت كله."),
      wan.length ? h("div", { class: "note info", style: "margin-top:10px" }, "بس لقيت عداد النت كله، فتقدر تتابع الباقة كلها تلقائي من صفحة الباقة.", " ", h("a", { href: "#plan" }, "افتح الباقة")) : "",
      h("details", { class: "diag" }, h("summary", null, "اللي لقيته في الراوتر (أسماء الخانات بس)"),
        h("p", { class: "hint" }, "لو ابعتهالنا نقدر ندوّر فيها بنفسنا. مفيهاش أي قيم ولا باسوردات."), pre,
        h("button", { class: "btn small", onclick: async () => { try { await navigator.clipboard.writeText(pre.textContent); toast("اتنسخت", "ok"); } catch { toast("مقدرتش أنسخ. حدد النص وانسخه بإيدك", "bad"); } } }, "انسخ")));
  }) }, [ic("activity"), "دوّر في كل صفحات الراوتر"]);
  return h("div", { class: "card", style: "margin-top:16px" },
    h("h3", null, [ic("activity"), "دوّر على عداد مستخبي"]),
    h("p", { class: "muted", style: "margin-top:0" }, "مفيش موقع ولا برنامج يقدر يشوف استهلاك جهاز تاني من برة، لازم الراوتر هو اللي يعدّ. بس راوترات كتير بتعدّ في صفحات مش ظاهرة في القوايم، لكل جهاز أو لكل كابل وواي فاي. الزرار ده بيقرا كل صفحات الراوتر (قراية بس، مش بيغيّر حاجة) ويدوّر على أي عداد."),
    h("div", { class: "form-actions" }, run), prog, out);
}

/* ---------- how much each device used (today / this month) ----------
 * Same counting as the caps above (capTick, rpDevUse): only routers that keep a byte counter per device can show it;
 * the deep scan can find such counters on other pages, or per port / Wi-Fi network instead. */
TOOLS.usage = async (main) => {
  const head = pageHead("استهلاك الأجهزة", "كل جهاز صرف قد إيه من الباقة");
  let devs = await capDevices();
  const ifc = ifSrc() ? ifUsageCard() : null;
  if (ifc) ifTick().then(() => ifc.paint()).catch(() => {});
  if (!devs.some(hasBytes)) {
    main.replaceChildren(head, ifc ? ifc.el : capNoCount(devs), !DRV && !ifc ? scanCard() : "");
    if (ifc) autoTimer = setInterval(async () => {
      if (!currentView || currentView.name !== "usage") return;
      try { await ifTick(); ifc.paint(); } catch {}
    }, 30000);
    return;
  }
  let u = (await capTick(devs)) || lsGet("rpDevUse", { devs: {} });
  let span = lsGet("rpUsageSpan", "month");
  const today = () => new Date().toDateString();
  const usedOf = (e) => !e ? 0 : span === "day" ? (e.day === today() ? e.dayUsed || 0 : 0) : e.used || 0;
  const gb = (b) => { const g = b / GIB; return g >= 100 ? g.toFixed(0) : g >= 10 ? g.toFixed(1) : g.toFixed(2); };
  const listEl = h("div", { class: "devices" });
  const totalEl = h("b", { class: "num" }), countEl = h("span"), sinceEl = h("span", { class: "muted" });
  const tabs = h("div", { class: "seg" });
  function paintTabs() {
    tabs.replaceChildren(...[["day", "النهارده"], ["month", "الشهر ده"]].map(([k, t]) =>
      h("button", { class: "btn small" + (span === k ? " primary" : ""), onclick: () => { span = k; lsSet("rpUsageSpan", k); paint(); } }, t)));
  }
  function paint() {
    paintTabs();
    const byMac = new Map(devs.filter((d) => d.mac).map((d) => [d.mac, d]));
    const rows = Object.entries(u.devs || {}).map(([mac, e]) => ({ mac, e, d: byMac.get(mac), used: usedOf(e) }))
      .filter((r) => r.used > 0 || (r.d && r.d.online !== false));
    rows.sort((a, b) => b.used - a.used);
    const total = rows.reduce((s, r) => s + r.used, 0), top = Math.max(1, ...rows.map((r) => r.used));
    totalEl.textContent = gb(total) + " جيجا";
    countEl.textContent = rows.length + " جهاز";
    sinceEl.textContent = u.since ? "اللوحة بتعدّ من " + new Date(Math.max(u.since, planCycle(capDay()).start.getTime())).toLocaleDateString(PREF.lang === "en" ? "en-GB" : "ar-EG") : "";
    swapList(listEl, rows.length ? rows.map(({ mac, e, d, used }) => {
      const name = (d && d.name) || e.name || mac;
      const pct = total ? Math.round((used / total) * 100) : 0;
      return h("div", { class: "device cap-row", "data-key": mac },
        h("div", { class: "ico" }, devIcon({ host: name, conn: (d && d.conn) || "" })),
        h("div", { class: "cap-main" },
          h("div", { class: "name" }, name, !d || d.online === false ? h("span", { class: "badge" }, "مش متصل") : null),
          h("div", { class: "meta" }, h("span", null, h("b", { class: "num" }, gb(used)), " جيجا"), h("span", null, pct + "% من الاستهلاك"),
            d && !hasBytes(d) && d.online !== false ? h("span", null, "الراوتر مش بيعدّ للجهاز ده") : null),
          planBar({ pct: (used / top) * 100 })));
    }) : [h("div", { class: "empty", "data-key": "none" }, "لسه مفيش استهلاك متسجل. سيب اللوحة مفتوحة شوية وارجع.")]);
  }
  main.replaceChildren(head,
    h("div", { class: "card" },
      h("h3", null, [ic("chart"), "الاستهلاك"], h("span", { class: "sp" }, tabs)),
      h("div", { class: "plan-facts" }, h("span", null, "المجموع: ", totalEl), countEl, sinceEl),
      listEl,
      h("p", { class: "hint" }, "الراوتر بيعدّ لكل جهاز، واللوحة بتجمع العداد ده. لو قفلت اللوحة العد بيكمّل على الراوتر وبيتحسب لما تفتحها، إلا لو الراوتر اتعمله ريستارت. أول مرة اللوحة تشوف جهاز بتبدأ تعدّ له من اللحظة دي، فأرقام أول يوم ممكن تبقى أقل من الحقيقة.")),
    ifc ? ifc.el : "",
    h("div", { class: "quick-links", style: "margin-top:12px" }, h("a", { class: "btn", href: "#caps" }, [ic("pie"), "حط حد استهلاك لجهاز"])));
  paint();
  autoTimer = setInterval(async () => {
    if (!currentView || currentView.name !== "usage") return;
    try { devs = await capDevices(); const nu = await capTick(devs); if (nu) u = nu; paint(); if (ifc) { await ifTick(); ifc.paint(); } } catch {}
  }, 30000);
};

/* ---------- light / dark and Arabic / English ---------- */
const PREF = { theme: lsGet("rpTheme", "dark"), lang: lsGet("rpLang", "ar") };
function applyTheme() {
  document.documentElement.dataset.theme = PREF.theme;
  const b = $("#themeBtn"); if (b) b.innerHTML = svgOf(PREF.theme === "light" ? "moon" : "sun");
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = PREF.theme === "light" ? "#f4f5f9" : "#0c0e13";
}
const ME = document.currentScript && document.currentScript.src;
// orig: the Arabic a text node had before we translated it; mine: what we last wrote into it (so our own writes,
// which the observer also sees, are not translated again and again)
const I18N = { dict: null, re: null, orig: new WeakMap(), mine: new WeakMap(), attrs: new WeakMap(), obs: null };
const AR = /[؀-ۿ]/;
function trString(s) {
  if (!I18N.dict || !AR.test(s)) return s;
  const t = s.trim();
  if (I18N.dict[t] !== undefined) return s.replace(t, I18N.dict[t]);
  return s.replace(I18N.re, (m) => I18N.dict[m]);
}
const skipTr = (el) => !!(el && el.closest && el.closest("[data-notr],script,style,textarea"));
function trTree(root) {
  if (root.nodeType === 3) {
    const v = root.nodeValue;
    if (I18N.mine.has(root)) {
      if (I18N.mine.get(root) === v) return;           // our own write
      I18N.orig.delete(root); I18N.mine.delete(root);  // the page changed it since: forget the old Arabic
    }
    if (!AR.test(v) || skipTr(root.parentElement)) return;
    const t = trString(v);
    I18N.orig.set(root, v); I18N.mine.set(root, t);
    if (t !== v) root.nodeValue = t;
    return;
  }
  if (root.nodeType !== 1 || skipTr(root)) return;
  const els = [root, ...root.querySelectorAll("[placeholder],[title],[aria-label]")];
  for (const el of els) for (const a of ["placeholder", "title", "aria-label"]) {
    const v = el.getAttribute(a);
    if (v && AR.test(v) && !skipTr(el)) {
      const t = trString(v);
      if (t === v) continue;
      const o = I18N.attrs.get(el) || {}; o[a] = v; I18N.attrs.set(el, o); el.setAttribute(a, t);
    }
  }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) trTree(n);
}
function untrTree(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (I18N.orig.has(n) && I18N.mine.get(n) === n.nodeValue && n.nodeValue !== I18N.orig.get(n)) n.nodeValue = I18N.orig.get(n);
    I18N.orig.delete(n); I18N.mine.delete(n);
  }
  for (const el of root.querySelectorAll("*")) { const o = I18N.attrs.get(el); if (o) { for (const [a, v] of Object.entries(o)) el.setAttribute(a, v); I18N.attrs.delete(el); } }
}
async function loadEn() {
  if (I18N.dict) return;
  await new Promise((ok, bad) => {
    if (window.RP_EN) return ok();
    const s = document.createElement("script");
    s.src = new URL("en.js", ME || location.href).href + "?v=" + Date.now();
    s.onload = ok; s.onerror = () => bad(new Error("Couldn't load the English texts. Check the internet and try again."));
    document.head.appendChild(s);
  });
  I18N.dict = window.RP_EN;
  const keys = Object.keys(I18N.dict).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  I18N.re = new RegExp("(?<![\\u0600-\\u06FF])(?:" + keys.join("|") + ")(?![\\u0600-\\u06FF])", "g");
}
async function applyLang() {
  const en = PREF.lang === "en";
  document.documentElement.lang = en ? "en" : "ar";
  document.documentElement.dir = en ? "ltr" : "rtl";
  $$(".lang-btn").forEach((b) => { b.textContent = en ? "ع" : "EN"; b.title = en ? "العربي" : "English"; });
  if (en) {
    try { await loadEn(); } catch (e) { PREF.lang = "ar"; lsSet("rpLang", "ar"); document.documentElement.dir = "rtl"; toast(e.message, "bad"); return; }
    trTree(document.body); document.title = trString(document.title);
    if (!I18N.obs) {
      I18N.obs = new MutationObserver((ms) => { if (PREF.lang !== "en") return; for (const m of ms) { if (m.type === "characterData") trTree(m.target); else m.addedNodes.forEach(trTree); } });
      I18N.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  } else {
    untrTree(document.body);
    document.title = "لوحة الراوتر";
  }
  $$(".lang-btn").forEach((b) => { b.textContent = en ? "ع" : "EN"; });
}

/* ================= boot ================= */
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#loginBtn"), err = $("#loginErr");
  const auto = autoLoginTry; autoLoginTry = false;
  err.classList.add("hidden");
  btn.disabled = true; btn.textContent = "جاري الدخول…";
  const u = $("#lUser").value, p = $("#lPass").value, router = $("#lRouter").value.trim();
  try {
    let r;
    try {
      r = await apiFetch("login", { username: u, password: p, router });
    } catch { throw new Error(NO_HELPER); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "مقدرتش أدخل");
    setToken(j.token);
    lsSet("rpRemember", $("#lRemember").checked ? { u, p, router } : null);
    if (!$("#lRemember").checked) $("#lPass").value = "";
    autoLoginDone = false;   // the next time the session runs out, log in again by itself
    $("#routerPill").textContent = "الراوتر " + $("#lRouter").value.trim();
    showApp();
  } catch (ex) {
    if (ex.message === NO_HELPER) { showNoHelper(); return; }
    err.textContent = ex.message + (auto ? " (الدخول التلقائي بالباسورد المحفوظ منفعش. اتأكد منه ودوس دخول.)" : "");
    err.classList.remove("hidden");
    if (auto) setTimeout(() => $("#lPass").focus(), 50);
  } finally { btn.disabled = false; btn.textContent = "دخول"; }
});
$("#lRouter").addEventListener("input", () => { $("#routerShow").textContent = $("#lRouter").value.trim() || "192.168.1.1"; });
$$("[data-eye]").forEach((b) => b.addEventListener("click", () => { const i = document.getElementById(b.dataset.eye); i.type = i.type === "password" ? "text" : "password"; }));
$$(".side a").forEach((a) => a.addEventListener("click", () => { location.hash = "#" + a.dataset.view; }));
$("#menuBtn").addEventListener("click", () => { $("#side").classList.toggle("open"); $("#scrim").classList.toggle("open"); });
$("#scrim").addEventListener("click", () => { $("#side").classList.remove("open"); $("#scrim").classList.remove("open"); });
// collapsible menu: icons only, the name shows on hover (aria-label doubles as the tooltip text, and gets translated)
function setMini(v) {
  document.documentElement.classList.toggle("side-mini", v);
  lsSet("rpSideMini", v);
  const b = $("#collapseBtn"), t = v ? "كبّر القائمة" : "تصغير القائمة";
  b.title = t; b.setAttribute("aria-label", t);
  setTimeout(moveInd, 240);   // after the width transition
}
$("#collapseBtn").addEventListener("click", () => setMini(!document.documentElement.classList.contains("side-mini")));
window.addEventListener("resize", () => moveInd());
$("#side").addEventListener("transitionend", (e) => { if (e.target.id === "side") moveInd(); });
$("#refreshBtn").addEventListener("click", route);
$("#logoutBtn").addEventListener("click", async () => { try { await call("logout"); } catch {} setToken(""); autoLoginDone = true; showLogin("خرجت. الراوتر بقى فاضي تقدر تدخله من أي مكان."); });
// unticking forgets the saved login right away
$("#lRemember").addEventListener("change", (e) => {
  $("#rememberNote").classList.toggle("hidden", !e.target.checked);
  if (!e.target.checked) { lsSet("rpRemember", null); toast("الباسورد المحفوظ اتمسح", "ok"); }
});
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") { /* keep modal: explicit buttons only */ } });
window.addEventListener("hashchange", () => { if (!$("#app").classList.contains("hidden")) route(); });

if (HOSTED && !VIA_PHONE_LINK) $("#hostedHint").classList.remove("hidden");
if (DIRECT) { $("#routerBox").classList.add("hidden"); $("#lRouter").value = location.host; document.title = "لوحة الراوتر"; }
/* Refresh lock: the panel lives inside the router's page, so a real reload brings the router's own page back.
 * F5 / Ctrl+R only refresh the panel's data, pull-to-refresh is off, and any other reload asks first. */
if (DIRECT) {
  document.documentElement.style.overscrollBehaviorY = "none";
  document.body.style.overscrollBehaviorY = "none";
  window.addEventListener("keydown", (e) => {
    const k = (e.key || "").toLowerCase();
    if (k === "f5" || ((e.ctrlKey || e.metaKey) && k === "r")) {
      e.preventDefault();
      if (!$("#app").classList.contains("hidden")) { route(); toast("اتحدثت"); }
    }
  }, true);
  window.addEventListener("beforeunload", (e) => {
    if (window.__rpLeave) return;
    e.preventDefault(); e.returnValue = "";
  });
}
function leaveToRouter() { window.__rpLeave = true; location.reload(); }
if (DIRECT && FAMILY !== "zte" && DRIVERS[FAMILY]) {
  DRV = DRIVERS[FAMILY];
  for (const k of Object.keys(VIEWS)) delete VIEWS[k];
  Object.assign(VIEWS, SIMPLE);
  document.body.classList.add("simple");
  if (!DRV.wifi) { const a = $('.side a[data-view="wifi"]'); if (a) a.classList.add("full-only"); }
  $("#side a[data-view=devices]").lastChild.textContent = "الأجهزة";
  $("#side a[data-view=system]").lastChild.textContent = "الصيانة";
}
Object.assign(VIEWS, TOOLS);
if (DRV && (DRV.usage || DRV.sms || DRV.ussd)) document.body.classList.add("mobile");
else $("#side a[data-view=plan]").lastChild.textContent = "الباقة";   // landline: no SIM, so no messages
// device caps keep counting on every page, not only on their own (that one refreshes itself every 30 s)
setInterval(() => {
  // runs when there are caps, or when this router has per-device counters (the usage page keeps counting)
  if ($("#app").classList.contains("hidden") || (!Object.keys(capConf()).length && !Object.keys(lsGet("rpDevUse", {}).devs || {}).length)) return;
  if (currentView && (currentView.name === "caps" || currentView.name === "usage")) return;
  capTick().catch(() => {});
}, 60000);
// per cable / Wi-Fi counters (found by the deep scan) keep counting on every page too
setInterval(() => {
  if ($("#app").classList.contains("hidden") || !ifSrc() || (currentView && currentView.name === "usage")) return;
  ifTick().catch(() => {});
}, 60000);
// automatic landline tracking keeps counting on every page too (the plan page refreshes itself every 30 s)
setInterval(() => {
  if ($("#app").classList.contains("hidden") || !landAuto() || (currentView && currentView.name === "plan")) return;
  landAutoTick().catch(() => {});
}, 60000);
$$(".side a").forEach((a) => a.setAttribute("aria-label", a.textContent.trim()));
setMini(!!lsGet("rpSideMini", false));
applyTheme();
$("#themeBtn").addEventListener("click", () => { PREF.theme = PREF.theme === "light" ? "dark" : "light"; lsSet("rpTheme", PREF.theme); applyTheme(); if (currentView && currentView.name === "home") route(); });
$$(".lang-btn").forEach((b) => b.addEventListener("click", () => { PREF.lang = PREF.lang === "en" ? "ar" : "en"; lsSet("rpLang", PREF.lang); applyLang(); }));
if (PREF.lang === "en") applyLang();
// the username differs by ISP firmware on the same router
$("#lUser").parentElement.insertAdjacentElement("afterend", h("div", { class: "user-hint" }, "اسم المستخدم غالبًا: ",
  [["وي", "admin"], ["فودافون", "vodafone"], ["أورنج واتصالات", "user"]].map(([isp, u]) => h("span", null, isp + " ", h("bdi", null, u)))));
(async () => {
  // Chrome may be waiting for "Allow access to local network" - say so instead of a blank page
  const waitTimer = HOSTED && !VIA_PHONE_LINK ? setTimeout(() => showLogin("كروم بيسألك فوق جنب العنوان إذا كنت تسمح للموقع يوصل للأجهزة على شبكتك. اختار Allow."), 1500) : null;
  try {
    const r = await apiFetch("status", {});
    clearTimeout(waitTimer);
    const j = await r.json();
    if (!j.loggedIn) setToken("");
    $("#verHint").textContent = DRV ? DRV.name + (DRV.beta ? " · دعم تجريبي" : "") : DIRECT ? "شغالة من جوه صفحة الراوتر، من غير أي برنامج" : "نسخة البرنامج على الكمبيوتر: " + (j.version || "قديمة (قبل 1.4)");
    if (j.router) {
      $("#routerPill").textContent = "الراوتر " + j.router;
      $("#lRouter").value = j.router; $("#routerShow").textContent = j.router;
    }
    if (j.loggedIn) showApp(); else showLogin();
  } catch { clearTimeout(waitTimer); showNoHelper(); }
})();
})();

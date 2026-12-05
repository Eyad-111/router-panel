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

const ICONS = {
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  devices: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="14" height="10" rx="2"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1.5"/></svg>',
  block: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></svg>',
  wifi: '<svg viewBox="0 0 24 24"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1"/></svg>',
  eye: '<svg viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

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
    card.append(
      h("h3", null, title),
      text ? h("p", { class: "muted", style: "margin:0 0 12px" }, text) : null,
      typeToConfirm ? h("label", null, `اكتب "${typeToConfirm}" للتأكيد`, input) : null,
      h("div", { class: "form-actions" }, okBtn, h("button", { class: "btn ghost", onclick: () => close(false) }, "إلغاء"))
    );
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

function pwInput(value, attrs = {}) {
  const inp = h("input", Object.assign({ type: "password", value: value ?? "", autocomplete: "off", class: "ltr-in" }, attrs));
  const eye = h("button", { type: "button", class: "eye", "aria-label": "إظهار", html: ICONS.eye, onclick: () => { inp.type = inp.type === "password" ? "text" : "password"; } });
  const wrap = h("div", { class: "pw" }, inp, eye);
  wrap.input = inp;
  return wrap;
}

async function busy(btn, fn) {
  const old = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "جاري التنفيذ…"; }
  try { return await fn(); }
  catch (e) { if (e.message !== "login") toast(e.message || String(e), "bad"); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = old; } }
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
    if (!names || !names.length) {
      names = [];
      for (const m of html.matchAll(/common_page\/(\w+?)_lua\.lua(\?[\w=&\-]*)?/g)) {
        const pairs = (m[2] || "").replace(/^\?/, "").split("&").filter((p) => /^\w+=[\w\-]+$/.test(p));
        const n = m[1] + (pairs.length ? "?" + pairs.join("&") : "");
        if (!names.includes(n) && !SKIP_LUAS.test(m[1])) names.push(n);
      }
    }
    const out = {};
    for (const n of names) {
      try { out[n] = await getLua(n); }
      catch (e) { if (e instanceof Lost) throw e; out[n] = { status: "ERROR", error: e.message, objs: {} }; }
    }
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

function showLogin(msg) {
  $("#app").classList.add("hidden");
  $("#login").classList.remove("hidden");
  const e = $("#loginErr");
  if (msg) { e.textContent = msg; e.classList.remove("hidden"); } else e.classList.add("hidden");
  clearInterval(autoTimer);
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
  if (/iphone|android|galaxy|redmi|realme|oppo|vivo|xiaomi|huawei|honor|nokia|phone|samsung|poco|infinix|tecno/.test(n)) return "📱";
  if (/ipad|tab/.test(n)) return "📲";
  if (/tv|bravia|roku|chromecast|firestick|shield/.test(n)) return "📺";
  if (/desktop|laptop|pc|macbook|imac|win|thinkpad|lenovo|dell|hp-|asus/.test(n)) return "💻";
  if (/ps4|ps5|playstation|xbox|nintendo/.test(n)) return "🎮";
  if (/printer|epson|canon|brother/.test(n)) return "🖨️";
  if (d.conn && /كابل/.test(d.conn)) return "🖥️";
  return "📡";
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
  const mbps = (k) => (k ? (Number(k) / 1000).toFixed(1) : "—");
  const ssidOn = net.ssids.filter((s) => s.Enable === "1");

  const hr = new Date().getHours();
  const hello = hr < 12 ? "صباح الخير" : hr < 18 ? "أهلاً بيك" : "مساء الخير";
  const statCard = (c, icon, ...kids) => h("div", { class: "card stat " + c }, h("span", { class: "stat-ico", html: icon }), ...kids);
  main.replaceChildren(
    pageHead(hello + " 👋", "ملخص الراوتر في لمحة"),
    h("div", { class: "grid cols-4" },
      statCard("c1", ICONS.globe, h("span", { class: "label" }, "الإنترنت"),
        h("span", { class: "value row" }, h("span", { class: "dot " + (up ? "ok" : "bad") }), up ? "متصل" : "مش متصل"),
        h("span", { class: "sub" }, `تحميل ${mbps(line.Downstream_current_rate)} / رفع ${mbps(line.Upstream_current_rate)} ميجا`),
        wan && wan.IPAddress ? h("span", { class: "sub" }, "IP خارجي: ", h("span", { class: "mono" }, wan.IPAddress)) : null),
      statCard("c2", ICONS.devices, h("span", { class: "label" }, "أجهزة متصلة دلوقتي"),
        countUp(h("span", { class: "value" }, online.length)),
        h("span", { class: "sub" }, `${online.filter((d) => d.wifi).length} واي فاي · ${online.filter((d) => !d.wifi).length} كابل`)),
      statCard("c3", ICONS.block, h("span", { class: "label" }, "أجهزة محظورة"),
        countUp(h("span", { class: "value" }, net.list.filter((d) => d.blocked || d.kicked).length)),
        h("span", { class: "sub" }, `${net.list.filter((d) => d.scheduled).length} عليهم مواعيد`)),
      statCard("c4", ICONS.wifi, h("span", { class: "label" }, "شبكات الواي فاي"),
        h("span", { class: "value", style: "font-size:18px" }, [...new Set(ssidOn.map((s) => s.ESSID))].join(" · ") || "مقفولة"),
        h("span", { class: "sub" }, `${ssidOn.length} شغالة`))
    ),
    h("div", { class: "grid cols-2", style: "margin-top:16px" },
      h("div", { class: "card" },
        h("h3", null, "المتصلين دلوقتي", h("a", { class: "btn small sp", href: "#devices" }, "كل الأجهزة")),
        online.length ? h("div", { class: "devices" }, online.slice(0, 6).map((d) => miniDevice(d))) : h("div", { class: "empty" }, "مفيش أجهزة متصلة")),
      h("div", { class: "card" },
        h("h3", null, "اختصارات"),
        h("div", { class: "quick-links" },
          h("a", { class: "btn", href: "#devices" }, "🚫 احظر جهاز"),
          h("a", { class: "btn", href: "#wifi" }, "🔑 غيّر باسورد الواي فاي"),
          h("a", { class: "btn", href: "#schedule" }, "⏰ مواعيد النت للأطفال"),
          h("a", { class: "btn", href: "#ports" }, "🔀 افتح بورت"),
          h("button", { class: "btn danger-ghost", onclick: (e) => doReboot(e.currentTarget) }, "🔄 إعادة تشغيل الراوتر")))
    )
  );
};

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
    listBox.replaceChildren(...(on.length ? on.map(deviceRow) : [h("div", { class: "empty" }, "مفيش أجهزة متصلة")]));
    offBox.replaceChildren(...(off.length ? off.map(deviceRow) : [h("div", { class: "empty" }, "مفيش")]));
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
    return h("div", { class: "device" + (d.blocked || d.kicked ? " blocked" : "") },
      h("div", { class: "ico" }, devIcon(d)),
      h("div", null,
        h("div", { class: "name" }, d.name,
          h("button", { class: "rename", title: "سمّي الجهاز", onclick: async () => {
            const v = await formBox({ title: "اسم الجهاز", text: "الاسم ده بيتحفظ في المتصفح ده بس عشان تعرف الأجهزة.", fields: [{ name: "n", label: "الاسم", value: aliases()[d.mac] || d.host }] });
            if (v) { setAlias(d.mac, v.n); d.name = v.n || d.host || "جهاز بدون اسم"; paint(); }
          } }, "✎"), badges),
        h("div", { class: "meta" },
          d.ip ? h("span", { class: "mono" }, d.ip) : null, h("span", { class: "mono" }, d.mac),
          d.conn ? h("span", null, d.conn) : null, d.host && d.host !== d.name ? h("span", null, d.host) : null)),
      h("div", { class: "acts" }, acts));
  }

  main.replaceChildren(
    pageHead("الأجهزة والحظر", "شوف مين متصل، واقطع النت أو اطرد أي جهاز بضغطة",
      h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, refresh) }, "⟳ تحديث")),
    h("div", { class: "card" },
      h("h3", null, "🚫 حظر سريع بالـ IP أو الـ MAC"),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:220px" }, quick), quickBtn),
      h("p", { class: "hint", style: "margin-top:8px" }, "الحظر بيتعمل على الـ MAC بتاع الجهاز، فحتى لو الـ IP بتاعه اتغير هيفضل محظور.")),
    h("div", { class: "card" },
      h("h3", null, "🟢 متصلين دلوقتي"),
      h("div", { style: "margin-bottom:12px" }, filter), listBox),
    h("div", { class: "card" }, h("h3", null, "⚪ أجهزة مش متصلة عليها قواعد"), offBox),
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
    const pw = pwInput(psk.KeyPassphrase || "", { maxlength: "63" });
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
      ], "اتحفظت إعدادات الشبكة ✅");
      ap.ESSID = ess; psk.KeyPassphrase = key;
    }) }, "حفظ");
    return h("div", { class: "card" },
      h("h3", null, "📶 ", ap.ESSID || ap.Alias, h("span", { class: "badge sp" }, ap.Alias), h("span", { class: "badge pri" }, secLabel(ap))),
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
          await write(P, "Localnet_WlanBasicAd_WlanBasicAdConf", "Apply", keys.filter((k) => k in v).map((k) => [k, v[k]]), "اتحفظ ✅");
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
    ], "اتضافت المواعيد ✅");
    route();
  }) }, "إضافة");

  main.replaceChildren(
    pageHead("مواعيد النت", "اقطع النت عن جهاز في أوقات معينة، زي وقت النوم أو المذاكرة"),
    h("div", { class: "card" }, h("h3", null, "القواعد الحالية"), table),
    h("div", { class: "card" }, h("h3", null, "➕ قاعدة جديدة: النت يتقطع في الوقت ده"),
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
    h("div", { class: "card" }, h("h3", null, "📌 أجهزة ليها IP ثابت"), staticRows,
      h("div", { class: "form-grid", style: "margin-top:14px" }, h("label", null, "اختار جهاز", pick), h("label", null, "الاسم (إنجليزي)", sName), h("label", null, "MAC", sMac), h("label", null, "IP", sIp)),
      h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
        if (!isMac(sMac.value)) throw new Error("الـ MAC مكتوب غلط"); if (!isIp(sIp.value)) throw new Error("الـ IP مكتوب غلط");
        await write(P, "Localnet_LanMgrIpv4_DHCPStaticRule", "Apply", [["_InstID", "-1"], ["MACAddr", normMac(sMac.value)], ["IPAddr", sIp.value.trim()], ["Name", routerName(sName.value, sMac.value)]], "اتثبت ✅");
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
      ["InternalPort", String(i1)], ["InternalPortEndRange", String(i2)]], "البورت اتفتح ✅");
    route();
  }) }, "افتح البورت");

  main.replaceChildren(
    pageHead("فتح البورتات", "وجّه بورت من النت لجهاز في البيت (كاميرات، سيرفر ألعاب…)"),
    h("div", { class: "card" }, h("h3", null, "البورتات المفتوحة"), list),
    h("div", { class: "card" }, h("h3", null, "➕ فتح بورت جديد"), hostsList,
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
      h("button", { class: "btn", onclick: route }, "⟳ تحديث")),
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
  modal((card) => card.append(h("h3", null, "⏳ لحظة"), h("p", { class: "muted" }, msg), spinner()));
  setTimeout(() => { $("#modal").classList.add("hidden"); showLogin("لو الراوتر رجع، سجل دخول تاني."); }, 100000);
}

VIEWS.system = async (main) => {
  const acc = objs(await read("ManagDiag_AccountManag", ["accountManag"]), "accountManag")[0];
  const lt = objs(await read("ManagDiag_LoginTimeout", ["ManagDiag_LoginTimeout"]), "ManagDiag_LoginTimeout")[0];
  const fw = await read("Internet_Security_Firewall", ["FirewallConf"]);
  const fwInst = objs(fw, "FirewallConf")[0];

  const oldPw = pwInput(""), newPw = pwInput(""), newPw2 = pwInput("");
  const accCard = acc ? h("div", { class: "card" }, h("h3", null, "🔐 باسورد دخول الراوتر"),
    h("div", { class: "form-grid" }, h("label", null, "اسم المستخدم", h("input", { value: acc.Username, disabled: true })),
      h("label", null, "الباسورد الحالي", oldPw), h("label", null, "الباسورد الجديد", newPw), h("label", null, "تأكيد الجديد", newPw2)),
    h("div", { class: "form-actions" }, h("button", { class: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      const a = oldPw.input.value, b = newPw.input.value;
      if (!a) throw new Error("اكتب الباسورد الحالي");
      if (b.length < 8) throw new Error("الباسورد الجديد لازم 8 حروف على الأقل");
      if (b !== newPw2.input.value) throw new Error("الباسورد الجديد مش زي التأكيد");
      if (/[^\x21-\x7e]/.test(b)) throw new Error("استخدم حروف إنجليزي وأرقام ورموز بس");
      await write("ManagDiag_AccountManag", "accountManag", "Apply", [["_InstID", acc._InstID], ["Right", acc.Right], ["Username", acc.Username], ["Password", a], ["NewPassword", b]], "الباسورد اتغير ✅ استخدمه المرة الجاية");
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
    ? h("div", { class: "hint" }, `✅ IP الكمبيوتر (${links.lanIp}) متثبت، فاللينك مش هيتغير.`)
    : h("div", { class: "row", style: "margin-top:6px" },
        h("span", { class: "hint" }, `⚠️ IP الكمبيوتر (${links.lanIp}) ممكن يتغير، ولو اتغير لينك الموبايل هيبطل. ثبّته مرة واحدة:`),
        h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => { if (await pinIp(pcDev)) route(); }) }, "ثبّت IP الكمبيوتر"));
  const phoneCard = links.lan ? h("div", { class: "card" }, h("h3", null, "📲 افتح اللوحة من الموبايل"),
    links.phone ? linkRow("لينك الموبايل (نفس موقع GitHub):", links.phone,
      "ابعته لموبايلك وافتحه وانت على واي فاي البيت، وضيفه على الشاشة الرئيسية. أول مرة هيطلب منك تفتح رابط تاني وتدوس Advanced وبعدين Proceed، مرة واحدة بس.") : null,
    linkRow(links.phone ? "أو افتح البرنامج على طول:" : "وانت على واي فاي البيت افتح:", links.lan, "الكمبيوتر لازم يكون شغال والبرنامج الصغير شغال عليه."),
    pinRow) : null;

  main.replaceChildren(
    pageHead("الصيانة والأمان"),
    phoneCard,
    h("div", { class: "grid cols-2" },
      h("div", { class: "card" }, h("h3", null, "🔄 إعادة التشغيل"), h("p", { class: "muted" }, "بيحل مشاكل كتير لما النت يبقى بطيء أو بيقطع."),
        h("button", { class: "btn danger", onclick: (e) => doReboot(e.currentTarget) }, "إعادة تشغيل الراوتر")),
      h("div", { class: "card" }, h("h3", null, "⚠️ ضبط المصنع"), h("p", { class: "muted" }, "بيمسح كل الإعدادات، وهتحتاج تظبط النت والواي فاي من الأول."),
        h("button", { class: "btn danger-ghost", onclick: async (e) => {
          if (!(await confirmBox({ title: "ضبط المصنع؟", text: "كل حاجة هتتمسح: باسورد الواي فاي، الحظر، البورتات، وإعدادات النت. مفيش رجوع.", ok: "امسح كل حاجة", danger: true, typeToConfirm: "امسح" }))) return;
          await busy(e.currentTarget, async () => { await write("ManagDiag_DeviceManag", "deviceManag", "Reset", []); rebootWait("الراوتر بيرجع لإعدادات المصنع… ده بياخد كام دقيقة. بعدها ادخل بالباسورد اللي على ضهر الراوتر."); });
        } }, "رجّع الراوتر لضبط المصنع"))),
    accCard,
    lt ? h("div", { class: "card" }, h("h3", null, "⏱️ الخروج التلقائي من صفحة الراوتر"),
      h("p", { class: "muted" }, "اللوحة دي بتفضل داخلة طول ما هي مفتوحة، فالإعداد ده بيفرق بس في صفحة الراوتر الأصلية."),
      smartForm({ page: "ManagDiag_LoginTimeout", lua: "ManagDiag_LoginTimeout", inst: lt, noInstId: true })) : null,
    fwInst ? h("div", { class: "card" }, h("h3", null, "🛡️ الجدار الناري"), smartForm({ page: "Internet_Security_Firewall", lua: "FirewallConf", inst: fwInst })) : null,
    h("div", { class: "card" }, h("h3", null, "أدوات تانية"),
      h("div", { class: "row" }, [["Internet_Security_SecFilter", "فلترة المواقع والـ IP"], ["Internet_Security_LocalServiceCtl", "التحكم في الخدمات"], ["ManagDiag_LogManag", "السجلات"], ["ManagDiag_arpTable", "جدول ARP"], ["ManagDiag_macTable", "جدول MAC"], ["ManagDiag_RemoteManag", "TR-069"], ["ManagDiag_StatusManag", "معلومات الجهاز"]]
        .map(([p, t]) => h("a", { class: "btn", href: "#page/" + p }, t))))
  );
};

/* ---------------- generic: every page of the router ---------------- */
const CATALOG = [
  ["🌐 الإنترنت", [
    ["Internet_AdminInternetStatus_DSL", "حالة الـ DSL"], ["Internet_Dsl", "WAN وإعدادات الخط"], ["Internet_InternetStatus_Internet3GStatus", "3G"],
    ["Internet_QoS_Basic", "QoS عام"], ["Internet_QoS_type", "QoS تصنيف"], ["Internet_QoS_Congestion", "QoS الزحمة"], ["Internet_QoS_speed", "QoS تحديد السرعة"],
    ["Internet_Security_Firewall", "الجدار الناري"], ["Internet_Security_SecFilter", "الفلاتر (مواقع / IP)"], ["Internet_Security_LocalServiceCtl", "التحكم في الخدمات"], ["Internet_Alg", "ALG"],
    ["app_ipmapping_conf", "IP Mapping"], ["Internet_Dmz", "DMZ"], ["Internet_PortForwarding", "Port Forwarding"],
    ["Internet_Parent_Ctrl", "التحكم الأبوي"], ["Internet_Ddns", "DDNS"], ["Internet_sntp", "الوقت SNTP"], ["Internet_PortBinding", "Port Binding"],
    ["Internet_IGMP", "Multicast"], ["Internet_Tunnel_4in6Status", "DSLite"]]],
  ["🏠 الشبكة المحلية", [
    ["Localnet_LocalnetStatusAd", "الحالة والأجهزة"], ["Localnet_WlanBasicAd", "WLAN أساسي"], ["Localnet_WlanAdvanced", "WLAN متقدم (فلتر MAC)"],
    ["Localnet_PublicWifi", "Public WiFi"], ["Localnet_LocalWLAN_WDS", "WDS"], ["Localnet_LocalWLAN_WPS", "WPS"], ["Localnet_WLAN_Radar", "WLAN Radar"],
    ["Localnet_LanMgrIpv4", "LAN و DHCP"], ["Localnet_RouteIpv4", "Routing IPv4"], ["Localnet_RouteIpv6", "Routing IPv6"],
    ["Localnet_ftp", "FTP"], ["Internet_UPnP", "UPnP"], ["Localnet_DMS", "DMS"], ["Localnet_Dns_Server", "DNS"]]],
  ["⚙️ الإدارة والتشخيص", [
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
        card.append(h("details", { class: "obj" }, h("summary", null, "➕ إضافة عنصر جديد"),
          h("div", { class: "body" }, smartForm({ page, lua, inst: tmpl, isNew: true, onDone: route }))));
      }
    }
    blocks.push(card);
  }
  main.replaceChildren(
    pageHead(pageTitle(page), page, h("a", { class: "btn", href: "#all" }, "→ رجوع"), h("button", { class: "btn", onclick: route }, "⟳ تحديث")),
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
    await write(page, lua, "Apply", f, isNew ? "اتضاف ✅" : "اتحفظ ✅");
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
          blocked: false,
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
const GB = (b) => (Number(b) / 1e9).toFixed(1);
const bars = (n) => "▂▄▆█▉".slice(0, Math.max(0, Math.min(5, n))) + " " + n + "/5";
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
        lines: [[gen, plmn.ShortName || plmn.FullName, sig ? "إشارة " + bars(sig) : ""].filter(Boolean).join(" · "),
          used ? "استهلاك الشهر: " + GB(used) + " جيجا" : ""],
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
        lines: [[gen, s.network_provider, sig ? "إشارة " + bars(sig) : ""].filter(Boolean).join(" · "),
          used ? "استهلاك الشهر: " + GB(used) + " جيجا" : ""],
      };
    },
    async devices() {
      await need();
      const w = (await get("station_list")).station_list || [];
      const l = (await get("lan_station_list")).lan_station_list || [];
      const row = (x, wifi) => ({ mac: normMac(x.mac_addr || x.mac || ""), ip: x.ip_addr || x.ip || "", name: x.hostname || x.host_name || "",
        online: true, wifi, conn: wifi ? "واي فاي" : "كابل", blocked: false });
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
    async reboot() {
      const j = await set("REBOOT_DEVICE");
      if (j.result !== undefined && !okRes(j)) throw new Error("الراوتر رفض إعادة التشغيل");
    },
  };
})();

/* ================= simple views (routers other than the new ZTE) =================
 * Built only on the driver interface:
 *   name, login(u,pw), logout(), check(), status() -> {online, ip, down, up, lines}  (kbit/s, any may be missing;
 *   lines: extra short texts for the internet card, e.g. 4G signal and this month's usage)
 *   devices() -> [{mac, ip, name, online, wifi, conn, blocked}]
 *   wifi() -> [{id, band, ssid, enabled, password}]      setWifi(id, {ssid, password, enabled})
 *   reboot()      optional: block(dev), unblock(dev) */
const SIMPLE = {};
const soft = (p) => p.catch((e) => { if (e.message === "login") throw e; return null; });
const kb2mb = (k) => (k ? (Number(k) / 1000).toFixed(1) : "—");
function devName(d) { return aliases()[d.mac] || d.name || "جهاز بدون اسم"; }
function simpleDevice(d, actions) {
  const name = devName(d);
  return h("div", { class: "device" + (d.blocked ? " blocked" : "") },
    h("div", { class: "ico" }, devIcon({ host: name, conn: d.conn || "" })),
    h("div", null,
      h("div", { class: "name" }, name, d.blocked ? h("span", { class: "badge bad" }, "محظور") : null,
        h("button", { class: "rename", title: "سمّي الجهاز", onclick: async () => {
          const v = await formBox({ title: "اسم الجهاز", text: "الاسم ده بيتحفظ في المتصفح ده بس عشان تعرف الأجهزة.", fields: [{ name: "n", label: "الاسم", value: name }] });
          if (v) { setAlias(d.mac, v.n); route(); }
        } }, "✎")),
      h("div", { class: "meta" }, d.ip ? h("span", { class: "mono" }, d.ip) : null, d.mac ? h("span", { class: "mono" }, d.mac) : null,
        d.conn ? h("span", null, d.conn) : null)),
    h("div", { class: "acts" }, actions || []));
}

SIMPLE.home = async (main) => {
  const st = DRV.status ? await soft(dcall(() => DRV.status())) : null;
  const devs = (await soft(dcall(() => DRV.devices()))) || [];
  const wl = DRV.wifi ? (await soft(dcall(() => DRV.wifi()))) || [] : [];
  const online = devs.filter((d) => d.online !== false);
  const hr = new Date().getHours();
  const statCard = (c, icon, ...kids) => h("div", { class: "card stat " + c }, h("span", { class: "stat-ico", html: icon }), ...kids);
  const on = wl.filter((w) => w.enabled);
  main.replaceChildren(
    pageHead((hr < 12 ? "صباح الخير" : hr < 18 ? "أهلاً بيك" : "مساء الخير") + " 👋", "ملخص الراوتر في لمحة"),
    h("div", { class: "grid cols-4" },
      statCard("c1", ICONS.globe, h("span", { class: "label" }, "الإنترنت"),
        st ? h("span", { class: "value row" }, h("span", { class: "dot " + (st.online ? "ok" : "bad") }), st.online ? "متصل" : "مش متصل")
          : h("span", { class: "value", style: "font-size:18px" }, "—"),
        st ? null : h("span", { class: "sub" }, "حالة الخط من صفحة الراوتر الأصلية"),
        st && (st.down || st.up) ? h("span", { class: "sub" }, `تحميل ${kb2mb(st.down)} / رفع ${kb2mb(st.up)} ميجا`) : null,
        st && st.ip ? h("span", { class: "sub" }, "IP خارجي: ", h("span", { class: "mono" }, st.ip)) : null,
        ...(st && st.lines ? st.lines.filter(Boolean).map((l) => h("span", { class: "sub" }, l)) : [])),
      statCard("c2", ICONS.devices, h("span", { class: "label" }, "أجهزة متصلة دلوقتي"),
        countUp(h("span", { class: "value" }, online.length)),
        h("span", { class: "sub" }, `${online.filter((d) => d.wifi).length} واي فاي · ${online.filter((d) => d.wifi === false).length} كابل`)),
      statCard("c3", ICONS.block, h("span", { class: "label" }, "أجهزة محظورة"),
        countUp(h("span", { class: "value" }, devs.filter((d) => d.blocked).length)),
        h("span", { class: "sub" }, DRV.block ? "من صفحة الأجهزة" : "الحظر لسه مش متاح للراوتر ده")),
      statCard("c4", ICONS.wifi, h("span", { class: "label" }, "شبكات الواي فاي"),
        h("span", { class: "value", style: "font-size:18px" }, [...new Set(on.map((w) => w.ssid))].join(" · ") || (wl.length ? "مقفولة" : "—")),
        h("span", { class: "sub" }, DRV.wifi ? `${on.length} شغالة` : "من صفحة الراوتر الأصلية"))),
    h("div", { class: "grid cols-2", style: "margin-top:16px" },
      h("div", { class: "card" },
        h("h3", null, "المتصلين دلوقتي", h("a", { class: "btn small sp", href: "#devices" }, "كل الأجهزة")),
        online.length ? h("div", { class: "devices" }, online.slice(0, 6).map((d) => simpleDevice(d))) : h("div", { class: "empty" }, "مفيش أجهزة متصلة")),
      h("div", { class: "card" },
        h("h3", null, "اختصارات"),
        h("div", { class: "quick-links" },
          h("a", { class: "btn", href: "#devices" }, "📱 الأجهزة المتصلة"),
          DRV.wifi ? h("a", { class: "btn", href: "#wifi" }, DRV.setWifi ? "🔑 غيّر باسورد الواي فاي" : "🔑 اعرف باسورد الواي فاي") : null,
          DRV.reboot ? h("button", { class: "btn danger-ghost", onclick: (e) => simpleReboot(e.currentTarget) }, "🔄 إعادة تشغيل الراوتر") : null,
          h("button", { class: "btn", onclick: leaveToRouter }, "↩️ صفحة الراوتر الأصلية"))))
  );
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
    listBox.replaceChildren(...(on.length ? on.map((d) => simpleDevice(d, actions(d))) : [h("div", { class: "empty" }, "مفيش أجهزة متصلة")]));
    offBox.replaceChildren(...(off.length ? off.map((d) => simpleDevice(d, actions(d))) : [h("div", { class: "empty" }, "مفيش")]));
  }
  main.replaceChildren(
    pageHead("الأجهزة", DRV.block ? "شوف مين متصل، واحظر أي جهاز بضغطة" : "شوف مين متصل بالراوتر",
      h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, refresh) }, "⟳ تحديث")),
    h("div", { class: "card" }, h("h3", null, "🟢 متصلين دلوقتي"), h("div", { style: "margin-bottom:12px" }, filter), listBox),
    DRV.block ? h("div", { class: "card" }, h("h3", null, "⚪ أجهزة محظورة مش متصلة"), offBox) : null,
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
    const pw = pwInput(w.password || "", { minlength: 8, maxlength: 63, readonly: ro });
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
      h("h3", null, "📶 " + (w.band || "واي فاي"), h("span", { class: "badge sp " + (w.enabled ? "ok" : "") }, w.enabled ? "شغالة" : "مقفولة")),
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
      h("div", { class: "card" }, h("h3", null, "ℹ️ الراوتر"),
        h("p", null, "النوع: ", h("b", null, DRV.name)),
        h("p", null, "العنوان: ", h("span", { class: "mono" }, location.host)),
        h("div", { class: "note info" }, "الراوتر ده مدعوم في اللوحة بالأساسيات بس. باقي الإعدادات من صفحة الراوتر الأصلية."),
        DRV.beta ? h("div", { class: "note", style: "margin-top:10px" }, "الدعم ده لسه تجريبي ومتجربش على راوتر حقيقي من النوع ده. لو حاجة مشتغلتش، ابعت صورة الرسالة في صفحة الاقتراحات على GitHub.") : null),
      h("div", { class: "card" }, h("h3", null, "🛠️ أدوات"),
        h("div", { class: "quick-links" },
          DRV.reboot ? h("button", { class: "btn danger-ghost", onclick: (e) => simpleReboot(e.currentTarget) }, "🔄 إعادة تشغيل الراوتر") : null,
          h("button", { class: "btn", onclick: leaveToRouter }, "↩️ افتح صفحة الراوتر الأصلية"))))
  );
};

/* ================= boot ================= */
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#loginBtn"), err = $("#loginErr");
  err.classList.add("hidden");
  btn.disabled = true; btn.textContent = "جاري الدخول…";
  try {
    let r;
    try {
      r = await apiFetch("login", { username: $("#lUser").value, password: $("#lPass").value, router: $("#lRouter").value.trim() });
    } catch { throw new Error(NO_HELPER); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "مقدرتش أدخل");
    setToken(j.token);
    $("#lPass").value = "";
    $("#routerPill").textContent = "الراوتر " + $("#lRouter").value.trim();
    showApp();
  } catch (ex) {
    if (ex.message === NO_HELPER) { showNoHelper(); return; }
    err.textContent = ex.message;
    err.classList.remove("hidden");
  } finally { btn.disabled = false; btn.textContent = "دخول"; }
});
$("#lRouter").addEventListener("input", () => { $("#routerShow").textContent = $("#lRouter").value.trim() || "192.168.1.1"; });
$$("[data-eye]").forEach((b) => b.addEventListener("click", () => { const i = document.getElementById(b.dataset.eye); i.type = i.type === "password" ? "text" : "password"; }));
$$(".side a").forEach((a) => a.addEventListener("click", () => { location.hash = "#" + a.dataset.view; }));
$("#menuBtn").addEventListener("click", () => { $("#side").classList.toggle("open"); $("#scrim").classList.toggle("open"); });
$("#scrim").addEventListener("click", () => { $("#side").classList.remove("open"); $("#scrim").classList.remove("open"); });
$("#refreshBtn").addEventListener("click", route);
$("#logoutBtn").addEventListener("click", async () => { try { await call("logout"); } catch {} setToken(""); showLogin("خرجت. الراوتر بقى فاضي تقدر تدخله من أي مكان."); });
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
      if (!$("#app").classList.contains("hidden")) { route(); toast("⟳ اتحدثت"); }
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

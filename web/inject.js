/* علامة اللوحة (bookmark): بتفتح لوحة الراوتر جوه صفحة الراوتر نفسها.
 * الصفحة بتبقى على عنوان الراوتر، فاللوحة تقدر تكلمه مباشرة من غير أي برنامج على الكمبيوتر.
 * Loaded by the bookmarklet on the router's own page (e.g. https://192.168.1.1). */
(function () {
  // The folder this script was loaded from, so the panel comes from wherever the bookmark points.
  var me = document.currentScript;
  var BASE = me && /\/inject\.js(\?|$)/.test(me.src) ? me.src.replace(/inject\.js.*$/, "") : window.RP_BASE || "https://su2sxw2.github.io/router-panel/web/";
  // Set by the bookmark when the router's page forbids outside files: the panel's files as text (see loader.html).
  var FILES = window.RP_FILES || null;
  var gh = BASE.match(/^https:\/\/([\w-]+)\.github\.io\/([\w.-]+)\//);
  var ISSUES = gh ? "https://github.com/" + gh[1] + "/" + gh[2] + "/issues" : "";
  // A small badge right away, so tapping the bookmark never looks like nothing happened.
  function badge(text, bad) {
    var b = document.getElementById("rpBadge");
    if (!b) {
      b = document.createElement("div"); b.id = "rpBadge"; b.dir = "rtl";
      b.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;border-radius:12px;font:600 15px system-ui,Tahoma,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3);max-width:92vw;text-align:center;line-height:1.7;";
      (document.body || document.documentElement).appendChild(b);
    }
    b.style.background = bad ? "#5a1f24" : "#13161d"; b.style.color = "#fff";
    b.textContent = text;
    if (bad) { b.style.cursor = "pointer"; b.onclick = function () { b.remove(); }; }
    return b;
  }
  if (window.__rpLoading) { badge("📶 اللوحة بتحمّل، استنى ثواني…"); return; }
  if (!/^https?:$/.test(location.protocol) || /(^|\.)github\.io$/.test(location.hostname)) {
    alert("افتح صفحة الراوتر الأول (مثلًا 192.168.1.1)، وبعدين دوس على علامة اللوحة وانت عليها.");
    return;
  }
  badge("📶 بحمّل لوحة الراوتر…");

  /* ---- which router is this? The panel speaks the web interface of newer ZTE routers only. ---- */
  var html = document.documentElement ? document.documentElement.outerHTML : "";
  var title = document.title || "";
  // Which web interface is this? Each supported family has a driver in app.js (window.RP_FAMILY).
  function family() {
    if (/getpage\.lua|logintoken_lua|_sessionTmpToken|common_page\/\w+_lua\.lua/.test(html)) return "zte";   // ZTE, new interface (H188A, H168N v3)
    if (/GetRandCount\.asp|X_HW_Token/.test(html)) return "huawei-ont";                                    // Huawei fiber ONT (HG8145V5, HG8245)
    if (/name=["']csrf_param["']|\/api\/system\/(user_login|HostInfo|deviceinfo)|\/api\/ntwk\//i.test(html)) return "huawei-hg";  // Huawei HG630 V2, HG633, DG8045
    if (/\/api\/webserver\/|SesTokInfo|\/api\/(monitoring|dialup|net)\//i.test(html)) return "huawei-lte";               // Huawei 4G/5G HiLink (B310, B311, B312, B315, B525, B535, B618)
    if (/goform_(get|set)_cmd_process|goform\/goform/i.test(html)) return "zte-4g";                                     // ZTE 4G (MF283, MF286, MF971, MC801A)
    return "";
  }
  // Some 4G routers load their whole page from scripts, so the page text has nothing to go on: ask their API instead.
  function probe() {
    function get(url, re) {
      // some routers never answer unknown URLs: give up after 6 seconds instead of waiting forever
      var slow = new Promise(function (ok) { setTimeout(function () { ok(false); }, 6000); });
      return Promise.race([slow, fetch(url, { credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.ok ? r.text() : ""; })
        .then(function (t) { return re.test(t); }, function () { return false; })]);
    }
    return get("/api/webserver/SesTokInfo", /<TokInfo>|<SesInfo>/i).then(function (lte) {
      if (lte) return "huawei-lte";
      return get("/goform/goform_get_cmd_process?isTest=false&cmd=loginfo&_=" + Date.now(), /"loginfo"/).then(function (z) { return z ? "zte-4g" : ""; });
    });
  }
  var FAMILY = family();
  function modelName() {
    var m = (title + " " + html.slice(0, 200000)).match(/\b(HG\d{3,4}[A-Z]?\d?|DG\d{4}[A-Z]?|EG\d{4}[A-Z]?|HG8\d{3}[A-Z0-9]*|ZXHN\s?[A-Z]\d{3}[A-Z]?|B\d{3}[a-z]?-\d{3}|E5\d{3}[A-Z]?|MF\d{3}[A-Z]?|MC\d{3}[A-Z]?|[HF]\d{3}[A-Z]{0,2}|VN\d{3}(?:-F\d)?|Archer\s?[A-Z]{1,2}\d{2,4}|TD-W\d{4}[A-Z]?|VR\d{3,4})\b/);
    return m ? m[1] : "";
  }
  function brand() {
    if (/huawei|echolife/i.test(html)) return "Huawei";
    if (/tp-?link/i.test(html)) return "TP-Link";
    if (/\bZTE\b|ZXHN/i.test(html)) return "ZTE";
    if (/nokia|alcatel/i.test(html)) return "Nokia";
    if (/d-?link/i.test(html)) return "D-Link";
    return "";
  }
  window.__rpLoading = true;
  (FAMILY ? Promise.resolve(FAMILY) : probe()).then(function (f) {
    FAMILY = f;
    if (FAMILY) return load();
    window.__rpLoading = false;
    var b = document.getElementById("rpBadge"); if (b) b.remove();
    showUnsupported((brand() + " " + modelName()).trim());
  });

  function show(page) {
    // stop the router page's own timers (session-timeout redirects, refreshes)
    var last = setTimeout(function () {}, 0);
    for (var i = 0; i <= last; i++) { clearTimeout(i); clearInterval(i); }
    document.open();
    document.write(page);
    document.close();
  }
  // The panel with its style and code written into the page itself, for routers whose page allows nothing from outside.
  // Replacements go through functions so "$&" and friends in the code stay as they are.
  function inline(F) {
    var code = function (t) { return t.replace(/<\/(script)/gi, "<\\/$1"); };
    return F["index.html"]
      .replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, function () { return ""; })   // would be blocked anyway
      .replace(/<link rel="stylesheet" href="style\.css">/, function () { return "<style>" + F["style.css"].replace(/<\/(style)/gi, "<\\/$1") + "</style>"; })
      .replace('<script src="app.js"></script>', function () {
        return '<script>window.RP_DIRECT=true;window.RP_FAMILY="' + FAMILY + '";window.RP_INLINE=true;window.RP_BASE=' + JSON.stringify(BASE).replace(/</g, "\\u003c") + ';<\/script>' +
          "<script>" + code(F["en.js"]) + "<\/script><script>" + code(F["app.js"]) + "<\/script>";
      });
  }
  function load() {
  if (FILES) { show(inline(FILES)); return; }
  var v = Date.now();
  fetch(BASE + "index.html?v=" + v, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
    .then(function (page) {
      show(page
        .replace('href="style.css"', 'href="' + BASE + 'style.css?v=' + v + '"')
        .replace('<script src="app.js"></script>',
          '<script>window.RP_DIRECT=true;window.RP_FAMILY="' + FAMILY + '";<\/script><script src="' + BASE + 'app.js?v=' + v + '"><\/script>'));
    })
    .catch(function (e) {
      window.__rpLoading = false;
      badge("مقدرتش أحمّل اللوحة (" + ((e && e.message) || e) + "). اتأكد إن النت شغال، واقفل أي مانع إعلانات أو VPN على الصفحة دي، وجرب تاني.", true);
    });
  }

  /* What the page looks like, so support for this model can be added: titles, script and form names,
   * URLs the page uses. Never field values, cookies or anything typed. */
  function routerInfo(name) {
    var uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); };
    var scripts = uniq([].map.call(document.scripts, function (s) { return (s.getAttribute("src") || "").split("?")[0]; })).slice(0, 25);
    var fields = [].map.call(document.querySelectorAll("input,select,button,form"), function (e) {
      return e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.name ? "[" + e.name + "]" : "") + (e.type && e.tagName !== "BUTTON" ? ":" + e.type : "") +
        (e.tagName === "FORM" ? " -> " + (e.getAttribute("action") || "") : "");
    }).slice(0, 40);
    var urls = uniq((html.match(/["'(](\/?[\w\-\/.]+\.(?:cgi|asp|gch|lua|lp|cmd|htm|html|js|json|xml|php))(?=[?"')])/gi) || [])
      .map(function (u) { return u.slice(1); })).slice(0, 60);
    var apis = uniq(html.match(/\/api\/[\w\/]+/g) || []).slice(0, 30);
    var metas = [].map.call(document.querySelectorAll("meta[name]"), function (m) { return m.getAttribute("name"); }).slice(0, 15);
    var text = (document.body ? document.body.innerText : "").replace(/\s+/g, " ").slice(0, 300);
    return ["RouterPanel info v1", "guess: " + (name || "?"), "title: " + title, "path: " + location.pathname + " (" + location.protocol + ")",
      "size: " + html.length, "meta: " + metas.join(", "), "scripts: " + scripts.join(" | "), "fields: " + fields.join(" | "),
      "urls: " + urls.join(" "), "api: " + apis.join(" "), "text: " + text].join("\n");
  }

  /* A friendly card on top of the router's page instead of a login that can never work. */
  function showUnsupported(name) {
    var old = document.getElementById("rpUnsupported");
    if (old) old.remove();
    var wrap = document.createElement("div");
    wrap.id = "rpUnsupported";
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(6,8,12,.75);display:flex;align-items:center;justify-content:center;padding:18px;font-family:system-ui,Tahoma,sans-serif;";
    var card = document.createElement("div");
    card.dir = "rtl";
    card.style.cssText = "background:#13161d;color:#e3e5eb;border:1px solid #232733;max-width:420px;width:100%;border-radius:18px;padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.35);line-height:1.8;font-size:16px;text-align:right;";
    function line(text, css) { var p = document.createElement("div"); p.textContent = text; if (css) p.style.cssText = css; card.appendChild(p); }
    line("📶 لوحة الراوتر", "font-weight:800;font-size:20px;margin-bottom:8px;color:#8e96d6");
    line(name ? "الراوتر ده (" + name + ") اللوحة لسه مش بتدعمه." : "الراوتر ده اللوحة لسه مش بتدعمه.", "font-weight:700;margin-bottom:8px");
    line("اللوحة شغالة دلوقتي مع ZTE H188A وH168N (WE وفودافون وأورنج واتصالات)، وبشكل تجريبي مع Huawei HG630 وHG633 وDG8045 وراوترات الفايبر HG8145V5، والراوترات الهوائي (4G) من Huawei زي B310 وB311 وB312 وB315 وB525 وB535 ومن ZTE زي MF283 وMF286. موديلات زي ZTE H108N وTP-Link VN020 لسه مش مدعومة.", "margin-bottom:8px");
    line("عايز الراوتر ده يتضاف؟ دوس \"انسخ معلومات الراوتر\" وابعتها" + (ISSUES ? " في صفحة الاقتراحات على GitHub" : "") + ". المعلومات دي عن شكل صفحة الراوتر بس، مفيهاش أي باسورد.", "color:#868c9b;font-size:14px;margin-bottom:12px");
    var box = document.createElement("textarea");
    box.readOnly = true; box.value = routerInfo(name);
    box.style.cssText = "display:none;width:100%;height:120px;direction:ltr;font:12px ui-monospace,Consolas,monospace;border:1px solid #232733;border-radius:10px;padding:8px;background:#0c0e13;color:#c9ccd6;margin-bottom:10px;";
    card.appendChild(box);
    var copy = document.createElement("button");
    copy.textContent = "📋 انسخ معلومات الراوتر";
    copy.style.cssText = "width:100%;padding:12px;border:1px solid #2c3140;border-radius:12px;background:#191c25;color:#e3e5eb;font-size:16px;font-weight:700;cursor:pointer;margin-bottom:8px;";
    copy.onclick = function () {
      box.style.display = "block"; box.focus(); box.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) {}
      if (!ok && navigator.clipboard) navigator.clipboard.writeText(box.value).then(function () { copy.textContent = "✓ اتنسخت، ابعتها"; }, function () {});
      copy.textContent = ok ? "✓ اتنسخت، ابعتها" : "حدد الكلام اللي فوق وانسخه";
    };
    card.appendChild(copy);
    if (ISSUES) {
      var send = document.createElement("a");
      send.href = ISSUES + "/new"; send.target = "_blank"; send.rel = "noopener";
      send.textContent = "ابعتها على GitHub ↗";
      send.style.cssText = "display:block;text-align:center;padding:10px;border:1px solid #2c3140;border-radius:12px;color:#8e96d6;font-size:15px;font-weight:700;text-decoration:none;margin-bottom:8px;";
      card.appendChild(send);
    }
    var btn = document.createElement("button");
    btn.textContent = "تمام";
    btn.style.cssText = "width:100%;padding:12px;border:0;border-radius:12px;background:#474e8f;color:#fff;font-size:17px;font-weight:700;cursor:pointer;";
    btn.onclick = function () { wrap.remove(); };
    card.appendChild(btn);
    wrap.appendChild(card);
    (document.body || document.documentElement).appendChild(wrap);
  }
})();

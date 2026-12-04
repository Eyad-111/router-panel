/* علامة اللوحة (bookmark): بتفتح لوحة الراوتر جوه صفحة الراوتر نفسها.
 * الصفحة بتبقى على عنوان الراوتر، فاللوحة تقدر تكلمه مباشرة من غير أي برنامج على الكمبيوتر.
 * Loaded by the bookmarklet on the router's own page (e.g. https://192.168.1.1). */
(function () {
  var BASE = "https://eyad-111.github.io/router-panel/web/";
  if (window.__rpLoading) return;
  if (!/^https?:$/.test(location.protocol) || /(^|\.)github\.io$/.test(location.hostname)) {
    alert("افتح صفحة الراوتر الأول (مثلًا 192.168.1.1)، وبعدين دوس على علامة اللوحة وانت عليها.");
    return;
  }

  /* ---- which router is this? The panel speaks the web interface of newer ZTE routers only. ---- */
  var html = document.documentElement ? document.documentElement.outerHTML : "";
  var title = document.title || "";
  var SUPPORTED = /Frm_Username|_sessionTmpToken|getpage\.lua|logintoken_lua/;
  function modelName() {
    var m = (title + " " + html.slice(0, 200000)).match(/\b(HG\d{3,4}[A-Z]?\d?|DG\d{4}[A-Z]?|EG\d{4}[A-Z]?|HG8\d{3}[A-Z0-9]*|ZXHN\s?[A-Z]\d{3}[A-Z]?|[HF]\d{3}[A-Z]{0,2}|VN\d{3}(?:-F\d)?|Archer\s?[A-Z]{1,2}\d{2,4}|TD-W\d{4}[A-Z]?|VR\d{3,4})\b/);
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
  if (!SUPPORTED.test(html)) {
    var name = (brand() + " " + modelName()).trim();
    showUnsupported(name);
    return;
  }

  window.__rpLoading = true;
  var v = Date.now();
  fetch(BASE + "index.html?v=" + v, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
    .then(function (page) {
      page = page
        .replace('href="style.css"', 'href="' + BASE + 'style.css?v=' + v + '"')
        .replace('<script src="app.js"></script>',
          '<script>window.RP_DIRECT=true;<\/script><script src="' + BASE + 'app.js?v=' + v + '"><\/script>');
      // stop the router page's own timers (session-timeout redirects, refreshes)
      var last = setTimeout(function () {}, 0);
      for (var i = 0; i <= last; i++) { clearTimeout(i); clearInterval(i); }
      document.open();
      document.write(page);
      document.close();
    })
    .catch(function () {
      window.__rpLoading = false;
      alert("مقدرتش أحمّل اللوحة. اتأكد إن النت شغال وجرب تاني.");
    });

  /* A friendly card on top of the router's page instead of a login that can never work. */
  function showUnsupported(name) {
    var old = document.getElementById("rpUnsupported");
    if (old) old.remove();
    var wrap = document.createElement("div");
    wrap.id = "rpUnsupported";
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(10,12,25,.72);display:flex;align-items:center;justify-content:center;padding:18px;font-family:system-ui,Tahoma,sans-serif;";
    var card = document.createElement("div");
    card.dir = "rtl";
    card.style.cssText = "background:#fff;color:#1e2033;max-width:420px;width:100%;border-radius:18px;padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.35);line-height:1.8;font-size:16px;text-align:right;";
    function line(text, css) { var p = document.createElement("div"); p.textContent = text; if (css) p.style.cssText = css; card.appendChild(p); }
    line("📶 لوحة الراوتر", "font-weight:800;font-size:20px;margin-bottom:8px;color:#4f46e5");
    line(name ? "الراوتر ده (" + name + ") اللوحة لسه مش بتدعمه." : "الراوتر ده اللوحة لسه مش بتدعمه.", "font-weight:700;margin-bottom:8px");
    line("اللوحة شغالة دلوقتي مع راوترات ZTE بالواجهة الجديدة، زي ZXHN H188A وH168N. راوترات Huawei وTP-Link وموديلات ZTE القديمة لسه مش مدعومة.", "margin-bottom:8px");
    line("تقدر تكمل من صفحة الراوتر العادية اللي ورا الرسالة دي.", "color:#646a85;font-size:14px;margin-bottom:14px");
    var btn = document.createElement("button");
    btn.textContent = "تمام";
    btn.style.cssText = "width:100%;padding:12px;border:0;border-radius:12px;background:#4f46e5;color:#fff;font-size:17px;font-weight:700;cursor:pointer;";
    btn.onclick = function () { wrap.remove(); };
    card.appendChild(btn);
    wrap.appendChild(card);
    (document.body || document.documentElement).appendChild(wrap);
  }
})();

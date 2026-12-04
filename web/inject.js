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
  window.__rpLoading = true;
  var v = Date.now();
  fetch(BASE + "index.html?v=" + v, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
    .then(function (html) {
      html = html
        .replace('href="style.css"', 'href="' + BASE + 'style.css?v=' + v + '"')
        .replace('<script src="app.js"></script>',
          '<script>window.RP_DIRECT=true;<\/script><script src="' + BASE + 'app.js?v=' + v + '"><\/script>');
      // stop the router page's own timers (session-timeout redirects, refreshes)
      var last = setTimeout(function () {}, 0);
      for (var i = 0; i <= last; i++) { clearTimeout(i); clearInterval(i); }
      document.open();
      document.write(html);
      document.close();
    })
    .catch(function () {
      window.__rpLoading = false;
      alert("مقدرتش أحمّل اللوحة. اتأكد إن النت شغال وجرب تاني.");
    });
})();

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
لوحة الراوتر السهلة — سيرفر محلي صغير
Easy Router Panel — a tiny local server for ZTE ZXHN H188A (WE) routers.

It serves the web page in ./web and talks to the router on your behalf:
logs in, keeps the session alive, signs every change the way the router's
own page does, and returns clean JSON to the page.

Only the Python standard library is used. Run:  python server.py
"""
import argparse
import base64
import hashlib
import html as htmllib
import math
import http.client
import http.server
import json
import mimetypes
import os
import re
import secrets
import socket
import ssl
import sys
import threading
import time
import urllib.parse
import warnings
import webbrowser
from xml.etree import ElementTree as ET

VERSION = "1.7"   # shown on the login page; bump on every change
HERE = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(HERE, "web")
PIN_FILE = os.path.join(HERE, "router_certs.json")
HOST_RE = re.compile(r"^(?:(?:\d{1,3}\.){3}\d{1,3}|[A-Za-z0-9][A-Za-z0-9.\-]{0,62})$")

NAME_RE = re.compile(r"^[A-Za-z0-9_]{1,80}$")
QUERY_RE = re.compile(r"^(\w{1,40}=[\w\-]{0,40}(&\w{1,40}=[\w\-]{0,40}){0,5})?$")
ACTIONS = {"Apply", "Delete", "Restart", "Reset"}
SKIP_LUAS = re.compile(r"Query_AccessDevice|Prevent|Upgrade_Query|Diagnosis\w*Req|queryDir|template_token")
# websites allowed to use this panel from the browser (the GitHub Pages copy of the page)
ALLOWED_ORIGINS = {o.strip().rstrip("/") for o in
                   os.environ.get("PANEL_ORIGINS", "https://eyad-111.github.io").split(",") if o.strip()}
SITE_URL = os.environ.get("PANEL_SITE", "https://eyad-111.github.io/router-panel/web/")
CERT_FILE = os.path.join(HERE, "panel_cert.pem")   # self-signed, for HTTPS on the home network (phone)
KEY_FILE = os.path.join(HERE, "panel_key.pem")
HTTPS_PORT = None                                   # set in main() when the HTTPS server is up
PANEL_PORT = 8080                                   # set in main()
BROWSER_IDLE_LOGOUT = 30 * 60   # log the router out after 30 min with no page open
KEEPALIVE_EVERY = 45            # seconds


def enc(v):
    """Same as JavaScript encodeURIComponent."""
    return urllib.parse.quote(str(v), safe="-_.!~*'()")


TMP_TOKEN_RE = re.compile(r"_sessionTmpToken\s*=\s*[\"']([^\"']*)[\"']")


def debug_save(name, text):
    """Keep a copy of a router page we don't support yet (next to server.py, never uploaded)."""
    try:
        with open(os.path.join(HERE, name), "w", encoding="utf-8") as f:
            f.write(text[:400_000])
    except OSError:
        pass


def debug_log(line):
    try:
        with open(os.path.join(HERE, "router_debug.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + line + "\n")
    except OSError:
        pass


def dec_js_string(s):
    return re.sub(r"\\x([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), s)


class RouterError(Exception):
    pass


class SessionLost(RouterError):
    pass


def tls_context(legacy=False):
    # The router ships a self-signed certificate. Instead of trusting
    # anything, we remember its fingerprint the first time (like SSH)
    # and refuse to talk if it ever changes (see Router._conn).
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    if legacy:
        # older router firmware only speaks TLS 1.0/1.1 with old ciphers
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", DeprecationWarning)
                ctx.minimum_version = ssl.TLSVersion.TLSv1
        except (ValueError, AttributeError):
            pass
        try:
            ctx.set_ciphers("ALL:@SECLEVEL=0")
        except ssl.SSLError:
            pass
        ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
    return ctx


# connection errors that mean "try the next way of talking to the router"
HANDSHAKE_ERRORS = (ssl.SSLError, ConnectionResetError, ConnectionAbortedError, ConnectionRefusedError)


class Router:
    MODES = ("https", "https-legacy", "http")

    def __init__(self, host):
        self.host = host
        self.cookies = {}
        self.lock = threading.RLock()
        self.logged_in = False
        self.user = ""
        self.mode = None            # found on the first connection
        self.ctx = {"https": tls_context(), "https-legacy": tls_context(legacy=True)}

    @staticmethod
    def _pins():
        try:
            with open(PIN_FILE, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}

    # ---------- low level ----------
    def _open(self, mode):
        if mode == "http":
            c = http.client.HTTPConnection(self.host, 80, timeout=25)
        else:
            c = http.client.HTTPSConnection(self.host, 443, context=self.ctx[mode], timeout=25)
        c.connect()
        return c

    def _conn(self):
        if self.mode:
            c = self._open(self.mode)
        else:
            # Newer routers: modern HTTPS. Older firmware: old TLS, or plain HTTP only.
            # Plain HTTP is never used for a router we already reached over HTTPS.
            modes = self.MODES if self.host not in self._pins() else self.MODES[:2]
            last = None
            for mode in modes:
                try:
                    c = self._open(mode)
                    self.mode = mode
                    break
                except HANDSHAKE_ERRORS as e:
                    last = e
            else:
                raise last
        if self.mode == "http":
            return c
        fp = hashlib.sha256(c.sock.getpeercert(binary_form=True)).hexdigest()
        pins = self._pins()
        if self.host not in pins:
            pins[self.host] = fp
            with open(PIN_FILE, "w", encoding="utf-8") as f:
                json.dump(pins, f, indent=1)
        elif fp != pins[self.host]:
            c.close()
            raise RouterError(
                "شهادة الراوتر اتغيرت عن أول مرة. لو غيرت الراوتر أو عملت له ضبط مصنع، "
                "امسح ملف router_certs.json اللي جنب server.py وجرب تاني.")
        return c

    def _req(self, method, path, body=None, headers=None):
        h = {
            "User-Agent": "Mozilla/5.0 (RouterPanel)",
            "Accept": "*/*",
            "Referer": f"{'http' if self.mode == 'http' else 'https'}://{self.host}/",
        }
        if self.cookies:
            h["Cookie"] = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
        if headers:
            h.update(headers)
        if isinstance(body, str):
            body = body.encode("utf-8")
        c = self._conn()
        try:
            c.request(method, path, body=body, headers=h)
            r = c.getresponse()
            data = r.read()
            for k, v in r.getheaders():
                if k.lower() == "set-cookie":
                    kv = v.split(";", 1)[0]
                    if "=" in kv:
                        n, val = kv.split("=", 1)
                        self.cookies[n.strip()] = val.strip()
            return r.status, data.decode("utf-8", "replace"), dict((k.lower(), v) for k, v in r.getheaders())
        finally:
            c.close()

    @staticmethod
    def _ms():
        return str(int(time.time() * 1000))

    @staticmethod
    def parse_xml(text):
        res = {"status": "", "errType": "", "errParam": "", "objs": {}}
        try:
            root = ET.fromstring(text)
        except ET.ParseError:
            res["status"] = "BAD_RESPONSE"
            res["raw"] = text[:300]
            return res
        for child in root:
            tag = child.tag
            if tag == "IF_ERRORSTR":
                res["status"] = (child.text or "").strip()
            elif tag == "IF_ERRORTYPE":
                res["errType"] = (child.text or "").strip()
            elif tag == "IF_ERRORPARAM":
                res["errParam"] = (child.text or "").strip()
            elif tag.startswith("IF_"):
                continue
            else:
                items = []
                for inst in child.findall("Instance"):
                    o, key = {}, None
                    for e in inst:
                        if e.tag == "ParaName":
                            key = e.text or ""
                        elif e.tag == "ParaValue" and key is not None:
                            o[key] = e.text or ""
                            key = None
                    items.append(o)
                res["objs"][tag] = items
        return res

    # ---------- router operations (call with self.lock held) ----------
    def load_page(self, page):
        if not NAME_RE.match(page):
            raise RouterError("bad page name")
        st, html, _ = self._req(
            "GET", f"/getpage.lua?pid=123&nextpage={page}_t.lp&Menu3Location=0&_={self._ms()}",
            headers={"X-Requested-With": "XMLHttpRequest"})
        m = re.search(r"_sessionTmpToken\s*=\s*[\"']([^\"']*)[\"']", html)
        if not m or "Frm_Username" in html:
            self.logged_in = False
            raise SessionLost("انتهت جلسة الراوتر")
        return dec_js_string(m.group(1)), html

    def get_lua(self, name):
        # name may carry a fixed query, e.g. "Internet_Internet?TypeUplink=1&pageType=1"
        base, _, query = name.partition("?")
        if not NAME_RE.match(base) or not QUERY_RE.match(query):
            raise RouterError("bad lua name")
        q = (query + "&") if query else ""
        st, text, _ = self._req("GET", f"/common_page/{base}_lua.lua?{q}_={self._ms()}",
                                headers={"X-Requested-With": "XMLHttpRequest"})
        res = self.parse_xml(text)
        if res["status"] == "SessionTimeout":
            # data endpoints only answer for the page that was loaded last;
            # a timeout right after loading the page means the session is gone.
            raise SessionLost("انتهت جلسة الراوتر")
        return res

    def read(self, page, names=None):
        with self.lock:
            token, html = self.load_page(page)
            if not names:
                names = []
                for base, query in re.findall(r"common_page/(\w+?)_lua\.lua(\?[\w=&\-]*)?", html):
                    query = query.lstrip("?")
                    # keep only complete key=value pairs (drop ones the page fills in at runtime)
                    pairs = [p for p in query.split("&") if re.match(r"^\w+=[\w\-]+$", p)]
                    n = base + ("?" + "&".join(pairs) if pairs else "")
                    if n not in names and not SKIP_LUAS.search(base):
                        names.append(n)
            out = {}
            for n in names:
                try:
                    out[n] = self.get_lua(n)
                except SessionLost:
                    raise
                except Exception as e:  # one broken endpoint shouldn't break the page
                    out[n] = {"status": "ERROR", "error": str(e), "objs": {}}
            return out

    def write(self, page, name, action, fields):
        if action not in ACTIONS:
            raise RouterError("bad action")
        base, _, query = name.partition("?")
        if not NAME_RE.match(base) or not QUERY_RE.match(query):
            raise RouterError("bad lua name")
        url = f"/common_page/{base}_lua.lua" + (("?" + query) if query else "")
        with self.lock:
            token, _ = self.load_page(page)
            parts = ["IF_ACTION=" + action]
            for k, v in fields:
                if not re.match(r"^[A-Za-z0-9_:\-]{1,80}$", str(k)):
                    raise RouterError("bad field name: %s" % k)
                parts.append(f"{k}={enc(v)}")
            parts.append("_sessionTOKEN=" + token)
            body = "&".join(parts)
            headers = {
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "X-Requested-With": "XMLHttpRequest",
                "Check": hashlib.sha256(body.encode("utf-8")).hexdigest(),
            }
            try:
                st, text, _ = self._req("POST", url, body=body, headers=headers)
            except (OSError, http.client.HTTPException):
                if action in ("Restart", "Reset"):
                    self.logged_in = False
                    return {"status": "SUCC", "note": "rebooting", "objs": {}}
                raise
            res = self.parse_xml(text)
            if res["status"] == "SessionTimeout":
                self.logged_in = False
                raise SessionLost("انتهت جلسة الراوتر")
            if action in ("Restart", "Reset"):
                self.logged_in = False
            return res

    def login(self, user, password):
        with self.lock:
            self.cookies = {}
            self.logged_in = False
            st, html, hdrs = self._req("GET", "/")
            m = re.search(r'addParameter\("_sessionTOKEN",\s*"([^"]+)"\)', html)
            # H188A puts a login token in the page; older ZTE (e.g. H168N V3.5) logs in without one.
            login_token = m.group(1) if m else None
            if not m and "Frm_Username" not in html:
                # Unknown login page (another model or firmware): keep a copy so it can be supported later.
                title = re.search(r"<title[^>]*>([^<]*)", html, re.I)
                info = "mode=%s status=%s location=%s title=%s size=%d" % (
                    self.mode, st, hdrs.get("location", "-"),
                    (title.group(1).strip() if title else "-"), len(html))
                try:
                    with open(os.path.join(HERE, "router_login_page.html"), "w", encoding="utf-8") as f:
                        f.write("<!-- %s -->\n" % info)
                        f.write(html[:300_000])
                except OSError:
                    pass
                raise RouterError("صفحة دخول الراوتر ده مختلفة عن اللي اللوحة تعرفها (%s). "
                                  "اتحفظت نسخة منها في ملف router_login_page.html جنب server.py، "
                                  "ابعته مع صورة ضهر الراوتر عشان نضيف الموديل ده." % info)
            st, xml, _ = self._req("GET", "/function_module/login_module/login_page/logintoken_lua.lua",
                                   headers={"X-Requested-With": "XMLHttpRequest"})
            try:
                rnd = "".join(ET.fromstring(xml).itertext()).strip()
            except ET.ParseError:
                rnd = re.sub(r"<[^>]+>", "", xml).strip()
            pw_hash = hashlib.sha256((password + rnd).encode("utf-8")).hexdigest()
            fields = [("Username", user), ("Password", pw_hash), ("action", "login")]
            if login_token:
                fields.append(("_sessionTOKEN", login_token))
            body = urllib.parse.urlencode(fields)
            self._req("POST", "/", body=body, headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": f"{'http' if self.mode == 'http' else 'https'}://{self.host}"})
            st, html, _ = self._req("GET", "/")
            if "Another user is configuring" in html:
                # one admin at a time: keep the router's "select a user to log off" page to support it
                debug_save("router_preempt_page.html", html)
                self.logged_in = False
                raise RouterError("فيه حد تاني داخل على الراوتر دلوقتي (أو جلسة قديمة لسه مفتوحة). "
                                  "اتحفظت نسخة من صفحة الراوتر في router_preempt_page.html.")
            if "Frm_Username" in html:
                err = re.search(r'var login_err_msg = "([^"]*)"', html)
                lock_t = re.search(r'DiaplayLockTime = "(\d+)"', html)
                msg = (err.group(1) if err else "") or "اسم المستخدم أو كلمة السر غلط"
                if lock_t and int(lock_t.group(1)) > 0:
                    msg += f" (الراوتر قافل الدخول لمدة {lock_t.group(1)} ثانية)"
                raise RouterError(msg)
            self.logged_in = True
            self.user = user
            return True

    def logout(self):
        with self.lock:
            try:
                if self.logged_in:
                    st, html, _ = self._req("GET", "/")
                    # the home page carries the header's token and the embedded sub-page's token;
                    # the router's own LogOff() uses the last one, so try them from the end
                    toks = [dec_js_string(t) for t in TMP_TOKEN_RE.findall(html)]
                    if toks and "Frm_Username" not in html:
                        tried = []
                        for tok in reversed(list(dict.fromkeys(toks))):
                            _, chk, _ = self._req("GET", f"/common_page/template_token_check.lua?sessToken={tok}",
                                                  headers={"X-Requested-With": "XMLHttpRequest"})
                            res = re.search(r"<CHECK_RESULT>([^<]*)", chk)
                            tried.append(res.group(1) if res else "?")
                            if res and res.group(1) == "SUCC":
                                break
                        st2, out, h2 = self._req("POST", "/", body=f"IF_LogOff=1&sess_token={tok}", headers={
                            "Content-Type": "application/x-www-form-urlencoded",
                            "Origin": f"{'http' if self.mode == 'http' else 'https'}://{self.host}"})
                        _, after, _ = self._req("GET", "/")
                        debug_log("logout: tokens=%d checks=%s post_status=%s -> login page after: %s" % (
                            len(toks), tried, st2, "Frm_Username" in after))
            except Exception as e:
                debug_log("logout failed: %r" % e)
            finally:
                self.logged_in = False
                self.cookies = {}

    def keepalive(self):
        with self.lock:
            if self.logged_in:
                try:
                    self.load_page("ManagDiag_LoginTimeout")
                except Exception:
                    self.logged_in = False


ROUTER = None
DEBUG = False
SESSIONS = {}           # browser session id -> last seen
SESS_LOCK = threading.Lock()


STATE_FILE = os.path.join(HERE, ".session.json")
HOST_FILE = os.path.join(HERE, ".router_host")


def remember_host(host):
    try:
        with open(HOST_FILE, "w", encoding="utf-8") as f:
            f.write(host)
    except OSError:
        pass


def remembered_host():
    try:
        with open(HOST_FILE, encoding="utf-8") as f:
            h = f.read().strip()
            return h if HOST_RE.match(h) else None
    except OSError:
        return None


def save_state():
    """Remember the router session so restarting the server doesn't force a new login."""
    try:
        if ROUTER.logged_in:
            with SESS_LOCK:
                data = {"host": ROUTER.host, "cookies": ROUTER.cookies, "user": ROUTER.user, "sids": list(SESSIONS)}
            with open(STATE_FILE, "w", encoding="utf-8") as f:
                json.dump(data, f)
        elif os.path.exists(STATE_FILE):
            os.remove(STATE_FILE)
    except OSError:
        pass


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return
    if data.get("host", ROUTER.host) != ROUTER.host:
        return
    ROUTER.cookies = data.get("cookies") or {}
    ROUTER.user = data.get("user") or ""
    ROUTER.logged_in = True
    ROUTER.keepalive()          # sets logged_in False if the router forgot us
    if ROUTER.logged_in:
        with SESS_LOCK:
            for s in data.get("sids") or []:
                SESSIONS[s] = time.time()
    else:
        ROUTER.cookies = {}
        save_state()


def touch_session(sid):
    with SESS_LOCK:
        if sid in SESSIONS:
            SESSIONS[sid] = time.time()
            return True
        return False


def keepalive_loop():
    while True:
        time.sleep(KEEPALIVE_EVERY)
        with SESS_LOCK:
            last = max(SESSIONS.values()) if SESSIONS else 0
        if ROUTER.logged_in:
            if time.time() - last > BROWSER_IDLE_LOGOUT:
                ROUTER.logout()
                with SESS_LOCK:
                    SESSIONS.clear()
            else:
                ROUTER.keepalive()
            save_state()


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "RouterPanel/1.0"
    timeout = 60

    def log_message(self, fmt, *args):
        pass

    # ---------- helpers ----------
    def _sid(self):
        tok = self.headers.get("X-Panel-Token")
        if tok:
            return tok.strip()
        for part in (self.headers.get("Cookie") or "").split(";"):
            if "=" in part:
                k, v = part.strip().split("=", 1)
                if k == "rp_sid":
                    return v
        return None

    def _origin_ok(self):
        """Allow the page served by this server, and the GitHub Pages copy. Block every other website."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]").lower()
        if host != "localhost" and not re.match(r"^[\d.]+$|^[0-9a-f:]+$", host):
            return False            # protects against DNS-rebinding tricks
        origin = (self.headers.get("Origin") or "").rstrip("/")
        if not origin:
            return True             # not a cross-site browser request
        host_hdr = self.headers.get("Host") or ""
        return origin in ALLOWED_ORIGINS or origin in ("http://" + host_hdr, "https://" + host_hdr)

    def _cors(self):
        origin = (self.headers.get("Origin") or "").rstrip("/")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Panel-Token")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")

    def do_OPTIONS(self):
        ok = self._origin_ok() and (self.headers.get("Origin") or "").rstrip("/") in ALLOWED_ORIGINS
        self.send_response(204 if ok else 403)
        if ok:
            self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _json(self, code, obj, extra_headers=None):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise RouterError("bad content type")
        n = int(self.headers.get("Content-Length") or 0)
        if n > 200_000:
            raise RouterError("request too large")
        return json.loads(self.rfile.read(n) or b"{}")

    def _trust_page(self):
        """The phone opens this once (Advanced -> Proceed); then it sends the user back to the site."""
        host = self.headers.get("Host") or ""
        if not re.match(r"^[\d.]+:\d+$", host):
            self.send_error(404)
            return
        back = SITE_URL + "?helper=" + host
        page = ("<!doctype html><html lang='ar' dir='rtl'><head><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                "<meta http-equiv='refresh' content='1; url=%s'><title>تمام</title></head>"
                "<body style='font-family:sans-serif;text-align:center;padding:40px'>"
                "<h2>✅ تمام، الموبايل بقى واثق في البرنامج</h2>"
                "<p><a href='%s'>ارجع للوحة</a></p></body></html>") % (htmllib.escape(back), htmllib.escape(back))
        data = page.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---------- static files ----------
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path.startswith("/api/"):
            return self._json(405, {"error": "use POST"})
        if path == "/trust":
            return self._trust_page()
        if path == "/":
            path = "/index.html"
        full = os.path.realpath(os.path.join(WEB_DIR, path.lstrip("/")))
        if not full.startswith(os.path.realpath(WEB_DIR)) or not os.path.isfile(full):
            self.send_error(404)
            return
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---------- API ----------
    def do_POST(self):
        global ROUTER
        path = urllib.parse.urlparse(self.path).path
        if not self._origin_ok():
            return self._json(403, {"error": "الموقع ده مش مسموح له يستخدم اللوحة"})
        try:
            body = self._body()
            if path == "/api/status":
                ok = touch_session(self._sid() or "") and ROUTER.logged_in
                links = {}
                if ok and self.server.server_address[0] != "127.0.0.1":
                    lan = local_ip(ROUTER.host)
                    if lan:
                        links["lan"] = f"http://{lan}:{PANEL_PORT}"
                        links["lanIp"] = lan
                        if HTTPS_PORT:
                            links["phone"] = f"{SITE_URL}?helper={lan}:{HTTPS_PORT}"
                return self._json(200, {"loggedIn": ok, "user": ROUTER.user if ok else "",
                                        "router": ROUTER.host, "links": links, "version": VERSION})

            if path == "/api/login":
                user = str(body.get("username") or "").strip()
                pw = str(body.get("password") or "")
                host = str(body.get("router") or ROUTER.host).strip()
                host = re.sub(r"^https?://", "", host).strip("/")
                if not user or not pw:
                    return self._json(400, {"error": "اكتب اسم المستخدم وكلمة السر"})
                if not HOST_RE.match(host):
                    return self._json(400, {"error": "عنوان الراوتر مكتوب غلط"})
                if host != ROUTER.host:
                    new = Router(host)
                    new.login(user, pw)  # raises on failure; the current router stays as it was
                    ROUTER.logout()
                    ROUTER = new
                    remember_host(host)
                else:
                    ROUTER.login(user, pw)
                sid = secrets.token_urlsafe(24)
                with SESS_LOCK:
                    SESSIONS[sid] = time.time()      # PC and phone can stay signed in together
                    for old in sorted(SESSIONS, key=SESSIONS.get)[:-8]:
                        del SESSIONS[old]
                save_state()
                return self._json(200, {"ok": True, "user": user, "token": sid}, {
                    "Set-Cookie": f"rp_sid={sid}; Path=/; HttpOnly; SameSite=Strict"})

            # everything below needs a signed-in browser
            if not touch_session(self._sid() or "") or not ROUTER.logged_in:
                return self._json(401, {"error": "login"})

            if path == "/api/logout":
                ROUTER.logout()
                with SESS_LOCK:
                    SESSIONS.clear()
                save_state()
                return self._json(200, {"ok": True}, {"Set-Cookie": "rp_sid=; Path=/; Max-Age=0"})

            if path == "/api/read":
                page = str(body.get("page") or "")
                luas = body.get("luas") or None
                if luas is not None:
                    luas = [str(x) for x in luas]
                return self._json(200, {"luas": ROUTER.read(page, luas)})

            if path == "/api/debug/page" and DEBUG:
                # developer helper (only with --debug): the router's own HTML for a page
                with ROUTER.lock:
                    _, html = ROUTER.load_page(str(body.get("page") or ""))
                html = re.sub(r"(_sessionTmpToken\s*=\s*[\"'])[^\"']*", r"\1REDACTED", html)
                return self._json(200, {"html": html})

            if path == "/api/write":
                page = str(body.get("page") or "")
                lua = str(body.get("lua") or "")
                action = str(body.get("action") or "Apply")
                fields = [(str(k), "" if v is None else str(v)) for k, v in (body.get("fields") or [])]
                res = ROUTER.write(page, lua, action, fields)
                if res.get("status") != "SUCC":
                    return self._json(200, {"ok": False, "error": res.get("status") or "فشل",
                                            "errParam": res.get("errParam", ""), "result": res})
                return self._json(200, {"ok": True, "result": res})

            return self._json(404, {"error": "not found"})
        except SessionLost:
            with SESS_LOCK:
                SESSIONS.clear()
            return self._json(401, {"error": "login", "message": "انتهت جلسة الراوتر، سجل دخول تاني"})
        except RouterError as e:
            return self._json(400, {"error": str(e)})
        except (OSError, http.client.HTTPException) as e:
            return self._json(502, {"error": "مش قادر أوصل للراوتر: %s" % e})
        except Exception as e:
            return self._json(500, {"error": "خطأ: %s" % e})


# ---------- self-signed certificate (standard library only) ----------
# The phone opens the panel over HTTPS on the home network. There is no way to get a
# trusted certificate for a private IP, so we make our own once; the phone accepts it
# with "Advanced -> Proceed" the first time.

def _der(tag, content):
    n = len(content)
    if n < 0x80:
        ln = bytes([n])
    else:
        b = n.to_bytes((n.bit_length() + 7) // 8, "big")
        ln = bytes([0x80 | len(b)]) + b
    return bytes([tag]) + ln + content


def _der_int(v):
    return _der(0x02, v.to_bytes(max(1, (v.bit_length() + 8) // 8), "big"))


def _der_seq(*items):
    return _der(0x30, b"".join(items))


def _der_oid(dotted):
    parts = [int(x) for x in dotted.split(".")]
    out = bytes([40 * parts[0] + parts[1]])
    for p in parts[2:]:
        enc = [p & 0x7F]
        p >>= 7
        while p:
            enc.append(0x80 | (p & 0x7F))
            p >>= 7
        out += bytes(reversed(enc))
    return _der(0x06, out)


_SMALL_PRIMES = [p for p in range(3, 2000, 2) if all(p % d for d in range(3, int(p ** 0.5) + 1, 2))]


def _probable_prime(n, rounds=40):
    for p in _SMALL_PRIMES:
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for _ in range(rounds):
        x = pow(secrets.randbelow(n - 3) + 2, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def _random_prime(bits):
    while True:
        c = secrets.randbits(bits) | (3 << (bits - 2)) | 1
        if _probable_prime(c):
            return c


def make_self_signed_cert(ips):
    """Return (cert_pem, key_pem): RSA-2048, SHA-256, valid 10 years, SAN = localhost + ips."""
    e = 65537
    while True:
        p, q = _random_prime(1024), _random_prime(1024)
        phi = (p - 1) * (q - 1)
        if p != q and math.gcd(e, phi) == 1:
            break
    n, d = p * q, pow(e, -1, (p - 1) * (q - 1))
    sig_alg = _der_seq(_der_oid("1.2.840.113549.1.1.11"), b"\x05\x00")        # sha256WithRSAEncryption
    name = _der_seq(_der(0x31, _der_seq(_der_oid("2.5.4.3"), _der(0x0C, b"Router Panel"))))
    utc = lambda t: _der(0x17, time.strftime("%y%m%d%H%M%SZ", time.gmtime(t)).encode())
    now = time.time()
    spki = _der_seq(_der_seq(_der_oid("1.2.840.113549.1.1.1"), b"\x05\x00"),
                    _der(0x03, b"\x00" + _der_seq(_der_int(n), _der_int(e))))
    san = _der(0x82, b"localhost") + b"".join(_der(0x87, socket.inet_aton(ip)) for ip in ips)
    exts = _der(0xA3, _der_seq(
        _der_seq(_der_oid("2.5.29.19"), _der(0x04, _der_seq())),                # basicConstraints: not a CA
        _der_seq(_der_oid("2.5.29.17"), _der(0x04, _der_seq(san)))))           # subjectAltName
    tbs = _der_seq(_der(0xA0, _der_int(2)), _der_int(secrets.randbits(63) | 1), sig_alg, name,
                   _der_seq(utc(now - 86400), utc(now + 3650 * 86400)), name, spki, exts)
    t = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(tbs).digest()
    k = (n.bit_length() + 7) // 8
    em = b"\x00\x01" + b"\xff" * (k - len(t) - 3) + b"\x00" + t
    sig = pow(int.from_bytes(em, "big"), d, n).to_bytes(k, "big")
    cert = _der_seq(tbs, sig_alg, _der(0x03, b"\x00" + sig))
    key = _der_seq(*[_der_int(v) for v in (0, n, e, d, p, q, d % (p - 1), d % (q - 1), pow(q, -1, p))])

    def pem(label, der):
        b = base64.b64encode(der).decode()
        return "-----BEGIN %s-----\n%s\n-----END %s-----\n" % (
            label, "\n".join(b[i:i + 64] for i in range(0, len(b), 64)), label)
    return pem("CERTIFICATE", cert), pem("RSA PRIVATE KEY", key)


def start_https(bind, port, lan_ip):
    """HTTPS copy of the panel for the phone. Returns the server, or None if it can't start."""
    try:
        if not (os.path.exists(CERT_FILE) and os.path.exists(KEY_FILE)):
            cert, key = make_self_signed_cert([ip for ip in ("127.0.0.1", lan_ip) if ip])
            with open(KEY_FILE, "w", encoding="ascii") as f:
                f.write(key)
            with open(CERT_FILE, "w", encoding="ascii") as f:
                f.write(cert)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(CERT_FILE, KEY_FILE)
        srv = PanelServer((bind, port), Handler)
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True, do_handshake_on_connect=False)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return srv
    except Exception as e:      # the panel still works without it, just not from the phone link
        print("HTTPS (phone) not available:", e)
        return None


class PanelServer(http.server.ThreadingHTTPServer):
    # On Windows, SO_REUSEADDR lets a second copy share the port with an old one,
    # and the old one keeps answering. Take the port exclusively instead.
    allow_reuse_address = os.name != "nt"
    daemon_threads = True

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        pass    # e.g. a phone that hasn't accepted the certificate yet hangs up mid-handshake


def local_ip(router_host):
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect((router_host, 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def main():
    global ROUTER
    ap = argparse.ArgumentParser(description="Easy Router Panel")
    ap.add_argument("--router", default=os.environ.get("ROUTER_HOST"), help="router address (default: last used, or 192.168.1.1)")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PANEL_PORT", "8080")))
    ap.add_argument("--https-port", type=int, default=int(os.environ.get("PANEL_HTTPS_PORT", "8443")),
                    help="HTTPS port for the phone (0 = off)")
    ap.add_argument("--local-only", action="store_true", help="only this PC can open the panel")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--debug", action="store_true", help=argparse.SUPPRESS)
    ap.add_argument("--bg", action="store_true", help=argparse.SUPPRESS)  # marks the background copy (install.bat)
    a = ap.parse_args()

    global DEBUG, PANEL_PORT
    DEBUG = a.debug
    PANEL_PORT = a.port
    a.router = a.router or remembered_host() or "192.168.1.1"
    ROUTER = Router(a.router)
    bind = "127.0.0.1" if a.local_only else "0.0.0.0"
    try:
        srv = PanelServer((bind, a.port), Handler)
    except OSError:
        # another copy (maybe an older version) already has the port
        print(f"Port {a.port} is already in use: the panel is already running.")
        print("اللوحة شغالة بالفعل في نسخة تانية. اقفلها أو شغّل uninstall.bat وبعدين install.bat.")
        if not a.no_browser:
            webbrowser.open(f"http://localhost:{a.port}")
        sys.exit(1)
    try:
        load_state()
    except Exception:
        ROUTER.logged_in = False
    threading.Thread(target=keepalive_loop, daemon=True).start()

    url = f"http://localhost:{a.port}"
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    print("=" * 52)
    print("  Router Panel is running  |  اللوحة شغالة")
    print(f"  On this PC:   {url}")
    ip = local_ip(a.router)
    if ip and not a.local_only:
        print(f"  From phone (same Wi-Fi):  http://{ip}:{a.port}")
        if a.https_port:
            print(f"  Phone link:  {SITE_URL}?helper={ip}:{a.https_port}")
    print("  Close this window to stop  |  اقفل الشباك عشان توقفها")
    print("=" * 52)

    def https_up():
        global HTTPS_PORT
        if start_https(bind, a.https_port, ip):     # first run makes the certificate (a few seconds)
            HTTPS_PORT = a.https_port
    if a.https_port and not a.local_only:
        threading.Thread(target=https_up, daemon=True).start()
    if not a.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

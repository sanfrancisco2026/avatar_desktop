"""Public website snapshots. No browser, cookies, credentials or script execution."""
import hashlib
import http.client
import ipaddress
import json
import re
import socket
import ssl
from pathlib import Path
import sys
import time
import xml.etree.ElementTree as ET
import zlib
from collections import deque
from html.parser import HTMLParser
from urllib import robotparser
from urllib.parse import urljoin, urlsplit, urlunsplit, quote, parse_qsl, urlencode

BOT = "AvatarDesktop"
MAX_BODY = 4_000_000
MAX_TEXT = 10_000_000
ASSET = re.compile(r"\.(png|jpe?g|webp|gif|ico|svg|css|js|mp[34]|wav|webm|mov|zip|rar|exe|dmg|woff2?|pdf|docx?|xlsx?|pptx?)$", re.I)


def clean(value, base=""):
    value = value.strip()
    if not value or len(value) > 2048 or re.search(r"[\x00-\x1f\\]", value):
        raise ValueError("Enter a valid public website URL.")
    if not base and "://" not in value:
        value = "https://" + value
    u = urlsplit(urljoin(base, value))
    if u.scheme not in ("http", "https") or not u.hostname or u.username is not None or u.password is not None:
        raise ValueError("Use a public HTTP or HTTPS address without credentials.")
    if u.port not in (None, 443 if u.scheme == "https" else 80):
        raise ValueError("Use the standard website port.")
    host = u.hostname.encode("idna").decode().lower().rstrip(".")
    if not re.fullmatch(r"[a-z0-9.-]+", host) or host.endswith((".local", ".internal", ".localhost")) or host == "localhost":
        raise ValueError("Use a public website address.")
    query = []
    for key, val in parse_qsl(u.query, keep_blank_values=True):
        if key.lower().startswith("utm_") or key.lower() in ("fbclid", "gclid"):
            continue
        if key.lower() in ("token", "key", "access_token", "api_key", "password", "signature", "session", "auth"):
            raise ValueError("Remove private access parameters from the address.")
        query.append((key, val))
    path = quote(u.path or "/", safe="/%:@!$&'()*+,;=-._~")
    return urlunsplit((u.scheme, host, path, urlencode(query), ""))


def public_address(host):
    for result in socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM):
        ip = ipaddress.ip_address(result[4][0])
        if ip.is_global and not ip.is_multicast and not ip.is_reserved:
            return str(ip)
    raise ValueError("Only public website addresses can be imported.")


def fetch(url):
    u = urlsplit(url)
    ip = public_address(u.hostname)
    cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    opts = {}
    if u.scheme == "https":
        context = ssl.create_default_context()
        roots = Path(sys.executable).parent.parent / "web-roots.pem"
        if sys.flags.isolated and roots.is_file():
            context.load_verify_locations(cafile=str(roots))
        opts["context"] = context
    conn = cls(u.hostname, timeout=12, **opts)
    # Connect to the checked IP while retaining the original TLS name and Host.
    conn._create_connection = lambda addr, *args, **kw: socket.create_connection((ip, addr[1]), *args, **kw)
    try:
        conn.request("GET", u.path + ("?" + u.query if u.query else ""),
                     headers={"User-Agent": BOT + "/1.0", "Accept-Encoding": "identity", "Connection": "close"})
        r = conn.getresponse()
        if r.status != 200:
            return r.status, r.getheader("Location"), ""
        data = r.read(MAX_BODY + 1)
        if len(data) > MAX_BODY:
            raise ValueError("Page exceeds 4 MB.")
        if data.startswith(b"\x1f\x8b"):
            stream = zlib.decompressobj(31)
            data = stream.decompress(data, MAX_BODY + 1)
            if not stream.eof or len(data) > MAX_BODY:
                raise ValueError("Compressed page exceeds the limit.")
        encoding = r.headers.get_content_charset() or "utf-8"
        try:
            text = data.decode(encoding, "replace")
        except (LookupError, ValueError):
            text = data.decode("utf-8", "replace")
        return 200, r.headers.get_content_type(), text
    finally:
        conn.close()


class Reader(HTMLParser):
    skip = {"script", "style", "template", "noscript", "svg", "canvas", "iframe", "form"}
    blocks = set("p div main article section li tr td th h1 h2 h3 h4 h5 h6 dt dd br pre blockquote address summary".split())

    def __init__(self):
        super().__init__()
        self.links, self.parts, self.title, self.hidden = [], [], [], []
        self.in_title = False
        self.in_nav = False
        self.base = ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in self.skip:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag == "base" and not self.base:
            self.base = a.get("href") or ""
        if tag == "a" and a.get("href") and "nofollow" not in (a.get("rel") or "").lower():
            self.links.append(a["href"])
        if tag == "title":
            self.in_title = True
        if tag == "nav":
            self.in_nav = True
        if tag in self.blocks or tag in ("nav", "header", "footer"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
            return
        if tag == "title":
            self.in_title = False
        if tag == "nav":
            self.in_nav = False
        if tag in self.blocks or tag in ("nav", "header", "footer"):
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden and not self.in_nav:
            (self.title if self.in_title else self.parts).append(re.sub(r"\s+", " ", data))


def crawl(seed, limit=200, progress=lambda msg: None, get=fetch, wait=time.sleep):
    seed = clean(seed)
    limit = max(1, min(int(limit), 1000))
    host = urlsplit(seed).hostname.removeprefix("www.")
    queue, known, visited, rules = deque(), set(), set(), {}
    pages, fingerprints, errors = [], set(), []
    size = skipped = 0
    truncated = False
    last = 0
    started = time.monotonic()

    def scoped(url):
        u = urlsplit(url)
        return u.hostname.removeprefix("www.") == host and not (seed.startswith("https:") and u.scheme != "https")

    def add(value, base):
        nonlocal truncated
        try:
            url = clean(value, base)
            if not scoped(url) or ASSET.search(urlsplit(url).path) or url in known:
                return
            if len(known) >= 20000:
                truncated = True
                return
            known.add(url)
            queue.append(url)
        except ValueError:
            pass

    def read(url, delay=.4):
        nonlocal last
        wait(max(0, last + delay - time.monotonic()))
        last = time.monotonic()
        return get(url)

    def policy(url):
        origin = urljoin(url, "/")
        if origin not in rules:
            robots = robotparser.RobotFileParser()
            target = origin + "robots.txt"
            for _ in range(5):
                code, location, body = read(target)
                if code not in (301, 302, 303, 307, 308):
                    break
                target = clean(location or "", target)
                if not scoped(target):
                    raise ValueError("Robots redirect leaves this site.")
            if code not in (200, 404, 410):
                raise ValueError("Could not verify robots.txt (HTTP %s)." % code)
            robots.parse(body.splitlines() if code == 200 else [])
            rules[origin] = robots
        return rules[origin]

    def download(url):
        for _ in range(6):
            if not scoped(url):
                raise ValueError("Redirect leaves the selected site.")
            robots = policy(url)
            if not robots.can_fetch(BOT, url):
                raise ValueError("Disallowed by robots.txt.")
            delay = max(.4, robots.crawl_delay(BOT) or 0)
            if delay > 30:
                raise ValueError("The site requires a longer crawl delay.")
            code, kind, body = read(url, delay)
            if code == 200:
                return url, kind, body
            if code not in (301, 302, 303, 307, 308):
                raise ValueError("HTTP %s" % code)
            url = clean(kind or "", url)
        raise ValueError("Too many redirects.")

    def maps(url):
        targets = deque(policy(url).site_maps() or [urljoin(url, "/sitemap.xml")])
        seen = set()
        while targets and len(seen) < 16 and len(known) < 20000:
            try:
                target = clean(targets.popleft(), url)
                if target in seen or not scoped(target):
                    continue
                seen.add(target)
                _, _, body = download(target)
                if "<!DOCTYPE" in body.upper():
                    continue
                root = ET.fromstring(body)
                for loc in root.findall("./*/{*}loc"):
                    if not loc.text:
                        continue
                    if root.tag.endswith("sitemapindex"):
                        targets.append(loc.text)
                    else:
                        add(loc.text, target)
            except (OSError, ValueError, http.client.HTTPException, ET.ParseError):
                continue
        return bool(targets)

    add(seed, seed)
    attempted = 0
    while queue and attempted < limit:
        if time.monotonic() - started > 900:
            truncated = True
            break
        url = queue.popleft()
        if url in visited:
            continue
        visited.add(url)
        attempted += 1
        progress(f"Reading page {attempted} of up to {limit} · {len(pages)} saved")
        try:
            final, kind, body = download(url)
            if final != url and final in visited:
                continue
            known.add(final)
            visited.add(final)
            if kind in ("text/html", "application/xhtml+xml"):
                reader = Reader()
                reader.feed(body)
                reader.close()
                title = " ".join("".join(reader.title).split())[:200]
                lines = [" ".join(s.split()) for s in "".join(reader.parts).splitlines()]
                text = "\n".join(s for s in lines if s)
                if limit > 1:
                    for href in reader.links:
                        add(href, urljoin(final, reader.base))
            elif kind in ("text/plain", "text/markdown"):
                title, text = "", body.strip()
            else:
                raise ValueError("Unsupported content type.")
            if url == seed and limit > 1:
                progress("Checking the site map…")
                truncated |= maps(final)
            if not text:
                raise ValueError("No readable text. The page may require JavaScript.")
            digest = hashlib.sha256(text.encode()).digest()
            if digest in fingerprints:
                skipped += 1
                continue
            fingerprints.add(digest)
            if size + len(text) > MAX_TEXT:
                truncated = True
                break
            pages.append({"url": final, "title": title, "text": text})
            size += len(text)
        except (ValueError, OSError, http.client.HTTPException) as exc:
            skipped += 1
            if len(errors) < 10:
                errors.append(f"{url} — {exc}")
    if not pages:
        raise ValueError(errors[0] if errors else "No readable pages found. Use a public HTML page.")
    return {"pages": pages, "skipped": skipped, "errors": errors,
            "limited": bool(truncated or any(u not in visited for u in queue))}


if __name__ == "__main__":
    def emit(data):
        print(json.dumps(data, ensure_ascii=True), flush=True)

    try:
        req = json.loads(sys.stdin.buffer.readline())
        emit(crawl(req["url"], req["limit"], lambda s: emit({"progress": s})))
    except Exception as exc:
        emit({"error": str(exc) or type(exc).__name__})

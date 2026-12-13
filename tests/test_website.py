import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "creator"))
import website


class SiteTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.site = {
            "/robots.txt": "User-agent: *\nDisallow: /private\nSitemap: https://demo.test/map.xml",
            "/map.xml": '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://demo.test/extra</loc></url></urlset>',
            "/": '<title>Demo</title><nav><a href="/hours#top">Hours</a></nav>'
                 '<p>Membership is open.</p><script>never include this</script>'
                 '<a href="/private">Hidden</a><a href="https://other.test/">Elsewhere</a>'
                 '<a href="/hours?utm_source=abc">Again</a><a href="/redirect">Link</a>',
            "/hours": '<p>Open on Sundays</p><a href="/">Back</a>',
            "/extra": "<p>Free for children.</p>",
        }

    def get(self, url):
        self.calls.append(url)
        self.assertTrue(url.startswith("https://demo.test/"))
        path = url.split(".test")[1]
        if path == "/redirect":
            return 302, "http://127.0.0.1/", ""
        return 200, "text/html", self.site[path]

    def run_crawl(self, limit):
        return website.crawl("demo.test", limit, get=self.get, wait=lambda _: None)

    def test_links_robots_sitemap_and_redirect(self):
        data = self.run_crawl(50)
        self.assertEqual(len(data["pages"]), 3)
        self.assertEqual(data["skipped"], 2)
        self.assertNotIn("never include", str(data))
        self.assertNotIn("https://demo.test/private", self.calls)
        self.assertEqual(self.calls.count("https://demo.test/hours"), 1)
        self.assertIn("https://demo.test/extra", self.calls)

    def test_page_only_and_limits(self):
        self.assertEqual(len(self.run_crawl(1)["pages"]), 1)
        self.assertNotIn("https://demo.test/map.xml", self.calls)
        self.assertTrue(self.run_crawl(2)["limited"])

    def test_address_validation(self):
        for url in ("file:///x", "http://user:pass@example.org", "https://localhost", "http://example.org/?token=secret"):
            with self.assertRaises(ValueError):
                website.clean(url)
        for address in ("127.0.0.1", "10.0.0.1", "169.254.169.254"):
            with self.assertRaises(ValueError):
                website.public_address(address)


if __name__ == "__main__":
    unittest.main()

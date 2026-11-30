"""Check that one-URL discovery actually resolves inside the built Pages project base."""
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

dist = Path("dist")
base = "https://katsugtgz.github.io/web3-data-dashboard/"
index = base + "llms.txt"
local_urls = set()
links = re.compile(r"\[[^\]]+\]\(([^)]+)\)")


def visit(url):
    if url in local_urls:
        return
    parsed = urlsplit(url)
    if parsed.path.endswith("/airdrops.json"):
        raise ValueError(f"Catalog input exposed as an onboarding link: {url}")
    if parsed.netloc != urlsplit(base).netloc:
        return  # Third-party pages and live service are separate network integrations.
    if not url.startswith(base):
        raise ValueError(f"URL escapes published project base: {url}")
    local_urls.add(url)
    path = dist / (parsed.path.removeprefix(urlsplit(base).path) or "index.html")
    if not path.is_file():
        raise ValueError(f"Unpublished link {url}")
    if path.suffix in {".txt", ".md"}:
        for target in links.findall(path.read_text()):
            visit(urljoin(url, target))
    if path.suffix == ".xml":
        for el in ElementTree.parse(path).iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc"):
            visit(el.text)


visit(index)
expected = ["", "#drops", "llms.txt", "agent/cli.md", "agent/radar-v1.schema.json", "sitemap.xml"]
assert all(base + part in local_urls for part in expected), local_urls
assert json.loads((dist / "data/airdrops.json").read_text())["cards"], "Missing fallback cards"
print(f"One-URL Pages proof: {len(local_urls)} real same-site build URLs, internal fallback snapshot non-empty")

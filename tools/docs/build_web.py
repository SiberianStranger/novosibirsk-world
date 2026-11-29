# SPDX-License-Identifier: Apache-2.0
import csv
from html import escape
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

import markdown
from markdown.treeprocessors import Treeprocessor
from markdown.extensions import Extension


ROOT = Path(__file__).resolve().parents[2]
REPOSITORY = "https://github.com/SiberianStranger/novosibirsk-world"
SOURCE = f"{REPOSITORY}/blob/main/docs/index.md"


class SpecificationLinks(Treeprocessor):
    def __init__(self, md: markdown.Markdown, source: str):
        super().__init__(md)
        self.source = source

    def run(self, root: ElementTree.Element) -> None:
        for link in root.iter("a"):
            href = link.attrib.get("href", "")
            if not href or urlsplit(href).scheme or href.startswith("#"):
                continue
            if href.startswith("spec/"):
                chapter = int(Path(href).name.split("-", 1)[0])
                link.set("href", f"#chapter-{chapter}")
                continue
            elif href == "../data/catalogs/landmarks.tsv":
                link.set("href", "#catalog")
                continue
            link.set("href", urljoin(self.source, href))


class SpecificationExtension(Extension):
    def __init__(self, source: str):
        super().__init__()
        self.source = source

    def extendMarkdown(self, md: markdown.Markdown) -> None:
        md.treeprocessors.register(SpecificationLinks(md, self.source), "specification-links", 5)


def render_markdown(source_text: str, source_url: str) -> str:
    return markdown.markdown(source_text, extensions=["fenced_code", "tables", SpecificationExtension(source_url)])


def render_chapters() -> str:
    chapters = []
    for chapter in sorted((ROOT / "docs/spec").glob("*.md")):
        number = int(chapter.name.split("-", 1)[0])
        title, _, body = chapter.read_text(encoding="utf-8").partition("\n")
        body = body.replace("\n## ", "\n### ")
        content = render_markdown(body, f"{REPOSITORY}/blob/main/docs/spec/{chapter.name}")
        chapters.append(f'<section id="chapter-{number}"><h2>{escape(title[2:])}</h2>{content}</section>')
    return "\n".join(chapters)


def render_landmarks() -> str:
    with (ROOT / "data/catalogs/landmarks.tsv").open(encoding="utf-8-sig", newline="") as file:
        rows = [
            f'<tr><td>{escape(row["id"])}</td><td><a href="{escape(row["source_url"], quote=True)}">'
            f'{escape(row["name"])}</a></td><td>{escape(row["zone"])}</td><td>{escape(row["verification_task"])}</td></tr>'
            for row in csv.DictReader(file, delimiter="\t")
        ]
    return (
        '<section id="catalog"><h2>Catalog of 100 architectural landmarks</h2>'
        '<p>Names, districts, and verification notes use the original Russian entries. Each name links to its identification source.</p>'
        '<table><thead><tr><th>ID</th><th>Landmark and source</th><th>District</th><th>Verification task</th>'
        '</tr></thead><tbody lang="ru">' + "\n".join(rows) + '</tbody></table>'
        f'<p><a href="{REPOSITORY}/blob/main/data/catalogs/landmarks.tsv">Catalog source data</a></p></section>'
    )


def build() -> None:
    index = (ROOT / "docs/index.md").read_text(encoding="utf-8")
    _, _, overview = index.partition("\n")
    content = render_markdown(overview, SOURCE)
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Siberian Kino — Novosibirsk 1:1 technical specification</title>
<style>
*{{box-sizing:border-box}}
body{{margin:0;background:#fcfcf8;color:#1e3434;font:17px/1.6 "Segoe UI",Arial,sans-serif}}
main,header,footer{{max-width:1150px;padding:30px clamp(18px,5vw,68px);margin:auto}}
header{{padding-top:48px;background:#e7f0e9;border-top:6px solid #175e53}}
h1{{font-size:clamp(32px,5vw,58px);letter-spacing:-.04em;line-height:1.1;margin:.38em 0}}
h2{{font-size:clamp(25px,3.5vw,38px);line-height:1.16;margin:32px 0 16px}}
h3{{font-size:23px;line-height:1.22;margin:32px 0 10px}}
a{{color:#086456;text-underline-offset:3px}}
p{{max-width:87ch}}
section{{border-top:1px solid #b3c7bc;padding:18px 0 20px}}
table{{border-collapse:collapse;display:block;overflow-x:auto;font-size:.9em;line-height:1.45;margin:20px 0;width:100%}}
td,th{{padding:10px 12px;text-align:left;vertical-align:top}}
th{{background:#155d54;color:white}}
tr:nth-child(even){{background:#eaf1ed}}
td{{border-bottom:1px solid #c8d6cd}}
footer{{font-size:.87em;border-top:1px solid #c8d6cd}}
nav{{display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin-top:20px}}
.play{{background:#155d54;color:white;padding:9px 18px;text-decoration:none}}
@media(max-width:600px){{td,th{{padding:7px}}body{{font-size:16px}}}}
</style>
</head>
<body>
<header id="top">
<h1>Novosibirsk 1:1<br>Siberian Kino</h1>
<nav aria-label="Project links">
<a class="play" href="play/">Play in your browser</a>
<a href="{REPOSITORY}/releases/tag/v0.2.1">Download for Windows</a>
<a href="{SOURCE}">Specification in Markdown</a>
<a href="{REPOSITORY}">Project repository</a>
</nav>
</header>
<main>
<h2>Technical specification</h2>
{content}
{render_chapters()}
{render_landmarks()}
</main>
<footer><a href="#top">Back to top</a> &nbsp; <a href="{REPOSITORY}/blob/main/ATTRIBUTION.md">Credits and sources</a></footer>
</body>
</html>
"""
    (ROOT / "docs/index.html").write_text(page, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    build()

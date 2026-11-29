# SPDX-License-Identifier: Apache-2.0
from pathlib import Path
import csv, html, markdown
root=Path(__file__).resolve().parents[2]
sections=[]
menu=[]
for i,p in enumerate(sorted((root/'docs/spec').glob('*.md')),1):
    t,_,rest=p.read_text(encoding='utf-8').partition('\n')
    title=html.escape(t[2:])
    menu.append(f'<a href="#chapter-{i}">{title}</a>')
    sections.append(f'<section id="chapter-{i}"><h2>{title}</h2>'+markdown.markdown(rest.replace('\n## ','\n### '),extensions=['tables'])+'</section>')
with (root/'data/catalogs/landmarks.tsv').open(encoding='utf-8-sig') as f:
    rows=list(csv.DictReader(f,delimiter='\t'))
e=html.escape
rows_html=''.join('<tr><td>'+e(r['id'])+'</td><td><a href="'+e(r['source_url'],quote=True)+'">'+e(r['name'])+'</a></td><td>'+e(r['zone'])+'</td><td>'+e(r['verification_task'])+'</td></tr>' for r in rows)
sections.append('<section id="catalog"><h2>Каталог архитектурных объектов</h2><p>В каталоге 100 ориентиров. Ссылки ведут на источники идентификации. Для моделирования каждого объекта предусмотрена отдельная проверка.</p><table><thead><tr><th>ID</th><th>Объект и источник</th><th>Район</th><th>Проверка</th></tr></thead><tbody>'+rows_html+'</tbody></table></section>')
menu.append('<a href="#catalog">Каталог 100 объектов</a>')
page='''<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Новосибирск 1:1 — техническая спецификация</title><style>
*{box-sizing:border-box}html{scroll-behavior:auto}body{font:17px/1.63 "Segoe UI",Arial,sans-serif;color:#1e3434;background:#fcfcf8;margin:0}main,header,footer{max-width:1150px;padding:30px clamp(18px,5vw,68px);margin:auto}header{padding-top:48px;background:#e7f0e9;border-top:6px solid #175e53}header p{max-width:790px}h1{font-size:clamp(32px,5vw,58px);letter-spacing:-.04em;line-height:1.1;margin:.38em 0}h2{font-size:clamp(25px,3.5vw,38px);line-height:1.16;margin:0 0 26px}h3{font-size:23px;line-height:1.22;margin:34px 0 10px}a{color:#086456;text-underline-offset:3px}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(225px,1fr));gap:9px 24px;padding:16px 0 28px}section{border-top:1px solid #b3c7bc;padding:38px 0 20px}p{max-width:87ch}table{border-collapse:collapse;width:100%;font-size:.9em;line-height:1.45;margin:20px 0;display:block;overflow-x:auto}td,th{padding:10px 12px;text-align:left;vertical-align:top}th{background:#155d54;color:white}tr:nth-child(even){background:#eaf1ed}td{border-bottom:1px solid #c8d6cd}footer{font-size:.87em;border-top:1px solid #c8d6cd}.links{display:flex;gap:18px;flex-wrap:wrap}.edition{font-size:.86em;color:#3b5751}@media(max-width:600px){main,header{padding-left:16px;padding-right:16px}td,th{min-width:6em;padding:7px}nav{display:flex;flex-direction:column}body{font-size:16px}}
</style></head><body><header id="top"><p class="edition">Техническая спецификация. 28 ноября 2026 года</p><h1>Novosibirsk 1:1<br>Siberian Kino</h1><p>Город от третьего лица. В MVP действие происходит летом, в полной игре сменяются четыре сезона. Браузерная и настольная версии рассчитаны на ноутбуки со встроенной графикой. В версии 0.2.1 можно ездить по центру за рулём и пассажиром.</p><div class="links"><a style="background:#155d54;color:white;padding:9px 18px;text-decoration:none" href="play/">Играть в браузере</a><a href="https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.2.1">Скачать для Windows</a><a href="https://github.com/SiberianStranger/novosibirsk-world/blob/main/ROADMAP.md">Дорожная карта</a><a href="https://github.com/SiberianStranger/novosibirsk-world/blob/main/docs/index.md">Главы в Markdown</a><a href="https://github.com/SiberianStranger/novosibirsk-world">Репозиторий проекта</a></div></header><main><h2>Содержание</h2><nav aria-label="Содержание">'''+''.join(menu)+'</nav>'+''.join(sections)+'''</main><footer><a href="#top">К содержанию</a> &nbsp; <a href="https://github.com/SiberianStranger/novosibirsk-world/blob/main/ATTRIBUTION.md">Авторы и источники</a></footer></body></html>'''
(root/'docs/index.html').write_text(page,encoding='utf-8',newline='\n')

# Makes sample.pdf, an invented newspaper for the automatic test: page 1 is real text, page 2 is a photo of a page.
# Needs: pip install playwright pillow, and Chrome.
import base64, io, os
from playwright.sync_api import sync_playwright

LONG = ["The town library on Mill Road opened its new reading room on Monday, after eight months of building work that cost ₹4.2 crore. The room has 120 seats, large windows and quiet corners for students who need a place to study in the evening.",
  "Head librarian Asha Raman said more than 900 people came on the first day. “We expected about 300,” she said. “We ran out of chairs before lunch, and had to borrow some from the school across the street.”",
  "The council paid 60% of the cost, and the rest came from local businesses and a street fair held in March. Members can borrow up to six books at a time, and children under 12 do not pay a fee.",
  "A second phase will add a small theatre and a garden. Work is due to begin in June and should take about five months, the council said in a statement on Tuesday."]
BUS = ["Bus fares in the town will stay the same until at least October, the transport office said on Tuesday, even though diesel now costs 8% more than it did a year ago.",
  "The office carried 41,000 passengers a day in November, up from 36,500 a year earlier. It plans to add 14 electric buses by March, which it says will bring running costs down.",
  "Passenger groups welcomed the news but asked for more late buses. “The last bus leaves at 9.40 pm, and that is too early for shop workers,” said Kiran Dev, who speaks for the riders’ forum."]
MANGO = ["Mango growers in the valley expect a better season this year after steady rain in the last two weeks. The growers’ union thinks the harvest could reach 18,000 tonnes, up from 15,200 tonnes last year.",
  "Prices at the wholesale market opened at ₹62 a kg on Monday. Traders said they could fall to about ₹50 once fruit from the northern farms arrives in the second week of May."]
def story(tag, title, paras, by, cols):
    return f'<article class="{tag}"><h2>{title}</h2><div class="t" style="columns:{cols}"><p class="by">{by}<br>Mill Town, 5 January</p>' + ''.join(f'<p>{p}</p>' for p in paras) + '</div></article>'
CSS = '''@page{size:950px 1500px;margin:0}*{box-sizing:border-box}body{margin:0;width:950px;font:8.7px/1.24 "Noto Serif","DejaVu Serif",serif;color:#111;background:#fff}
section{height:1500px;padding:34px 30px;page-break-after:always;overflow:hidden}header{border-bottom:3px solid #111;padding-bottom:8px;margin-bottom:20px}h1{font-size:44px;margin:0;line-height:1}
header p{margin:6px 0 0;font:10px sans-serif}h2{font-size:30px;line-height:1.08;margin:0 0 10px}article{margin-bottom:26px;border-bottom:1px solid #111;padding-bottom:18px}
.t{column-gap:16px;text-align:justify;hyphens:none}.t p{margin:0;text-indent:9px}.t .by{font:bold 8px sans-serif;text-indent:0;margin-bottom:6px;text-align:left}.b h2{font-size:24px}'''
def page(t, a): return f'<section><header><h1>{t}</h1><p>MILL TOWN | MONDAY, 5 JANUARY 2026</p></header>{a}</section>'
# the last headline has two underlined lines, like a link: the thin rule under the first line must not cut it off
one = page('The Mill Town Sample', story('a', 'Library opens its new reading room to a full house', LONG * 2, 'ASHA MENON', 5) + story('b', 'Bus fares to stay the same until October', BUS * 2, 'RAVI KUMAR', 4) + story('b', '<u>Rain brings hope of a bigger<br>mango harvest this year</u>', MANGO * 3, 'LEELA JOSEPH', 4))
two = page('Sample Business', story('a', 'Mango traders expect lower prices from May', MANGO * 4, 'LEELA JOSEPH', 5) + story('b', 'Town adds fourteen electric buses to its fleet', BUS * 3, 'RAVI KUMAR', 4) + story('b', 'Street fair money helped to pay for the library', LONG * 2, 'ASHA MENON', 5))
wrap = lambda b: f'<!DOCTYPE html><meta charset="utf-8"><style>{CSS}</style>{b}'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    g = b.new_page(viewport={'width': 950, 'height': 1500}, device_scale_factor=2.4); g.set_content(wrap(two)); g.wait_for_timeout(400); shot = base64.b64encode(g.screenshot(type='jpeg', quality=82)).decode()
    g = b.new_page(); g.set_content(wrap(one + f'<img src="data:image/jpeg;base64,{shot}" style="width:950px;height:1500px;display:block">')); g.wait_for_timeout(600)
    g.pdf(path=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sample.pdf'), prefer_css_page_size=True, print_background=True); b.close()

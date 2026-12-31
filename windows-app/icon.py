# draws the app icon, "Morning": the sun rising over lines of text. Needs rsvg-convert and Pillow. Run it in this folder.
import io, subprocess
from PIL import Image
PAPER, SUN, INK = '#FBF4E4', '#E5602B', '#1C2B3F'
line = lambda x, y, w, h: f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{INK}"/>'
FULL = f'<path d="M140 262A116 116 0 0 1 372 262Z" fill="{SUN}"/>' + line(108, 286, 296, 18) + line(108, 328, 296, 18) + line(108, 370, 190, 18)
# 16 to 32 dots: fewer lines, each a whole number of dots high
def small(n):
    u = 512 / n; w = u * (1 if n < 24 else 2); top = u * round(n * .56); return f'<path d="M{256 - 128} {top - u}A128 128 0 0 1 {256 + 128} {top - u}Z" fill="{SUN}"/>' + line(u * round(n * .18), top, 512 - 2 * u * round(n * .18), w) + line(u * round(n * .18), top + w + u * (1 if n < 32 else 2), u * round(n * .4), w)
def svg(art): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="114" fill="{PAPER}"/>{art}</svg>'
def draw(n): return Image.open(io.BytesIO(subprocess.run(['rsvg-convert', '-w', str(n), '-h', str(n)], input=svg(FULL if n > 32 else small(n)).encode(), capture_output=True, check=True).stdout)).convert('RGBA')
if __name__ == '__main__':
    ims = [draw(n) for n in (256, 128, 64, 48, 32, 24, 16)]
    ims[0].save('app/app.ico', sizes=[(i.width, i.width) for i in ims], append_images=ims[1:]); ims[0].save('icon.png')

# the picture beside the installer's first and last page; run icon.py first
from PIL import Image
im = Image.new('RGB', (164 * 2, 314 * 2), (28, 43, 63)); ic = Image.open('icon.png').resize((190, 190), Image.LANCZOS); im.paste(ic, (69, 219), ic); im.resize((164, 314), Image.LANCZOS).save('side.bmp')

"""Cuts rendered props off their white background into trimmed sprites (called by gen-props.mjs --publish)."""
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = 'public/assets/props'
MAX = {'pine': 320, 'pine2': 320, 'bush': 160, 'rock': 180, 'crate': 180, 'sandbag': 180}
os.makedirs(OUT, exist_ok=True)

for arg in sys.argv[1:]:
    name, take = arg.split('=')
    im = Image.open(f'audition/props/{name}-{take}.png').convert('RGB')
    w, h = im.size
    # the studio leaves a pale grey shadow under each prop; pale and colourless pixels go with the white
    r, g, bl = im.split()
    lo = ImageChops.darker(ImageChops.darker(r, g), bl)
    hi = ImageChops.lighter(ImageChops.lighter(r, g), bl)
    grey = ImageChops.subtract(hi, lo).point(lambda v: 255 if v < 28 else 0)
    foliage = name.startswith('pine') or name == 'bush'
    pale = lo.point(lambda v: 255 if v > (128 if foliage else 188) else 0)
    solid = ImageChops.invert(ImageChops.multiply(pale, grey))
    if foliage:
        mask = solid  # sky shows between branches, so every pale pixel goes
    else:
        # only pale ground joined to the border goes; light planks and stone inside stay
        pad = Image.new('L', (w + 2, h + 2), 0)
        pad.paste(solid, (1, 1))
        ImageDraw.floodfill(pad, (0, 0), 128)
        mask = pad.crop((1, 1, w + 1, h + 1)).point(lambda v: 0 if v == 128 else 255)
    mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    im = im.convert('RGBA')
    im.putalpha(mask)
    im = im.crop(mask.point(lambda v: 255 if v > 60 else 0).getbbox())
    im.thumbnail((MAX[name], MAX[name]), Image.LANCZOS)
    im.save(f'{OUT}/{name}.png', optimize=True)
    print(name, im.size)

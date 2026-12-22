#!/usr/bin/env python3
"""Makes the pictogram pack's images: every ARASAAC PNG reduced to SIZE px with 256 colours.

Usage: python3 -I scripts/pictos-imatges.py SOURCE_DIR OUT_DIR [SIZE=192] [--bn COLOUR_DIR]

SOURCE_DIR holds <id>.png as served by https://static.arasaac.org/pictograms/<id>/<id>_300.png
(lecaa-docs/arasaac/imatges/arasaac-png300.tar in the project files). Needs Pillow.
On a sample of 600 pictograms, 192 px and 256 colours is the lightest format that looks like the
original (about 4.8 KB each, 70 MB for the whole collection).

Black and white (public/pictos/bn): SOURCE_DIR holds <id>.png as served by
https://static.arasaac.org/pictograms/<id>/<id>_nocolor_500.png, and --bn gives the folder of the
colour images already made (public/pictos/img). The images are turned into greys (a few keep a
coloured part in ARASAAC's own version), and every pictogram that ARASAAC has not in black and white
(not found, or all white) gets its colour image, so that every word still has its pictogram.
"""
import os, shutil, sys
from multiprocessing import Pool
from PIL import Image

args = [a for a in sys.argv[1:]]
colour = None
if '--bn' in args:
    i = args.index('--bn')
    colour = args[i + 1]
    del args[i:i + 2]
src, dst = args[0], args[1]
size = int(args[2]) if len(args) > 2 else 192

def blank(im):
    """True when nothing of the pictogram can be seen: transparent or white everywhere."""
    r, g, b, a = im.split()
    ink = Image.merge('RGB', (r, g, b)).convert('L').point(lambda v: 255 if v < 240 else 0)
    visible = a.point(lambda v: 255 if v > 32 else 0)
    return Image.composite(ink, Image.new('L', im.size, 0), visible).getbbox() is None

def one(name):
    out = os.path.join(dst, name)
    if os.path.exists(out):
        return None
    im = Image.open(os.path.join(src, name)).convert('RGBA')
    if colour:
        if blank(im):
            return name
        grey = im.convert('LA').convert('RGBA')
        grey.putalpha(im.getchannel('A'))
        im = grey
    im = im.resize((size, size), Image.LANCZOS)
    im.quantize(256, method=Image.Quantize.FASTOCTREE).save(out, optimize=True)
    return None

if __name__ == '__main__':
    os.makedirs(dst, exist_ok=True)
    with Pool() as pool:
        blanks = [n for n in pool.map(one, sorted(f for f in os.listdir(src) if f.endswith('.png')), chunksize=64) if n]
    if colour:
        missing = sorted(f for f in os.listdir(colour) if f.endswith('.png') and not os.path.exists(os.path.join(dst, f)))
        for f in missing:
            shutil.copyfile(os.path.join(colour, f), os.path.join(dst, f))
        print(len(blanks), 'all white and', len(missing) - len(blanks), 'not in black and white: in colour')
        print('in colour:', ' '.join(f[:-4] for f in missing))
    print(len(os.listdir(dst)), 'pictograms')

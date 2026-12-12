# Where each frame piece must sit so it rests on the circle: for every column of the picture, its lowest
# opaque pixel is compared with the circle's top edge at that x; "dip" is how far (in % of the photo) it may go in.
from PIL import Image
import math, sys
def fit(name, width, left, dip):
    im = Image.open(f'/home/claude/tap/c/deco/{name}.webp').convert('RGBA'); w, h = im.size; a = im.split()[3].load()
    scale = width / w               # % of the avatar per picture pixel
    worst = -1e9
    for x in range(w):
        yb = next((y for y in range(h - 1, -1, -1) if a[x, y] > 60), None)
        if yb is None: continue
        ax = left + (x + 0.5) * scale           # x across the avatar, 0..100
        if ax <= 0.5 or ax >= 99.5: continue    # beside the circle: can't cover the photo
        edge = 50 - math.sqrt(max(0, 50 ** 2 - (ax - 50) ** 2))   # the circle's top edge at that x
        worst = max(worst, (yb + 1) * scale - edge)
    top = dip - worst
    return round(top, 1), round(h * scale, 1)
for name, width, left, dip in [('crown', 56, 22, 3), ('horns', 80, 10, 4), ('ears', 108, -4, 5), ('bunny', 92, 4, 5), ('flowers', 118, -9, 6)]:
    t, hh = fit(name, width, left, dip)
    print(f'.deco-{name} {{ width: {width}%; left: {left}%; top: {t}%; }}   /* height {hh}% */')

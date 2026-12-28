# Menyatukan keluaran bake.js dan peta sumber menjadi berkas maps/ (-y terang, -c Cb/Cr, -height).
#   python3 encode.py <raw> <maps> nama...           hasil bake.js
#   python3 encode.py --image <berkas> <maps> <nama> gambar peta biasa (dibatasi 4096 x 2048)
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
W, H = 4096, 2048
def two(a, b, f, q):
    Image.fromarray(np.dstack([a, b, np.full_like(a, 128)])).save(f, quality=q, subsampling=0)
def color(im, m, n):
    if im.width > W: im = im.resize((W, H), Image.LANCZOS)
    y, cb, cr = im.convert('RGB').convert('YCbCr').split()
    s = (im.width // 2, im.height // 2)
    y.save(f'{m}/{n}-y.jpg', quality=88)
    two(*[np.array(c.resize(s, Image.BOX)) for c in (cb, cr)], f'{m}/{n}-c.jpg', 90)
if __name__ == '__main__':
    if sys.argv[1] == '--image': color(Image.open(sys.argv[2]), sys.argv[3], sys.argv[4]); sys.exit()
    raw, m, *names = sys.argv[1:]
    for n in names:
        get = lambda e, w: np.concatenate([np.fromfile(f'{raw}/{n}.{k}.{e}', 'u1') for k in range(4)]).reshape((-1,) + w)
        if n == 'rocks':
            t = [np.fromfile(f'{raw}/rocks.{k}.rg', 'u1').reshape(1024, 2048, 2) for k in range(4)]
            a = np.vstack([np.hstack(t[:2]), np.hstack(t[2:])]); two(a[..., 0], a[..., 1], f'{m}/rocks.jpg', 88); continue
        Image.fromarray(get('y', (W,))).save(f'{m}/{n}-y.jpg', quality=86)
        c = get('c', (W // 2, 2)); two(c[..., 0], c[..., 1], f'{m}/{n}-c.jpg', 88)
        if n not in ('venus', 'titan'): Image.fromarray(get('h', (W,))).save(f'{m}/{n}-height.jpg', quality=86)

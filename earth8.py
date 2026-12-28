# Warna Bumi 8K: laut (dengan relief dasarnya) dari NASA Blue Marble 4K; di daratan nada besarnya tetap Blue Marble,
# rinciannya dari peta siang 8K Solar System Scope (CC BY 4.0). Garis pantai mengikuti masker air 8K.
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
S, M = sys.argv[1], sys.argv[2]; W, H = 8192, 4096
sz = lambda a, w, m=Image.BICUBIC: np.asarray(Image.fromarray(a.astype('f4')).resize((w, w//2), m))
y4 = Image.open(f'{M}/earth-y.jpg').convert('L'); cc = Image.open(f'{M}/earth-c.jpg').convert('RGB').split()[:2]
day = Image.open(f'{S}/8k_earth_daymap.jpg').convert('YCbCr').split()
water = np.asarray(Image.open(f'{S}/8k_earth_specular_map.tif').convert('L'), 'f4')/255
land = np.clip(1.5 - 2*water, 0, 1)
def low(a, m, w, k):                    # rata-rata hanya dari daerahnya sendiri, lalu dihaluskan
    n = sz(a*m, w//k, Image.BOX); d = sz(m, w//k, Image.BOX); far = sz(a, w//k, Image.BOX)
    return sz(np.where(d > .02, n/np.maximum(d, .02), far), w)
def join(bm, src, w, k, gain, lo, hi):
    a = np.asarray(bm.resize((w, w//2), Image.BICUBIC), 'f4'); b = np.asarray(src.resize((w, w//2), Image.BOX) if src.width > w else src, 'f4'); m = land if w == W else sz(land, w, Image.BOX)
    fine = b - low(b, m, w, k); g = low(a, m, w, k) + gain*np.clip(fine, lo, hi)
    core = (m < .02).astype('f4'); sea = a*core + low(a, core, w, 8)*(1 - core)             # tepi laut 4K yang tercampur darat diganti
    return np.clip(sea*(1 - m) + g*m, 0, 255).round().astype('u1')
Image.fromarray(join(y4, day[0], W, 32, .92, -90, 110)).save(f'{M}/earth-y8.jpg', quality=86)
c = [join(cc[i], day[i + 1], 4096, 16, .8, -40, 40) for i in (0, 1)]
Image.fromarray(np.dstack([*c, np.full_like(c[0], 128)])).save(f'{M}/earth-c8.jpg', quality=88, subsampling=0)

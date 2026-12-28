# Peta sumber 8K (Solar System Scope, CC BY 4.0) -> berkas *-y8.jpg dll. Warna dan terang tetap dari peta 4K
# yang sudah dipakai; dari sumber 8K hanya diambil rincian yang lebih halus dari 4K.
#   python3 -I bake8.py <src> <maps> [nama...]
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
S, M = sys.argv[1], sys.argv[2]; W, H = 8192, 4096
gray = lambda f: Image.open(f).convert('L')
arr = lambda im: np.asarray(im, np.float32)
def sharpen(base4, src8, top=2.):
    half = src8.resize((W//2, H//2), Image.BOX)
    fine8 = arr(src8) - arr(half.resize((W, H), Image.BICUBIC))
    # penguatan: bandingkan rincian satu tingkat di atasnya (4K terhadap 2K), per daerah
    hp = lambda im: arr(im) - arr(im.resize((W//4, H//4), Image.BOX).resize((W//2, H//2), Image.BICUBIC))
    a, b = hp(base4), hp(half)
    print('   korelasi rincian 4K', round(float(np.corrcoef(a.ravel()[::7], b.ravel()[::7])[0, 1]), 3), end=' ')
    k = float((a*b).sum()/(b*b).sum()); k = min(top, max(k, .3)); print('penguatan', round(k, 2), flush=True)
    return np.clip(arr(base4.resize((W, H), Image.BICUBIC)) + k*fine8, 0, 255).round().astype('u1')
def save(a, n, q=84): Image.fromarray(a).save(f'{M}/{n}.jpg', quality=q)
def body(n, src): save(sharpen(gray(f'{M}/{n}-y.jpg'), gray(f'{S}/{src}')), n + '-y8')
def earth(): body('earth', '8k_earth_daymap.jpg')
def clouds(): save(sharpen(gray(f'{M}/earth-clouds.jpg'), gray(f'{S}/8k_earth_clouds.jpg')), 'earth-clouds8', 82)
def detail():
    r4, g4, _ = Image.open(f'{M}/earth-detail.jpg').convert('RGB').split()
    h = arr(r4.resize((W, H), Image.BICUBIC))
    n = arr(Image.open(f'{S}/8k_earth_normal_map.tif').convert('RGB')) - 128
    kx = (2j*np.pi*np.fft.rfftfreq(W)[None]).astype('c8'); ky = (2j*np.pi*np.fft.fftfreq(H)[:, None]).astype('c8'); k2 = np.abs(kx)**2 + np.abs(ky)**2; k2[0, 0] = 1
    fr = np.sqrt(k2)/2/np.pi; F = np.fft.rfft2(h); GX, GY = np.fft.rfft2(-n[..., 0]), np.fft.rfft2(n[..., 1]); best = None
    for sy in (1, -1):
        G = (np.conj(kx)*GX + sy*np.conj(ky)*GY)/k2; band = (fr > .02) & (fr < .15); a, b = F[band], G[band]
        k = (np.conj(b)*a).sum().real/(np.abs(b)**2).sum(); c = (np.conj(b)*a).sum().real/np.sqrt((np.abs(a)**2).sum()*(np.abs(b)**2).sum()); print('   relief', sy, round(float(k), 3), round(float(c), 3), flush=True)
        if best is None or abs(c) > abs(best[0]): best = (c, k, G)
    t = np.clip((fr - .16)/.06, 0, 1); h = np.fft.irfft2(F*(1 - t) + best[1]*best[2]*t, s=(H, W))
    w = arr(gray(f'{S}/8k_earth_specular_map.tif').resize((W, H))); g = np.clip(241.86 - .55224*w, 0, 255)
    a = np.clip(h, 0, 255).round().astype('u1')
    Image.fromarray(np.dstack([a, g.round().astype('u1'), np.full_like(a, 128)])).save(f'{M}/earth-detail8.jpg', quality=84, subsampling=0)
def night():
    a = arr(Image.open(f'{S}/8k_earth_nightmap.jpg').convert('RGB')); x = np.clip((a[..., 0] - .75*a[..., 2] - 6)*1.45, 0, 255)
    save(x.round().astype('u1'), 'earth-night', 86)
def sky():
    im = Image.open(f'{S}/8k_stars_milky_way.jpg').convert('RGB'); a = arr(im); print('   langit p50/p99/p99.99', np.percentile(a.max(2)[::4, ::4], [50, 99, 99.99]))
    y = 255*(a/255)**.6; y, cb, cr = Image.fromarray(y.round().astype('u1')).convert('YCbCr').split()      # diterangkan agar bayangan gelap tidak bergaris; shader membaliknya
    y.save(f'{M}/sky-y8.jpg', quality=88)
    c = [np.array(x.resize((2048, 1024), Image.BOX)) for x in (cb, cr)]; Image.fromarray(np.dstack([*c, np.full_like(c[0], 128)])).save(f'{M}/sky-c.jpg', quality=90, subsampling=0)
def venus():
    y, cb, cr = Image.open(f'{S}/4k_venus_atmosphere.jpg').convert('YCbCr').split(); y.save(f'{M}/venus-y.jpg', quality=88)
    c = [np.array(x.resize((2048, 1024), Image.BOX)) for x in (cb, cr)]; Image.fromarray(np.dstack([*c, np.full_like(c[0], 128)])).save(f'{M}/venus-c.jpg', quality=90, subsampling=0)
J = dict(earth=earth, clouds=clouds, detail=detail, night=night, sky=sky, venus=venus, moon=lambda: body('moon', '8k_moon.jpg'), mars=lambda: body('mars', '8k_mars.jpg'), mercury=lambda: body('mercury', '8k_mercury.jpg'))
for n in sys.argv[3:] or J: print(n, flush=True); J[n]()

# Peta sumber 4K (Solar System Scope, CC BY 4.0) -> berkas maps/. Warna disamakan dengan peta lama lewat LUT per kanal.
import sys; sys.path.insert(0, '/root/w')
from encode import *
from concurrent.futures import ProcessPoolExecutor as P
O, S, M = '/root/w/fase-8/maps/', '/root/w/src/', '/root/w/v4/maps'
def lut(new, old):                     # pemetaan kuantil 0..255
    q = np.linspace(0, 1, 512); a, b = np.quantile(new, q), np.quantile(old, q)
    x, i = np.unique(a, return_index=True); return np.interp(np.arange(256), x, b[i]).round().clip(0, 255).astype('u1')
def load(f, mode='RGB'):
    im = Image.open(S + f).convert(mode); return im if im.width == W else im.resize((W, H), Image.LANCZOS)
def planet(n):
    im, old = load(f'8k_{n}.jpg'), Image.open(O + n + '.jpg').convert('RGB')
    a, b = np.array(im), np.array(old); s = np.array(im.resize((1024, 512), Image.BOX)); t = np.array(old.resize((1024, 512), Image.BOX))
    out = np.dstack([lut(s[..., k], t[..., k])[a[..., k]] for k in range(3)])
    r = np.array(Image.fromarray(out).resize((1024, 512), Image.BOX)).astype(float)
    print(n, 'korelasi', np.corrcoef(r.ravel(), t.ravel())[0, 1].round(4), 'beda rata-rata', np.abs(r - t).mean().round(2), flush=True)
    color(Image.fromarray(out), M, n)
def clouds(_):
    a = np.array(load('8k_earth_clouds.jpg', 'L')); o = np.array(Image.open(O + 'earth-clouds.jpg').convert('L'))
    s = np.array(Image.fromarray(a).resize((1024, 512), Image.BOX)).astype(float); t = np.array(Image.fromarray(o).resize((1024, 512), Image.BOX)).astype(float)
    r = lambda x: x.ravel().argsort().argsort(); print('awan: korelasi peringkat', np.corrcoef(r(s), r(t))[0, 1].round(4), flush=True)
    Image.fromarray(lut(s, t)[a]).save(M + '/earth-clouds.jpg', quality=88)
def detail(_):
    w = np.array(load('spec.tif', 'L')).astype(float); rough = np.clip(241.86 - .55224 * w, 0, 255)
    h = np.array(Image.open(O + 'earth-height.jpg').convert('L').resize((W, H), Image.BICUBIC)).astype(np.float32)
    n = np.array(load('norm.tif')).astype(np.float32) - 128
    gx, gy = -n[..., 0], n[..., 1]
    kx = 2j * np.pi * np.fft.rfftfreq(W)[None]; ky = 2j * np.pi * np.fft.fftfreq(H)[:, None]; k2 = np.abs(kx) ** 2 + np.abs(ky) ** 2; k2[0, 0] = 1
    fr = np.sqrt(k2) / 2 / np.pi; F = np.fft.rfft2(h); best = None
    for sy in (1, -1):
        G = (np.conj(kx) * np.fft.rfft2(gx) + sy * np.conj(ky) * np.fft.rfft2(gy)) / k2
        band = (fr > .02) & (fr < .1); a, b = F[band], G[band]; k = (np.conj(b) * a).sum().real / (np.abs(b) ** 2).sum(); c = (np.conj(b) * a).sum().real / np.sqrt((np.abs(a) ** 2).sum() * (np.abs(b) ** 2).sum())
        print('relief sy', sy, 'skala', round(k, 4), 'korelasi pita tengah', round(c, 3), flush=True)
        if best is None or abs(c) > abs(best[0]): best = (c, k, G)
    if abs(best[0]) > .6:
        t = np.clip((fr - .12) / .08, 0, 1); h = np.fft.irfft2(F * (1 - t) + best[1] * best[2] * t, s=(H, W)); print('relief 4K dari normal map')
    two(np.clip(h, 0, 255).round().astype('u1'), rough.round().astype('u1'), M + '/earth-detail.jpg', 90)
if __name__ == '__main__':
    with P(4) as p:
        a = [p.submit(planet, n) for n in ('mercury', 'mars', 'jupiter', 'saturn', 'moon')] + [p.submit(clouds, 0), p.submit(detail, 0)]
        [x.result() for x in a]

# Set standar 2K (maps/2k/) dari peta 4K di maps/: terang, relief, awan, dan lampu 2048 x 1024; Cb/Cr 1024 x 512.
#   python3 halve.py <maps>
import sys, glob, os
from PIL import Image
m = sys.argv[1]; os.makedirs(m + '/2k', exist_ok=True)
for f in sorted(glob.glob(m + '/*.jpg')):
    n = os.path.basename(f)
    if n.endswith('-low.jpg') or n.startswith(('sky', 'rocks')) or '8.' in n: continue
    im = Image.open(f); w = 1024 if n.endswith('-c.jpg') else 2048
    if im.width > w: im = im.resize((w, w // 2), Image.LANCZOS)
    im.save(f'{m}/2k/{n}', quality=90, subsampling=0)

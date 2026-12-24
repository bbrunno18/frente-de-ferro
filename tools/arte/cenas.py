"""Acabamento das cenas do menu: fumaça no horizonte, luz de filme, e saída em webp (grande e miniatura).
Uso: python3 cenas.py <pasta com art_*.png> <src/assets>"""
import sys, glob, os
import numpy as np
from PIL import Image
SRC, A = sys.argv[1], sys.argv[2]
P = [Image.open(f'{A}/fx/smoke_{n}.png').convert('RGBA').getchannel('A') for n in ('01', '02', '04', '07', '10')]
# colunas de fumaça: (x, y da base, altura, largura inicial, força), em fração da imagem
SMOKE = {'campanha': [(.40, .575, .52, .02, .62), (.63, .56, .30, .012, .4)], 'online': [(.10, .56, .4, .016, .5), (.86, .55, .5, .02, .5)], 'planicie': [(.34, .5, .3, .012, .4)], 'crateras': [(.3, .56, .45, .02, .55), (.52, .55, .28, .012, .4)],
         'rio': [(.46, .47, .28, .012, .35)], 'dunas': [(.42, .56, .42, .016, .5)], 'canions': [(.38, .56, .5, .02, .6)], 'neve': [(.36, .56, .45, .018, .5)], 'outono': [(.4, .55, .42, .016, .45)], 'vilarejo': [(.44, .55, .48, .018, .6)],
         'costa': [(.52, .56, .42, .016, .45)], 'alpes': [(.4, .55, .36, .014, .4)], 'cidade': [(.3, .5, .5, .02, .6), (.62, .5, .36, .014, .45)]}
for f in sorted(glob.glob(SRC + '/art_*.png')):
    n = os.path.basename(f)[4:-4]; rng = np.random.default_rng(len(n) * 7 + ord(n[0])); im = Image.open(f).convert('RGB'); W, H = im.size
    sky = np.asarray(im)[int(H * .3), int(W * .3)].astype(float); dark = tuple(int(v) for v in sky * .22 + np.array([20, 18, 16]))
    for (x, y, h, w0, a) in SMOKE.get(n, []):
        N = 46; L = Image.new('L', (W, H))
        for i in range(N):
            t = i / N; s = int(W * (w0 + .13 * t ** 1.25) * rng.uniform(.8, 1.25)) * 2; px = x * W + (t ** 1.7) * W * .16 + rng.normal() * s * .10; py = y * H - t * h * H + rng.normal() * s * .05
            q = P[rng.integers(5)].resize((s, s)).rotate(rng.uniform(0, 360)); q = q.point(lambda v, k=a * (1 - t) ** 1.1 * .55: int(v * k))
            box = (int(px - s / 2), int(py - s / 2)); base = L.crop((box[0], box[1], box[0] + s, box[1] + s)); b, c = np.asarray(base).astype(float) / 255, np.asarray(q).astype(float) / 255
            L.paste(Image.fromarray(((1 - (1 - b) * (1 - c)) * 255).astype(np.uint8)), box)
        m = np.asarray(L).astype(float); yy = np.arange(H)[:, None]; m *= np.clip((y * H + 6 - yy) / (H * .03), 0, 1)     # some atrás da linha do horizonte
        # quem está na frente do céu (árvores, blindados) continua na frente da fumaça
        g = np.asarray(im).astype(float); lum = g.mean(2); ref = np.median(lum, axis=1, keepdims=True); m *= np.clip(1 - (ref - lum - 14) / 26, 0, 1)
        im = Image.composite(Image.new('RGB', (W, H), dark), im, Image.fromarray(m.astype(np.uint8)))
    a = np.asarray(im).astype(np.float32) / 255; a = a * .94 + a * a * (3 - 2 * a) * .06
    yy, xx = np.mgrid[0:H, 0:W]; r = np.hypot((xx / W - .55) * .9, yy / H - .52); a *= (1 - .42 * np.clip((r - .42) / .5, 0, 1) ** 1.5)[..., None]
    a += (rng.normal(size=(H, W, 1)) * .010).astype(np.float32); out = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    out.save(f'{A}/menu/{n}.webp', quality=72, method=6)
    if n not in ('campanha', 'online'): out.crop((int(W * .36), int(H * .24), W, int(H * .88) // 1)).resize((256, 144), Image.LANCZOS).save(f'{A}/menu/{n}-mini.webp', quality=74, method=6)
    print(n, os.path.getsize(f'{A}/menu/{n}.webp') // 1024, 'KB')

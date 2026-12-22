"""Produção das texturas do jogo a partir de fotografias CC0 da Poly Haven.
Uso: python3 texturas.py <pasta com os clones zuujis-cc0/polyhaven-*> <pasta src/assets>
Cada chão vira 2 arquivos: <nome>.webp (cor, 768²) e <nome>_n.webp (tons de cinza, 3 painéis 512²: normal X, normal Y, altura)."""
import sys, os, glob
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

SRC, OUT = sys.argv[1], sys.argv[2]
def find(name, *keys):
    for k in keys:
        g = glob.glob(f'{SRC}/*/{name}/1k/{name}_{k}_1k.jpg')
        if g: return g[0]
    raise FileNotFoundError(name + str(keys))

# nome: (textura, cor média desejada sRGB, quanto das manchas grandes some, contraste, saturação)
GROUND = {
  'grama':     ('forrest_ground_01', (98, 97, 61), .80, 1.0, .72),
  'grama2':    ('grass_ground', (116, 104, 68), .7, 1.25, .85),
  'terra':     ('brown_mud_dry', (104, 84, 60), .7, .9, .8),
  'pedra':     ('cobblestone_03', (94, 87, 76), .8, .9, .9),
  'areia':     ('sand_01', (160, 134, 96), .75, 1.05, .9),
  'areia2':    ('dry_ground_01', (142, 120, 90), .8, 1.1, .9),
  'cascalho':  ('rocky_trail', (138, 114, 84), .7, .95, .9),
  'estrada':   ('gravel_road', (126, 106, 80), .7, 1.5, .7),
  'neve':      ('snow_02', (208, 213, 220), .8, .9, .6),
  'neve2':     ('snow_field_aerial', (172, 177, 186), .7, .75, .5),
  'lama':      ('brown_mud', (86, 78, 68), .8, 1.1, .9),
  'folhas':    ('forest_leaves_04', (120, 84, 50), .85, .95, .85),
  'folhas2':   ('forest_leaves_02', (118, 98, 54), .85, .9, .8),
  'solo':      ('forest_ground_04', (86, 70, 52), .7, 1.1, .9),
  'trilha':    ('stony_dirt_path', (82, 66, 50), .7, .85, .8),
  'calcamento':('cobblestone_embedded_asphalt', (124, 108, 86), .8, 1.0, .8),
}
def blurw(a, s): return np.stack([gaussian_filter(a[..., i], s, mode='wrap') for i in range(a.shape[2])], 2)

def ground():
    os.makedirs(OUT + '/ground', exist_ok=True)
    for nm, (t, mean, flat, con, sat) in GROUND.items():
        a = np.asarray(Image.open(find(t, 'diff', 'col', 'diffuse')).convert('RGB').resize((768, 768), Image.LANCZOS)).astype(np.float32)
        low = blurw(a, 60); m0 = a.reshape(-1, 3).mean(0)
        a = a - (low - m0) * flat                       # some com as manchas que denunciam a repetição
        l = a @ np.array([.299, .587, .114], np.float32)
        a = l[..., None] + (a - l[..., None]) * sat
        a = (a - a.reshape(-1, 3).mean(0)) * con + np.array(mean, np.float32)
        Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/ground/{nm}.webp', quality=66, method=6)
        n = np.asarray(Image.open(find(t, 'nor_gl')).convert('RGB').resize((512, 512), Image.LANCZOS))
        try: hp = find(t, 'disp')
        except FileNotFoundError: hp = find(t, 'diff', 'col')     # sem mapa de altura: usa a luminosidade
        h = np.asarray(Image.open(hp).convert('L').resize((512, 512), Image.LANCZOS)).astype(np.float32)
        h = h - gaussian_filter(h, 50, mode='wrap'); h = np.clip(128 + h / (h.std() + 1e-3) * 42, 0, 255).astype(np.uint8)
        Image.fromarray(np.concatenate([n[..., 0], n[..., 1], h], 1)).save(f'{OUT}/ground/{nm}_n.webp', quality=62, method=6)

# ---------- folhagem ----------
rng = np.random.default_rng(7)
def cut(img, box):  # recorta folha sobre fundo preto
    a = np.asarray(img.crop(box)).astype(np.float32); al = np.clip((a.max(2) - 26) * 9, 0, 255)
    im = Image.fromarray(np.dstack([a, al]).astype(np.uint8), 'RGBA'); return im.crop(im.getchannel('A').getbbox())
def bleed(im):  # preenche a cor atrás do transparente (sem franja preta nos mipmaps)
    a = np.asarray(im).astype(np.float32); w = a[..., 3:] / 255; acc = a[..., :3] * w; ww = w.copy(); out = acc.copy(); ow = ww.copy()
    for s in (2, 6, 18, 60):
        k = blurw(acc, s); kw = gaussian_filter(ww[..., 0], s)[..., None]; miss = np.clip(1 - ow, 0, 1); out += k / np.maximum(kw, 1e-4) * miss * (kw > 1e-4); ow += miss * (kw > 1e-4)
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), a[..., 3]]).astype(np.uint8), 'RGBA')
def cluster(leaves, S, n, size, tint=(1, 1, 1), droop=.25):
    cv = Image.new('RGBA', (S, S)); 
    for i in range(n):
        k = i / n; r = (rng.random() ** .55) * S * .40 * (1.04 - .30 * k); th = rng.random() * 6.283
        x, y = S / 2 + np.cos(th) * r, S / 2 + np.sin(th) * r * .92
        lf = leaves[rng.integers(len(leaves))]; sz = size * rng.uniform(.75, 1.25)
        l2 = lf.resize((max(2, int(lf.width / lf.height * sz)), int(sz)), Image.LANCZOS).rotate(np.degrees(-th) + 90 + rng.uniform(-70, 70), expand=True, resample=Image.BICUBIC)
        sh = (.42 + .62 * k) * rng.uniform(.85, 1.15) * (1.10 - .28 * (y / S))     # folhas de trás e de baixo mais escuras
        a = np.asarray(l2).astype(np.float32); a[..., :3] *= sh * np.array(tint); cv.alpha_composite(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA'), (int(np.clip(x - l2.width / 2, 0, S - l2.width)), int(np.clip(y - l2.height / 2, 0, S - l2.height))))
    return cv
def nature():
    os.makedirs(OUT + '/nature', exist_ok=True)
    isl = Image.open(glob.glob(SRC + '/*/island_tree_02/1k/textures/island_tree_02_leaves_diff_1k.jpg')[0]).convert('RGB')
    k = isl.width / 356
    L = [cut(isl, tuple(int(v * k) for v in b)) for b in [(6, 4, 52, 182), (60, 4, 120, 142), (128, 6, 172, 142), (184, 14, 232, 142), (244, 4, 296, 150), (8, 220, 64, 354), (78, 202, 132, 354), (150, 212, 202, 354)]]
    # atlas 2×2 (512 por célula): 3 copas de folha + 1 ramo de pinheiro
    A = Image.new('RGBA', (1024, 1024))
    for i, (n, s) in enumerate([(1250, 27), (1000, 30), (760, 28)]): A.paste(cluster(L, 512, n, s), ((i % 2) * 512, (i // 2) * 512))
    fir = Image.open(glob.glob(SRC + '/*/fir_tree_01/1k/textures/fir_tree_01_twig_diff_1k.jpg')[0]).convert('RGB'); arm = np.asarray(Image.open(glob.glob(SRC + '/*/fir_tree_01/1k/textures/fir_tree_01_twig_arm_1k.jpg')[0]).convert('RGB')).astype(np.float32)
    al = np.clip((arm[..., 1] - 168) * 6, 0, 255); f4 = np.dstack([np.asarray(fir).astype(np.float32) * 1.25, al])
    def fc(b): b = [int(v * k) for v in b]; return Image.fromarray(np.clip(f4[b[1]:b[3], b[0]:b[2]], 0, 255).astype(np.uint8), 'RGBA')
    tw = [fc((104, 144, 226, 284)), fc((226, 160, 340, 294)), fc((232, 28, 340, 132)), fc((74, 14, 152, 112))]
    B = Image.new('RGBA', (512, 512))     # ramo largo: raminhos ao longo de um eixo, da base (embaixo) à ponta
    for i in range(46):
        t = i / 45; side = -1 if i % 2 else 1; y = 440 - t * 330; w = 210 * (1 - t * .72); z = tw[rng.integers(4)]; z = z.resize((int(w * .9), int(w)), Image.LANCZOS)
        z = z.rotate(-side * (62 - 42 * t) + rng.uniform(-8, 8), expand=True, resample=Image.BICUBIC, center=(z.width / 2, z.height)); a = np.asarray(z).astype(np.float32); a[..., :3] *= .62 + .5 * t + rng.uniform(-.08, .08); z = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')
        x = 256 + side * w * .13 * (1 - t) - z.width / 2; B.alpha_composite(z, (int(np.clip(x, 0, 512 - z.width)), int(np.clip(y - z.height * .62, 0, 512 - z.height))))
    A.paste(B, (512, 512)); bk = Image.open(glob.glob(SRC + '/*/island_tree_02/1k/textures/island_tree_02_branches_diff_1k.jpg')[0]).convert('RGBA').resize((160, 160)).crop((40, 40, 96, 96)); A.paste(bk, (0, 968))
    bleed(A).save(OUT + '/nature/copas.webp', quality=74, alpha_quality=80, method=6)
    grass()
def grass():  # 4 touceiras densas desenhadas folha a folha (as fotos têm lâminas finas demais para a distância do jogo)
    from PIL import ImageDraw
    K = 3; G = Image.new('RGBA', (1024 * K, 256 * K)); d = ImageDraw.Draw(G)
    for c in range(4):
        n = [120, 95, 80, 105][c]
        for i in range(n):
            f = i / n; x0 = (c * 256 + 128 + rng.normal() * 34) * K; lean = rng.normal() * [.5, .75, .95, .6][c] + (x0 / K - c * 256 - 128) / 95; L = rng.uniform(70, 235) * (.75 + .25 * f) * K; w = rng.uniform(2.6, 5.2) * K
            pts = []; 
            for j in range(9):
                t = j / 8; y = 255 * K - L * (t - .22 * t * t * abs(lean)); x = x0 + lean * L * .42 * t ** 1.8; x = np.clip(x, (c * 256 + 4) * K, (c * 256 + 252) * K); pts.append((x, y, w * (1 - t) ** .7))
            straw = rng.random() < .3; base = np.array((150, 134, 84) if straw else (104, 116, 58)) * rng.uniform(.75, 1.2) * (.6 + .5 * f)
            for j in range(8):
                (xa, ya, wa), (xb, yb, wb) = pts[j], pts[j + 1]; col = tuple(int(v) for v in np.clip(base * (.55 + .75 * (j / 7)), 0, 255)) + (255,)
                d.polygon([(xa - wa, ya), (xa + wa, ya), (xb + wb, yb), (xb - wb, yb)], fill=col)
    bleed(G.resize((1024, 256), Image.LANCZOS)).save(OUT + '/nature/capim.webp', quality=78, alpha_quality=85, method=6)
def rocks():  # atlas de 3 colunas, tons neutros (a cor de cada mapa entra por instância)
    A = Image.new('RGB', (1536, 512))
    for i, n in enumerate(['namaqualand_boulder_04', 'rock_07', 'rock_09']):
        a = np.asarray(Image.open(find_model(n)).convert('RGB').resize((512, 512), Image.LANCZOS)).astype(np.float32); l = a.mean(2, keepdims=True)
        a = l + (a - l) * .55; a = (a - a.mean()) * 1.1 + 150; A.paste(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), (i * 512, 0))
    A.save(OUT + '/nature/pedras.webp', quality=72, method=6)
def find_model(n): return glob.glob(f'{SRC}/*/{n}/1k/textures/{n}_diff_1k.jpg')[0]
def walls():  # paredes e telhados: cor relativa (a tinta vem do material), 512²
    for nm, t in {'tijolo': 'large_red_bricks', 'zinco': 'worn_corrugated_iron', 'tabua': 'brown_planks_03'}.items():
        a = np.asarray(Image.open(find(t, 'diff')).convert('RGB').resize((512, 512), Image.LANCZOS)).astype(np.float32); low = blurw(a, 70); a = a - (low - a.reshape(-1, 3).mean(0)) * .7
        l = a.mean(2, keepdims=True); a = l + (a - l) * (.75 if nm != 'zinco' else .9); a = a / a.reshape(-1, 3).mean(0) * 128
        Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/nature/{nm}.webp', quality=66, method=6)
ground(); nature(); rocks(); walls()

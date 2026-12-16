"""Page-bottom art: public-domain / CC0 pictures of Java and Sumatra, re-toned as a terracotta halftone.

Each source is cropped, turned into ink density (sky and paper drop out), printed as round dots on a
45° screen, and faded up into the page and in from the left. Output: an alpha mask in terracotta.

usage: photoart.py SRC_DIR OUT_DIR [scene ...]
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

W, H = 1600, 480
X = Y = None

# crop: fractions of the source (x0, y0, x1, y1); bp/wp: black and white points of luminance;
# sky: how much a blue cast lifts toward paper; gamma > 1 opens the light tones.
SCENES = {
    'temple': dict(src='dieng', crop=(0.147, 0.22, 0.858, 0.80), bp=0.22, wp=0.80, gamma=1.15, sky=1.4, flip=True),
    'terraces': dict(src='noordkust', crop=(0.015, 0.33, 0.972, 0.90), bp=0.22, wp=0.80, gamma=1.15, sky=1.4),
    'lake': dict(src='patenggang', crop=(0.205, 0.30, 0.762, 0.725), bp=0.22, wp=0.80, gamma=1.15, sky=1.4),
    'harbour': dict(src='tapanuli', crop=(0.02, 0.10, 0.98, 0.88), bp=0.10, wp=0.80, gamma=1.8, sky=1.4),
    'volcano': dict(src='merapi', crop=(0.0, 0.16, 1.0, 0.80), bp=0.22, wp=0.84, gamma=1.1, sky=1.6),
}


def grid(w, h):
    global W, H, X, Y
    W, H = w, h
    X = np.arange(W)[None, :].repeat(H, 0).astype(float)
    Y = np.arange(H)[:, None].repeat(W, 1).astype(float)


def ink_of(img, cfg):
    rgb = np.asarray(img.convert('RGB')).astype(float) / 255
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    blue = np.clip((rgb[..., 2] - rgb[..., 0]) * 3, 0, 1)  # skies and distant water
    lum = np.clip(lum + cfg['sky'] * blue * 0.35, 0, 1)
    ink = np.clip((cfg['wp'] - lum) / (cfg['wp'] - cfg['bp']), 0, 1) ** cfg['gamma']
    return ink


def place(cfg, src_dir):
    im = Image.open(f"{src_dir}/{cfg['src']}.jpg")
    w, h = im.size
    x0, y0, x1, y1 = cfg['crop']
    im = im.crop((int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h)))
    if cfg.get('flip'):
        im = im.transpose(Image.FLIP_LEFT_RIGHT)
    scale = H / im.height
    im = im.resize((max(int(im.width * scale), 1), H), Image.LANCZOS)
    ink = ink_of(im, cfg)
    canvas = np.zeros((H, W))
    iw = ink.shape[1]
    if iw >= W:
        canvas[:] = ink[:, iw - W:]
    else:
        canvas[:, W - iw:] = ink
        # the picture's left edge melts into the empty paper
        edge = np.clip((X[:, W - iw:] - (W - iw)) / (iw * 0.45), 0, 1) ** 1.6
        canvas[:, W - iw:] *= edge
    return canvas


def halftone(t, cell, angle=np.pi / 4):
    ca, sa = np.cos(angle), np.sin(angle)
    u = (X * ca + Y * sa) / cell
    v = (-X * sa + Y * ca) / cell
    cu, cv = np.round(u), np.round(v)
    dist = np.hypot((u - cu) * cell, (v - cv) * cell)
    cx = (cu * ca - cv * sa) * cell
    cy = (cu * sa + cv * ca) * cell
    ti = t[np.clip(cy.round().astype(int), 0, H - 1), np.clip(cx.round().astype(int), 0, W - 1)]
    rad = cell * np.sqrt(np.clip(ti, 0, 1) / np.pi) * 1.08
    # no dot at all where there is no ink, so empty paper stays empty
    return np.clip(rad - dist + 0.5, 0, 1) * np.clip(rad / 0.7, 0, 1)


def fade():
    up = np.clip((Y / H - 0.08) / 0.6, 0, 1) ** 1.8
    left = np.clip((X / W - 0.04) / 0.45, 0, 1) ** 1.3
    return up * (0.2 + 0.8 * left)


def render(name, src_dir, out_dir):
    cfg = SCENES[name]
    # Each width is printed at its own size, so the dots stay round and crisp on a phone too.
    for w, cell in ((1600, 4.0), (800, 2.6)):
        grid(w, w * 3 // 10)
        ink = gaussian_filter(place(cfg, src_dir) * fade(), cfg.get('soften', 0.5) * w / 1600)
        a = halftone(ink, cell=cell)
        rgba = np.zeros((H, W, 4), np.uint8)
        rgba[..., 0], rgba[..., 1], rgba[..., 2] = 0xB4, 0x41, 0x16  # terracotta; CSS lifts it at night
        rgba[..., 3] = (a * 255).astype(np.uint8)
        Image.fromarray(rgba, 'RGBA').save(f'{out_dir}/{name}-{w}.webp', 'WEBP', quality=50, alpha_quality=30, method=6)


if __name__ == '__main__':
    src_dir, out_dir = sys.argv[1], sys.argv[2]
    for name in sys.argv[3:] or SCENES:
        render(name, src_dir, out_dir)
        print(name)

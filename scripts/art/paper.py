"""Oxarium paper: a seamless tile of fibre, tooth and a little mottle, drawn from noise (our own asset).

Writes two greyscale-ish webp tiles meant for CSS blending over the paper token:
  paper-light.webp  near white, multiplied over the light paper (only darkens, by a few percent)
  paper-dark.webp   near black, screened over the night paper (only lightens, quieter)
"""
import sys
import numpy as np
from PIL import Image

OUT = sys.argv[1]
N = int(sys.argv[2]) if len(sys.argv) > 2 else 640
Q = int(sys.argv[3]) if len(sys.argv) > 3 else 85
rng = np.random.default_rng(34)


def periodic_noise(n, lo, hi, power):
    """Band-limited noise on a torus (FFT), so the tile repeats without a seam."""
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f, f)
    r = np.hypot(fx, fy)
    spec = rng.normal(size=(n, n)) + 1j * rng.normal(size=(n, n))
    amp = np.where((r >= lo) & (r <= hi), 1.0 / np.maximum(r, 1) ** power, 0)
    out = np.real(np.fft.ifft2(spec * amp))
    return (out - out.mean()) / out.std()


mottle = periodic_noise(N, 2, 12, 1.2)  # cloudy unevenness, kept small so the repeat does not show
tooth = periodic_noise(N, N // 6, N // 2, 0.0)  # fine surface grain

# Fibres: long, nearly straight strands that wrap round the tile edges.
fib = np.zeros((N, N))
def strand(length, weight, wobble):
    x, y = rng.uniform(0, N, 2)
    ang = rng.uniform(0, np.pi)
    for _ in range(int(length * 2)):
        ang += rng.normal(0, wobble)
        x += np.cos(ang) * 0.5
        y += np.sin(ang) * 0.5
        fib[int(y) % N, int(x) % N] += weight

scale = (N / 512) ** 2
for _ in range(int(260 * scale)):
    strand(rng.uniform(14, 40), rng.uniform(0.6, 1.0), 0.06)
for _ in range(int(900 * scale)):
    strand(rng.uniform(3, 10), rng.uniform(0.3, 0.7), 0.05)

from scipy.ndimage import gaussian_filter
fib = gaussian_filter(np.clip(fib, 0, 2), 0.7, mode='wrap')
ink = 0.8 * (mottle + 2.5) + 0.35 * np.clip(tooth, 0, None) + 2.6 * fib


def save(values, path):
    g = np.clip(values, 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([g, g, g]), 'RGB').save(path, 'WEBP', quality=Q, method=6)


# Light: 255 is "no change" under multiply; the darkest fibre takes ~8% off the paper.
lo = np.clip(ink, 0, None)
light = 255 - np.clip(lo / 6.0, 0, 1) * 11
save(light, f'{OUT}/paper-light.webp')
# Dark: 0 is "no change" under screen; fibres lift the night paper a little, quieter than by day.
dark = np.clip(lo / 6.0, 0, 1) * 8
save(dark, f'{OUT}/paper-dark.webp')

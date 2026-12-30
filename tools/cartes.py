"""Cartes des zones pour l'écran « Navigation libre » : fonds et relief réels, 2048 px de côté.
   raw/venv/bin/python tools/cartes.py"""
import json, zlib
import numpy as np
from PIL import Image

for d, haut in (('public/data/', 420), ('public/data/aven/', 130)):
    n = json.load(open(d + 'monde.json'))['n']
    raw = np.frombuffer(zlib.decompress(open(d + 'relief.bin', 'rb').read()), np.uint8)
    v = (raw[:n * n].astype(np.uint16) | raw[n * n:2 * n * n].astype(np.uint16) << 8).astype(np.int16).astype(np.int32).reshape(n, n)
    v[:, 0] = np.cumsum(v[:, 0])
    h = np.cumsum(v, axis=1).astype(np.int16)[:4096, :4096] * 0.1
    h = h.reshape(2048, 2, 2048, 2).mean(axis=(1, 3))
    dy, dx = np.gradient(h)
    t = np.clip(h / haut, 0, 1)[..., None]
    terre = (np.array([236, 219, 170]) - np.array([34, 44, 52]) * t) * np.clip(1 + (dx + dy) * 0.035, 0.76, 1.12)[..., None]
    bande = np.digitize(-h, [5, 10, 20, 50])
    mer = np.array([[122, 186, 212], [160, 208, 226], [196, 226, 236], [226, 240, 243], [246, 249, 247]], float)[bande]
    bord = np.zeros(h.shape, bool)
    bord[:-1] |= bande[:-1] != bande[1:]; bord[:, :-1] |= bande[:, :-1] != bande[:, 1:]
    mer[bord] -= [38, 28, 18]
    sec = h > 0
    cote = sec & ~(np.roll(sec, 1, 0) & np.roll(sec, -1, 0) & np.roll(sec, 1, 1) & np.roll(sec, -1, 1))
    im = np.where(sec[..., None], terre, mer); im[cote] = [52, 58, 58]
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(d + 'carte.webp', quality=82, method=6)
    print(d, round(len(open(d + 'carte.webp', 'rb').read()) / 1024), 'ko')

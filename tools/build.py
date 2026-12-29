"""Transforme raw/ en données légères pour le jeu (public/data)."""
import json, math, os, zlib, struct, sys
import numpy as np, tifffile
from PIL import Image
from scipy import ndimage as ni
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch import ROOT, RAW, SIZE, N, LAT0, LON0, M_LAT, M_LON, LA0, LO0, LA1, LO1
Image.MAX_IMAGE_PIXELS = None
OUT = os.path.join(ROOT, "public/data"); os.makedirs(OUT + "/ortho", exist_ok=True)
px = lambda lat, lon: ((lon - LON0) * M_LON, -(lat - LAT0) * M_LAT)

# --- relief et fonds
h = np.fromfile(os.path.join(RAW, "relief.f32"), "<f4").reshape(N, N).astype(np.float32)
void = h < -50; flat = void | (h <= 0.45)
lab, k = ni.label(flat); sizes = np.bincount(lab.ravel()); sizes[0] = 0
sea = np.isin(lab, np.where(sizes > 6000)[0])
sea = ni.binary_opening(sea, iterations=1) | (sea & void)
land = ~sea; lab, k = ni.label(land); sizes = np.bincount(lab.ravel()); sizes[0] = 0
land = np.isin(lab, np.where(sizes >= 6)[0]); sea = ~land
step = SIZE / (N - 1)
dsea = ni.distance_transform_edt(sea) * step; dland = ni.distance_transform_edt(land) * step
b = tifffile.imread(os.path.join(RAW, "bathy.tif")).astype(np.float64); b = np.where(np.isfinite(b), b, 0)
br, bc = b.shape
lat = np.linspace(LA1, LA0, N); lon = np.linspace(LO0, LO1, N)
ri = (LA1 + .01 - lat) / (LA1 - LA0 + .02) * br - .5; ci = (lon - (LO0 - .01)) / (LO1 - LO0 + .02) * bc - .5
R, C = np.meshgrid(ri, ci, indexing="ij")
em = ni.map_coordinates(np.minimum(b, -1.0), [R, C], order=1, mode="nearest")
near = -(0.4 + dsea * 0.075 + 1.6 * np.minimum(dsea / 40, 1))
w = np.clip((dsea - 60) / 420, 0, 1); depth = near * (1 - w) + np.minimum(em, -3) * w
depth = np.where(dsea < 480, np.maximum(depth, near * 1.6), depth)
lh = np.where(void, 0.6, np.maximum(h, 0.5)); lh = np.where(dland < step * 1.5, np.maximum(lh, 0.8), lh)
g = np.where(land, lh, depth).astype(np.float32)
q = np.round(g * 10).astype(np.int32)
d = np.diff(q, axis=1, prepend=0); d[1:, 0] = np.diff(q[:, 0]); d = d.astype("<i2")
raw = d.tobytes(); a = np.frombuffer(raw, np.uint8).reshape(-1, 2); raw = a[:, 0].tobytes() + a[:, 1].tobytes()
z = zlib.compress(raw, 9); open(OUT + "/relief.bin", "wb").write(z); print("relief", len(z) // 1024, "Ko, terre", land.mean())

# --- photo aérienne : la mer est remplacée par la couleur de la côte la plus proche
im = np.asarray(Image.open(os.path.join(RAW, "ortho.png"))).astype(np.float32); M = im.shape[0]
sm = np.asarray(Image.fromarray((land * 255).astype(np.uint8)).resize((M, M), Image.BILINEAR)) > 150
sm = ni.binary_erosion(sm, iterations=2)
idx = ni.distance_transform_edt(~sm, return_distances=False, return_indices=True)
im = im[idx[0], idx[1]]; lum = im.mean(2, keepdims=True)
im = np.clip(lum + (im - lum) * 1.12, 0, 255); img = Image.fromarray(im.astype(np.uint8))
img.resize((2048, 2048), Image.LANCZOS).save(OUT + "/ortho/base.webp", quality=74, method=6)
T = M // 8; tiles = []
for i in range(8):
    for j in range(8):
        n = N // 8; s = land[i * n:(i + 1) * n + 1, j * n:(j + 1) * n + 1]; ds = dland[i * n:(i + 1) * n + 1, j * n:(j + 1) * n + 1]
        if s.sum() > 60 and (s & (ds < 1500)).any(): img.crop((j * T, i * T, (j + 1) * T, (i + 1) * T)).save(OUT + f"/ortho/{i}{j}.webp", quality=68, method=6); tiles.append(f"{i}{j}")
print("tuiles", len(tiles))

# --- bâtiments
B = json.load(open(os.path.join(RAW, "batiments.json"))); keep = []
def simplify(p, eps):
    if len(p) < 3: return p
    a, b2 = np.array(p[0]), np.array(p[-1]); v = b2 - a; L = np.hypot(*v) or 1
    ds = [abs(v[0] * (q[1] - a[1]) - v[1] * (q[0] - a[0])) / L if L > 1e-6 else math.hypot(q[0] - a[0], q[1] - a[1]) for q in p[1:-1]]
    i = int(np.argmax(ds)) + 1
    return simplify(p[:i + 1], eps)[:-1] + simplify(p[i:], eps) if ds[i - 1] > eps else [p[0], p[-1]]
for ring, ht, alt, nat in B:
    pts = [px(c[1], c[0]) for c in ring]
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]; cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
    if abs(cx) > SIZE / 2 - 50 or abs(cz) > SIZE / 2 - 50: continue
    area = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
    gi, gj = int((cz + SIZE / 2) / step), int((cx + SIZE / 2) / step); dl = dland[gi, gj]; ht = ht or 6
    if dl <= 0 and dsea[gi, gj] > 30: continue
    ok = area > 45 if dl < 350 else (area > 130 or ht > 14) if dl < 1000 else (area > 350 and ht > 9 or ht > 24) if dl < 2200 else (ht > 32 and area > 200) if dl < 5000 else False
    if not ok: continue
    far = np.array(pts); m = len(pts) // 2; s = simplify(pts[:m + 1], 1.2 if dl < 500 else 2.2)[:-1] + simplify(pts[m:], 1.2 if dl < 500 else 2.2)[:-1]
    if len(s) < 3 or len(s) > 90: continue
    if sum((s[i][0] - s[i - 1][0]) * (s[i][1] + s[i - 1][1]) for i in range(len(s))) < 0: s = s[::-1]
    base = float(min(g[min(N - 1, max(0, int((p[1] + SIZE / 2) / step))), min(N - 1, max(0, int((p[0] + SIZE / 2) / step)))] for p in s))
    c = im[min(M - 1, int((cz + SIZE / 2) / SIZE * M)), min(M - 1, int((cx + SIZE / 2) / SIZE * M))]
    keep.append((cx, cz, max(base, 0.5), ht, c, s))
buf = bytearray(struct.pack("<I", len(keep))); nv = 0
for cx, cz, base, ht, c, s in keep:
    buf += struct.pack("<ffHHBBBB", cx, cz, int(base * 10), int(min(ht, 200) * 10), int(c[0]), int(c[1]), int(c[2]), len(s)); nv += len(s)
    for p in s: buf += struct.pack("<hh", int((p[0] - cx) * 10), int((p[1] - cz) * 10))
z = zlib.compress(bytes(buf), 9); open(OUT + "/batiments.bin", "wb").write(z); print("batiments", len(keep), "sommets", nv, len(z) // 1024, "Ko")

# --- balisage et lieux
o = json.load(open(os.path.join(RAW, "osm.json"))); nodes = {e["id"]: e for e in o["elements"] if e["type"] == "node"}
marks, places = [], []
for e in o["elements"]:
    t = e.get("tags", {}); ty = t.get("seamark:type")
    if "lat" in e: la, lo = e["lat"], e["lon"]
    elif e["type"] == "way" and e.get("nodes") and e["nodes"][0] in nodes:
        ns = [nodes[n] for n in e["nodes"] if n in nodes]; la, lo = sum(n["lat"] for n in ns) / len(ns), sum(n["lon"] for n in ns) / len(ns)
    else: continue
    x, z_ = px(la, lo)
    if max(abs(x), abs(z_)) > SIZE / 2 - 100: continue
    if ty in ("light_major", "light_minor", "beacon_lateral", "beacon_cardinal", "buoy_lateral", "buoy_cardinal", "buoy_special_purpose", "beacon_isolated_danger", "landmark"):
        gk = lambda *ks: next((t[k] for k in ks if k in t), None)
        gi, gj = int((z_ + SIZE / 2) / step), int((x + SIZE / 2) / step)
        if dland[gi, gj] > 500: continue
        marks.append(dict(type=ty, name=gk("seamark:name", "name"), x=round(x, 1), z=round(z_, 1), y=round(float(max(g[gi, gj], 0)), 1), cat=gk("seamark:buoy_lateral:category", "seamark:beacon_lateral:category", "seamark:buoy_cardinal:category", "seamark:beacon_cardinal:category"),
            light=gk("seamark:light:character", "seamark:light:1:character"), color=gk("seamark:light:colour", "seamark:light:1:colour"), period=gk("seamark:light:period", "seamark:light:1:period")))
    if t.get("place") in ("island", "islet", "locality") and t.get("name"): places.append(dict(name=t["name"], kind=t["place"], x=round(x), z=round(z_)))
json.dump(dict(size=SIZE, n=N, lat0=LAT0, lon0=LON0, mLat=M_LAT, mLon=M_LON, tiles=tiles, marks=marks, places=places), open(OUT + "/monde.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("marques", len(marks), "lieux", len(places)); print([p["name"] for p in places][:200])

# --- carte de contrôle
v = np.zeros((N, N, 3), np.uint8); dd = np.clip(-g / 80, 0, 1)
v[sea] = np.stack([200 - 180 * dd[sea], 235 - 150 * dd[sea], 245 - 90 * dd[sea]], 1).astype(np.uint8); v[land] = np.asarray(img.resize((N, N)))[land]
Image.fromarray(v).resize((1400, 1400)).save(os.path.join(RAW, "controle.png"))

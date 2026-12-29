"""Télécharge les données réelles de la rade de Marseille dans raw/ : relief et photo aérienne IGN, bâtiments BD TOPO, balisage OSM, fonds EMODnet."""
import json, math, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
LAT0, LON0 = 43.26, 5.34
M_LAT, M_LON = 111100.0, 111320.0 * math.cos(math.radians(LAT0))
SIZE, N = 22528.0, 4097          # 5,5 m entre deux points
ORTHO = 8192                     # 2,75 m par pixel
UA = {"User-Agent": "map-data-fetch/1.0"}
WMS = "https://data.geopf.fr/wms-r/wms"
H = SIZE / 2
LA0, LO0, LA1, LO1 = LAT0 - H / M_LAT, LON0 - H / M_LON, LAT0 + H / M_LAT, LON0 + H / M_LON


def get(url, data=None, retries=5):
    for i in range(retries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=180) as r:
                return r.read()
        except Exception as e:
            print("  reprise", i, str(e)[:120], file=sys.stderr); time.sleep(3 * (i + 1))
    raise RuntimeError(url[:200])


def wms(layer, fmt, b, w, h):
    q = dict(SERVICE="WMS", VERSION="1.3.0", REQUEST="GetMap", LAYERS=layer, STYLES="", CRS="EPSG:4326",
             BBOX=",".join(map(str, b)), WIDTH=w, HEIGHT=h, FORMAT=fmt)
    return get(WMS + "?" + urllib.parse.urlencode(q))


def relief():
    out = os.path.join(RAW, "relief.f32")
    if os.path.exists(out): return
    dla, dlo = (LA1 - LA0) / (N - 1), (LO1 - LO0) / (N - 1)
    grid = np.zeros((N, N), np.float32); t = 1024
    def one(rc):
        r0, c0 = rc; rows, cols = min(t + 1, N - r0), min(t + 1, N - c0); top = LA1 - r0 * dla
        b = (top - (rows - 1) * dla - dla / 2, LO0 + c0 * dlo - dlo / 2, top + dla / 2, LO0 + (c0 + cols - 1) * dlo + dlo / 2)
        a = np.frombuffer(wms("ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES", "image/x-bil;bits=32", b, cols, rows), "<f4").reshape(rows, cols)
        grid[r0:r0 + rows, c0:c0 + cols] = a; print("  relief", rc, a.min(), a.max())
    with ThreadPoolExecutor(4) as ex: list(ex.map(one, [(r, c) for r in range(0, N - 1, t) for c in range(0, N - 1, t)]))
    grid.tofile(out)


def ortho():
    out = os.path.join(RAW, "ortho.png")
    if os.path.exists(out): return
    img = Image.new("RGB", (ORTHO, ORTHO)); t = 1024; k = ORTHO // t
    def one(ij):
        i, j = ij
        b = (LA1 - (i + 1) * (LA1 - LA0) / k, LO0 + j * (LO1 - LO0) / k, LA1 - i * (LA1 - LA0) / k, LO0 + (j + 1) * (LO1 - LO0) / k)
        return ij, wms("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg", b, t, t)
    with ThreadPoolExecutor(6) as ex:
        for (i, j), raw in ex.map(one, [(i, j) for i in range(k) for j in range(k)]):
            img.paste(Image.open(BytesIO(raw)).convert("RGB"), (j * t, i * t))
    img.save(out); print("  photo ok")


def osm():
    out = os.path.join(RAW, "osm.json")
    if os.path.exists(out): return
    bb = f"{LA0},{LO0},{LA1},{LO1}"
    q = f'[out:json][timeout:120];(node["seamark:type"]({bb});way["natural"="coastline"]({bb});node["place"~"island|islet|locality"]({bb});way["place"~"island|islet"]({bb});relation["place"~"island|islet"]({bb});way["man_made"~"breakwater|pier|groyne"]({bb}););out body;>;out skel qt;'
    for ep in ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"):
        try:
            d = get(ep, urllib.parse.urlencode({"data": q}).encode(), 2)
            if d.lstrip()[:1] == b"{": open(out, "wb").write(d); print("  osm", len(d)); return
        except RuntimeError: pass
    print("  osm ECHEC")


def bathy():
    out = os.path.join(RAW, "bathy.tif")
    if os.path.exists(out): return
    try:
        d = get(f"https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet:mean&subset=Lat({LA0-.01},{LA1+.01})&subset=Long({LO0-.01},{LO1+.01})&format=image/tiff", retries=3)
        open(out, "wb").write(d); print("  fonds", len(d), d[:40])
    except RuntimeError as e: print("  fonds ECHEC", e)


def batiments():
    out = os.path.join(RAW, "batiments.json")
    if os.path.exists(out): return
    # bande littorale seulement
    b = f"43.205,5.28,{LA1},5.415,urn:ogc:def:crs:EPSG::4326"
    def page(start):
        q = dict(SERVICE="WFS", VERSION="2.0.0", REQUEST="GetFeature", TYPENAMES="BDTOPO_V3:batiment", OUTPUTFORMAT="application/json",
                 SRSNAME="EPSG:4326", COUNT=5000, STARTINDEX=start, BBOX=b, PROPERTYNAME="hauteur,altitude_minimale_sol,geometrie,nature,usage_1", SORTBY="cleabs")
        return json.loads(get("https://data.geopf.fr/wfs/ows?" + urllib.parse.urlencode(q)))
    first = page(0); total = first.get("totalFeatures") or first.get("numberMatched"); print("  batiments", total)
    feats = first["features"]; step = len(feats)
    with ThreadPoolExecutor(4) as ex:
        for d in ex.map(page, range(step, total, step)): feats += d["features"]
    res = []
    for f in feats:
        g = f["geometry"]
        if not g: continue
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        p = f["properties"]
        for poly in polys: res.append([[[round(c[0], 6), round(c[1], 6)] for c in poly[0]], p.get("hauteur"), p.get("altitude_minimale_sol"), p.get("nature")])
    json.dump(res, open(out, "w")); print("  batiments", len(res))


if __name__ == "__main__":
    for f in (bathy, osm, relief, ortho, batiments):
        print(f.__name__, flush=True)
        try: f()
        except Exception as e: print("  ERREUR", f.__name__, repr(e)[:300])
    print("fini")

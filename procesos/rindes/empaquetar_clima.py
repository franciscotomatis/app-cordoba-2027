"""Empaqueta el clima diario 1981-hoy (CHIRPS y ERA5-Land) para que la app lea una celda sola por HTTP Range.

clima.bin: un registro comprimido (deflate) por celda de 0,1° con zona agrícola. Cada registro son bytes, serie tras
serie: tmax y tmin (0,5 °C, desde -20), ET0 (0,1 mm, ×20) y lluvia de las 4 subceldas CHIRPS de 0,05° (NO, NE, SO, SE;
código = 10·√mm). clima-indice.json: posición de cada celda. El .bin se publica en el release `clima-v1` de GitHub.

Uso: python empaquetar_clima.py <carpeta Clima/diario> <salida.bin>
"""
import json, sys, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import netCDF4, numpy as np, shapely
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
D = Path(__file__).resolve().parents[2] / "public" / "datos" / "rindes"
A = range(1981, 2027)
CULT = ("soja-total", "maiz", "trigo-total", "girasol", "sorgo", "algodon", "cebada-total")

def main(carpeta, salida):
    era = [netCDF4.Dataset(f"{carpeta}/era5_{a}.nc") for a in A]; chi = [netCDF4.Dataset(f"{carpeta}/chirps_{a}.nc") for a in A]
    fe = np.concatenate([n["fecha"][:].data for n in era]); fc = np.concatenate([n["fecha"][:].data for n in chi])
    nd = min(len(fe), len(fc)); assert (fe[:nd] == fc[:nd]).all() and (np.diff(fe[:nd]) == 1).all()
    la, lo = era[0]["lat"][:].data, era[0]["lon"][:].data; cla, clo = chi[0]["lat"][:].data, chi[0]["lon"][:].data
    ha = {}
    for c in CULT:
        for k, v in json.load(open(D / f"{c}.json"))["deptos"].items(): ha[k] = ha.get(k, 0) + sum(filter(None, v["s"][-10:])) / 10
    zona = shapely.union_all([shapely.from_geojson(json.dumps(f["geometry"])).buffer(.03) for f in json.load(open(D / "departamentos.json", encoding="utf-8"))["features"] if ha.get(f["id"], 0) > 2000])
    shapely.prepare(zona); X, Y = np.meshgrid(lo, la); usa = shapely.intersects(zona, shapely.box(X - .05, Y - .05, X + .05, Y + .05))
    print(nd, "días;", int(usa.sum()), "celdas", flush=True)
    dias = fe[:nd].astype("datetime64[D]"); j = (dias - dias.astype("datetime64[Y]")).astype(int) + 1
    es = lambda t: .6108 * np.exp(17.27 * t / (t + 237.3)); idx, pos = {}, 0
    with open(salida, "wb") as sal, ThreadPoolExecutor(8) as ex:
        for i0 in range(1, len(la), 15):
            i1 = min(i0 + 15, len(la))
            if not usa[i0:i1].any(): continue
            L = lambda ns, v, a, b: np.concatenate([n[v][:, a:b] .filled(np.nan).astype("f4") for n in ns])[:nd]
            with ThreadPoolExecutor(1) as uno: tx, tn, td, rs, u = (L(era, v, i0, i1) for v in ("tmax", "tmin", "rocio", "radiacion", "viento"))
            k0 = abs(cla - (la[i0] + .025)).argmin(); pp = L(chi, "lluvia", k0, k0 + 2 * (i1 - i0))
            T = (tx + tn) / 2; dl = 4098 * es(T) / (T + 237.3) ** 2; vs = (es(tx) + es(tn)) / 2; va = np.minimum(es(td), vs); fi = np.radians(la[i0:i1])[None, :, None]; J = j[:, None, None]
            dr = 1 + .033 * np.cos(2 * np.pi * J / 365); de = .409 * np.sin(2 * np.pi * J / 365 - 1.39); ws = np.arccos(-np.tan(fi) * np.tan(de))
            ra = 37.6 * dr * (ws * np.sin(fi) * np.sin(de) + np.cos(fi) * np.cos(de) * np.sin(ws))
            rn = .77 * rs - 4.903e-9 * ((tx + 273.16) ** 4 + (tn + 273.16) ** 4) / 2 * (.34 - .14 * np.sqrt(va)) * (1.35 * np.minimum(rs / (.75 * ra), 1) - .35)
            u2 = np.maximum(u * .748, .5); et = np.maximum((.408 * dl * rn + .0665 * 900 / (T + 273) * u2 * (vs - va)) / (dl + .0665 * (1 + .34 * u2)), .1)
            b8 = lambda x: np.clip(np.nan_to_num(np.round(x)), 0, 255).astype("u1")
            q = [b8((tx + 20) * 2), b8((tn + 20) * 2), b8(np.round(et, 1) * 20)]; pr = b8(10 * np.sqrt(np.maximum(pp, 0)))
            def reg(c):
                i, m = c; n = abs(clo - (lo[m] - .025)).argmin()
                if np.isnan(tx[:, i, m]).any() or np.isnan(pp[:, 2 * i:2 * i + 2, n:n + 2]).any(): return c, None
                s = [z[:, i, m] for z in q] + [pr[:, 2 * i + a, n + b] for a in (0, 1) for b in (0, 1)]
                o = zlib.compressobj(9, wbits=-15); return c, o.compress(np.concatenate(s).tobytes()) + o.flush()
            for (i, m), r in ex.map(reg, zip(*np.where(usa[i0:i1]))):
                if r: sal.write(r); idx[f"{round(la[i0 + i] * 10)}_{round(lo[m] * 10)}"] = [pos, len(r)]; pos += len(r)
            print(f"fila {i1}: {len(idx)} celdas, {pos / 1e6:.0f} MB", flush=True)
    json.dump({"desde": str(dias[0]), "dias": nd, "celdas": idx}, open(Path(__file__).resolve().parents[2] / "src" / "lib" / "rindes" / "clima-indice.json", "w"), separators=(",", ":"))
    print("TERMINADO")
main(*sys.argv[1:3])

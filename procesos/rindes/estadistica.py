"""Ajuste estadístico final del simulador: razón entre rinde y lo esperable según lo simulado y lo que pasó en cada etapa.

Una regresión con penalidad por cultivo, entrenada con todos los departamentos (y con los ensayos donde ayudan). Las
campañas se reparten en 12 grupos y cada una se evalúa con coeficientes que no la vieron. Deja src/lib/rindes/coeficientes.json.
Lo probado y descartado (no mejoraba en campañas no vistas): XGBoost, interacciones con la latitud, recalibrar los
parámetros de FAO por cultivo y simular varios puntos por departamento. Algodón se sacó: correlación nula o negativa.

Uso: node volcar.ts <cultivo> para cada uno y después python estadistica.py
"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
sys.stdout.reconfigure(encoding="utf-8")
AQUI = Path(__file__).resolve().parent; F = AQUI / "fuentes"; GRUPOS = 12
R = [f"{m}{e}" for e in "VCL" for m in ("seca", "exc", "calor", "frio", "et0", "dias")] + ["cosecha"]
# cultivo: (usa las etapas, penalidad, peso de los ensayos)
# Las etapas quedaron solo en trigo: es el único donde mejoran a la vez en departamentos y en ensayos.
CONF = {"soja-1ra": (0, .01, 0), "soja-2da": (0, .01, 0), "maiz": (0, .01, 0), "girasol": (0, .01, 0), "sorgo": (0, .01, 0), "trigo-total": (1, .5, .3)}
# Días y demanda de agua se dejan afuera: cambian con la fecha de siembra y hacían extrapolar mal
USA = [i for i, k in enumerate(R) if not k.startswith(("dias", "et0"))]
def tabla(c):
    t = json.load(open(F / f"tabla_{c}.json"))
    return (pd.DataFrame(t["D"], columns=["id", "prov", "lat", "anio", "y", "sim"] + R + ["ha"]), pd.DataFrame(t["E"], columns=["loc", "prov", "lat", "anio", "r", "sim"] + R + ["gm", "s", "e"]))
def equis(d, etapas): return np.c_[d.sim.values - 1, d[[R[i] for i in USA]].values] if etapas else d.sim.values[:, None] - 1
def ridge(X, y, w, lam):
    m, s = np.average(X, axis=0, weights=w), X.std(0) + 1e-9; Z = (X - m) / s; b0 = np.average(y, weights=w)
    b = np.linalg.solve((Z * w[:, None]).T @ Z + lam * w.sum() * np.eye(Z.shape[1]), (Z * w[:, None]).T @ (y - b0)) / s
    return np.r_[b0 - m @ b, b]
def filas(e):
    """Cada cultivar es una fila, relativa a la media de su localidad (y grupo de madurez) sin la tendencia de los años."""
    q = e.explode("r").reset_index(drop=True); q["r"] = q.r.astype(float); l = np.log(q.r); l = l - np.polyval(np.polyfit(q.anio, l, 1), q.anio)
    g = q["loc"] + (q.gm if q.gm.nunique() > 3 else ""); q["g"] = g; n = q.groupby(g).anio.transform("nunique")
    q["y"] = np.exp(l - l.groupby(g).transform("mean")).clip(.3, 1.9); return q[n >= 3]
años = np.arange(1981, 2027); GR = {int(a): k % GRUPOS for k, a in enumerate(np.random.RandomState(1).permutation(años))}
sal = {"grupos": GR, "medidas": USA, "cultivos": {}}
for c, (et, lam, pe) in CONF.items():
    d, e = tabla(c); d["y"] = d.y.clip(.1, 2); X, y = equis(d, et), d.y.values; q = filas(e) if len(e) else None
    g = d.anio.map(GR).values
    def ajusta(a, fuera):
        XX, yy, w = X[a], y[a], np.ones(a.sum())
        if pe:
            k = ~q.anio.map(GR).isin(fuera).values; XX, yy, w = np.r_[XX, equis(q[k], et)], np.r_[yy, q.y.values[k]], np.r_[w, np.full(k.sum(), pe * a.sum() / k.sum())]
        return ridge(XX, yy, w, lam)
    B = [ajusta(g != k, [k]) for k in range(GRUPOS)]; todo = ajusta(np.ones(len(d), bool), [])
    p = np.array([B[k][0] + X[i] @ B[k][1:] for i, k in enumerate(g)]); base = np.array([y[g != k].mean() for k in range(GRUPOS)])[g]
    r = [np.corrcoef(p[i], y[i])[0, 1] for i in d.groupby("id").indices.values() if len(i) >= 12]
    linea = f"{c:12s} depto: r {np.nanmedian(r):.2f} error {100*np.mean(abs(p-y)):.1f} vs {100*np.mean(abs(base-y)):.1f}"
    o = {"todo": [round(float(v), 5) for v in todo], "grupos": [[round(float(v), 5) for v in b] for b in B], "r": round(float(np.nanmedian(r)), 2)}
    o["dudas"] = [round(float(v), 3) for v in np.quantile(y - p, np.arange(.025, 1, .05))]  # para departamentos sin historia
    if q is not None and len(q):
        XE = equis(q, et); pE = np.array([B[k][0] + XE[i] @ B[k][1:] for i, k in enumerate(q.anio.map(GR))]); yE = q.y.values
        rE = [np.corrcoef(pE[i], yE[i])[0, 1] for i in q.groupby("g").indices.values() if len(set(q.anio.values[i])) >= 5 and pE[i].std() > 0]
        # Kilos: lo esperable del departamento × nivel de ensayo de la provincia (sin la localidad evaluada) × razón simulada
        z = q[q.e.notna() & (q.e > 0)].copy(); z["p"] = pE[q.e.notna() & (q.e > 0)]; z["k"] = z.r / z.e
        niv = np.array([z.k[(z["loc"] != l)].median() for l in z["loc"].unique()]); niv = dict(zip(z["loc"].unique(), niv)); k0 = z["loc"].map(niv)
        e1, e0 = (abs(z.e * k0 * z.p - z.r) / z.r).mean(), (abs(z.e * k0 - z.r) / z.r).mean()
        lin = z.groupby("prov").agg(k=("k", "median"), n=("loc", "nunique")); 
        linea += f" | ensayo ({q['loc'].nunique()} loc): r por fila {np.nanmedian(rE):.2f}, error kilos {100*e1:.0f}% vs {100*e0:.0f}% · ensayo/depto {z.k.median():.2f} " + str({a: (round(b.k, 2), int(b.n)) for a, b in lin.iterrows() if b.n >= 4})
        o["ensayo"] = {"veces": round(float(z.k.median()), 2), "localidades": int(z["loc"].nunique()), "error": round(100 * float(e1)), "errorBase": round(100 * float(e0))}
    print(linea); sal["cultivos"][c] = o
# Cebada: no hay historia oficial suficiente; se prueba con los coeficientes de trigo sobre sus ensayos
d, e = tabla("cebada-total"); q = filas(e); XE = equis(q, 1); b = np.array(sal["cultivos"]["trigo-total"]["todo"]); p = b[0] + XE @ b[1:]
sal["cultivos"]["cebada-total"] = {**{k: sal["cultivos"]["trigo-total"][k] for k in ("todo", "grupos", "dudas")}, "r": None}
print("cebada con coeficientes de trigo: r por fila", round(np.nanmedian([np.corrcoef(p[i], q.y.values[i])[0, 1] for i in q.groupby("g").indices.values() if len(set(q.anio.values[i])) >= 5]), 2), "· con el simulado solo", round(np.nanmedian([np.corrcoef(q.sim.values[i], q.y.values[i])[0, 1] for i in q.groupby("g").indices.values() if len(set(q.anio.values[i])) >= 5]), 2), "localidades", q["loc"].nunique())
z = q[q.e.notna()]; print("cebada ensayo/depto", round((z.r / z.e).median(), 2) if len(z) else None)
json.dump(sal, open(AQUI.parents[1] / "src/lib/rindes/coeficientes.json", "w"), separators=(",", ":"))

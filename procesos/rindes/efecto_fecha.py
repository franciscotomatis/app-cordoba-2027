"""Cuánto cambia el rinde por día de atraso en la siembra, medido en ensayos: misma localidad y campaña (y grupo de
madurez en soja), distintas fechas. Los tramos van a FECHAS en src/lib/rindes/ajuste.ts. Usa las tablas de volcar.ts.

Control: cada localidad se estima con las demás. Error = diferencia media con lo que pasó, en % (sin efecto / motor solo / tramos).
"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
sys.stdout.reconfigure(encoding="utf-8")
F = Path(__file__).resolve().parent / "fuentes"
# cultivo: (tablas, inicio del año agrícola, quiebres dd/mm; antes del primero no hay efecto)
CONF = {"soja": (["soja-1ra", "soja-2da"], "07-01", ["11-01", "12-01"]), "maiz": (["maiz"], "07-01", ["09-01"]),
        "girasol": (["girasol"], "07-01", ["10-15"]), "trigo y cebada": (["trigo-total", "cebada-total"], "01-01", ["06-01", "07-01"])}
for nom, (tablas, ini, quiebres) in CONF.items():
    e = pd.DataFrame([dict(c=c, loc=x[0], anio=x[3], r=np.median(x[4]), n=len(x[4]), sim=x[5], gm=x[-3], s=x[-2]) for c in tablas for x in json.load(open(F / f"tabla_{c}.json"))["E"]])
    dia = lambda mmdd: (pd.Timestamp(f"2001-{mmdd}") - pd.Timestamp(f"2001-{ini}")).days
    e["d"] = (pd.to_datetime(e.s) - pd.to_datetime(e.anio.astype(str) + "-" + ini)).dt.days
    e = e[(e.n >= 3) & (e.sim > 0)].copy(); e["g"] = e["loc"] + e.anio.astype(str) + (e.gm.str[:3] if nom == "soja" else "") + (e.c if "trigo" in nom else "")
    e = e[e.groupby("g").d.transform(lambda x: x.max() - x.min()) >= 10].reset_index(drop=True)
    centro = lambda v: v - v.groupby(e.g).transform("mean")
    k = [dia(q) for q in quiebres] + [999]
    X = np.c_[tuple(centro(e.d.clip(a, b) - a) for a, b in zip(k, k[1:]))]; y = centro(np.log(e.r)).values; m = centro(np.log(e.sim.clip(.1))).values
    ajuste = lambda i: np.linalg.lstsq(X[i], y[i], rcond=None)[0]
    L = e["loc"].unique(); p = np.zeros(len(e))
    for l in L: i = (e["loc"] == l).values; p[i] = X[i] @ ajuste(~i)
    rng = np.random.default_rng(0); idx = {l: np.flatnonzero(e["loc"] == l) for l in L}
    B = np.array([ajuste(np.concatenate([idx[l] for l in rng.choice(L, len(L))])) for _ in range(300)]); err = lambda q: 100 * np.mean(abs(y - q))
    print(f"{nom}: {e.g.nunique()} comparaciones, {len(L)} localidades. Error {err(0):.1f} / {err(m):.1f} / {err(p):.1f}")
    for q, b, lo, hi in zip(quiebres, ajuste(slice(None)), *np.quantile(B, [.05, .95], axis=0)): print(f"   desde {q}: {100*b:+.2f} % por día [{100*lo:+.2f} a {100*hi:+.2f}]")

"""Ensayos con fecha de siembra para calibrar.ts (queda en fuentes/, fuera del repo). Uso: exportar_ensayos.py <rendimientos.sqlite>"""
import json, sqlite3, sys
from pathlib import Path
import pandas as pd
e = pd.read_sql("select * from ensayos where dudoso=0 and fecha_siembra is not null and lat is not null and rinde_kg_ha>0", sqlite3.connect(sys.argv[1]))
f = pd.to_datetime(e.fecha_siembra, errors="coerce"); e["f"] = f; e = e[f.notna()]
m = e.f.dt.month; inv = e.cultivo.isin(["Trigo", "Cebada"])
e = e[(inv & m.between(4, 9)) | (~inv & ((m >= 8) | (m <= 2)))].copy()
tarde = (e.f.dt.month == 12) & (e.f.dt.day >= 5) | (e.f.dt.month <= 2)
e["c"] = e.cultivo.map({"Maíz": "maiz", "Girasol": "girasol", "Sorgo": "sorgo", "Trigo": "trigo-total", "Cebada": "cebada-total", "Soja": "soja-1ra"})
e.loc[(e.c == "soja-1ra") & tarde, "c"] = "soja-2da"
o = []
for (c, i, s, la, lo), g in e.groupby(["c", "id_ensayo", e.f.dt.strftime("%Y-%m-%d"), "lat", "lon"]):
    o.append({"c": c, "s": s, "lat": la, "lon": lo, "prov": g.provincia.iloc[0], "dep": str(g.departamento_id.iloc[0]).split(".")[0].zfill(5), "loc": g.localidad.iloc[0], "gm": str(g.grupo_madurez.iloc[0]), "r": g.rinde_kg_ha.round().astype(int).tolist()})
json.dump(o, open(Path(__file__).parent / "fuentes/ensayos.json", "w", encoding="utf-8"), ensure_ascii=False)
d = pd.DataFrame(o); d["n"] = d.r.str.len(); d["dia"] = pd.to_datetime(d.s).dt.strftime("%m-%d")
print(d.groupby("c").agg(ens=("c", "size"), filas=("n", "sum")).to_string())
for c in ("maiz", "soja-1ra", "girasol", "trigo-total", "sorgo"):
    q = d[d.c == c]; x = pd.to_datetime(q.s); off = (x - pd.to_datetime((x.dt.year - (x.dt.month < 4)).astype(str) + ("-07-01" if c != "trigo-total" else "-01-01"))).dt.days
    b = pd.Timestamp("2001-07-01" if c != "trigo-total" else "2001-01-01"); t = off.groupby(q.prov).quantile([.1, .5, .9]).unstack(); t["n"] = q.prov.value_counts()
    print(c, {p: [(b + pd.Timedelta(days=int(v))).strftime("%d/%m") for v in r[[.1, .5, .9]]] + [int(r.n)] for p, r in t.iterrows() if r.n >= 8})

"""Rinde del lote: estimado por campaña (observado) y simulado con AquaCrop (distribución esperable).

Estimado: rinde del departamento (MAGyP) × cómo anduvo el lote frente a los lotes vecinos del
mismo cultivo, medido con el NDVI máximo de la campaña y el Mapa Nacional de Cultivos.
Simulado: AquaCrop (FAO) con clima del punto desde 1981 y la textura del suelo; el nivel se
ajusta al promedio del departamento y la variación entre años la da el modelo.
"""
import warnings
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from comun import redondear

DATOS = Path(__file__).resolve().parent / "datos" / "rindes_departamento.csv"
NDVI_SUELO = 0.15  # NDVI de suelo desnudo: el rinde se escala con el NDVI por encima de esto

# cultivo -> (nombre en MAGyP, parámetros AquaCrop, siembra MM/DD, ventana del NDVI máximo)
CULTIVOS = {
    "Soja de primera": ("soja 1ra", "SoybeanGDD", "11/05", ("01-15", "03-31")),
    "Soja de segunda": ("soja 2da", "SoybeanGDD", "12/15", ("02-01", "04-15")),
    "Maíz": ("maíz", "MaizeGDD", "10/01", ("12-15", "02-28")),
    "Girasol": ("girasol", "SunflowerGDD", "09/25", ("12-01", "02-10")),
    "Sorgo": ("sorgo", "SorghumGDD", "11/15", ("01-15", "03-31")),
    "Trigo": ("trigo total", "WheatGDD", "06/10", ("09-15", "11-15")),
}
SIMULADOS = ["Soja de primera", "Maíz", "Trigo", "Girasol"]


def rindes_depto(departamento_id):
    d = pd.read_csv(DATOS, dtype={"departamento_id": str})
    return d[d.departamento_id == str(departamento_id).zfill(5)]


def serie_depto(tabla, nombre_magyp, anios=20):
    s = tabla[(tabla.cultivo == nombre_magyp) & (tabla.rendimiento_kgxha > 0)] \
        .set_index("anio").rendimiento_kgxha.sort_index()
    return s[s.index > s.index.max() - anios] if len(s) else s


def _ventana(campania, ventana, cultivo):
    a0 = int(campania[:4])
    if cultivo == "Trigo":
        return f"{a0}-{ventana[0]}", f"{a0}-{ventana[1]}"
    # Ventanas que cruzan el año nuevo (diciembre a febrero) empiezan en el primer año de la campaña
    inicio = a0 if ventana[0] > ventana[1] else a0 + 1
    return f"{inicio}-{ventana[0]}", f"{a0 + 1}-{ventana[1]}"


def historico(grilla, clases_mnc, lote_dentro, tabla, maximo_ndvi, aviso=print):
    """Rinde estimado del lote por campaña y cultivo (desde 2019/20, cuando hay mapa de cultivos)."""
    from cultivos import INVIERNO, VERANO
    filas = []
    for c, (ver, inv) in clases_mnc.items():
        campania = c.replace("_", "/")
        cods_v = {v: k for k, v in VERANO.items()}
        cereal = (inv[lote_dentro] == 16).mean() >= 0.4
        candidatos = []
        for nombre, cod in (("Soja", cods_v["Soja"]), ("Maíz", cods_v["Maíz"]), ("Girasol", 12), ("Sorgo", 18)):
            if (ver[lote_dentro] == cod).mean() >= 0.3:
                cultivo = nombre if nombre != "Soja" else ("Soja de segunda" if cereal else "Soja de primera")
                candidatos.append((cultivo, ver == cod))
        if cereal:
            candidatos.append(("Trigo", inv == 16))
        for cultivo, mascara in candidatos:
            nombre_magyp, _, _, ventana = CULTIVOS[cultivo]
            ini, fin = _ventana(campania, ventana, cultivo)
            if fin > date.today().isoformat():
                continue
            ndvi = maximo_ndvi(grilla, ini, fin)
            en_lote = mascara & lote_dentro & np.isfinite(ndvi)
            vecinos = mascara & ~lote_dentro & np.isfinite(ndvi)
            if en_lote.sum() < 10 or vecinos.sum() < 50:
                continue
            n_lote, n_vec = float(np.median(ndvi[en_lote])), float(np.median(ndvi[vecinos]))
            indice = float(np.clip((n_lote - NDVI_SUELO) / max(n_vec - NDVI_SUELO, 0.05), 0.5, 1.5))
            s = serie_depto(tabla, nombre_magyp, 100)
            depto = float(s.get(int(campania[:4]), np.nan)) if len(s) else np.nan
            filas.append({"campania": campania, "cultivo": cultivo,
                          "ndvi_lote": redondear(n_lote, 3), "ndvi_vecinos": redondear(n_vec, 3),
                          "indice_relativo": redondear(indice, 2),
                          "rinde_depto_kg": None if np.isnan(depto) else int(depto),
                          "rinde_lote_kg": None if np.isnan(depto) else int(round(depto * indice, -1))})
            aviso(f"rinde: {campania} {cultivo} índice {indice:.2f}")
    return filas


def simular(clima_df, clase_suelo, tabla, indice_lote=1.0, aviso=print):
    """AquaCrop por campaña y cultivo; nivel ajustado al departamento y al índice del lote."""
    from aquacrop import AquaCropModel, Crop, InitialWaterContent, Soil
    warnings.filterwarnings("ignore")
    ultimo = clima_df.index.max()
    salida = {}
    for cultivo in SIMULADOS:
        nombre_magyp, parametros, siembra, _ = CULTIVOS[cultivo]
        mes, dia = map(int, siembra.split("/"))
        rindes = {}
        for anio in range(clima_df.index.min().year, ultimo.year + 1):
            ini = pd.Timestamp(anio, mes, dia) - pd.Timedelta(days=1)
            fin = ini + pd.Timedelta(days=270)
            if ini < clima_df.index.min() or fin > ultimo:
                continue
            tramo = clima_df[ini:fin].reset_index().rename(columns={"fecha": "Date"})
            tramo = tramo[["MinTemp", "MaxTemp", "Precipitation", "ReferenceET", "Date"]]
            try:
                m = AquaCropModel(sim_start_time=ini.strftime("%Y/%m/%d"), sim_end_time=fin.strftime("%Y/%m/%d"),
                                  weather_df=tramo, soil=Soil(clase_suelo), crop=Crop(parametros, planting_date=siembra),
                                  initial_water_content=InitialWaterContent(wc_type="Pct", value=[60]))
                m.run_model(till_termination=True)
                r = m.get_simulation_results()
                if len(r):
                    rindes[anio] = float(r["Dry yield (tonne/ha)"].iloc[0]) * 1000
            except Exception as e:  # una campaña que no corre no frena el resto
                aviso(f"aquacrop {cultivo} {anio}: {e}")
        if not rindes:
            continue
        sim = pd.Series(rindes)
        depto = serie_depto(tabla, nombre_magyp, 15)
        comunes = sim.index.intersection(depto.index)
        factor = float(depto[comunes].mean() / sim[comunes].mean()) if len(comunes) >= 5 and sim[comunes].mean() > 0 else None
        ajustado = sim * (factor or 1) * indice_lote
        salida[cultivo] = {
            "campanias": len(sim), "desde": int(sim.index.min()),
            "p10_kg": int(round(ajustado.quantile(0.1), -1)), "p50_kg": int(round(ajustado.median(), -1)),
            "p90_kg": int(round(ajustado.quantile(0.9), -1)),
            "cv_pct": redondear(ajustado.std() / ajustado.mean() * 100, 1),
            "factor_ajuste": redondear(factor, 2), "indice_lote": redondear(indice_lote, 2),
            # Cuánto sigue la simulación a los rindes reales del departamento, año a año (-1 a 1)
            "correlacion_depto": redondear(float(np.corrcoef(sim[comunes], depto[comunes])[0, 1]), 2)
            if len(comunes) >= 5 else None,
            "serie": [{"anio": int(a), "simulado_kg": int(round(v, -1)),
                       "depto_kg": int(depto[a]) if a in depto.index else None} for a, v in ajustado.items()],
        }
        aviso(f"aquacrop {cultivo}: {len(sim)} campañas, P50 {salida[cultivo]['p50_kg']} kg/ha")
    return salida


def resumen_depto(tabla):
    res = {}
    for nombre, magyp in (("Soja", "soja total"), ("Maíz", "maíz"), ("Trigo", "trigo total"), ("Girasol", "girasol")):
        s = serie_depto(tabla, magyp, 20)
        if len(s) < 5:
            continue
        res[nombre] = {"media_kg": int(s.mean()), "cv_pct": redondear(s.std() / s.mean() * 100, 1),
                       "peor": {"anio": f"{int(s.idxmin())}/{str(int(s.idxmin()) + 1)[2:]}", "kg": int(s.min())},
                       "serie": [{"anio": int(a), "kg": int(v)} for a, v in s.items()]}
    return res

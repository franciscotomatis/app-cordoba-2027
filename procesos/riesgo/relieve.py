"""Relieve del lote con el modelo digital de terreno GEM-15 (Google, 15 m).

Bajos sin salida (relleno de depresiones por inundación prioritaria), curva de superficie
por cota y la grilla de cotas que usa el simulador de anegamiento del navegador.
"""
import heapq

import ee
import numpy as np

from comun import GrillaGrados, a_base64, png, redondear

GEM = "projects/climate-and-sustainability/assets/gem-15_v1_1"
MARGEN_M = 300
CELDAS_MAX_SIMULADOR = 60_000


def rellenar(z):
    """Relleno de depresiones (priority-flood, Barnes 2014): cota a la que llega el agua quieta."""
    alto, ancho = z.shape
    lleno = z.copy()
    visto = np.zeros(z.shape, bool)
    cola = []
    for i in range(alto):
        for j in (0, ancho - 1):
            heapq.heappush(cola, (z[i, j], i, j))
            visto[i, j] = True
    for j in range(1, ancho - 1):
        for i in (0, alto - 1):
            heapq.heappush(cola, (z[i, j], i, j))
            visto[i, j] = True
    vecinos = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))
    while cola:
        c, i, j = heapq.heappop(cola)
        for di, dj in vecinos:
            a, b = i + di, j + dj
            if 0 <= a < alto and 0 <= b < ancho and not visto[a, b]:
                visto[a, b] = True
                if lleno[a, b] < c:
                    lleno[a, b] = c
                heapq.heappush(cola, (lleno[a, b], a, b))
    return lleno


def bajar_dtm(grilla):
    dtm = ee.ImageCollection(GEM).select("dtm").mosaic().unmask(-9999).toFloat()
    z = grilla.pixeles(dtm)
    z = z[z.dtype.names[0]] if z.dtype.names else z
    z = z.astype(np.float32)
    z[z < -9000] = np.nan
    if np.isnan(z).any():  # huecos sueltos: se rellenan con la mediana para no cortar el flujo
        z[np.isnan(z)] = np.nanmedian(z)
    return z


def analizar(lote, aviso=print):
    grilla = GrillaGrados(lote, 15, MARGEN_M)
    if grilla.ancho * grilla.alto > CELDAS_MAX_SIMULADOR:
        grilla = GrillaGrados(lote, 30, MARGEN_M)
    aviso(f"relieve: grilla de {grilla.ancho}×{grilla.alto} celdas de {grilla.celda_y_m:.0f} m")
    z = bajar_dtm(grilla)
    lleno = rellenar(z.astype(np.float64)).astype(np.float32)
    prof = lleno - z
    d = grilla.dentro
    zl = z[d]
    zmin = float(zl.min())
    gy, gx = np.gradient(z, grilla.celda_y_m, grilla.celda_x_m)
    pendiente = np.hypot(gx, gy) * 100
    bajo = (prof >= 0.05) & d
    curva = [{"sobre_minimo_m": h, "ha": redondear((zl <= zmin + h).sum() * grilla.ha_celda, 1),
              "pct": redondear((zl <= zmin + h).mean() * 100, 1)} for h in (0.25, 0.5, 1.0, 2.0)]
    res = {
        "fuente": "GEM-15 v1.1 (Google, terreno desnudo, 15 m)",
        "celda_m": redondear(grilla.celda_y_m, 0),
        "cota_min": redondear(zmin), "cota_max": redondear(zl.max()),
        "desnivel_m": redondear(zl.max() - zmin), "pendiente_media_pct": redondear(pendiente[d].mean(), 2),
        "bajos_ha": redondear(bajo.sum() * grilla.ha_celda, 1),
        "bajos_pct": redondear(bajo.sum() / d.sum() * 100, 1),
        "bajos_prof_max_m": redondear(prof[d].max()),
        "volumen_bajos_m3": redondear((prof * bajo).sum() * grilla.ha_celda * 10_000, 0),
        "curva_superficie": curva,
    }
    rel = z - zmin
    tope = max(float(np.percentile(rel[d], 98)), 0.5)
    vmax_bajos = max(float(np.percentile(prof[bajo], 95)) if bajo.any() else 0.2, 0.1)
    capas = {
        "limites": grilla.limites,
        "elevacion": {"png": png(rel, "terrain", -0.2, tope, None, 0.8), "rango_m": redondear(tope)},
        "bajos": {"png": png(np.where(prof >= 0.05, prof, np.nan), "oceano", 0, vmax_bajos, None, 0.85),
                  "vmax_m": redondear(vmax_bajos)},
    }
    return res, capas, grilla, z


def grilla_simulador(grilla, z, recurrencia=None, pico=None):
    """Lo que necesita el simulador del navegador, compacto (enteros en base64)."""
    base = float(np.floor(z.min() * 100) / 100)
    sim = {
        "ancho": grilla.ancho, "alto": grilla.alto, "limites": grilla.limites,
        "celda_x_m": grilla.celda_x_m, "celda_y_m": grilla.celda_y_m, "cota_base": base,
        "cota_cm": a_base64(np.round((z - base) * 100).astype(np.int16)),
        "dentro": a_base64(grilla.dentro.astype(np.uint8)),
    }
    if recurrencia is not None:
        sim["recurrencia"] = a_base64(np.nan_to_num(recurrencia).clip(0, 100).astype(np.uint8))
    if pico is not None:
        sim["agua_pico"] = a_base64((np.nan_to_num(pico) >= 0.5).astype(np.uint8))
    return sim

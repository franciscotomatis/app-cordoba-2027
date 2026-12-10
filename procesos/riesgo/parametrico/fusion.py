"""Fusión de radar, ópticas y lluvia en observaciones de agua por píxel.

Reemplaza con reglas explícitas al modelo entrenado de la presentación (que no es público):

1. Radar (S1): agua si VV < umbral.
2. Óptico (S2): agua si MNDWI > umbral en píxeles sin nube. Veta al radar: si hay una
   observación óptica despejada a ≤ N días que ve suelo seco, el píxel del radar no cuenta
   como agua (corta el falso positivo de suelo desnudo liso). Suma fechas a la serie, pero su
   agua solo cuenta si el radar cercano también la ve (la niebla da MNDWI positivo).
3. Lluvia (CHIRPS): el agua nueva que el radar ve sin confirmación óptica (días nublados)
   solo cuenta si llovió lo suficiente antes. El agua que ya estaba en la pasada anterior
   se mantiene, porque un anegamiento dura semanas después de la lluvia.
4. Mancha mínima: el agua tiene que formar manchas contiguas de al menos X ha.
5. JRC: el agua permanente no cuenta; opcionalmente, solo cuenta dentro de la huella histórica.
"""
import math

import numpy as np
import pandas as pd
from scipy import ndimage

from .reglas import filtro_mediana


def agua_radar(vv, cfg):
    vv = filtro_mediana(vv, cfg["filtro_speckle_px"])
    agua = (vv < cfg["umbral_vv_db"]).astype(np.float32)
    agua[np.isnan(vv)] = np.nan
    return agua


def agua_optica(mndwi, nube, cfg):
    agua = (mndwi > cfg["s2_umbral_mndwi"]).astype(np.float32)
    agua[np.isnan(mndwi) | np.isnan(nube) | (nube > cfg["s2_prob_nube_max"])] = np.nan
    return agua


def vetar_con_optico(fechas_s1, agua_s1, fechas_s2, agua_s2, ventana):
    """Devuelve (radar vetado, máscara de píxeles con óptico despejado cerca)."""
    salida = agua_s1.copy()
    con_optico = np.zeros(agua_s1.shape, dtype=bool)
    for i, f in enumerate(fechas_s1):
        dist = np.abs((fechas_s2 - f.normalize()).days)
        cerca = np.nonzero(dist <= ventana)[0]
        if not len(cerca):
            continue
        mas_cercano = np.full(agua_s1.shape[1:], np.nan, dtype=np.float32)
        for j in cerca[np.argsort(-dist[cerca])]:  # el más cercano se escribe último
            v = agua_s2[j]
            mas_cercano[~np.isnan(v)] = v[~np.isnan(v)]
        hay = ~np.isnan(mas_cercano)
        salida[i][hay & (mas_cercano == 0) & ~np.isnan(salida[i])] = 0
        con_optico[i] = hay
    return salida, con_optico


def confirmar_con_radar(fechas_s2, agua_s2, fechas_s1, agua_s1, ventana):
    """El agua óptica solo cuenta si alguna pasada de radar a ≤ `ventana` días también la ve.

    La niebla y la bruma dan MNDWI positivo en todo el campo y la máscara de nubes no las detecta;
    el radar las atraviesa. Lo seco del óptico se respeta tal cual.
    """
    salida = agua_s2.copy()
    for j, f in enumerate(fechas_s2):
        cerca = np.nonzero(np.abs((fechas_s1.normalize() - f).days) <= ventana)[0]
        radar = (np.nanmax(agua_s1[cerca], axis=0) == 1) if len(cerca) else np.zeros(agua_s2.shape[1:], bool)
        salida[j][(salida[j] == 1) & ~radar] = 0
    return salida


def filtrar_por_lluvia(fechas_s1, agua, con_optico, lluvia, dias, minimo_mm):
    """Agua nueva sin confirmación óptica solo si llovió ≥ `minimo_mm` en los `dias` previos."""
    acumulada = lluvia.rolling(f"{dias}D").sum()
    ultimo = lluvia.index.max()
    salida = agua.copy()
    previa = np.zeros(agua.shape[1:], dtype=bool)
    for i, f in enumerate(fechas_s1):
        dia = f.normalize() - pd.Timedelta(days=1)
        if dia <= ultimo and acumulada.asof(dia) < minimo_mm:  # sin dato de lluvia: no filtra
            nueva = (salida[i] == 1) & ~previa & ~con_optico[i]
            salida[i][nueva] = 0
        previa = np.where(np.isnan(salida[i]), previa, salida[i] == 1)
    return salida


def mancha_minima(agua, px, ha_minima):
    """Borra las manchas de agua (8-conectadas) de menos de `ha_minima`."""
    n = math.ceil(ha_minima * 10_000 / px ** 2)
    if n <= 1:
        return agua
    salida = agua.copy()
    for i in range(len(agua)):
        etiquetas, k = ndimage.label(agua[i] == 1, structure=np.ones((3, 3)))
        if k:
            tam = np.bincount(etiquetas.ravel())
            chica = (etiquetas > 0) & (tam[etiquetas] < n)
            salida[i][chica] = 0
    return salida


def aplicar_jrc(agua, permanente, huella, solo_huella, buffer_px):
    salida = agua.copy()
    excluir = permanente.copy()
    if solo_huella:
        h = ndimage.binary_dilation(huella, iterations=buffer_px) if buffer_px else huella
        excluir |= ~h
    salida[:, excluir] = np.where(np.isnan(salida[:, excluir]), np.nan, 0)
    return salida


def observaciones(s1, s2, lluvia, jrc, cfg, px, aviso=print):
    """Une radar y óptico en una sola serie de observaciones de agua (fechas, t×fil×col)."""
    fechas_s1, vv = s1
    a1 = aplicar_jrc(agua_radar(vv, cfg), *jrc, cfg["solo_huella_jrc"], cfg["huella_jrc_buffer_px"])
    base = np.nansum(a1 == 1)
    partes = [(fechas_s1, a1)]
    if s2 is not None:
        fechas_s2, mndwi, nube = s2
        a2 = aplicar_jrc(agua_optica(mndwi, nube, cfg), *jrc, cfg["solo_huella_jrc"],
                         cfg["huella_jrc_buffer_px"])
        a1, con_optico = vetar_con_optico(fechas_s1, a1, fechas_s2, a2, cfg["s2_ventana_veto_dias"])
        aviso(f"  óptico: {np.nansum(a1 == 1) / max(base, 1):.0%} de los píxeles de agua del radar "
              f"sobreviven al veto; {(~np.isnan(a2)).any(axis=(1, 2)).sum()} días ópticos con dato")
        a2 = mancha_minima(a2, px, cfg["mancha_minima_ha"])
        partes = [(fechas_s1, a1), (fechas_s2, a2)]
    else:
        con_optico = np.zeros(a1.shape, dtype=bool)
    if lluvia is not None:
        antes = np.nansum(a1 == 1)
        a1 = filtrar_por_lluvia(fechas_s1, a1, con_optico, lluvia, cfg["lluvia_dias_previos"],
                                cfg["lluvia_minima_mm"])
        aviso(f"  lluvia: {np.nansum(a1 == 1) / max(antes, 1):.0%} sobreviven al filtro")
    antes = np.nansum(a1 == 1)
    a1 = mancha_minima(a1, px, cfg["mancha_minima_ha"])
    aviso(f"  mancha mínima: {np.nansum(a1 == 1) / max(antes, 1):.0%} sobreviven")
    partes[0] = (fechas_s1, a1)
    if s2 is not None:
        antes = np.nansum(a2 == 1)
        with np.errstate(all="ignore"):
            a2 = confirmar_con_radar(fechas_s2, a2, fechas_s1, a1, cfg["s2_ventana_confirmacion_dias"])
        aviso(f"  agua óptica confirmada por radar: {np.nansum(a2 == 1) / max(antes, 1):.0%}")
        partes[1] = (fechas_s2, a2)

    fechas = pd.DatetimeIndex(np.concatenate([p[0].values for p in partes]))
    agua = np.concatenate([p[1] for p in partes])
    orden = np.argsort(fechas.values, kind="stable")
    return fechas[orden], agua[orden]

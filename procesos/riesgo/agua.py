"""Historia de anegamiento del lote (2015 en adelante) con el motor del paramétrico.

Radar Sentinel-1 + ópticas Sentinel-2 + lluvia CHIRPS + agua permanente JRC, píxel a píxel.
Devuelve eventos, días anegados por año, mapa de recurrencia y el pago hipotético del índice.
"""
import geopandas as gpd
import numpy as np
import pandas as pd
from rasterio.warp import Resampling, reproject

from comun import png, redondear
from parametrico import datos_gee
from parametrico.fusion import observaciones
from parametrico.grilla import Grilla
from parametrico.reglas import aplicar_dias_consecutivos, climatologia, fraccion_pago, serie_diaria

CFG = {
    "fecha_inicio": "2015-01-01",
    "umbral_vv_db": -19.7, "filtro_speckle_px": 3, "cobertura_minima_imagen": 0.9,
    "s2_umbral_mndwi": 0.0, "s2_prob_nube_max": 30, "s2_nubosidad_escena_max": 80,
    "s2_ventana_veto_dias": 3, "s2_ventana_confirmacion_dias": 6,
    "lluvia_dias_previos": 30, "lluvia_minima_mm": 30,
    "mancha_minima_ha": 0.5, "solo_huella_jrc": False, "huella_jrc_buffer_px": 0,
    "relleno": "lineal", "hueco_maximo_dias": 30, "ventana_climatologia_dias": 15,
    "umbral_anomalia_pp": 30, "dias_consecutivos_minimos": 3,
    "pago_entrada_pct": 5, "pago_salida_pct": 35,
}
UMBRAL_ANEGADO_PCT = 5  # un día cuenta como anegado si hay agua en al menos este % del lote


def _rachas(bool_serie):
    """(inicio, fin) de cada racha de True en una serie booleana con índice de fechas."""
    b = bool_serie.astype(int).diff().fillna(bool_serie.iloc[0]).astype(int)
    inicios = bool_serie.index[b == 1]
    fines = bool_serie.index[(b.shift(-1) == -1).fillna(False)]
    if bool_serie.iloc[-1]:
        fines = fines.append(pd.DatetimeIndex([bool_serie.index[-1]]))
    return list(zip(inicios, fines))


def historia(lote_utm, crs, cache, aviso=print):
    ha_lote = lote_utm.area / 10_000
    px = 10 if ha_lote <= 400 else 20
    grilla = Grilla(lote_utm, px)
    cache.mkdir(parents=True, exist_ok=True)

    orbs = datos_gee.orbitas(grilla, crs, CFG["fecha_inicio"])
    orbita = int(orbs.iloc[0].orbita)
    aviso(f"agua: órbita {orbita}, píxeles de {px} m")
    fechas, vv = datos_gee.bajar_vv(grilla, crs, CFG, orbita, cache, aviso)
    completas = (~np.isnan(vv[:, grilla.fil, grilla.col])).mean(1) >= CFG["cobertura_minima_imagen"]
    s1 = (fechas[completas], vv[completas])
    s2 = datos_gee.bajar_s2(grilla, crs, CFG, cache, aviso)
    c = gpd.GeoSeries([lote_utm.centroid], crs=crs).to_crs(4326).iloc[0]
    lluvia = datos_gee.bajar_lluvia(c.x, c.y, CFG["fecha_inicio"], cache)
    jrc = datos_gee.jrc(grilla, crs, cache)
    fechas_obs, agua = observaciones(s1, s2, lluvia, jrc, CFG, px, aviso)
    del vv, s1, s2

    peso = grilla.fraccion[grilla.dentro]
    agua_px = agua[:, grilla.fil, grilla.col]
    permanente = jrc[0][grilla.fil, grilla.col]
    with np.errstate(all="ignore"):
        valido = ~np.isnan(agua_px)
        frac = (np.nan_to_num(agua_px) * peso).sum(1) / (valido * peso).sum(1)
        frac[(valido * peso).sum(1) < 0.8 * peso.sum()] = np.nan

    # Serie diaria del lote entero y eventos
    dias, serie = serie_diaria(fechas_obs, frac[:, None], CFG["relleno"], CFG["hueco_maximo_dias"])
    pct = pd.Series(serie[:, 0] * 100, index=dias)
    anegado = pct >= UMBRAL_ANEGADO_PCT
    eventos = []
    for ini, fin in _rachas(anegado):
        tramo = pct[ini:fin]
        mm = lluvia[ini - pd.Timedelta(days=30):ini].sum() if lluvia is not None else None
        eventos.append({"inicio": ini.date().isoformat(), "fin": fin.date().isoformat(),
                        "dias": int((fin - ini).days + 1), "pct_max": redondear(tramo.max(), 1),
                        "ha_max": redondear(tramo.max() / 100 * ha_lote, 1),
                        "lluvia_30d_previa_mm": redondear(mm, 0)})

    # Índice paramétrico píxel a píxel (misma regla que la presentación)
    _, cobertura = serie_diaria(fechas_obs, agua_px, CFG["relleno"], CFG["hueco_maximo_dias"])
    clima = climatologia(dias, cobertura, CFG["ventana_climatologia_dias"])
    activa = aplicar_dias_consecutivos((cobertura - clima) * 100 > CFG["umbral_anomalia_pp"],
                                       CFG["dias_consecutivos_minimos"])
    ha_px = grilla.ha_pixel
    ha_activas = pd.Series(activa @ ha_px, index=dias)

    anual = []
    for anio in range(dias[0].year, dias[-1].year + 1):
        sel = dias.year == anio
        if not sel.any():
            continue
        p = pct[sel]
        pct_indice = ha_activas[sel].max() / ha_lote * 100
        anual.append({
            "anio": anio,
            "dias_evaluados": int(p.notna().sum()),
            "dias_anegado": int(anegado[sel].sum()),
            "pct_max": redondear(p.max(), 1),
            "ha_max": redondear(p.max() / 100 * ha_lote, 1),
            "eventos": sum(1 for e in eventos if e["inicio"][:4] == str(anio)),
            "indice_pct": redondear(pct_indice, 1),
            "pago_pct": redondear(float(fraccion_pago(pct_indice, CFG["pago_entrada_pct"],
                                                      CFG["pago_salida_pct"])) * 100, 1),
            "lluvia_mm": redondear(lluvia[lluvia.index.year == anio].sum(), 0),
        })

    # Mapas por píxel
    with np.errstate(all="ignore"):
        recurrencia = np.nanmean(agua_px, axis=0) * 100
        anios_px = np.zeros(agua_px.shape[1])
        for anio in np.unique(fechas_obs.year):
            anios_px += np.nanmax(np.where(np.isnan(agua_px[fechas_obs.year == anio]), 0,
                                           agua_px[fechas_obs.year == anio]), axis=0) > 0
    recurrencia[permanente] = np.nan
    pico = int(np.nanargmax(frac)) if np.isfinite(frac).any() else None

    res = {
        "desde": fechas_obs[0].date().isoformat(), "hasta": fechas_obs[-1].date().isoformat(),
        "observaciones": int(len(fechas_obs)), "pixel_m": px, "orbita": orbita,
        "umbral_anegado_pct": UMBRAL_ANEGADO_PCT,
        "agua_permanente_ha": redondear(ha_px[permanente].sum(), 1),
        "anual": anual, "eventos": eventos,
        "anios_con_evento": sum(1 for a in anual if a["eventos"] > 0),
        "anios_observados": len(anual),
        "pago_promedio_pct": redondear(np.mean([a["pago_pct"] for a in anual]), 2) if anual else None,
        "lluvia_media_anual_mm": redondear(np.mean([a["lluvia_mm"] for a in anual
                                                     if a["dias_evaluados"] > 300]), 0),
    }
    # Evento para calibrar el simulador: el de más lluvia previa (los de poca lluvia vienen de napa
    # alta y un modelo de lluvia y escorrentía no los puede reproducir). Se toma su observación pico.
    calibracion = None
    con_lluvia = [e for e in eventos if (e["lluvia_30d_previa_mm"] or 0) >= 30]
    if con_lluvia:
        ev = max(con_lluvia, key=lambda e: e["lluvia_30d_previa_mm"])
        sel = np.where((fechas_obs >= pd.Timestamp(ev["inicio"])) & (fechas_obs <= pd.Timestamp(ev["fin"]) + pd.Timedelta(days=1))
                       & np.isfinite(frac))[0]
        if len(sel):
            k = sel[np.argmax(frac[sel])]
            calibracion = {"fecha": fechas_obs[k].date().isoformat(), "mapa": grilla.a_raster(agua_px[k]),
                           "lluvia_mm": ev["lluvia_30d_previa_mm"], "pct": redondear(frac[k] * 100, 1)}
    res["eventos_por_napa"] = sum(1 for e in eventos if (e["lluvia_30d_previa_mm"] or 0) < 30)
    rasters = {"grilla": grilla, "recurrencia": grilla.a_raster(recurrencia), "calibracion": calibracion,
               "anios": grilla.a_raster(anios_px),
               "pico": grilla.a_raster(agua_px[pico]) if pico is not None else None,
               "fecha_pico": fechas_obs[pico].date().isoformat() if pico is not None else None,
               "lluvia": lluvia}
    return res, rasters


def a_grados(raster, grilla_utm, crs, destino, metodo=Resampling.average):
    """Lleva un raster de la grilla UTM del paramétrico a una GrillaGrados."""
    from rasterio.transform import from_origin
    origen_t = from_origin(grilla_utm.x0, grilla_utm.ymax, grilla_utm.px, grilla_utm.px)
    salida = np.full((destino.alto, destino.ancho), np.nan, dtype=np.float32)
    reproject(raster.astype(np.float32), salida, src_transform=origen_t, src_crs=crs,
              src_nodata=np.nan, dst_transform=destino.transform, dst_crs="EPSG:4326",
              dst_nodata=np.nan, resampling=metodo)
    return salida


def capas(rasters, crs, grilla_mapa):
    g = rasters["grilla"]
    rec = a_grados(rasters["recurrencia"], g, crs, grilla_mapa)
    anios = a_grados(rasters["anios"], g, crs, grilla_mapa, Resampling.nearest)
    vmax = max(float(np.nanpercentile(rec, 99)) if np.isfinite(rec).any() else 1, 5)
    return {
        "recurrencia": {"png": png(np.where(rec > 0.5, rec, np.nan), "oceano", 0, vmax,
                                   grilla_mapa.dentro),
                        "vmax": redondear(vmax, 0)},
        "anios_con_agua": {"png": png(np.where(anios > 0, anios, np.nan), "oceano", 0,
                                      max(float(np.nanmax(anios)), 1), grilla_mapa.dentro),
                           "max": int(np.nanmax(anios)) if np.isfinite(anios).any() else 0},
    }


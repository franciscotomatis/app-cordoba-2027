"""Reglas del índice: relleno diario, climatología, anomalía, días consecutivos y pago.

Todas trabajan sobre matrices tiempo × unidad (píxel o celda).
"""
import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view


def filtro_mediana(cubo, lado):
    """Mediana espacial `lado`×`lado` sobre cada imagen de un cubo t×fil×col (ignora NaN)."""
    if lado <= 1:
        return cubo
    m = lado // 2
    salida = np.empty_like(cubo, dtype=np.float32)
    for i in range(0, len(cubo), 32):  # por bloques, para no multiplicar la memoria por lado²
        rell = np.pad(cubo[i:i + 32], ((0, 0), (m, m), (m, m)), mode="edge")
        ventanas = sliding_window_view(rell, (lado, lado), axis=(1, 2))
        with np.errstate(all="ignore"):
            salida[i:i + 32] = np.nanmedian(ventanas, axis=(-2, -1))
    return salida


def serie_diaria(fechas, obs, relleno="lineal", hueco_maximo=30):
    """Pasa observaciones (pasadas × unidades) a una matriz diaria (días × unidades).

    lineal: interpola entre pasadas. sostener: mantiene el último valor.
    Días entre dos observaciones válidas (de esa unidad) separadas por más de
    `hueco_maximo` quedan sin dato. Varias observaciones el mismo día se promedian.
    """
    fechas = pd.DatetimeIndex(fechas).normalize()
    obs = pd.DataFrame(np.asarray(obs, dtype=np.float32).reshape(len(fechas), -1), index=fechas)
    obs = obs.groupby(level=0).mean()
    dias = pd.date_range(obs.index.min(), obs.index.max(), freq="D")
    d = obs.reindex(dias)
    pos = pd.DataFrame(np.where(d.notna(), np.arange(len(dias), dtype=np.float32)[:, None], np.nan))
    hueco = (pos.bfill() - pos.ffill()).values
    d = d.interpolate("time", limit_area="inside") if relleno == "lineal" else d.ffill()
    valores = d.values.astype(np.float32)
    valores[~(hueco <= hueco_maximo)] = np.nan
    return dias, valores


def climatologia(dias, matriz, ventana=15):
    """Mediana por día del año con ventana circular de ±`ventana` días (días × unidades)."""
    doy = pd.DatetimeIndex(dias).dayofyear.values
    clima = np.full_like(matriz, np.nan)
    for d in np.unique(doy):
        dist = np.abs(doy - d)
        dist = np.minimum(dist, 366 - dist)
        clima[doy == d] = np.nanmedian(matriz[dist <= ventana], axis=0)
    return clima


def aplicar_dias_consecutivos(activa, minimo=3):
    """Deja en True solo las rachas de al menos `minimo` días seguidos (a lo largo del eje 0)."""
    a = np.nan_to_num(np.asarray(activa, dtype=float)).astype(bool)
    escalar = a.ndim == 1
    if escalar:
        a = a[:, None]
    adelante = np.zeros(a.shape, dtype=np.int32)
    atras = np.zeros(a.shape, dtype=np.int32)
    for t in range(len(a)):
        adelante[t] = np.where(a[t], (adelante[t - 1] if t else 0) + 1, 0)
    for t in range(len(a) - 1, -1, -1):
        atras[t] = np.where(a[t], (atras[t + 1] if t < len(a) - 1 else 0) + 1, 0)
    r = a & (adelante + atras - 1 >= minimo)
    return r[:, 0] if escalar else r


def fraccion_pago(pct_campo, entrada=5, salida=35):
    """Fracción del límite pagada (0-1), lineal entre entrada y salida (% del campo)."""
    return np.clip((np.asarray(pct_campo, dtype=float) - entrada) / (salida - entrada), 0, 1)

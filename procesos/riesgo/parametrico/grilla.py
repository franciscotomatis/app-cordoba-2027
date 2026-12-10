"""Grilla de píxeles sobre el lote y agrupación opcional en celdas."""
import math

import geopandas as gpd
import numpy as np
import shapely
from shapely.geometry import box


def leer_lote(ruta, crs_metrico):
    lote = gpd.read_file(ruta).to_crs(crs_metrico)
    return lote.union_all()


class Grilla:
    """Píxeles de `px` m alineados a múltiplos de `px`, con la fracción de cada uno dentro del lote.

    Filas de arriba hacia abajo (como un raster). `origen` es la esquina NO.
    """

    def __init__(self, lote, px=10):
        xmin, ymin, xmax, ymax = lote.bounds
        self.px = px
        self.x0 = math.floor(xmin / px) * px
        self.y0 = math.floor(ymin / px) * px
        self.ncol = math.ceil((xmax - self.x0) / px)
        self.nfil = math.ceil((ymax - self.y0) / px)
        self.ymax = self.y0 + self.nfil * px
        fil, col = np.mgrid[0:self.nfil, 0:self.ncol]
        x = self.x0 + col * px
        y = self.ymax - (fil + 1) * px
        cajas = shapely.box(x, y, x + px, y + px)
        self.fraccion = shapely.area(shapely.intersection(cajas, lote)) / px ** 2
        self.dentro = self.fraccion > 1e-6
        self.fil, self.col = fil[self.dentro], col[self.dentro]
        self.ha_pixel = self.fraccion[self.dentro] * px ** 2 / 10_000

    def unidades(self, tamanio):
        """Agrupa los píxeles en celdas de `tamanio` m desde la esquina SO de la grilla.

        Devuelve (id de unidad por píxel, nombres de unidad, ha por unidad).
        Con tamanio == px cada píxel es su propia unidad.
        """
        k = round(tamanio / self.px)
        cx = self.col // k
        cy = (self.nfil - 1 - self.fil) // k
        clave = cy * 100_000 + cx
        claves, idx = np.unique(clave, return_inverse=True)
        ha = np.bincount(idx, weights=self.ha_pixel)
        if k > 1:
            nombres = np.array([f"C{i + 1}" for i in range(len(claves))])
        else:  # columna y fila contadas desde la esquina SO
            nombres = np.array([f"x{c % 100_000}_y{c // 100_000}" for c in claves])
        return idx, nombres, ha

    def a_raster(self, valores, relleno=np.nan):
        r = np.full((self.nfil, self.ncol), relleno, dtype=float)
        r[self.fil, self.col] = valores
        return r


def armar_grilla(lote, tamanio, origen="lote"):
    """Celdas vectoriales de `tamanio` m recortadas al lote (solo para mapas y controles)."""
    xmin, ymin, xmax, ymax = lote.bounds
    if origen == "multiplo":
        xmin = math.floor(xmin / tamanio) * tamanio
        ymin = math.floor(ymin / tamanio) * tamanio
    celdas = []
    y = ymin
    while y < ymax:
        x = xmin
        while x < xmax:
            parte = box(x, y, x + tamanio, y + tamanio).intersection(lote)
            if parte.area > 1:
                celdas.append(parte)
            x += tamanio
        y += tamanio
    grilla = gpd.GeoDataFrame(geometry=celdas)
    grilla["celda"] = [f"C{i + 1}" for i in range(len(grilla))]
    grilla["ha"] = grilla.area / 10_000
    return grilla[["celda", "ha", "geometry"]]

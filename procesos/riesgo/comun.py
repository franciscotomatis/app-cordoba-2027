"""Piezas compartidas: Earth Engine, grillas en grados alineadas al mapa y PNG para el visor."""
import base64
import io
import json
import math
import os

import ee
import numpy as np
from matplotlib import colormaps
from PIL import Image
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from shapely.geometry import mapping

PROYECTO_GEE = os.environ.get("PROYECTO_GEE", "ee-franciscotomatis2")
M_POR_GRADO = 111_320


def iniciar_gee():
    """Con la cuenta de servicio si está en el entorno (GitHub Actions); si no, con la sesión local."""
    clave = os.environ.get("GEE_CUENTA_SERVICIO")
    if clave:
        datos = json.loads(clave)
        cred = ee.ServiceAccountCredentials(datos["client_email"], key_data=clave)
        ee.Initialize(cred, project=datos.get("project_id", PROYECTO_GEE))
    else:
        ee.Initialize(project=PROYECTO_GEE)


def crs_utm(lon, lat):
    return f"EPSG:{(32700 if lat < 0 else 32600) + int((lon + 180) // 6) + 1}"


class GrillaGrados:
    """Grilla en EPSG:4326 sobre el lote más un margen, con celdas de ~`metros` m.

    Al ser en grados, sus PNG se apoyan en el mapa web sin rotar. Filas de norte a sur.
    """

    def __init__(self, lote, metros, margen_m=0, res=None):
        lon0, lat0, lon1, lat1 = lote.bounds
        lat_c = (lat0 + lat1) / 2
        self.dy = res or metros / M_POR_GRADO
        self.dx = self.dy if res else metros / (M_POR_GRADO * math.cos(math.radians(lat_c)))
        mx = margen_m / (M_POR_GRADO * math.cos(math.radians(lat_c)))
        my = margen_m / M_POR_GRADO
        self.oeste = math.floor((lon0 - mx) / self.dx) * self.dx
        self.norte = math.ceil((lat1 + my) / self.dy) * self.dy
        self.ancho = math.ceil((lon1 + mx - self.oeste) / self.dx)
        self.alto = math.ceil((self.norte - (lat0 - my)) / self.dy)
        self.sur = self.norte - self.alto * self.dy
        self.este = self.oeste + self.ancho * self.dx
        self.transform = from_origin(self.oeste, self.norte, self.dx, self.dy)
        self.celda_x_m = self.dx * M_POR_GRADO * math.cos(math.radians(lat_c))
        self.celda_y_m = self.dy * M_POR_GRADO
        self.ha_celda = self.celda_x_m * self.celda_y_m / 10_000
        self.dentro = ~geometry_mask([mapping(lote)], (self.alto, self.ancho), self.transform,
                                     all_touched=False)

    @property
    def limites(self):
        """[[sur, oeste], [norte, este]], como los pide Leaflet."""
        return [[self.sur, self.oeste], [self.norte, self.este]]

    def pixeles(self, imagen):
        """Array estructurado (un campo por banda) de la imagen de Earth Engine sobre la grilla."""
        return ee.data.computePixels({
            "expression": imagen,
            "fileFormat": "NUMPY_NDARRAY",
            "grid": {
                "dimensions": {"width": self.ancho, "height": self.alto},
                "affineTransform": {"scaleX": self.dx, "shearX": 0, "translateX": self.oeste,
                                    "shearY": 0, "scaleY": -self.dy, "translateY": self.norte},
                "crsCode": "EPSG:4326",
            },
        })

    def caja(self):
        return ee.Geometry.Rectangle([self.oeste, self.sur, self.este, self.norte], None, False)


# Paleta Ocean Tide de la app (de espuma a fondo marino). La misma lista está en
# src/lib/riesgo/escalas.ts para que las leyendas coincidan con las imágenes.
OCEANO = ["#e6f7f8", "#b4e6e4", "#6fcdd0", "#2eaec0", "#1a85b0", "#0f5c96", "#0a3a6b", "#061f3d"]


def mapa_de_color(mapa):
    """Nombre de paleta de matplotlib, o "oceano" para la de la app."""
    if mapa == "oceano":
        from matplotlib.colors import LinearSegmentedColormap

        return LinearSegmentedColormap.from_list("oceano", OCEANO)
    return colormaps[mapa]


def png(valores, mapa, vmin, vmax, mascara=None, alfa=0.85):
    """PNG en base64 (data URL) de una matriz, transparente donde no hay dato o fuera de la máscara."""
    v = np.asarray(valores, dtype=float)
    norm = np.clip((v - vmin) / max(vmax - vmin, 1e-9), 0, 1)
    rgba = (mapa_de_color(mapa)(np.nan_to_num(norm)) * 255).astype(np.uint8)
    visible = ~np.isnan(v)
    if mascara is not None:
        visible &= mascara
    rgba[..., 3] = np.where(visible, int(alfa * 255), 0)
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def png_clases(clases, colores, mascara=None, alfa=0.85):
    """PNG de una matriz de enteros con un color hex por clase."""
    rgba = np.zeros((*clases.shape, 4), dtype=np.uint8)
    for valor, color in colores.items():
        sel = clases == valor
        rgba[sel, :3] = [int(color[i:i + 2], 16) for i in (1, 3, 5)]
        rgba[sel, 3] = int(alfa * 255)
    if mascara is not None:
        rgba[~mascara, 3] = 0
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def a_base64(arr):
    return base64.b64encode(np.ascontiguousarray(arr).tobytes()).decode()


def redondear(x, n=2):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return round(float(x), n)

"""Tope nuboso de GOES-19 para el mapa, cada 10 minutos.

Baja la última imagen de disco completo de la banda 13 (infrarrojo de 10,3 µm,
~2 km por píxel) del bucket público de NOAA en AWS, la lleva a una grilla en
Web Mercator sobre el centro del país (así Leaflet la apoya como ImageOverlay
sin deformarla), la colorea según la temperatura del tope de la nube y la sube
al bucket público `satelite` de Supabase. Deja un índice con los últimos
cuadros para que el mapa pueda animarlos.

La corre GitHub Actions (.github/workflows/tope-nuboso.yml). Si la última
imagen ya está subida, no hace nada: correr dos veces seguidas no cuesta.

Variables de entorno: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
"""
import io
import json
import math
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone

import numpy as np
import requests
from netCDF4 import Dataset
from PIL import Image
from pyproj import Proj

BUCKET_NOAA = "https://noaa-goes19.s3.amazonaws.com"
PRODUCTO = "ABI-L2-CMIPF"  # disco completo, imagen cada 10 min
BANDA = "M6C13"

# Zona del mapa: centro de Argentina con margen para ver venir los sistemas.
SUR, NORTE, OESTE, ESTE = -40.0, -24.0, -70.0, -56.0
PIXEL_GRADOS = 0.02  # ~2 km, la resolución nativa de la banda 13

BUCKET = "satelite"
CARPETA = "tope"
CUADROS_A_GUARDAR = 18  # 3 horas

# Escala de colores (°C del tope). Las nubes bajas y tibias van en grises
# semitransparentes; desde −30 °C, colores. −60 °C o menos es una tormenta muy
# desarrollada; −75 °C o menos, topes que perforan la tropopausa (granizo).
ESCALA = [
    # (desde °C, hasta °C, color inicial, color final, opacidad inicial, final)
    (5, -30, (120, 120, 120), (235, 235, 235), 0, 150),
    (-30, -40, (120, 200, 255), (40, 110, 230), 190, 200),
    (-40, -50, (60, 190, 90), (20, 140, 50), 200, 210),
    (-50, -60, (250, 230, 60), (240, 170, 20), 210, 220),
    (-60, -70, (240, 120, 20), (210, 30, 30), 220, 230),
    (-70, -80, (150, 20, 30), (90, 0, 60), 230, 235),
    (-80, -100, (230, 120, 240), (255, 255, 255), 235, 240),
]


def merc_y(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))



def ultima_imagen():
    """Clave y hora de inicio de barrido de la imagen más nueva (busca en las últimas 2 h)."""
    ahora = datetime.now(timezone.utc)
    for horas in range(3):
        t = ahora - timedelta(hours=horas)
        prefijo = f"{PRODUCTO}/{t:%Y}/{t.timetuple().tm_yday:03d}/{t:%H}/OR_{PRODUCTO}-{BANDA}_G19"
        r = requests.get(BUCKET_NOAA, params={"list-type": "2", "prefix": prefijo}, timeout=30)
        r.raise_for_status()
        claves = re.findall(r"<Key>([^<]+)</Key>", r.text)
        if claves:
            clave = sorted(claves)[-1]
            s = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})", clave)
            anio, dia, hh, mm = map(int, s.groups())
            inicio = datetime(anio, 1, 1, hh, mm, tzinfo=timezone.utc) + timedelta(days=dia - 1)
            return clave, inicio
    raise RuntimeError("No hay imágenes de GOES-19 en las últimas horas")


def grilla_mercator():
    """Latitud y longitud de cada píxel de salida, con filas parejas en Web Mercator."""
    ancho = round((ESTE - OESTE) / PIXEL_GRADOS)
    y_norte, y_sur = merc_y(NORTE), merc_y(SUR)
    alto = round((y_norte - y_sur) / math.radians(PIXEL_GRADOS))
    ys = y_norte - (np.arange(alto) + 0.5) * (y_norte - y_sur) / alto
    lats = np.degrees(2 * np.arctan(np.exp(ys)) - np.pi / 2)
    lons = OESTE + (np.arange(ancho) + 0.5) * (ESTE - OESTE) / ancho
    return np.meshgrid(lons, lats)


def temperatura_en_grilla(ruta_nc, lons, lats):
    """Temperatura de brillo (°C) de la banda 13 en cada píxel de la grilla de salida."""
    with Dataset(ruta_nc) as nc:
        proy = nc.variables["goes_imager_projection"]
        h = float(proy.perspective_point_height)
        geos = Proj(proj="geos", h=h, lon_0=float(proy.longitude_of_projection_origin),
                    a=float(proy.semi_major_axis), b=float(proy.semi_minor_axis),
                    sweep=str(proy.sweep_angle_axis))
        x = nc.variables["x"][:].astype(np.float64)  # ángulo de barrido (rad)
        y = nc.variables["y"][:].astype(np.float64)
        px, py = geos(lons, lats)
        fuera = ~np.isfinite(px) | (np.abs(px) > 1e29)
        col = np.rint((px / h - x[0]) / (x[1] - x[0])).astype(np.int64)
        fil = np.rint((py / h - y[0]) / (y[1] - y[0])).astype(np.int64)
        fuera |= (col < 0) | (col >= len(x)) | (fil < 0) | (fil >= len(y))
        col[fuera] = 0
        fil[fuera] = 0
        # Solo se lee el recorte que hace falta, no el disco entero.
        f0, f1, c0, c1 = fil[~fuera].min(), fil[~fuera].max() + 1, col[~fuera].min(), col[~fuera].max() + 1
        recorte = nc.variables["CMI"][f0:f1, c0:c1]
        kelvin = np.ma.filled(recorte.astype(np.float32), np.nan)
    t = kelvin[np.clip(fil - f0, 0, f1 - f0 - 1), np.clip(col - c0, 0, c1 - c0 - 1)] - 273.15
    t[fuera] = np.nan
    return t


def colorear(t):
    rgba = np.zeros(t.shape + (4,), dtype=np.uint8)
    for desde, hasta, c0, c1, a0, a1 in ESCALA:
        sel = (t <= desde) & (t > hasta) if hasta > -100 else (t <= desde)
        if not sel.any():
            continue
        f = np.clip((desde - t[sel]) / (desde - hasta), 0, 1)[:, None]
        rgb = np.array(c0) * (1 - f) + np.array(c1) * f
        alfa = a0 * (1 - f[:, 0]) + a1 * f[:, 0]
        rgba[sel, :3] = rgb.astype(np.uint8)
        rgba[sel, 3] = alfa.astype(np.uint8)
    return rgba


class Almacen:
    """Bucket de Supabase Storage, a través de su API REST con la clave de servicio."""

    def __init__(self):
        self.base = os.environ["SUPABASE_URL"].rstrip("/") + "/storage/v1/object"
        clave = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        self.cabeceras = {"Authorization": f"Bearer {clave}", "apikey": clave}

    def subir(self, ruta, datos, tipo, cache_seg):
        r = requests.post(f"{self.base}/{BUCKET}/{ruta}", data=datos, timeout=60,
                          headers={**self.cabeceras, "Content-Type": tipo, "x-upsert": "true",
                                   "Cache-Control": f"max-age={cache_seg}"})
        r.raise_for_status()

    def leer_publico(self, ruta):
        r = requests.get(f"{self.base}/public/{BUCKET}/{ruta}", timeout=30,
                         params={"v": datetime.now().timestamp()})
        return r.json() if r.ok else None

    def borrar(self, rutas):
        if rutas:
            requests.delete(f"{self.base}/{BUCKET}", json={"prefixes": rutas}, timeout=30,
                            headers=self.cabeceras).raise_for_status()


def main():
    if not os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or not os.environ.get("SUPABASE_URL"):
        # Sin las credenciales cargadas en GitHub no hay dónde subir: se avisa y
        # se termina sin error, para no llenar de fallas el registro de Actions.
        print("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en los secretos del repo; no se procesa")
        return
    clave, inicio = ultima_imagen()
    nombre = f"{CARPETA}/{inicio:%Y%m%d%H%M}.png"
    almacen = Almacen()
    indice = almacen.leer_publico(f"{CARPETA}/indice.json") or {"cuadros": []}
    if any(c["ruta"] == nombre for c in indice["cuadros"]):
        print(f"{nombre} ya estaba subido; nada que hacer")
        return

    print(f"Bajando {clave.split('/')[-1]}")
    with tempfile.TemporaryDirectory() as carpeta:
        ruta_nc = os.path.join(carpeta, "banda13.nc")
        with requests.get(f"{BUCKET_NOAA}/{clave}", stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(ruta_nc, "wb") as f:
                for trozo in r.iter_content(1 << 20):
                    f.write(trozo)
        lons, lats = grilla_mercator()
        t = temperatura_en_grilla(ruta_nc, lons, lats)

    salida = io.BytesIO()
    Image.fromarray(colorear(t), "RGBA").save(salida, "PNG", optimize=True)
    almacen.subir(nombre, salida.getvalue(), "image/png", 31_536_000)

    cuadros = [c for c in indice["cuadros"] if c["ruta"] != nombre]
    cuadros.append({"ruta": nombre, "hora": inicio.isoformat(),
                    "tope_min": None if np.isnan(t).all() else round(float(np.nanmin(t)), 1)})
    cuadros.sort(key=lambda c: c["hora"])
    sobrantes, cuadros = cuadros[:-CUADROS_A_GUARDAR], cuadros[-CUADROS_A_GUARDAR:]
    indice = {
        "fuente": "GOES-19 ABI banda 13 (NOAA, AWS)",
        "limites": [[SUR, OESTE], [NORTE, ESTE]],
        "actualizado": datetime.now(timezone.utc).isoformat(),
        "cuadros": cuadros,
    }
    almacen.subir(f"{CARPETA}/indice.json", json.dumps(indice).encode(), "application/json", 60)
    almacen.borrar([c["ruta"] for c in sobrantes])
    print(f"Subido {nombre} ({len(salida.getvalue()) // 1024} KB), tope más frío {cuadros[-1]['tope_min']} °C")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # que el error quede claro en el registro de Actions
        print(f"Error: {e}", file=sys.stderr)
        raise

"""Informe de riesgo de un lote: cultivos, agua, relieve, vegetación, suelo, clima y rinde.

Uso:
    python informe_lote.py --cola                      # procesa los pedidos pendientes de la base
    python informe_lote.py --geojson lote.geojson      # prueba local, deja el JSON en ./salidas
    python informe_lote.py --geojson lote.geojson --usuario correo@x.com [--nombre "El Sol"]
                                                       # además crea el lote en la base, con el informe listo

La base se toma de RIESGO_DB_URL (o MIGRATION_DB_URL de .env.local). Earth Engine usa
GEE_CUENTA_SERVICIO si está; si no, la sesión local.
"""
import argparse
import json
import os
import sys
import tempfile
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests
from shapely.geometry import shape
from shapely.ops import transform as transformar
from pyproj import Transformer

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agua  # noqa: E402
import clima  # noqa: E402
import cultivos  # noqa: E402
import relieve  # noqa: E402
import rinde  # noqa: E402
import suelo  # noqa: E402
import vegetacion  # noqa: E402
from comun import GrillaGrados, crs_utm, iniciar_gee, png_clases, redondear  # noqa: E402

VERSION = 1
RAIZ = Path(__file__).resolve().parent
RES_MNC = 0.0002694945852388963


def _normal(t):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(t).lower()) if unicodedata.category(c) != "Mn").strip()


def ubicar(lon, lat):
    """Provincia y departamento (con código INDEC) del punto: Georef y, si no responde, límites FAO GAUL."""
    try:
        r = requests.get("https://apis.datos.gob.ar/georef/api/ubicacion",
                         params={"lat": lat, "lon": lon}, timeout=10).json()["ubicacion"]
        return {"provincia": r["provincia"]["nombre"], "departamento": r["departamento"]["nombre"],
                "departamento_id": r["departamento"]["id"]}
    except Exception:
        pass
    try:
        import ee
        import pandas as pd
        f = ee.FeatureCollection("FAO/GAUL/2015/level2").filterBounds(ee.Geometry.Point(lon, lat)).first()
        d = f.toDictionary(["ADM1_NAME", "ADM2_NAME"]).getInfo()
        tabla = pd.read_csv(RAIZ / "datos" / "departamentos.csv", dtype={"departamento_id": str})
        fila = tabla[(tabla.provincia.map(_normal) == _normal(d["ADM1_NAME"]))
                     & (tabla.departamento.map(_normal) == _normal(d["ADM2_NAME"]))]
        if len(fila):
            f0 = fila.iloc[0]
            return {"provincia": f0.provincia, "departamento": f0.departamento, "departamento_id": f0.departamento_id}
        return {"provincia": d["ADM1_NAME"], "departamento": d["ADM2_NAME"]}
    except Exception:
        return {}


def semaforos(res):
    s = []
    a = res.get("agua")
    if a:
        frac = a["anios_con_evento"] / max(a["anios_observados"], 1)
        pmax = max((x["pct_max"] or 0) for x in a["anual"]) if a["anual"] else 0
        nivel = "verde" if frac <= 0.15 and pmax < 10 else "amarillo" if frac <= 0.35 and pmax < 30 else "rojo"
        s.append({"clave": "agua", "titulo": "Anegamiento", "nivel": nivel,
                  "texto": f"{a['anios_con_evento']} de {a['anios_observados']} años con agua en más del "
                           f"{a['umbral_anegado_pct']} % del lote; máximo {pmax:.0f} % del lote."})
    r = res.get("relieve")
    if r:
        nivel = "verde" if r["bajos_pct"] < 5 else "amarillo" if r["bajos_pct"] < 15 else "rojo"
        s.append({"clave": "relieve", "titulo": "Bajos", "nivel": nivel,
                  "texto": f"{r['bajos_pct']:.0f} % del lote en bajos sin salida ({r['bajos_ha']:.0f} ha)."})
    h = [x for x in res.get("rinde", {}).get("historico", []) if x["indice_relativo"]]
    if h:
        i = float(np.mean([x["indice_relativo"] for x in h]))
        nivel = "verde" if i >= 1.03 else "amarillo" if i >= 0.95 else "rojo"
        s.append({"clave": "productividad", "titulo": "Productividad frente a vecinos", "nivel": nivel,
                  "texto": f"Índice medio {i:.2f} ({len(h)} cultivos-campaña): 1 = igual que los lotes vecinos."})
    sim = res.get("rinde", {}).get("simulado", {}).get("Soja de primera") or \
        next(iter(res.get("rinde", {}).get("simulado", {}).values()), None)
    if sim:
        nivel = "verde" if sim["cv_pct"] <= 20 else "amarillo" if sim["cv_pct"] <= 30 else "rojo"
        s.append({"clave": "estabilidad", "titulo": "Estabilidad del rinde", "nivel": nivel,
                  "texto": f"Variación entre años del rinde simulado: {sim['cv_pct']:.0f} %."})
    return s


def armar(lote_geo, cache, aviso=print):
    """lote_geo: geometría shapely en EPSG:4326. Devuelve (resultado, capas)."""
    t0 = time.time()
    c = lote_geo.centroid
    crs = crs_utm(c.x, c.y)
    lote_utm = transformar(Transformer.from_crs(4326, crs, always_xy=True).transform, lote_geo)
    ha = lote_utm.area / 10_000
    res = {"version": VERSION, "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "lote": {"ha": redondear(ha, 1), "centroide": [redondear(c.y, 5), redondear(c.x, 5)],
                    **ubicar(c.x, c.y)}}
    capas = {}
    avisos = []

    def paso(nombre, f):
        aviso(f"— {nombre}")
        try:
            return f()
        except Exception as e:
            traceback.print_exc()
            avisos.append(f"{nombre}: {e}")
            return None

    # Cultivos y grilla amplia (lote + 4 km) para comparar con vecinos
    grilla_mnc = GrillaGrados(lote_geo, 30, 4000, res=RES_MNC)
    hist = paso("cultivos", lambda: cultivos.historia(grilla_mnc))
    clases = {}
    if hist:
        res["cultivos"], clases = hist
        if clases:
            ultima = sorted(clases)[-1]
            g = GrillaGrados(lote_geo, 30, 150, res=RES_MNC)
            ver = cultivos.leer("verano", ultima, g)
            cod = {k: cultivos.COLORES.get(v) for k, v in cultivos.VERANO.items() if cultivos.COLORES.get(v)}
            capas["cultivo_ultimo"] = {"png": png_clases(ver, cod), "limites": g.limites,
                                       "campania": ultima.replace("_", "/")}

    tabla = rinde.rindes_depto(res["lote"].get("departamento_id", ""))
    res["rinde"] = {"departamento": rinde.resumen_depto(tabla)}

    if clases:
        h = paso("rinde histórico", lambda: rinde.historico(grilla_mnc, clases, grilla_mnc.dentro, tabla,
                                                            vegetacion.maximo, aviso))
        res["rinde"]["historico"] = h or []

    # Agua
    ag = paso("agua", lambda: agua.historia(lote_utm, crs, cache / "agua", aviso))
    grilla_mapa = GrillaGrados(lote_geo, 10 if ha <= 400 else 20, 60)
    if ag:
        res["agua"], rasters_agua = ag
        capas.update(paso("capas de agua", lambda: agua.capas(rasters_agua, crs, grilla_mapa)) or {})
        capas["limites_lote"] = grilla_mapa.limites

    # Relieve y simulador
    rel = paso("relieve", lambda: relieve.analizar(lote_geo, aviso))
    if rel:
        res["relieve"], capas_rel, grilla_dem, z = rel
        capas["relieve"] = capas_rel
        rec = pico = None
        if ag:
            g = rasters_agua["grilla"]
            rec = agua.a_grados(rasters_agua["recurrencia"], g, crs, grilla_dem)
            if rasters_agua["pico"] is not None:
                pico = agua.a_grados(rasters_agua["pico"], g, crs, grilla_dem)
            bajo = (relieve.rellenar(z.astype(np.float64)) - z >= 0.05) & grilla_dem.dentro
            mojado = (np.nan_to_num(rec) >= 10) & grilla_dem.dentro
            if mojado.any():
                res["relieve"]["agua_observada_en_bajos_pct"] = redondear((mojado & bajo).sum() / mojado.sum() * 100, 1)
        sim = relieve.grilla_simulador(grilla_dem, z, rec, pico)
        # Solo hay evento para calibrar si el satélite vio agua en una parte apreciable del lote
        if ag and rasters_agua["fecha_pico"] and any((e["pct_max"] or 0) >= 2 for e in res["agua"]["eventos"]):
            fp = np.datetime64(rasters_agua["fecha_pico"])
            ll = rasters_agua["lluvia"]
            sim["evento_pico"] = {"fecha": rasters_agua["fecha_pico"],
                                  "lluvia_15d_mm": redondear(ll[(ll.index > fp - np.timedelta64(15, "D")) & (ll.index <= fp)].sum(), 0),
                                  "lluvia_60d_mm": redondear(ll[(ll.index > fp - np.timedelta64(60, "D")) & (ll.index <= fp)].sum(), 0)}
        capas["simulador"] = sim

    # Vegetación
    serie = paso("NDVI mensual", lambda: vegetacion.serie_mensual(lote_geo))
    res["vegetacion"] = {"serie_mensual": serie or []}
    if clases:
        def picos():
            out = []
            for c_ in sorted(clases):
                a0 = int(c_[:4])
                out.append(vegetacion.maximo(grilla_mapa, f"{a0}-12-01", f"{a0 + 1}-03-31"))
            return out
        p = paso("ambientes", picos)
        if p:
            img, cls = vegetacion.ambientes(p, grilla_mapa.dentro)
            if img:
                capas["ambientes"] = {"png": img}
                res["vegetacion"]["ambientes"] = cls

    # Suelo y clima
    res["suelo"] = paso("suelo", lambda: suelo.analizar(lote_geo))
    cdf = paso("clima", lambda: clima.diario(c.x, c.y))
    if cdf is not None:
        res["clima"] = clima.resumen(cdf)
        h = res["rinde"].get("historico") or []
        indice = float(np.mean([x["indice_relativo"] for x in h])) if h else 1.0
        clase = (res.get("suelo") or {}).get("clase_aquacrop", "Loam")
        res["rinde"]["simulado"] = paso("AquaCrop", lambda: rinde.simular(cdf, clase, tabla, indice, aviso)) or {}

    res["semaforos"] = semaforos(res)
    res["avisos"] = avisos
    res["segundos"] = round(time.time() - t0)
    return res, capas


def _a_json(x):
    return json.dumps(x, ensure_ascii=False, default=lambda o: o.item() if hasattr(o, "item") else str(o))


def url_base():
    url = os.environ.get("RIESGO_DB_URL")
    if not url:
        env = RAIZ.parent.parent / ".env.local"
        if env.exists():
            for linea in env.read_text(encoding="utf-8").splitlines():
                if linea.startswith("MIGRATION_DB_URL="):
                    url = linea.split("=", 1)[1].strip().strip('"')
    return url


def cola():
    import psycopg
    url = url_base()
    if not url:
        print("Sin RIESGO_DB_URL: no hay base a la que conectarse. Nada que hacer.")
        return
    iniciar_gee()
    with psycopg.connect(url, autocommit=True) as con:
        while True:
            fila = con.execute("""
                update rl_informe set estado = 'procesando', iniciado = now(), avance = 'Empezando'
                where id = (select id from rl_informe where estado = 'pendiente'
                            order by pedido limit 1 for update skip locked)
                returning id, lote_id""").fetchone()
            if not fila:
                print("No hay pedidos pendientes.")
                return
            informe_id, lote_id = fila
            geo = con.execute("select st_asgeojson(geom) from rl_lote where id = %s", (lote_id,)).fetchone()[0]
            print(f"Informe {informe_id} del lote {lote_id}")

            def aviso(texto):
                print(texto, flush=True)
                con.execute("update rl_informe set avance = %s where id = %s", (texto[:200], informe_id))

            try:
                with tempfile.TemporaryDirectory() as tmp:
                    res, capas = armar(shape(json.loads(geo)), Path(tmp), aviso)
                con.execute("""update rl_informe set estado = 'listo', terminado = now(), avance = null,
                               resultado = %s::jsonb, capas = %s::jsonb where id = %s""",
                            (_a_json(res), _a_json(capas), informe_id))
            except Exception as e:
                traceback.print_exc()
                con.execute("update rl_informe set estado = 'error', terminado = now(), error = %s where id = %s",
                            (str(e)[:500], informe_id))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser()
    p.add_argument("--cola", action="store_true")
    p.add_argument("--geojson")
    p.add_argument("--salida", default=str(RAIZ / "salidas"))
    p.add_argument("--usuario", help="correo del dueño del lote en la base")
    p.add_argument("--nombre", help="nombre del lote (por defecto, el del archivo)")
    p.add_argument("--reusar", action="store_true", help="no recalcula: usa los JSON de --salida")
    a = p.parse_args()
    if a.cola:
        cola()
        return
    if not a.reusar:
        iniciar_gee()
    g = json.load(open(a.geojson, encoding="utf-8"))
    geom = shape(g["features"][0]["geometry"] if "features" in g else g.get("geometry", g))
    salida = Path(a.salida)
    salida.mkdir(parents=True, exist_ok=True)
    base = Path(a.geojson).stem
    if a.reusar:
        res = json.loads((salida / f"{base}_resultado.json").read_text(encoding="utf-8"))
        capas = json.loads((salida / f"{base}_capas.json").read_text(encoding="utf-8"))
    else:
        res, capas = armar(geom, RAIZ / "cache" / base)
        (salida / f"{base}_resultado.json").write_text(_a_json(res), encoding="utf-8")
        (salida / f"{base}_capas.json").write_text(_a_json(capas), encoding="utf-8")
    if a.usuario:
        import psycopg
        with psycopg.connect(url_base(), autocommit=True) as con:
            uid = con.execute("select id from auth.users where email = %s", (a.usuario,)).fetchone()
            if not uid:
                sys.exit(f"No existe el usuario {a.usuario}")
            lote_id = con.execute(
                """insert into rl_lote (usuario_id, nombre, geom)
                   values (%s, %s, st_multi(st_force2d(st_setsrid(st_geomfromgeojson(%s), 4326)))) returning id""",
                (uid[0], a.nombre or base, json.dumps(geom.__geo_interface__))).fetchone()[0]
            con.execute("""insert into rl_informe (lote_id, estado, iniciado, terminado, resultado, capas)
                           values (%s, 'listo', now(), now(), %s::jsonb, %s::jsonb)""",
                        (lote_id, _a_json(res), _a_json(capas)))
            print(f"Lote guardado en la base: {lote_id}")
    print(json.dumps({k: v for k, v in res.items() if k in ("lote", "semaforos", "avisos", "segundos")},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()

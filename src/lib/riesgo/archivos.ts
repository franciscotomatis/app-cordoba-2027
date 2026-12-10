/**
 * Lectura de lotes desde archivos: KML, KMZ (KML comprimido) y GeoJSON.
 * Todo en el navegador, sin librerías: el KMZ se descomprime con DecompressionStream.
 */

type Anillo = number[][];

async function descomprimir(datos: Uint8Array): Promise<Uint8Array> {
  const flujo = new Blob([datos as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/** Primer .kml de un ZIP (KMZ), leyendo el directorio central. */
async function kmlDeKmz(buffer: ArrayBuffer): Promise<string> {
  const v = new DataView(buffer);
  let fin = buffer.byteLength - 22;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error("El KMZ no es un ZIP válido.");
  let p = v.getUint32(fin + 16, true);
  const total = v.getUint16(fin + 10, true);
  for (let i = 0; i < total; i++) {
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const largoExtra = v.getUint16(p + 30, true);
    const largoComent = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(new Uint8Array(buffer, p + 46, largoNombre));
    if (nombre.toLowerCase().endsWith(".kml")) {
      const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const datos = new Uint8Array(buffer, inicio, comprimido);
      const crudo = metodo === 0 ? datos : await descomprimir(datos);
      return new TextDecoder().decode(crudo);
    }
    p += 46 + largoNombre + largoExtra + largoComent;
  }
  throw new Error("El KMZ no tiene ningún .kml adentro.");
}

function anilloKml(texto: string): Anillo {
  return texto
    .trim()
    .split(/\s+/)
    .map((t) => t.split(",").slice(0, 2).map(Number))
    .filter((c) => c.length === 2 && c.every(Number.isFinite));
}

function poligonosKml(kml: string): Anillo[][] {
  const doc = new DOMParser().parseFromString(kml, "application/xml");
  const salida: Anillo[][] = [];
  for (const pol of Array.from(doc.getElementsByTagName("Polygon"))) {
    const ext = pol.getElementsByTagName("outerBoundaryIs")[0]?.getElementsByTagName("coordinates")[0];
    if (!ext?.textContent) continue;
    const huecos = Array.from(pol.getElementsByTagName("innerBoundaryIs")).map((b) =>
      anilloKml(b.getElementsByTagName("coordinates")[0]?.textContent ?? ""),
    );
    salida.push([anilloKml(ext.textContent), ...huecos.filter((h) => h.length >= 4)]);
  }
  return salida;
}

function poligonosGeojson(g: GeoJSON.GeoJSON): Anillo[][] {
  if (g.type === "FeatureCollection") return g.features.flatMap((f) => poligonosGeojson(f));
  if (g.type === "Feature") return g.geometry ? poligonosGeojson(g.geometry) : [];
  if (g.type === "Polygon") return [g.coordinates];
  if (g.type === "MultiPolygon") return g.coordinates;
  if (g.type === "GeometryCollection") return g.geometries.flatMap((x) => poligonosGeojson(x));
  return [];
}

export async function leerArchivoLote(archivo: File): Promise<GeoJSON.MultiPolygon> {
  const nombre = archivo.name.toLowerCase();
  let poligonos: Anillo[][];
  if (nombre.endsWith(".kmz")) poligonos = poligonosKml(await kmlDeKmz(await archivo.arrayBuffer()));
  else if (nombre.endsWith(".kml")) poligonos = poligonosKml(await archivo.text());
  else if (nombre.endsWith(".geojson") || nombre.endsWith(".json"))
    poligonos = poligonosGeojson(JSON.parse(await archivo.text()));
  else throw new Error("Formato no admitido: subí un KML, KMZ o GeoJSON.");
  poligonos = poligonos.filter((p) => p[0]?.length >= 4);
  if (!poligonos.length) throw new Error("El archivo no tiene ningún polígono.");
  return { type: "MultiPolygon", coordinates: poligonos };
}

/** Superficie aproximada en ha (fórmula esférica), para mostrar antes de guardar. */
export function hectareas(g: GeoJSON.MultiPolygon): number {
  const R = 6378137;
  const rad = (x: number) => (x * Math.PI) / 180;
  const area = (a: Anillo) => {
    let s = 0;
    for (let i = 0; i < a.length - 1; i++) {
      const [x1, y1] = a[i];
      const [x2, y2] = a[i + 1];
      s += rad(x2 - x1) * (2 + Math.sin(rad(y1)) + Math.sin(rad(y2)));
    }
    return Math.abs((s * R * R) / 2);
  };
  return g.coordinates.reduce((t, p) => t + area(p[0]) - p.slice(1).reduce((h, a) => h + area(a), 0), 0) / 10000;
}

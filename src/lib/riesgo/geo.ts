import { latLngBounds, type LatLngBounds } from "leaflet";

/** Límites de un polígono o multipolígono GeoJSON (lon, lat) como LatLngBounds. */
export function limitesDe(g: GeoJSON.Polygon | GeoJSON.MultiPolygon): LatLngBounds {
  const anillos = g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
  const puntos = anillos.flat().map(([lon, lat]) => [lat, lon] as [number, number]);
  return latLngBounds(puntos);
}

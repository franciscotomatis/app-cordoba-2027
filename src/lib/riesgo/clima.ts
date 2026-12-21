/** Clima de la campaña en curso de un lote (lo arma src/app/api/riesgo/clima/route.ts). */

export type DiaCampania = {
  fecha: string;
  pp: number | null; // lluvia acumulada de la campaña hasta ese día (mm)
  ppPronostico: number | null; // acumulado con el pronóstico, desde hoy
  normal: number | null; // mediana del acumulado de las 30 campañas anteriores
  p10: number | null;
  p90: number | null;
  balance: number | null; // lluvia − evapotranspiración de referencia, acumulado (mm)
  balanceNormal: number | null;
};

export type DiaPronostico = { fecha: string; pp: number; tmin: number | null; tmax: number | null };

export type ClimaCampania = {
  campania: string;
  inicio: string;
  hoy: string;
  ultimoArchivo: string;
  lat: number;
  lon: number;
  lluvia: number;
  normal: number;
  anomaliaPct: number | null;
  posicion: number; // en cuántas de las campañas anteriores llovió menos a esta fecha
  campaniasNormal: number;
  lluvia30: number;
  normal30: number;
  balance: number;
  balanceNormal: number;
  diasSinLluvia: number;
  heladas: number;
  heladasNormal: number;
  pronostico16: number;
  serie: DiaCampania[];
  mensual: { mes: number; actual: number | null; normal: number }[];
  pronostico: DiaPronostico[];
};

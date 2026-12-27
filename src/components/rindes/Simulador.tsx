"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleMarker, useMap, useMapEvents } from "react-leaflet";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import MapaBase from "@/components/riesgo/MapaBase";
import { ajustar, curvaAjustada, rango } from "@/lib/rindes/ajuste";
import { CULTIVOS, cultivoDe, siembraHabitual, type Dia } from "@/lib/rindes/motor";
import {
  FASES, FUENTE_SUELO, campaniaTexto, deptoEn, faseDe, num, pct, sueloEn, traer,
  type CapaDeptos, type ClimaPunto, type Indice, type PropsDepto, type RindesCultivo, type SueloPunto,
} from "@/lib/rindes/datos";
import { entre, fechaSiembra, media, proyectar, sumaTermica, sumar, type Clima } from "@/lib/rindes/simulacion";
import { Campo, OPCIONES_FASE, Opciones, claseCampo, type FiltroFase } from "./controles";
import { Abanico, type LineaAbanico } from "./Abanico";

type Variable = "rinde" | "biomasa" | "agua";
type Punto = { lat: number; lon: number };
type Lugar = { punto: Punto; clima: ClimaPunto; suelo: SueloPunto | null; depto: PropsDepto };

const AU_SIN_DATO = 140;
const LAT_INICIAL = -33; // para proponer una siembra antes de elegir el punto

function Clic({ elegir }: { elegir: (p: Punto) => void }) {
  useMapEvents({ click: (e) => elegir({ lat: e.latlng.lat, lon: e.latlng.lng }) });
  return null;
}
/** Leaflet no se entera de que la pestaña estaba oculta: se le avisa al volver. */
function Reacomodar({ visible }: { visible: boolean }) {
  const mapa = useMap();
  useEffect(() => { if (visible) mapa.invalidateSize(); }, [visible, mapa]);
  return null;
}

const fechaCorta = (s: string) => `${+s.slice(8)}/${+s.slice(5, 7)}/${s.slice(2, 4)}`;

export function Simulador({ indice, capa, hoy, visible }: { indice: Indice; capa: CapaDeptos; hoy: string; visible: boolean }) {
  const campActual = +hoy.slice(5, 7) >= 5 ? +hoy.slice(0, 4) : +hoy.slice(0, 4) - 1;
  const [punto, setPunto] = useState<Punto | null>(null);
  const [lugar, setLugar] = useState<Lugar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clave, setClave] = useState<string>("soja-1ra");
  const [siembraManual, setSiembraManual] = useState<string | null>(null); // null: la habitual de la zona
  const [nivelManual, setNivelManual] = useState<number | null>(null);
  const [auManual, setAuManual] = useState<number | null>(null);
  const [aguaManual, setAguaManual] = useState<number | null>(null);
  const [fase, setFase] = useState<FiltroFase>("todas");
  const [variable, setVariable] = useState<Variable>("rinde");
  const [rindes, setRindes] = useState<{ clave: string; r: RindesCultivo } | null>(null);
  const [auDeptos, setAuDeptos] = useState<Record<string, number>>({});
  const cultivo = cultivoDe(clave);
  const mmdd = siembraHabitual(cultivo, lugar?.punto.lat ?? LAT_INICIAL);
  const siembra = siembraManual ?? fechaSiembra(campActual, mmdd);

  useEffect(() => { traer<Record<string, number>>("/datos/suelo/departamentos.json").then(setAuDeptos).catch(() => {}); }, []);
  useEffect(() => {
    let vivo = true;
    traer<RindesCultivo>(`/datos/rindes/${clave}.json`).then((r) => vivo && setRindes({ clave, r })).catch((e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [clave]);

  useEffect(() => {
    if (!punto) return;
    let vivo = true;
    const depto = deptoEn(capa, punto.lat, punto.lon);
    const pedir = depto
      ? Promise.all([traer<ClimaPunto>(`/api/rindes/clima?lat=${punto.lat.toFixed(3)}&lon=${punto.lon.toFixed(3)}`), sueloEn(punto.lat, punto.lon).catch(() => null)])
      : Promise.reject(new Error("Ese punto está fuera del país"));
    pedir
      .then(([clima, suelo]) => { if (vivo) setLugar({ punto, clima, suelo, depto: depto! }); })
      .catch((e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [punto, capa]);

  const elegir = (p: Punto) => { setError(null); setAuManual(null); setNivelManual(null); setPunto(p); };
  const cambiarCultivo = (c: string) => { setClave(c); setSiembraManual(null); setNivelManual(null); };

  const cargando = punto != null && lugar?.punto !== punto && !error;
  const au = auManual ?? lugar?.suelo?.au ?? AU_SIN_DATO;

  const clima = useMemo<Clima | null>(() => {
    if (!lugar) return null;
    const { pp, et0, tn, tx, desde } = lugar.clima;
    return { desde, dias: pp.map((p, i): Dia => ({ pp: p, et0: et0[i], tn: tn[i], tx: tx[i] })) };
  }, [lugar]);

  const total = useMemo(() => (clima ? sumaTermica(cultivo, clima, mmdd) : 0), [clima, cultivo, mmdd]);

  const minSiembra = clima ? sumar(clima.desde, 365) : "1982-01-01";
  const maxSiembra = sumar(hoy, 330);
  const siembraOk = /^\d{4}-\d\d-\d\d$/.test(siembra) && siembra >= minSiembra && siembra <= maxSiembra;
  const ajuste = useMemo(() => {
    if (!clima || !lugar || rindes?.clave !== clave) return null;
    const d = rindes.r.deptos[lugar.depto.id];
    return d ? ajustar(cultivo, clima, { au1m: auDeptos[lugar.depto.id] ?? AU_SIN_DATO, aguaPct: null }, total, mmdd, siembraOk ? siembra.slice(5) : mmdd, d, rindes.r.desde) : null;
  }, [clima, lugar, rindes, clave, cultivo, total, mmdd, siembra, siembraOk, auDeptos]);
  const nivel = nivelManual || ajuste?.nivel || 0;
  const proy = useMemo(
    () => (clima && siembraOk && au > 0 ? proyectar(cultivo, clima, siembra, { au1m: au, aguaPct: aguaManual }, total) : null),
    [clima, siembraOk, cultivo, siembra, au, aguaManual, total],
  );

  // Todo lo que se dibuja, ya en las unidades del gráfico
  const vista = useMemo(() => {
    if (!proy || (variable === "rinde" && !ajuste)) return null;
    const crudoHoy = proy.observada.at(-1)?.rinde ?? 0;
    const escala = ajuste ? (nivel * ajuste.fecha) / ajuste.ref : 1;
    const futuras: LineaAbanico[] = proy.futuras
      .map((l) => ({
        anio: l.anio,
        fase: indice.enso[l.anio]?.fase ?? ("neutro" as const),
        final: ajuste ? nivel * ajuste.razon({ rinde: l.final, reg: l.reg }) : NaN,
        valores: variable === "rinde" ? curvaAjustada(ajuste!, l, crudoHoy, nivel) : l.puntos.map((p) => p && p[variable]),
      }))
      .filter((l) => fase === "todas" || l.fase === fase);
    let observada = proy.observada.map((p) => p && (variable === "rinde" ? p.rinde * escala : p[variable]));
    const final = proy.terminada && ajuste ? nivel * ajuste.razon({ rinde: crudoHoy, reg: proy.reg }) : null;
    if (variable === "rinde" && final != null && crudoHoy > 0) {
      const f = final / crudoHoy;
      observada = proy.observada.map((p) => p && p.rinde * f);
    }
    return { futuras, observada, final };
  }, [proy, ajuste, nivel, variable, fase, indice]);

  const finales = vista?.futuras.map((l) => l.final).filter(Number.isFinite) ?? [];
  const [malo, medio, bueno] = ajuste ? rango(ajuste, vista?.final != null ? [vista.final] : finales, nivel, [0.1, 0.5, 0.9]) : [NaN, NaN, NaN];
  const calidad = ajuste?.r == null ? null : ajuste.r >= 0.5 && ajuste.error! < 0.9 * ajuste.errorBase! ? "buena" : ajuste.r >= 0.3 ? "regular" : "mala";
  const campSiembra = +siembra.slice(5, 7) >= 5 ? +siembra.slice(0, 4) : +siembra.slice(0, 4) - 1;
  const realCampania = lugar && rindes?.clave === clave ? rindes.r.deptos[lugar.depto.id]?.r[campSiembra - rindes.r.desde] : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 text-[12.5px] text-[var(--color-ink-muted)]">
        <b className="text-[var(--color-ink)]">En prueba.</b> El rinde habitual es el del departamento: si sabés el de tu lote, escribilo y todo se ajusta a él.
        No descuenta enfermedades, plagas, granizo ni anegamiento: en un año Niño, eso puede bajar el rinde real.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Cultivo">
          <select className={claseCampo} value={clave} onChange={(e) => cambiarCultivo(e.target.value)}>
            {CULTIVOS.map((c) => <option key={c.clave} value={c.clave}>{c.etiqueta}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Fecha de siembra">
          <input type="date" className={claseCampo} value={siembra} min={minSiembra} max={maxSiembra} onChange={(e) => setSiembraManual(e.target.value || null)} />
        </Campo>
        <Campo etiqueta="Agua útil del suelo a 1 m (mm)">
          <input type="number" min={20} max={300} step={5} className={`${claseCampo} w-28`} value={auManual ?? (lugar ? au : "")} placeholder="del mapa"
            onChange={(e) => setAuManual(e.target.value === "" ? null : Math.min(300, Math.max(0, +e.target.value)))} />
        </Campo>
        <Campo etiqueta="Agua al sembrar">
          <select className={claseCampo} value={aguaManual ?? "auto"} onChange={(e) => setAguaManual(e.target.value === "auto" ? null : +e.target.value)}>
            <option value="auto">Según las lluvias previas</option>
            {[20, 40, 60, 80, 100].map((v) => <option key={v} value={v}>{v} % del agua útil</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Rinde habitual (kg/ha)">
          <input type="number" min={100} max={20000} step={50} className={`${claseCampo} w-32`} value={nivelManual ?? (ajuste ? Math.round(ajuste.nivel / 10) * 10 : "")} placeholder="del departamento"
            onChange={(e) => setNivelManual(e.target.value === "" ? null : Math.max(0, +e.target.value))} />
        </Campo>
        <Opciones etiqueta="Climas a futuro" valor={fase} opciones={OPCIONES_FASE} cambiar={setFase} />
        <Opciones etiqueta="Ver" valor={variable} cambiar={setVariable}
          opciones={[{ clave: "rinde", etiqueta: "Rinde" }, { clave: "biomasa", etiqueta: "Biomasa" }, { clave: "agua", etiqueta: "Agua en el suelo" }]} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(300px,1fr)_2fr]">
        <div className="flex flex-col gap-2">
          <div className="h-[420px] overflow-hidden rounded-lg border border-[var(--color-border)]">
            <MapaBase>
              <Clic elegir={elegir} />
              <Reacomodar visible={visible} />
              {punto && <CircleMarker center={[punto.lat, punto.lon]} radius={8} pathOptions={{ color: "#fff", weight: 2, fillColor: "#d97757", fillOpacity: 1 }} />}
            </MapaBase>
          </div>
          {lugar && !cargando && (
            <p className="text-[12px] text-[var(--color-ink-muted)]">
              {lugar.depto.nombre}, {lugar.depto.provincia}. Agua útil:{" "}
              {auManual != null ? "la que escribiste" : lugar.suelo ? `${lugar.suelo.au} mm, ${FUENTE_SUELO[lugar.suelo.fuente]}` : `sin dato en el mapa, se usa ${AU_SIN_DATO} mm`}.
              {auManual != null && <button className="ml-1 text-[var(--color-accent)] hover:underline" onClick={() => setAuManual(null)}>Volver a la del mapa</button>}
              {lugar.clima.faltantes > 0 && ` Faltan ${lugar.clima.faltantes} días de clima reciente.`}
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {error && <p className="text-[13px] text-[var(--color-danger)]">{error}</p>}
          {!punto && <p className="text-[13px] text-[var(--color-ink-muted)]">Tocá un punto en el mapa para simular la campaña.</p>}
          {cargando && <p className="text-[13px] text-[var(--color-ink-faint)]">Buscando 45 años de clima del punto...</p>}
          {lugar && !siembraOk && <p className="text-[13px] text-[var(--color-danger)]">La siembra tiene que estar entre {fechaCorta(minSiembra)} y {fechaCorta(maxSiembra)}.</p>}
          {lugar && siembraOk && rindes?.clave === clave && !ajuste && (
            <p className="text-[13px] text-[var(--color-ink-muted)]">
              No hay rindes oficiales de {cultivo.etiqueta.toLowerCase()} en {lugar.depto.nombre}: sin esa referencia no se estiman kilos. Podés ver la biomasa y el agua en el suelo.
            </p>
          )}
          {lugar && siembraOk && ajuste && (
            <div className="flex flex-wrap gap-x-8 gap-y-2">
              {vista?.final != null ? (
                <Dato etiqueta={`Simulado, campaña ${campaniaTexto(campSiembra)}`} valor={`${num(Math.round(vista.final / 10) * 10)} kg/ha`} pie={`entre ${redondo(malo)} y ${redondo(bueno)} en 8 de cada 10 casos${realCampania != null ? ` · el departamento rindió ${num(realCampania)}` : ""}`} />
              ) : finales.length > 0 ? (
                <>
                  <Dato etiqueta="Lo más probable" valor={`${redondo(medio)} kg/ha`} pie={`${pct(100 * (medio / nivel - 1))} frente al rinde habitual`} />
                  <Dato etiqueta="Si viene malo" valor={`${redondo(malo)} kg/ha`} pie="1 de cada 10 veces sale menos" />
                  <Dato etiqueta="Si viene bueno" valor={`${redondo(bueno)} kg/ha`} pie="1 de cada 10 veces sale más" />
                  <Dato etiqueta="Climas usados" valor={String(finales.length)} pie={finales.length < 10 ? "son pocos: tomalo con cuidado" : fase === "todas" ? "todos desde 1981" : faseDe(fase).plural} />
                </>
              ) : null}
            </div>
          )}
          {lugar && vista && proy && (
            <div className={cargando ? "opacity-50" : ""}>
              <Abanico
                titulo={variable === "rinde" ? "Rinde que se va formando (kg/ha)" : variable === "biomasa" ? "Biomasa simulada, sin ajustar (kg/ha)" : "Agua útil en el suelo (%)"}
                siembra={proy.siembra} desdeK={proy.desdeK} hastaK={proy.hastaK} observada={vista.observada} futuras={vista.futuras}
                hoyK={proy.terminada ? null : entre(proy.siembra, hoy)} maximo={variable === "agua" ? 100 : undefined}
              />
            </div>
          )}
          {ajuste && lugar && calidad && (
            <p className="text-[12.5px] text-[var(--color-ink-muted)]">
              <b className="text-[var(--color-ink)]">
                {calidad === "buena" ? "Sigue bien a los rindes reales." : calidad === "regular" ? "Sigue a medias a los rindes reales." : "Acá la simulación no sigue a los rindes reales: no la uses para decidir."}
              </b>{" "}
              En {ajuste.campanias} campañas de {lugar.depto.nombre}, la correlación es {num(ajuste.r, 2)} y el error medio {num(ajuste.error)} % (diciendo siempre &quot;lo esperable&quot; sería {num(ajuste.errorBase)} %).
            </p>
          )}
          {ajuste && (
            <p className="text-[12.5px] text-[var(--color-ink-muted)]">
              Los kilos de arriba suman la duda del clima y el error del modelo; las líneas muestran solo el clima.{" "}
              {ajuste.ensayo && ajuste.ensayo.localidades >= 20 && `En ensayos del INTA y el INASE, ${cultivo.etiqueta.toLowerCase()} rinde alrededor de ${pct(100 * (ajuste.ensayo.veces - 1))} frente al promedio de su departamento: un lote bien manejado puede estar arriba del rinde habitual.`}
            </p>
          )}
          {ajuste && siembraOk && siembra.slice(5) !== mmdd && (
            <p className="text-[12.5px] text-[var(--color-ink-muted)]">
              {!ajuste.fechaMedida
                ? "No hay ensayos sembrados en esa fecha: el efecto de sembrar fuera de época no está medido y el rinde puede errar mucho."
                : Math.abs(ajuste.fecha - 1) < 0.005
                  ? "En los ensayos, sembrar en esa fecha en vez de la habitual no cambia el rinde de forma medible."
                  : `Por la fecha de siembra: ${pct(100 * (ajuste.fecha - 1))} frente a la habitual (${+mmdd.slice(3)}/${+mmdd.slice(0, 2)}), según ensayos sembrados en varias fechas en el mismo lugar.`}
            </p>
          )}
          {ajuste && !calidad && <p className="text-[12.5px] text-[var(--color-ink-muted)]">Hay pocas campañas con rinde oficial en este departamento: no se pudo medir cuánto erra la simulación acá. El rango usa el error de {clave === "cebada-total" ? "trigo" : "este cultivo"} en el resto del país.</p>}
        </div>
      </div>

      {ajuste && lugar && ajuste.campanias >= 12 && (
        <figure className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium">Simulado y real en {lugar.depto.nombre}: % frente a lo esperable de cada campaña</span>
            <span className="flex gap-3 text-[11.5px] text-[var(--color-ink-muted)]">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--color-ink)]" />Real</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#338ced]" />Simulado</span>
            </span>
          </figcaption>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ajuste.serie} margin={{ left: 0, right: 8, top: 5 }}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="anio" tickFormatter={campaniaTexto} tick={{ fontSize: 11, fill: "var(--color-ink-faint)" }} minTickGap={14} />
                <YAxis tick={{ fontSize: 11, fill: "var(--color-ink-faint)" }} tickFormatter={(v: number) => pct(v)} width={52} />
                <ReferenceLine y={0} stroke="var(--color-ink-faint)" />
                <Tooltip labelFormatter={(a) => campaniaTexto(Number(a))} formatter={(v, n) => [pct(Number(v)), n]}
                  contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 6, fontSize: 12 }} />
                <Line name="Real" dataKey="real" stroke="var(--color-ink)" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line name="Simulado" dataKey="simulado" stroke="#338ced" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
      )}

      {ajuste && vista && vista.futuras.length > 0 && (
        <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-[12.5px]">
          <summary className="cursor-pointer font-medium">Rinde final con el clima de cada año</summary>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
            {FASES.map((f) => {
              const v = vista.futuras.filter((l) => l.fase === f.clave).map((l) => l.final);
              return v.length ? <span key={f.clave} className="text-[var(--color-ink-muted)]">{f.etiqueta}: promedio <b className="text-[var(--color-ink)]">{redondo(media(v))}</b> kg/ha en {v.length} climas</span> : null;
            })}
          </div>
          <ul className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-4 lg:grid-cols-6">
            {[...vista.futuras].sort((a, b) => b.final - a.final).map((l) => (
              <li key={l.anio} className="flex items-center gap-1.5 border-t border-[var(--color-border)] py-1">
                <span className="h-2 w-2 rounded-full" style={{ background: faseDe(l.fase).color }} title={faseDe(l.fase).etiqueta} />
                {campaniaTexto(l.anio)}<span className="mono ml-auto">{redondo(l.final)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="text-[11.5px] text-[var(--color-ink-faint)]">
        Balance de agua y crecimiento día por día con el esquema de AquaCrop (FAO). Clima: CHIRPS y ERA5-Land desde 1981, Open-Meteo para las
        últimas semanas y 7 días de pronóstico. Suelo: INTA e IDECOR. El nivel de rinde y cuánto varía se ajustan con los rindes oficiales del departamento.
      </p>
    </div>
  );
}

const redondo = (x: number) => num(Math.round(x / 10) * 10);

function Dato({ etiqueta, valor, pie }: { etiqueta: string; valor: string; pie: string }) {
  return (
    <div>
      <p className="text-[11.5px] text-[var(--color-ink-muted)]">{etiqueta}</p>
      <p className="text-[20px] font-semibold">{valor}</p>
      <p className="text-[11.5px] text-[var(--color-ink-muted)]">{pie}</p>
    </div>
  );
}

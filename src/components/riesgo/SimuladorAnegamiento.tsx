"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, ImageOverlay } from "react-leaflet";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import MapaBase from "./MapaBase";
import { LeyendaContinua } from "./Leyenda";
import type { Simulador } from "@/lib/riesgo/tipos";
import type { Cuadro, Pedido, Respuesta } from "@/lib/riesgo/simulador.worker";
import { limitesDe } from "@/lib/riesgo/geo";
import { RAMPAS, SERIE, colorProfundidad } from "@/lib/riesgo/escalas";

function bytes(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function muestrear(fina: Uint8Array, ancho: number, alto: number, k: number, W: number, H: number) {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < H; i++)
    for (let j = 0; j < W; j++) {
      const y = Math.min(alto - 1, i * k + (k >> 1));
      const x = Math.min(ancho - 1, j * k + (k >> 1));
      out[i * W + j] = fina[y * ancho + x];
    }
  return out;
}

/** Imagen de profundidades (en metros) con la escala del simulador; transparente bajo 2 cm. */
function imagen(prof: ArrayLike<number>, W: number, H: number, escala: number) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  for (let k = 0; k < prof.length; k++) {
    const p = prof[k] * escala;
    if (p < 0.02) continue;
    const [r, g, b] = colorProfundidad(p);
    img.data[4 * k] = r;
    img.data[4 * k + 1] = g;
    img.data[4 * k + 2] = b;
    img.data[4 * k + 3] = 220;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

type Grilla = { ancho: number; alto: number; factor: number; dentro: Uint8Array };
type CuadroVisible = Cuadro & { url: string };
type Final = {
  png: string;
  ha5: number;
  ha20: number;
  volumen: number;
  coincidencia: number | null;
  celdaM: number;
  parametros: { lluvia: number; cn: number };
};

const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] mono outline-none focus:border-[var(--color-accent)]";
const boton =
  "rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-muted)] disabled:opacity-50";
const n = (x: number, d = 1) => x.toLocaleString("es-AR", { maximumFractionDigits: d });
const EJE = { fontSize: 10.5, fill: "var(--color-ink-faint)" };

export default function SimuladorAnegamiento({ datos, contorno }: { datos: Simulador; contorno: GeoJSON.MultiPolygon }) {
  const [lluvia, setLluvia] = useState(120);
  const [duracion, setDuracion] = useState(24);
  const [horas, setHoras] = useState(72);
  const [cn, setCn] = useState(70);
  const [manning, setManning] = useState(0.1);
  const [abiertos, setAbiertos] = useState(true);
  const [avance, setAvance] = useState<number | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [cuadros, setCuadros] = useState<CuadroVisible[]>([]);
  const [actual, setActual] = useState(0);
  const [reproduciendo, setReproduciendo] = useState(false);
  const [velocidad, setVelocidad] = useState(2);
  const [vista, setVista] = useState<"pelicula" | "maximo">("pelicula");
  const [final, setFinal] = useState<Final | null>(null);
  const worker = useRef<Worker | null>(null);
  const siguiendo = useRef(true);

  const base = useMemo(() => {
    const cm = new Int16Array(bytes(datos.cota_cm).buffer);
    const cotas = new Float32Array(cm.length);
    for (let i = 0; i < cm.length; i++) cotas[i] = cm[i] / 100;
    return { cotas, dentro: bytes(datos.dentro), pico: datos.agua_pico ? bytes(datos.agua_pico) : null };
  }, [datos]);

  useEffect(() => () => worker.current?.terminate(), []);

  // Reproducción: avanza un cuadro cada 120 ms / velocidad.
  useEffect(() => {
    if (!reproduciendo) return;
    const t = setInterval(() => {
      setActual((a) => {
        if (a + 1 >= cuadros.length) {
          if (avance === null) setReproduciendo(false);
          return a;
        }
        return a + 1;
      });
    }, 120 / velocidad);
    return () => clearInterval(t);
  }, [reproduciendo, velocidad, cuadros.length, avance]);

  function correr(p: { lluvia: number; cn: number; duracionH: number; horasTotal: number; cuadros: boolean }): Promise<Final> {
    worker.current?.terminate();
    const w = new Worker(new URL("../../lib/riesgo/simulador.worker.ts", import.meta.url));
    worker.current = w;
    const pedido: Pedido = {
      cotas: base.cotas,
      dentro: base.dentro,
      ancho: datos.ancho,
      alto: datos.alto,
      dx: datos.celda_x_m,
      dy: datos.celda_y_m,
      lluviaMm: p.lluvia,
      duracionH: p.duracionH,
      horasTotal: Math.max(p.horasTotal, p.duracionH),
      cn: p.cn,
      manning,
      bordesAbiertos: abiertos,
      cuadros: p.cuadros,
    };
    let malla: Grilla | null = null;
    return new Promise((resolver) => {
      w.onmessage = (e: MessageEvent<Respuesta>) => {
        const m = e.data;
        if (m.tipo === "avance") return setAvance(m.fraccion);
        if (m.tipo === "inicio") {
          malla = { ancho: m.ancho, alto: m.alto, factor: m.factor, dentro: m.dentro };
          return;
        }
        if (m.tipo === "cuadro") {
          if (!malla) return;
          const cuadro: CuadroVisible = { ...m.cuadro, url: imagen(m.cuadro.cm, malla.ancho, malla.alto, 0.01) };
          setCuadros((cs) => {
            const nuevos = [...cs, cuadro];
            if (siguiendo.current) setActual(nuevos.length - 1);
            return nuevos;
          });
          return;
        }
        w.terminate();
        const { profMax, ancho: W, alto: H, factor: k, dentro } = m;
        const pico = base.pico ? muestrear(base.pico, datos.ancho, datos.alto, k, W, H) : null;
        const haCelda = (datos.celda_x_m * datos.celda_y_m * k * k) / 10000;
        let n5 = 0, n20 = 0, vol = 0, inter = 0, union = 0;
        for (let c = 0; c < profMax.length; c++) {
          if (!dentro[c]) continue;
          const moj = profMax[c] >= 0.05;
          if (moj) n5++;
          if (profMax[c] >= 0.2) n20++;
          vol += profMax[c];
          if (pico) {
            if (moj && pico[c]) inter++;
            if (moj || pico[c]) union++;
          }
        }
        resolver({
          png: imagen(profMax, W, H, 1),
          ha5: n5 * haCelda,
          ha20: n20 * haCelda,
          volumen: vol * haCelda * 10000,
          coincidencia: pico && union ? (inter / union) * 100 : null,
          celdaM: datos.celda_y_m * k,
          parametros: { lluvia: p.lluvia, cn: p.cn },
        });
      };
      w.postMessage(pedido);
    });
  }

  async function simular(params?: { lluvia: number; cn: number; duracionH: number; horasTotal: number }) {
    const p = params ?? { lluvia, cn, duracionH: duracion, horasTotal: horas };
    siguiendo.current = true;
    setCuadros([]);
    setActual(0);
    setFinal(null);
    setVista("pelicula");
    setEstado("Simulando");
    setAvance(0);
    setReproduciendo(true);
    const r = await correr({ ...p, cuadros: true });
    setFinal(r);
    setAvance(null);
    setEstado(null);
  }

  /** Busca el número de curva que mejor reproduce la mancha observada y muestra esa película. */
  async function calibrar() {
    const ev = datos.evento_pico;
    if (!ev) return;
    // La lluvia del evento es la del mes previo: se reparte en 5 días y se miran 7.
    const ll = Math.max(ev.lluvia_mm, 1);
    let mejor: Final | null = null;
    for (const c of [30, 40, 50, 60, 70, 80]) {
      setEstado(`Calibrando: número de curva ${c}`);
      setAvance(0);
      const r = await correr({ lluvia: ll, cn: c, duracionH: 120, horasTotal: 168, cuadros: false });
      if (!mejor || (r.coincidencia ?? 0) > (mejor.coincidencia ?? 0)) mejor = r;
    }
    if (!mejor) return;
    setLluvia(Math.round(ll));
    setDuracion(120);
    setHoras(168);
    setCn(mejor.parametros.cn);
    await simular({ lluvia: ll, cn: mejor.parametros.cn, duracionH: 120, horasTotal: 168 });
  }

  const cuadro = cuadros[Math.min(actual, cuadros.length - 1)];
  const url = vista === "maximo" && final ? final.png : cuadro?.url ?? null;

  const serie = cuadros.map((c) => ({ hora: +c.hora.toFixed(1), lluvia: +c.lluviaMm.toFixed(1), ha5: +c.ha5.toFixed(1), ha20: +c.ha20.toFixed(1) }));
  const pico = cuadros.reduce((m, c, i) => (c.ha5 > (cuadros[m]?.ha5 ?? -1) ? i : m), 0);
  const calculando = avance !== null;

  function irA(i: number) {
    siguiendo.current = i >= cuadros.length - 1;
    setActual(i);
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-[250px_1fr]">
        <div className="space-y-2.5 text-[12px]">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              Lluvia (mm)
              <input type="number" min={5} max={600} value={lluvia} onChange={(e) => setLluvia(+e.target.value)} className={campo} />
            </label>
            <label className="block">
              En (horas)
              <input type="number" min={1} max={240} value={duracion} onChange={(e) => setDuracion(+e.target.value)} className={campo} />
            </label>
          </div>
          <label className="block">
            Horas a simular
            <input type="number" min={1} max={480} value={horas} onChange={(e) => setHoras(+e.target.value)} className={campo} />
          </label>
          <label className="block">
            Número de curva: <b className="mono">{cn}</b>{" "}
            <span className="text-[var(--color-ink-faint)]">(más alto = el suelo absorbe menos)</span>
            <input type="range" min={30} max={98} value={cn} onChange={(e) => setCn(+e.target.value)} className="w-full" />
          </label>
          <label className="block">
            Rugosidad (n de Manning)
            <select value={manning} onChange={(e) => setManning(+e.target.value)} className={campo}>
              <option value={0.05}>0,05 · rastrojo, suelo desnudo</option>
              <option value={0.1}>0,10 · cultivo</option>
              <option value={0.2}>0,20 · pastura densa</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={abiertos} onChange={(e) => setAbiertos(e.target.checked)} />
            El agua puede salir por los bordes
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={`${boton} bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]`} onClick={() => simular()} disabled={calculando}>
              Simular
            </button>
            {datos.evento_pico && (
              <button
                className={boton}
                onClick={calibrar}
                disabled={calculando}
                title={`Reproduce el evento del ${datos.evento_pico.fecha}: ${datos.evento_pico.lluvia_mm} mm en los 30 días previos, ${datos.evento_pico.pct} % del lote con agua`}
              >
                Calibrar con lo observado
              </button>
            )}
          </div>
          {calculando && (
            <div>
              <p className="text-[var(--color-ink-muted)]">{estado}: {Math.round((avance ?? 0) * 100)} %</p>
              <div className="mt-1 h-1 rounded bg-[var(--color-surface-muted)]">
                <div className="h-1 rounded bg-[var(--color-accent)]" style={{ width: `${(avance ?? 0) * 100}%` }} />
              </div>
            </div>
          )}
          {final && (
            <div className="space-y-0.5 rounded-md border border-[var(--color-border)] p-2">
              <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">Máximo alcanzado en el lote</p>
              <p><b className="mono">{n(final.ha5)} ha</b> con más de 5 cm</p>
              <p><b className="mono">{n(final.ha20)} ha</b> con más de 20 cm</p>
              <p>Volumen: <span className="mono">{n(final.volumen, 0)} m³</span></p>
              {final.coincidencia !== null && datos.evento_pico && (
                <p>Coincidencia con el {datos.evento_pico.fecha}: <span className="mono">{n(final.coincidencia, 0)} %</span></p>
              )}
              <p className="text-[var(--color-ink-faint)]">
                {final.parametros.lluvia} mm · CN {final.parametros.cn} · celda {n(final.celdaM, 0)} m
              </p>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-md border border-[var(--color-border)]">
          <div className="relative h-[440px]">
            <MapaBase limites={limitesDe(contorno)}>
              {url && <ImageOverlay url={url} bounds={datos.limites} className="pixelado" />}
              <GeoJSON data={contorno} style={{ color: "#ffd84d", weight: 2, fill: false }} />
            </MapaBase>
            {cuadro && (
              <div className="pointer-events-none absolute left-2 top-2 z-[1000] rounded-md bg-black/70 px-2.5 py-1.5 text-[12px] text-white">
                <p className="mono text-[15px] font-semibold">
                  {vista === "maximo" ? "Máximo alcanzado" : `Hora ${n(cuadro.hora, 1)}`}
                </p>
                {vista === "pelicula" && (
                  <p className="mono">
                    {n(cuadro.lluviaMm, 0)} mm caídos · {n(cuadro.ha5, 1)} ha con agua
                  </p>
                )}
              </div>
            )}
            <div className="pointer-events-none absolute bottom-2 left-2 z-[1000]">
              <LeyendaContinua titulo="Profundidad del agua" colores={RAMPAS.profundidad} min="2 cm" medio="25" max="50 cm o más" />
            </div>
          </div>
          {cuadros.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-[12px]">
              <button
                className="rounded-md p-1 hover:bg-[var(--color-surface-muted)]"
                onClick={() => {
                  if (!reproduciendo && actual >= cuadros.length - 1) irA(0);
                  setVista("pelicula");
                  setReproduciendo((r) => !r);
                }}
                aria-label={reproduciendo ? "Pausar" : "Reproducir"}
              >
                {reproduciendo ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button className="rounded-md p-1 hover:bg-[var(--color-surface-muted)]" onClick={() => { irA(0); setVista("pelicula"); }} aria-label="Volver al inicio">
                <RotateCcw className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(cuadros.length - 1, 0)}
                value={Math.min(actual, cuadros.length - 1)}
                onChange={(e) => { setReproduciendo(false); setVista("pelicula"); irA(+e.target.value); }}
                className="min-w-[160px] flex-1"
              />
              <select value={velocidad} onChange={(e) => setVelocidad(+e.target.value)} className="rounded border border-[var(--color-border)] bg-[var(--color-canvas)] px-1 py-0.5">
                {[1, 2, 4, 8].map((v) => <option key={v} value={v}>{v}×</option>)}
              </select>
              <button
                className={`rounded px-2 py-0.5 ${vista === "maximo" ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-border)]"}`}
                onClick={() => { setReproduciendo(false); setVista(vista === "maximo" ? "pelicula" : "maximo"); }}
                disabled={!final}
              >
                Ver máximo
              </button>
              {pico > 0 && (
                <button className="rounded border border-[var(--color-border)] px-2 py-0.5" onClick={() => { setReproduciendo(false); setVista("pelicula"); irA(pico); }}>
                  Ir al pico (hora {n(cuadros[pico].hora, 0)})
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {serie.length > 1 && (
        <div className="grid gap-3 md:grid-cols-2">
          {[
            { clave: "lluvia", titulo: "Lluvia acumulada (mm)", color: SERIE[0] },
            { clave: "ha5", titulo: "Superficie del lote con más de 5 cm (ha)", color: SERIE[1] },
          ].map((g) => (
            <figure key={g.clave} className="rounded-md border border-[var(--color-border)] p-2.5">
              <figcaption className="mb-1 text-[12px] font-medium">{g.titulo}</figcaption>
              <div className="h-[150px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={serie}
                    margin={{ left: -18, right: 6, top: 4 }}
                    onClick={(e) => {
                      const i = (e as { activeTooltipIndex?: number })?.activeTooltipIndex;
                      if (typeof i === "number") { setReproduciendo(false); setVista("pelicula"); irA(i); }
                    }}
                  >
                    <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="hora" type="number" domain={[0, "dataMax"]} tick={EJE} unit=" h" />
                    <YAxis tick={EJE} />
                    <Tooltip
                      contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 6, fontSize: 12 }}
                      labelFormatter={(h) => `Hora ${h}`}
                      formatter={(v) => [n(Number(v)), g.clave === "lluvia" ? "mm" : "ha"]}
                    />
                    <Area dataKey={g.clave} stroke={g.color} strokeWidth={2} fill={g.color} fillOpacity={0.15} isAnimationActive={false} />
                    {cuadro && <ReferenceLine x={+cuadro.hora.toFixed(1)} stroke="var(--color-ink-muted)" strokeDasharray="4 3" />}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </figure>
          ))}
        </div>
      )}

      <p className="text-[11px] text-[var(--color-ink-faint)]">
        Simulación simplificada (modelo inercial tipo LISFLOOD-FP, número de curva SCS) sobre el terreno GEM-15 v1.1 de
        Google. Tocá los gráficos para saltar a esa hora. La coincidencia compara la mancha máxima simulada con el agua que
        vio el satélite en el evento observado.
      </p>
    </div>
  );
}

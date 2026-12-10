"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, ImageOverlay } from "react-leaflet";
import MapaBase from "./MapaBase";
import type { Simulador } from "@/lib/riesgo/tipos";
import type { Pedido, Respuesta } from "@/lib/riesgo/simulador.worker";
import { limitesDe } from "@/lib/riesgo/geo";

function bytes(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Celda de la grilla fina que cae en el centro de cada celda gruesa. */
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

function imagen(prof: Float32Array, W: number, H: number) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  for (let k = 0; k < prof.length; k++) {
    const p = prof[k];
    if (p < 0.02) continue;
    const f = Math.min(p / 0.5, 1); // 0 a 50 cm: celeste a azul oscuro
    img.data[4 * k] = Math.round(150 - 140 * f);
    img.data[4 * k + 1] = Math.round(210 - 150 * f);
    img.data[4 * k + 2] = Math.round(255 - 95 * f);
    img.data[4 * k + 3] = 215;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

type Resultado = {
  png: string;
  ha5: number;
  ha20: number;
  volumen: number;
  coincidencia: number | null;
  celdaM: number;
  parametros: { lluvia: number; cn: number };
};

const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] outline-none focus:border-[var(--color-accent)]";
const boton =
  "rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-muted)] disabled:opacity-50";

export default function SimuladorAnegamiento({ datos, contorno }: { datos: Simulador; contorno: GeoJSON.MultiPolygon }) {
  const [lluvia, setLluvia] = useState(120);
  const [duracion, setDuracion] = useState(24);
  const [horas, setHoras] = useState(48);
  const [cn, setCn] = useState(80);
  const [manning, setManning] = useState(0.1);
  const [abiertos, setAbiertos] = useState(true);
  const [avance, setAvance] = useState<number | null>(null);
  const [res, setRes] = useState<Resultado | null>(null);
  const [calibrando, setCalibrando] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);

  const base = useMemo(() => {
    const cm = new Int16Array(bytes(datos.cota_cm).buffer);
    const cotas = new Float32Array(cm.length);
    for (let i = 0; i < cm.length; i++) cotas[i] = cm[i] / 100;
    return {
      cotas,
      dentro: bytes(datos.dentro),
      pico: datos.agua_pico ? bytes(datos.agua_pico) : null,
    };
  }, [datos]);

  useEffect(() => () => worker.current?.terminate(), []);

  function correr(p: { lluvia: number; cn: number; duracionH?: number; horasTotal?: number }): Promise<Resultado> {
    worker.current?.terminate();
    const w = new Worker(new URL("../../lib/riesgo/simulador.worker.ts", import.meta.url));
    worker.current = w;
    const pedido: Pedido = {
      cotas: base.cotas,
      ancho: datos.ancho,
      alto: datos.alto,
      dx: datos.celda_x_m,
      dy: datos.celda_y_m,
      lluviaMm: p.lluvia,
      duracionH: p.duracionH ?? duracion,
      horasTotal: Math.max(p.horasTotal ?? horas, p.duracionH ?? duracion),
      cn: p.cn,
      manning,
      bordesAbiertos: abiertos,
    };
    return new Promise((resolver) => {
      w.onmessage = (e: MessageEvent<Respuesta>) => {
        const m = e.data;
        if (m.tipo === "avance") {
          setAvance(m.fraccion);
          return;
        }
        w.terminate();
        const { profMax, ancho: W, alto: H, factor: k } = m;
        const dentro = muestrear(base.dentro, datos.ancho, datos.alto, k, W, H);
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
          png: imagen(profMax, W, H),
          ha5: n5 * haCelda,
          ha20: n20 * haCelda,
          volumen: vol * haCelda * 10000,
          coincidencia: pico && union ? (inter / union) * 100 : null,
          celdaM: datos.celda_y_m * k,
          parametros: p,
        });
      };
      w.postMessage(pedido);
    });
  }

  async function simular() {
    setAvance(0);
    setRes(await correr({ lluvia, cn }));
    setAvance(null);
  }

  /** Busca el número de curva que mejor reproduce la mancha observada del evento pico. */
  async function calibrar() {
    const ev = datos.evento_pico;
    if (!ev) return;
    // La lluvia del evento es la del mes previo: se reparte en 5 días y se miran 7.
    const ll = Math.max(ev.lluvia_mm, 1);
    setLluvia(Math.round(ll));
    setDuracion(120);
    setHoras(168);
    let mejor: Resultado | null = null;
    for (const c of [30, 40, 50, 60, 70, 80]) {
      setCalibrando(`Probando número de curva ${c}...`);
      setAvance(0);
      const r = await correr({ lluvia: ll, cn: c, duracionH: 120, horasTotal: 168 });
      if (!mejor || (r.coincidencia ?? 0) > (mejor.coincidencia ?? 0)) mejor = r;
    }
    setAvance(null);
    setCalibrando(null);
    if (mejor) {
      setCn(mejor.parametros.cn);
      setRes(mejor);
    }
  }

  const n = (x: number, d = 1) => x.toLocaleString("es-AR", { maximumFractionDigits: d });

  return (
    <div className="grid gap-3 lg:grid-cols-[260px_1fr]">
      <div className="space-y-2.5 text-[12px]">
        <label className="block">
          Lluvia (mm)
          <input type="number" min={5} max={600} value={lluvia} onChange={(e) => setLluvia(+e.target.value)} className={campo} />
        </label>
        <label className="block">
          Duración de la lluvia (h)
          <input type="number" min={1} max={240} value={duracion} onChange={(e) => setDuracion(+e.target.value)} className={campo} />
        </label>
        <label className="block">
          Horas simuladas
          <input type="number" min={1} max={480} value={horas} onChange={(e) => setHoras(+e.target.value)} className={campo} />
        </label>
        <label className="block">
          Número de curva: {cn} <span className="text-[var(--color-ink-faint)]">(más alto = escurre más)</span>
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
          <button className={boton} onClick={simular} disabled={avance !== null}>Simular</button>
          {datos.evento_pico && (
            <button className={boton} onClick={calibrar} disabled={avance !== null}
              title={`Reproduce el evento del ${datos.evento_pico.fecha}: ${datos.evento_pico.lluvia_mm} mm en los 30 días previos, ${datos.evento_pico.pct} % del lote con agua`}>
              Calibrar con el evento observado
            </button>
          )}
        </div>
        {avance !== null && (
          <p className="text-[var(--color-ink-muted)]">
            {calibrando ?? "Simulando"}: {Math.round(avance * 100)} %
          </p>
        )}
        {res && (
          <div className="space-y-0.5 rounded-md border border-[var(--color-border)] p-2">
            <p><b>{n(res.ha5)} ha</b> con más de 5 cm</p>
            <p><b>{n(res.ha20)} ha</b> con más de 20 cm</p>
            <p>Volumen en el lote: {n(res.volumen, 0)} m³</p>
            {res.coincidencia !== null && (
              <p>Coincidencia con el evento del {datos.evento_pico?.fecha}: {n(res.coincidencia, 0)} %</p>
            )}
            <p className="text-[var(--color-ink-faint)]">
              {res.parametros.lluvia} mm · CN {res.parametros.cn} · celda {n(res.celdaM, 0)} m
            </p>
          </div>
        )}
        <p className="text-[11px] text-[var(--color-ink-faint)]">
          Simulación simplificada (modelo inercial tipo LISFLOOD-FP, número de curva SCS) sobre el terreno GEM-15 v1.1
          de Google. Muestra la profundidad máxima alcanzada. La coincidencia compara la mancha simulada con el agua
          que vio el satélite en el pico observado.
        </p>
      </div>
      <div className="h-[420px] overflow-hidden rounded-md border border-[var(--color-border)]">
        <MapaBase limites={limitesDe(contorno)}>
          {res && <ImageOverlay key={res.png.length} url={res.png} bounds={datos.limites} className="pixelado" />}
          <GeoJSON data={contorno} style={{ color: "#ffd84d", weight: 2, fill: false }} />
        </MapaBase>
      </div>
    </div>
  );
}

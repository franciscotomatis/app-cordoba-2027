"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FASES, campaniaTexto, faseDe, num, type Fase } from "@/lib/rindes/datos";
import { percentil, sumar } from "@/lib/rindes/simulacion";

export type LineaAbanico = { anio: number; fase: Fase; final: number; valores: (number | null)[] };

const ALTO = 340;
const M = { izq: 50, der: 14, arr: 22, aba: 26 };
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Una línea con lo ocurrido hasta hoy que se abre en una por cada clima posible. */
export function Abanico({
  titulo, siembra, desdeK, hastaK, hoyK, observada, futuras, maximo,
}: {
  titulo: string;
  siembra: string;
  desdeK: number;
  hastaK: number;
  hoyK: number | null; // null: campaña terminada
  observada: (number | null)[];
  futuras: LineaAbanico[];
  maximo?: number;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(700);
  const [mira, setMira] = useState<{ k: number; y: number } | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setAncho(e.contentRect.width); });
    if (caja.current) o.observe(caja.current);
    return () => o.disconnect();
  }, []);

  const kF = desdeK + observada.length; // primer día de las líneas a futuro
  // Cuando una línea madura, mantiene su valor final: así el rango no cambia por las que terminan antes
  const valorEn = (l: LineaAbanico, k: number) => l.valores[Math.min(k - kF, l.valores.length - 1)] ?? null;

  const { mediana, tope } = useMemo(() => {
    const med: number[] = [];
    for (let k = kF; k <= hastaK && futuras.length; k++) {
      med.push(percentil(futuras.map((l) => valorEn(l, k)).filter((v): v is number => v != null), 0.5));
    }
    const max = Math.max(1, ...observada.map((v) => v ?? 0), ...futuras.flatMap((l) => l.valores.map((v) => v ?? 0)));
    const paso = [1, 2, 2.5, 5, 10].map((m) => m * 10 ** Math.floor(Math.log10(max / 4))).find((p) => max / p <= 5.5)!;
    return { mediana: med, tope: maximo ?? Math.ceil(max / paso) * paso };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [observada, futuras, kF, hastaK, maximo]);

  const x = (k: number) => M.izq + ((k - desdeK) / Math.max(1, hastaK - desdeK)) * (ancho - M.izq - M.der);
  const y = (v: number) => M.arr + (1 - v / tope) * (ALTO - M.arr - M.aba);
  const camino = (vs: (number | null)[], k0: number) =>
    vs.map((v, i) => (v == null ? "" : `${i === 0 ? "M" : "L"}${x(k0 + i).toFixed(1)} ${y(v).toFixed(1)}`)).join("");
  const ultObs = observada.at(-1) ?? null;
  const unida = (vs: (number | null)[]) => (ultObs != null ? camino([ultObs, ...vs], kF - 1) : camino(vs, kF));

  const marcasY = Array.from({ length: 5 }, (_, i) => (tope * i) / 4);
  const marcasX: { k: number; t: string }[] = [];
  for (let k = desdeK; k <= hastaK; k++) {
    const f = sumar(siembra, k);
    if (f.endsWith("-01")) marcasX.push({ k, t: MESES[+f.slice(5, 7) - 1] });
  }

  const k = mira?.k;
  const enMira = k != null && k >= kF && futuras.length
    ? futuras.map((l) => ({ l, v: valorEn(l, k) })).filter((q): q is { l: LineaAbanico; v: number } => q.v != null)
    : null;
  const cerca = enMira?.length ? enMira.reduce((a, b) => (Math.abs(y(b.v) - mira!.y) < Math.abs(y(a.v) - mira!.y) ? b : a)) : null;
  const obsMira = k != null && k < kF ? observada[k - desdeK] : null;
  const mover = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const q = Math.round(desdeK + ((e.clientX - r.left - M.izq) / (ancho - M.izq - M.der)) * (hastaK - desdeK));
    setMira({ k: Math.min(hastaK, Math.max(desdeK, q)), y: e.clientY - r.top });
  };
  const hayFases = FASES.filter((f) => futuras.some((l) => l.fase === f.clave));

  return (
    <figure className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">{titulo}</span>
        <span className="flex flex-wrap gap-3 text-[11.5px] text-[var(--color-ink-muted)]">
          <span className="flex items-center gap-1.5"><span className="h-[3px] w-4 bg-[var(--color-ink)]" />Ocurrido</span>
          {futuras.length > 0 && <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-[var(--color-ink)]" />Mitad de los climas</span>}
          {hayFases.map((f) => <span key={f.clave} className="flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: f.color }} />{f.etiqueta}</span>)}
        </span>
      </figcaption>
      <div ref={caja} className="relative">
        <svg width={ancho} height={ALTO} role="img" aria-label={titulo} className="block touch-pan-y" onPointerMove={mover} onPointerLeave={() => setMira(null)}>
          {marcasY.map((v) => (
            <g key={v}>
              <line x1={M.izq} x2={ancho - M.der} y1={y(v)} y2={y(v)} stroke="var(--color-border)" />
              <text x={M.izq - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--color-ink-faint)">{num(v)}</text>
            </g>
          ))}
          {marcasX.map((m) => <text key={m.k} x={x(m.k)} y={ALTO - 8} textAnchor="middle" fontSize={11} fill="var(--color-ink-faint)">{m.t}</text>)}
          {desdeK < 0 && hastaK > 0 && <Vertical x={x(0)} texto="siembra" />}
          {hoyK != null && hoyK >= desdeK && hoyK <= hastaK && <Vertical x={x(hoyK)} texto="hoy" />}
          {futuras.map((l) => (
            <path key={l.anio} d={unida(l.valores)} fill="none" stroke={faseDe(l.fase).color}
              strokeWidth={cerca?.l === l ? 2.5 : 1.2} strokeOpacity={cerca ? (cerca.l === l ? 1 : 0.25) : 0.55} />
          ))}
          {mediana.length > 0 && <path d={unida(mediana)} fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeDasharray="6 4" />}
          <path d={camino(observada, desdeK)} fill="none" stroke="var(--color-ink)" strokeWidth={3} />
          {k != null && <line x1={x(k)} x2={x(k)} y1={M.arr} y2={ALTO - M.aba} stroke="var(--color-ink-faint)" />}
          {cerca && <circle cx={x(k!)} cy={y(cerca.v)} r={4} fill={faseDe(cerca.l.fase).color} stroke="var(--color-surface)" strokeWidth={2} />}
        </svg>
        {k != null && (enMira?.length || obsMira != null) && (
          <div className="pointer-events-none absolute top-6 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-2 text-[12px] shadow-sm"
            style={x(k) > ancho / 2 ? { right: ancho - x(k) + 10 } : { left: x(k) + 10 }}>
            <p className="text-[var(--color-ink-muted)]">{sumar(siembra, k).split("-").reverse().join("/")}</p>
            {obsMira != null && <p><b>{num(obsMira)}</b> con el clima ocurrido</p>}
            {enMira && enMira.length > 0 && (
              <>
                {([["bueno", 0.9], ["mitad", 0.5], ["malo", 0.1]] as const).map(([t, p]) => <p key={t}><b>{num(percentil(enMira.map((q) => q.v), p))}</b> {t}</p>)}
                {cerca && <p className="mt-1 border-t border-[var(--color-border)] pt-1"><b>{num(cerca.v)}</b> con el clima de {campaniaTexto(cerca.l.anio)} ({faseDe(cerca.l.fase).etiqueta})</p>}
              </>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}

function Vertical({ x, texto }: { x: number; texto: string }) {
  return (
    <g>
      <line x1={x} x2={x} y1={M.arr} y2={ALTO - M.aba} stroke="var(--color-ink-muted)" strokeDasharray="3 3" />
      <text x={x} y={14} textAnchor="middle" fontSize={11} fill="var(--color-ink-muted)">{texto}</text>
    </g>
  );
}

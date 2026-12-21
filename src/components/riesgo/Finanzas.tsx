"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import { KpiCard } from "@/components/dashboard/KpiCard";
import type {
  Dolar,
  FilaChicago,
  FilaDolar,
  Futuros,
  Glifosato,
  OfertaPrestamo,
  PrecioMensual,
  Pizarra,
  Punto,
  TasaBanco,
  Variable,
} from "@/lib/riesgo/mercado";
import {
  BarrasBancos,
  Chicago,
  CurvaDolar,
  CurvaFuturos,
  Dolares,
  HistoriaContrato,
  InflacionVsTasa,
  Sensibilidad,
  n,
} from "./GraficosFinanzas";
import { SERIE } from "@/lib/riesgo/escalas";
import { RelacionInsumoProducto } from "./RelacionInsumoProducto";

export type LoteProduccion = { nombre: string; ha: number; p50: Record<string, number> };

type Supuestos = {
  tc: number;
  devMes: number;
  infMes: number;
  tnaPf: number;
  tnaPfUsd: number;
  tnaPesos: number;
  tnaUsd: number;
  disponible: number;
  futuro: number;
  futuroCosecha: number;
  precioCanje: number;
};

const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] mono outline-none focus:border-[var(--color-accent)] disabled:border-transparent disabled:bg-[var(--color-surface-muted)] disabled:text-[var(--color-ink)]";
const mensual = (tna: number) => tna / 100 / 12;

/** Interpolación lineal sobre una curva ordenada por meses; fuera de rango, el extremo. */
function interpolar(curva: { meses: number; precio: number }[], m: number) {
  if (!curva.length) return NaN;
  if (m <= curva[0].meses) return curva[0].precio;
  for (let i = 1; i < curva.length; i++) {
    const a = curva[i - 1];
    const b = curva[i];
    if (m <= b.meses) return a.precio + ((b.precio - a.precio) * (m - a.meses)) / (b.meses - a.meses || 1);
  }
  return curva[curva.length - 1].precio;
}

/** Nombre de entidad corto para ejes: sin "Banco", sin forma societaria, hasta 24 letras. */
const corto = (b: string) => {
  const t = b.replace(/^BANCO (DE LA |DEL |DE )?/i, "").replace(/ S\.?A\.?U?\.?$/i, "").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return t.length > 24 ? t.slice(0, 23) + "…" : t;
};

function sinClaves(m: Partial<Supuestos>, claves: (keyof Supuestos)[]) {
  const r = { ...m };
  for (const k of claves) delete r[k];
  return r;
}

/** Devaluación mensual que iguala un valor variable K/(1+d)^m con un valor fijo X. */
const cruce = (K: number, X: number, m: number) => ((K / X) ** (1 / m) - 1) * 100;

function Numero({ etiqueta, valor, onChange, paso = 1, nota, bloqueado, editado }: {
  etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number; nota?: string; bloqueado?: boolean; editado?: boolean;
}) {
  return (
    <label className="block text-[12px]">
      <span className="flex items-baseline gap-1">
        {etiqueta}
        {editado && <span className="rounded bg-[var(--color-accent)] px-1 text-[9.5px] uppercase text-white">editado</span>}
      </span>
      <input
        type="number"
        step={paso}
        value={Number.isFinite(valor) ? +valor.toFixed(4) : 0}
        onChange={(e) => onChange(+e.target.value)}
        className={campo}
        disabled={bloqueado}
      />
      {nota && <span className="text-[10.5px] text-[var(--color-ink-faint)]">{nota}</span>}
    </label>
  );
}

function Caja({ titulo, children, accion }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <header className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-2.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">{titulo}</h2>
        {accion}
      </header>
      <div className="space-y-3 p-4">{children}</div>
    </section>
  );
}

type Alternativa = { nombre: string; valor: number; detalle: string };

function Ranking({ items, unidad, menorEsMejor = false }: { items: Alternativa[]; unidad: string; menorEsMejor?: boolean }) {
  const orden = [...items].sort((a, b) => (menorEsMejor ? a.valor - b.valor : b.valor - a.valor));
  const mejor = orden[0];
  const peor = orden[orden.length - 1];
  return (
    <ol className="space-y-1.5">
      {orden.map((a, i) => {
        const dif = Math.abs(a.valor - mejor.valor);
        const ancho = Math.abs(a.valor) / Math.max(Math.abs(mejor.valor), Math.abs(peor.valor)) * 100;
        return (
          <li
            key={a.nombre}
            className={`rounded-md border px-3 py-2 text-[12.5px] ${a === mejor ? "border-[var(--color-positive)]" : "border-[var(--color-border)]"}`}
          >
            <div className="flex items-baseline gap-3">
              <span className="mono w-4 text-[11px] text-[var(--color-ink-faint)]">{i + 1}</span>
              <span className="flex-1">
                <b>{a.nombre}</b>
                {a === mejor && <span className="ml-2 text-[11px] text-[var(--color-positive)]">mejor con estos supuestos</span>}
                <span className="block text-[11.5px] text-[var(--color-ink-muted)]">{a.detalle}</span>
              </span>
              <span className="text-right">
                <span className="mono font-semibold">{n(a.valor)} {unidad}</span>
                {a !== mejor && <span className="mono block text-[10.5px] text-[var(--color-ink-faint)]">{menorEsMejor ? "+" : "−"}{n(dif)}</span>}
              </span>
            </div>
            <div className="ml-7 mt-1 h-1 rounded bg-[var(--color-surface-muted)]">
              <div className="h-1 rounded" style={{ width: `${ancho}%`, background: a === mejor ? "var(--color-positive)" : "var(--color-ink-faint)" }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function Finanzas({
  variables,
  dolares,
  pizarra,
  prendarios,
  subsidiadas,
  futuros,
  historiaDolar,
  inflacionVsTasa,
  plazoFijoBancos,
  chicago,
  lotes,
  actualizado,
  gasoil,
  glifosato,
  hoy,
}: {
  variables: Variable[];
  dolares: Dolar[];
  pizarra: Pizarra;
  prendarios: OfertaPrestamo[];
  subsidiadas: number;
  futuros: Futuros;
  historiaDolar: FilaDolar[];
  inflacionVsTasa: { mes: string; inflacion: number; plazoFijo: number | null }[];
  plazoFijoBancos: TasaBanco[];
  chicago: FilaChicago[];
  lotes: LoteProduccion[];
  actualizado: string;
  gasoil: PrecioMensual[];
  glifosato: Glifosato;
  hoy: string;
}) {
  const v = (id: number) => variables.find((x) => x.id === id)?.valor ?? NaN;
  const dol = (casa: string) => dolares.find((d) => d.casa === casa)?.venta ?? NaN;
  const mayorista = v(5) || dol("mayorista") || 1000;
  const fin = (x: number, defecto: number) => (Number.isFinite(x) ? x : defecto);

  // Operación: lo decide el usuario siempre
  const granosDisponibles = Array.from(
    new Set([...Object.keys(futuros.granos), ...pizarra.precios.filter((p) => p.dolares).map((p) => p.grano)]),
  ).filter((g) => ["Soja", "Maíz", "Trigo", "Girasol", "Sorgo"].includes(g));
  const [grano, setGrano] = useState(granosDisponibles.includes("Soja") ? "Soja" : granosDisponibles[0] ?? "Soja");
  const curva = useMemo(() => futuros.granos[grano] ?? [], [futuros, grano]);
  const posiciones = curva.filter((p) => p.meses > 0.3);
  const masLiquida = [...posiciones].sort((a, b) => b.interesAbierto - a.interesAbierto)[0];
  const [posicion, setPosicion] = useState<string | null>(masLiquida?.posicion ?? null);
  const pos = posiciones.find((p) => p.posicion === posicion) ?? masLiquida ?? null;
  const [mesesManual, setMesesManual] = useState(4);
  const meses = pos ? Math.max(pos.meses, 0.5) : mesesManual;
  const [toneladas, setToneladas] = useState(500);
  const [almacenaje, setAlmacenaje] = useState(2);
  const [montoInsumos, setMontoInsumos] = useState(100000);
  const [mesesCosecha, setMesesCosecha] = useState(6);
  const [descuento, setDescuento] = useState(5);
  const [tasaProveedor, setTasaProveedor] = useState(8);

  // Datos del mercado y correcciones manuales
  const [editando, setEditando] = useState(false);
  const [manual, setManual] = useState<Partial<Supuestos>>({});
  const curvaDolar = useMemo(() => [{ meses: 0, precio: mayorista }, ...futuros.dolar], [futuros, mayorista]);
  const devImplicita = (m: number) =>
    futuros.dolar.length ? ((interpolar(curvaDolar, m) / mayorista) ** (1 / Math.max(m, 0.25)) - 1) * 100 : fin(v(27), 2);
  const disponibleMercado =
    curva.find((p) => p.meses === 0)?.precio ?? pizarra.precios.find((p) => p.grano === grano)?.dolares ?? 300;
  const curvaGrano = [{ meses: 0, precio: disponibleMercado }, ...posiciones];
  const mercado: Supuestos = {
    tc: Math.round(mayorista * 100) / 100,
    devMes: +devImplicita(meses).toFixed(2),
    infMes: fin(v(27), 2),
    tnaPf: fin(v(1189), 25),
    tnaPfUsd: fin(v(1193), 1),
    tnaPesos: fin(v(1727), 35),
    tnaUsd: fin(v(1765), 6),
    disponible: disponibleMercado,
    futuro: pos?.precio ?? disponibleMercado,
    futuroCosecha: +interpolar(curvaGrano, mesesCosecha).toFixed(1),
    precioCanje: +interpolar(curvaGrano, mesesCosecha).toFixed(1),
  };
  const s: Supuestos = { ...mercado, ...manual };
  const devInsumos = manual.devMes ?? +devImplicita(mesesCosecha).toFixed(2);
  const fijar = (k: keyof Supuestos) => (x: number) => setManual((m) => ({ ...m, [k]: x }));
  const editado = (k: keyof Supuestos) => manual[k] != null && manual[k] !== mercado[k];
  const hayEdiciones = Object.keys(manual).length > 0;

  function elegirGrano(g: string) {
    setGrano(g);
    const c = (futuros.granos[g] ?? []).filter((p) => p.meses > 0.3);
    setPosicion([...c].sort((a, b) => b.interesAbierto - a.interesAbierto)[0]?.posicion ?? null);
    setManual((m) => sinClaves(m, ["disponible", "futuro", "futuroCosecha", "precioCanje"]));
  }

  /* ---------- Venta ---------- */
  const valoresVenta = (dev: number) => {
    const K = s.disponible * toneladas * (1 + mensual(s.tnaPf)) ** meses;
    return {
      "Vender hoy + plazo fijo en pesos": K / (1 + dev / 100) ** meses,
      "Vender hoy + plazo fijo en dólares": s.disponible * toneladas * (1 + mensual(s.tnaPfUsd)) ** meses,
      "Guardar y vender a futuro": (s.futuro - almacenaje * meses) * toneladas,
    };
  };
  const venta = valoresVenta(s.devMes);
  const ventaAlts: Alternativa[] = [
    { nombre: "Vender hoy + plazo fijo en pesos", valor: venta["Vender hoy + plazo fijo en pesos"], detalle: `Dólar a ${n(meses, 1)} meses: $ ${n(s.tc * (1 + s.devMes / 100) ** meses)} (devaluación ${n(s.devMes, 2)} % mensual)` },
    { nombre: "Vender hoy + plazo fijo en dólares", valor: venta["Vender hoy + plazo fijo en dólares"], detalle: `Tasa ${n(s.tnaPfUsd, 2)} % anual en dólares` },
    { nombre: "Guardar y vender a futuro", valor: venta["Guardar y vender a futuro"], detalle: `${pos ? pos.posicion : "Futuro"} a USD ${n(s.futuro, 1)} menos almacenaje USD ${n(almacenaje * meses, 1)}/t` },
  ];
  const Kventa = s.disponible * toneladas * (1 + mensual(s.tnaPf)) ** meses;
  const mejorFijaVenta = Math.max(venta["Vender hoy + plazo fijo en dólares"], venta["Guardar y vender a futuro"]);
  const inflexionVenta = cruce(Kventa, mejorFijaVenta, meses);
  // Precio futuro que empata con la mejor alternativa de vender hoy, para cada plazo.
  const empate = (m: number) => {
    const pesos = (s.disponible * (1 + mensual(s.tnaPf)) ** m) / (1 + devImplicitaOManual(m) / 100) ** m;
    const usd = s.disponible * (1 + mensual(s.tnaPfUsd)) ** m;
    return Math.max(pesos, usd) + almacenaje * m;
  };
  function devImplicitaOManual(m: number) {
    return manual.devMes ?? devImplicita(m);
  }

  /* ---------- Insumos ---------- */
  const m = mesesCosecha;
  const valoresInsumos = (dev: number) => ({
    "Contado con descuento": montoInsumos * (1 - descuento / 100) * (1 + mensual(s.tnaPfUsd)) ** m,
    "Crédito en pesos": (montoInsumos * (1 + mensual(s.tnaPesos) * m)) / (1 + dev / 100) ** m,
    "Crédito en dólares": montoInsumos * (1 + mensual(s.tnaUsd) * m),
    "Proveedor a cosecha": montoInsumos * (1 + mensual(tasaProveedor) * m),
    "Canje por grano": (montoInsumos / s.precioCanje) * s.futuroCosecha,
  });
  const ins = valoresInsumos(devInsumos);
  const insumosAlts: Alternativa[] = [
    { nombre: "Contado con descuento", valor: ins["Contado con descuento"], detalle: `${n(descuento, 1)} % de descuento; se resigna el interés del plazo fijo en dólares` },
    { nombre: "Crédito en pesos", valor: ins["Crédito en pesos"], detalle: `Documento a sola firma, TNA ${n(s.tnaPesos, 1)} %; se paga con el dólar a $ ${n(s.tc * (1 + devInsumos / 100) ** m)}` },
    { nombre: "Crédito en dólares", valor: ins["Crédito en dólares"], detalle: `TNA ${n(s.tnaUsd, 1)} % en dólares` },
    { nombre: "Proveedor a cosecha", valor: ins["Proveedor a cosecha"], detalle: `Tasa ${n(tasaProveedor, 1)} % anual en dólares` },
    { nombre: "Canje por grano", valor: ins["Canje por grano"], detalle: `${n(montoInsumos / s.precioCanje)} t a USD ${n(s.precioCanje, 1)}; a cosecha valen USD ${n(s.futuroCosecha, 1)}/t` },
  ];
  const Kins = montoInsumos * (1 + mensual(s.tnaPesos) * m);
  const mejorFijaIns = Math.min(...insumosAlts.filter((a) => a.nombre !== "Crédito en pesos").map((a) => a.valor));
  const inflexionIns = cruce(Kins, mejorFijaIns, m);

  /* ---------- Sensibilidad ---------- */
  const tope = Math.max(5, Math.ceil(Math.max(s.devMes, devInsumos, inflexionVenta || 0, inflexionIns || 0) * 1.6));
  const pasos = Array.from({ length: 61 }, (_, i) => +((i * tope) / 60).toFixed(3));
  const sensVenta = pasos.map((d) => ({ dev: d, ...valoresVenta(d) }));
  const sensIns = pasos.map((d) => ({ dev: d, ...valoresInsumos(d) }));

  /* ---------- Historia del contrato ---------- */
  const [historia, setHistoria] = useState<{ simbolo: string; puntos: Punto[] } | null>(null);
  const simbolo = pos?.simbolo ?? null;
  useEffect(() => {
    if (!simbolo) return;
    let vivo = true;
    fetch(`/api/riesgo/contrato?simbolo=${encodeURIComponent(simbolo)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((p: Punto[]) => vivo && setHistoria({ simbolo, puntos: p }))
      .catch(() => vivo && setHistoria({ simbolo, puntos: [] }));
    return () => {
      vivo = false;
    };
  }, [simbolo]);

  const capital = prendarios.filter((o) => o.destino?.toLowerCase().includes("capital de trabajo"));
  const [verTodos, setVerTodos] = useState(false);
  const ofertas = (verTodos ? prendarios : capital).slice(0, verTodos ? 60 : 25);
  const mejorVenta = [...ventaAlts].sort((a, b) => b.valor - a.valor)[0];
  const mejorInsumo = [...insumosAlts].sort((a, b) => a.valor - b.valor)[0];
  const brecha = ((dol("contadoconliqui") / dol("oficial")) - 1) * 100;
  const tasaReal = (((1 + mensual(s.tnaPf)) / (1 + s.infMes / 100)) ** 12 - 1) * 100;
  const dlr6 = devImplicita(6);

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-semibold">Finanzas del productor</h1>
          <p className="text-[12.5px] text-[var(--color-ink-muted)]">
            Venta de granos y financiación de insumos con precios, futuros y tasas reales del día.
          </p>
        </div>
        <p className="text-[11px] text-[var(--color-ink-faint)]">
          Datos del mercado al {actualizado}
          {futuros.fecha && ` · último cierre A3 ${futuros.fecha.split("-").reverse().join("/")}`} · se actualizan cada hora
        </p>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Dólar mayorista" value={n(mayorista, 1)} unit="$" hint="A3500, BCRA" />
        <KpiCard label="Contado con liqui" value={n(dol("contadoconliqui"), 1)} unit="$" hint={`brecha ${n(brecha, 1)} % · MEP $ ${n(dol("bolsa"))}`} />
        <KpiCard label="Devaluación implícita" value={n(dlr6, 2)} unit="% mes" hint="futuros de dólar A3, a 6 meses" />
        <KpiCard label="Inflación" value={n(v(27), 1)} unit="% mes" hint={`interanual ${n(v(28), 1)} %`} />
        <KpiCard label="Plazo fijo" value={n(v(1189), 1)} unit="% TNA" hint={`tasa real ${n(tasaReal, 1)} % anual`} />
        <KpiCard label={`${grano} disponible`} value={n(disponibleMercado, 1)} unit="USD/t" hint={pos ? `${pos.posicion}: USD ${n(pos.precio, 1)}` : "pizarra Rosario"} />
      </div>

      <div className="rounded-lg border border-[var(--color-positive)] bg-[var(--color-surface)] p-4 text-[13px]">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-positive)]">Conclusión con estos supuestos</p>
        <p>
          Para {n(toneladas)} t de {grano.toLowerCase()} conviene <b>{mejorVenta.nombre.toLowerCase()}</b>: USD {n(mejorVenta.valor)} en{" "}
          {n(meses, 1)} meses.{" "}
          {Number.isFinite(inflexionVenta) && inflexionVenta > -50 &&
            `El plazo fijo en pesos pasa a ser lo mejor si el dólar sube menos de ${n(inflexionVenta, 2)} % por mes (el mercado descuenta ${n(s.devMes, 2)} %).`}
        </p>
        <p className="mt-1">
          Para USD {n(montoInsumos)} de insumos conviene <b>{mejorInsumo.nombre.toLowerCase()}</b>: USD {n(mejorInsumo.valor)} a cosecha
          ({n(mejorInsumo.valor / s.futuroCosecha, 1)} t de {grano.toLowerCase()}).{" "}
          {Number.isFinite(inflexionIns) && inflexionIns > -50 &&
            `El crédito en pesos es lo más barato si el dólar sube más de ${n(inflexionIns, 2)} % por mes.`}
        </p>
        <p className="mt-2 text-[11px] text-[var(--color-ink-faint)]">
          Simulación de escenarios con datos públicos, no una recomendación de inversión. No incluye impuestos, comisiones,
          retenciones ni el riesgo de no cosechar lo previsto.
        </p>
      </div>

      <Caja
        titulo={editando ? "Supuestos · editando" : "Supuestos · datos del mercado"}
        accion={
          <div className="flex gap-2">
            {hayEdiciones && (
              <button
                onClick={() => setManual({})}
                className="flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-1 text-[12px] hover:bg-[var(--color-surface-muted)]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Volver a datos del mercado
              </button>
            )}
            <button
              onClick={() => setEditando((e) => !e)}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[12px] ${editando ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]"}`}
            >
              <Pencil className="h-3.5 w-3.5" /> {editando ? "Listo" : "Editar"}
            </button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Numero etiqueta="Dólar hoy ($)" valor={s.tc} onChange={fijar("tc")} bloqueado={!editando} editado={editado("tc")} nota="mayorista BCRA" />
          <Numero etiqueta="Devaluación (% mensual)" valor={s.devMes} onChange={fijar("devMes")} paso={0.05} bloqueado={!editando} editado={manual.devMes != null} nota={manual.devMes != null ? "la misma para todo plazo" : "futuros de dólar, al plazo de cada operación"} />
          <Numero etiqueta="Inflación (% mensual)" valor={s.infMes} onChange={fijar("infMes")} paso={0.1} bloqueado={!editando} editado={editado("infMes")} nota="último dato INDEC" />
          <Numero etiqueta="Plazo fijo pesos (TNA %)" valor={s.tnaPf} onChange={fijar("tnaPf")} paso={0.5} bloqueado={!editando} editado={editado("tnaPf")} nota="promedio BCRA" />
          <Numero etiqueta="Plazo fijo dólares (TNA %)" valor={s.tnaPfUsd} onChange={fijar("tnaPfUsd")} paso={0.1} bloqueado={!editando} editado={editado("tnaPfUsd")} nota="promedio BCRA" />
          <Numero etiqueta="Crédito en pesos (TNA %)" valor={s.tnaPesos} onChange={fijar("tnaPesos")} paso={0.5} bloqueado={!editando} editado={editado("tnaPesos")} nota="doc. a sola firma, BCRA" />
          <Numero etiqueta="Crédito en dólares (TNA %)" valor={s.tnaUsd} onChange={fijar("tnaUsd")} paso={0.25} bloqueado={!editando} editado={editado("tnaUsd")} nota="doc. en dólares, BCRA" />
          <Numero etiqueta={`${grano} disponible (USD/t)`} valor={s.disponible} onChange={fijar("disponible")} bloqueado={!editando} editado={editado("disponible")} nota={curva.some((p) => p.meses === 0) ? "A3, disponible Rosario" : `pizarra ${pizarra.fecha ?? ""}`} />
          <Numero etiqueta="Futuro elegido (USD/t)" valor={s.futuro} onChange={fijar("futuro")} bloqueado={!editando} editado={editado("futuro")} nota={pos ? `A3 ${pos.simbolo}` : "sin curva: cargalo a mano"} />
          <Numero etiqueta="Precio a cosecha (USD/t)" valor={s.futuroCosecha} onChange={fijar("futuroCosecha")} bloqueado={!editando} editado={editado("futuroCosecha")} nota={`curva A3 a ${m} meses`} />
          <Numero etiqueta="Precio de canje (USD/t)" valor={s.precioCanje} onChange={fijar("precioCanje")} bloqueado={!editando} editado={editado("precioCanje")} nota="lo que ofrece el proveedor" />
        </div>
      </Caja>

      <div className="grid gap-4 lg:grid-cols-2">
        <Caja titulo="Venta de granos">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="block text-[12px]">
              Grano
              <select value={grano} onChange={(e) => elegirGrano(e.target.value)} className={campo}>
                {(granosDisponibles.length ? granosDisponibles : ["Soja"]).map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
            {posiciones.length > 0 ? (
              <label className="block text-[12px]">
                Posición a futuro
                <select value={pos?.posicion ?? ""} onChange={(e) => { setPosicion(e.target.value); setManual((m) => sinClaves(m, ["futuro"])); }} className={campo}>
                  {posiciones.map((p) => (
                    <option key={p.posicion} value={p.posicion}>
                      {p.posicion} · USD {n(p.precio, 1)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <Numero etiqueta="Meses hasta la venta" valor={mesesManual} onChange={(x) => setMesesManual(Math.max(0.5, x))} />
            )}
            <Numero etiqueta="Toneladas" valor={toneladas} onChange={setToneladas} />
            <Numero etiqueta="Almacenaje (USD/t mes)" valor={almacenaje} onChange={setAlmacenaje} paso={0.5} />
            {lotes.length > 0 && (
              <label className="col-span-2 block text-[12px]">
                Estimar con un lote (rinde P50 × ha)
                <select
                  className={campo}
                  defaultValue=""
                  onChange={(e) => {
                    const [i, c] = e.target.value.split("|");
                    const l = lotes[+i];
                    if (l && c) setToneladas(Math.round((l.p50[c] * l.ha) / 1000));
                  }}
                >
                  <option value="">—</option>
                  {lotes.flatMap((l, i) =>
                    Object.entries(l.p50).map(([c, kg]) => (
                      <option key={`${i}|${c}`} value={`${i}|${c}`}>
                        {l.nombre}: {c}, {n(kg)} kg/ha × {n(l.ha)} ha = {n((kg * l.ha) / 1000)} t
                      </option>
                    )),
                  )}
                </select>
              </label>
            )}
          </div>
          <Ranking items={ventaAlts} unidad="USD" />
        </Caja>

        <Caja titulo="Financiación de insumos">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Numero etiqueta="Monto (USD)" valor={montoInsumos} onChange={setMontoInsumos} paso={1000} />
            <Numero etiqueta="Meses a cosecha" valor={mesesCosecha} onChange={(x) => setMesesCosecha(Math.max(1, x))} />
            <Numero etiqueta="Desc. contado (%)" valor={descuento} onChange={setDescuento} paso={0.5} />
            <Numero etiqueta="Tasa proveedor (% USD)" valor={tasaProveedor} onChange={setTasaProveedor} paso={0.5} />
          </div>
          <Ranking items={insumosAlts} unidad="USD" menorEsMejor />
          <p className="text-[11.5px] text-[var(--color-ink-muted)]">
            Costo de cada alternativa en dólares a la fecha de cosecha. Hoy, USD {n(montoInsumos)} de insumos equivalen a{" "}
            <b className="mono">{n(montoInsumos / s.disponible, 1)} t</b> de {grano.toLowerCase()} disponible
            {glifosato.mediana != null && (
              <>
                {" "}y un litro de glifosato, a <b className="mono">{n(glifosato.mediana / (s.disponible / 1000), 1)} kg</b>
              </>
            )}
            . Todas las relaciones, en la tabla de abajo.
          </p>
        </Caja>
      </div>

      <RelacionInsumoProducto
        futuros={futuros}
        pizarra={pizarra}
        chicago={chicago}
        dolarOficial={(() => {
          const o = dolares.find((d) => d.casa === "oficial");
          return o ? { venta: o.venta, fecha: o.fechaActualizacion } : null;
        })()}
        historiaDolar={historiaDolar}
        gasoil={gasoil}
        glifosato={glifosato}
        hoy={hoy}
      />

      <h2 className="pt-2 text-[14px] font-semibold">Puntos de inflexión</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <Sensibilidad
          titulo={`Venta de ${n(toneladas)} t de ${grano.toLowerCase()}: resultado según la devaluación (USD)`}
          subtitulo="donde las líneas se cruzan cambia la mejor decisión"
          datos={sensVenta}
          series={Object.keys(venta)}
          actual={s.devMes}
          cruces={Number.isFinite(inflexionVenta) && inflexionVenta > 0 && inflexionVenta < tope ? [{ x: +inflexionVenta.toFixed(2), etiqueta: `inflexión ${n(inflexionVenta, 2)} %` }] : []}
        />
        <Sensibilidad
          titulo={`Insumos por USD ${n(montoInsumos)}: costo a cosecha según la devaluación (USD)`}
          subtitulo="la línea más baja es la más barata; el crédito en pesos baja cuanto más se devalúa"
          datos={sensIns}
          series={Object.keys(ins)}
          actual={devInsumos}
          cruces={Number.isFinite(inflexionIns) && inflexionIns > 0 && inflexionIns < tope ? [{ x: +inflexionIns.toFixed(2), etiqueta: `inflexión ${n(inflexionIns, 2)} %` }] : []}
        />
      </div>

      <h2 className="pt-2 text-[14px] font-semibold">Mercado de granos</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {curva.length > 1 ? (
          <CurvaFuturos grano={grano} curva={curva} equilibrio={empate} elegida={pos?.posicion ?? null} />
        ) : (
          <p className="text-[12px] text-[var(--color-ink-muted)]">A3 no publicó futuros de {grano.toLowerCase()} en los últimos días.</p>
        )}
        {simbolo && <HistoriaContrato simbolo={simbolo} puntos={historia?.simbolo === simbolo ? historia.puntos : null} />}
        {chicago.length > 0 && <Chicago filas={chicago} />}
        <Caja titulo="Precios de pizarra · Rosario">
          <table className="w-full text-[12px]">
            <tbody>
              {pizarra.precios.map((p) => (
                <tr key={p.grano} className="border-t border-[var(--color-border)] first:border-0">
                  <td className="py-1">{p.grano}</td>
                  <td className="mono py-1 text-right">{p.dolares ? `USD ${n(p.dolares, 1)}` : "S/C"}</td>
                  <td className="mono py-1 text-right text-[var(--color-ink-muted)]">{p.pesos ? `$ ${n(p.pesos)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-[var(--color-ink-faint)]">Cámara Arbitral de Cereales de Rosario, {pizarra.fecha ?? "sin dato"}.</p>
        </Caja>
      </div>

      <h2 className="pt-2 text-[14px] font-semibold">Dólar, inflación y tasas</h2>
      {futuros.dolar.length > 0 && <CurvaDolar spot={mayorista} curva={futuros.dolar} />}
      {historiaDolar.length > 0 && <Dolares filas={historiaDolar} />}
      {inflacionVsTasa.length > 0 && <InflacionVsTasa filas={inflacionVsTasa} />}

      <div className="grid gap-4 lg:grid-cols-2">
        {plazoFijoBancos.length > 0 && (
          <BarrasBancos titulo="Plazo fijo a 30 días por banco (TNA %)" subtitulo="tasa para clientes informada al BCRA" filas={plazoFijoBancos.slice(0, 16)} />
        )}
        {capital.some((o) => o.moneda.startsWith("Pesos")) && (
          <BarrasBancos
            titulo="Prendarios en pesos para capital de trabajo: costo financiero total (%)"
            subtitulo="la oferta más barata de cada banco informada al BCRA"
            filas={capital.filter((o) => o.moneda.startsWith("Pesos")).slice(0, 16).map((o) => ({ banco: corto(o.banco), tna: o.cft ?? 0 }))}
            color={SERIE[1]}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Caja titulo="Tasas de referencia · BCRA">
          <table className="w-full text-[12px]">
            <tbody>
              {variables.map((x) => (
                <tr key={x.id} className="border-t border-[var(--color-border)] first:border-0">
                  <td className="py-1">{x.nombre}</td>
                  <td className="mono py-1 text-right">{n(x.valor, x.unidad === "$/USD" ? 0 : 2)} {x.unidad}</td>
                  <td className="py-1 pl-2 text-right text-[11px] text-[var(--color-ink-faint)]">{x.fecha}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Caja>

        <Caja titulo="Préstamos prendarios por banco">
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={verTodos} onChange={(e) => setVerTodos(e.target.checked)} />
            Ver todos los destinos (por defecto, solo capital de trabajo)
          </label>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-[11.5px]">
              <thead className="sticky top-0 bg-[var(--color-surface)] text-left text-[10.5px] uppercase tracking-wide text-[var(--color-ink-faint)]">
                <tr>
                  <th className="py-1 font-medium">Banco</th>
                  <th className="py-1 font-medium">Destino</th>
                  <th className="py-1 text-right font-medium">TEA</th>
                  <th className="py-1 text-right font-medium">CFT</th>
                  <th className="py-1 text-right font-medium">Plazo</th>
                </tr>
              </thead>
              <tbody>
                {ofertas.map((o, i) => (
                  <tr key={i} className="border-t border-[var(--color-border)]">
                    <td className="py-1 pr-2">{o.banco.replace(/ S\.A\.U?\.?$/, "")}</td>
                    <td className="py-1 pr-2 text-[var(--color-ink-muted)]">{o.destino} · {o.moneda}</td>
                    <td className="mono py-1 text-right">{n(o.tea, 1)} %</td>
                    <td className="mono py-1 text-right">{n(o.cft, 1)} %</td>
                    <td className="mono py-1 text-right">{o.plazoMeses} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-[var(--color-ink-faint)]">
            Tasas máximas que cada banco informa al BCRA (Régimen de Transparencia), una oferta por banco, destino y moneda.
            La tasa final depende de la calificación de cada cliente.
            {subsidiadas > 0 && ` Se apartan ${subsidiadas} ofertas con costo total menor a 1 %: son tasas subsidiadas por fabricantes de maquinaria, atadas a la compra de un equipo.`}
          </p>
        </Caja>
      </div>

      <p className="text-[11px] text-[var(--color-ink-faint)]">
        Fuentes: A3 Mercados (cierres públicos de futuros), BCRA (estadísticas y Régimen de Transparencia), INDEC vía
        argentinadatos.com, dolarapi.com, Cámara Arbitral de Rosario y CBOT vía Yahoo Finance. Todo se consulta en vivo
        y se guarda una hora.
      </p>
    </div>
  );
}

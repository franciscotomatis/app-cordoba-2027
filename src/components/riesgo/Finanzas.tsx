"use client";

import { useMemo, useState } from "react";
import type { Dolar, OfertaPrestamo, Pizarra, Variable } from "@/lib/riesgo/mercado";

export type LoteProduccion = { nombre: string; ha: number; p50: Record<string, number> };

const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] mono outline-none focus:border-[var(--color-accent)]";
const n = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });

function Numero({ etiqueta, valor, onChange, paso = 1, nota }: {
  etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number; nota?: string;
}) {
  return (
    <label className="block text-[12px]">
      {etiqueta}
      {nota && <span className="text-[var(--color-ink-faint)]"> · {nota}</span>}
      <input type="number" step={paso} value={Number.isFinite(valor) ? valor : 0} onChange={(e) => onChange(+e.target.value)} className={campo} />
    </label>
  );
}

function Caja({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h2 className="text-[14px] font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

type Alternativa = { nombre: string; valor: number; detalle: string };

function Ranking({ items, unidad, menorEsMejor = false }: { items: Alternativa[]; unidad: string; menorEsMejor?: boolean }) {
  const orden = [...items].sort((a, b) => (menorEsMejor ? a.valor - b.valor : b.valor - a.valor));
  const mejor = orden[0];
  return (
    <ol className="space-y-1.5">
      {orden.map((a) => (
        <li
          key={a.nombre}
          className={`flex items-baseline gap-3 rounded-md border px-3 py-2 text-[12.5px] ${
            a === mejor ? "border-[var(--color-positive)] bg-[var(--color-surface-muted)]" : "border-[var(--color-border)]"
          }`}
        >
          <span className="flex-1">
            <b>{a.nombre}</b>
            {a === mejor && <span className="ml-2 text-[11px] text-[var(--color-positive)]">mejor con estos supuestos</span>}
            <span className="block text-[11.5px] text-[var(--color-ink-muted)]">{a.detalle}</span>
          </span>
          <span className="mono font-semibold">{n(a.valor)} {unidad}</span>
        </li>
      ))}
    </ol>
  );
}

const mensual = (tna: number) => tna / 100 / 12;

export function Finanzas({ variables, dolares, pizarra, prendarios, lotes }: {
  variables: Variable[]; dolares: Dolar[]; pizarra: Pizarra; prendarios: OfertaPrestamo[]; lotes: LoteProduccion[];
}) {
  const v = (id: number) => variables.find((x) => x.id === id)?.valor ?? NaN;
  const mayorista = v(5) || dolares.find((d) => d.casa === "mayorista")?.venta || 1000;

  // Supuestos comunes
  const [tc, setTc] = useState(Math.round(mayorista));
  const [devMes, setDevMes] = useState(Number.isFinite(v(27)) ? v(27) : 2);
  const [infMes, setInfMes] = useState(Number.isFinite(v(27)) ? v(27) : 2);
  const [tnaPf, setTnaPf] = useState(Number.isFinite(v(1189)) ? v(1189) : 25);
  const [tnaPfUsd, setTnaPfUsd] = useState(Number.isFinite(v(1193)) ? v(1193) : 1);

  // Venta de granos
  const granos = pizarra.precios.filter((p) => p.dolares);
  const [grano, setGrano] = useState(granos.find((g) => g.grano === "Soja")?.grano ?? granos[0]?.grano ?? "Soja");
  const disponibleInicial = granos.find((g) => g.grano === grano)?.dolares ?? 300;
  const [toneladas, setToneladas] = useState(500);
  const [disponible, setDisponible] = useState(disponibleInicial);
  const [futuro, setFuturo] = useState(Math.round(disponibleInicial));
  const [meses, setMeses] = useState(4);
  const [almacenaje, setAlmacenaje] = useState(2);

  // Insumos
  const [montoInsumos, setMontoInsumos] = useState(100000);
  const [mesesCosecha, setMesesCosecha] = useState(6);
  const [descuento, setDescuento] = useState(5);
  const [tnaPesos, setTnaPesos] = useState(Number.isFinite(v(1727)) ? v(1727) : 35);
  const [tnaUsd, setTnaUsd] = useState(Number.isFinite(v(1765)) ? v(1765) : 6);
  const [tasaProveedor, setTasaProveedor] = useState(8);
  const [precioCanje, setPrecioCanje] = useState(Math.round(disponibleInicial));
  const [futuroCosecha, setFuturoCosecha] = useState(Math.round(disponibleInicial));

  function elegirGrano(g: string) {
    setGrano(g);
    const p = granos.find((x) => x.grano === g)?.dolares ?? 300;
    setDisponible(p);
    setFuturo(Math.round(p));
    setPrecioCanje(Math.round(p));
    setFuturoCosecha(Math.round(p));
  }

  const venta = useMemo(() => {
    const tcFin = tc * (1 + devMes / 100) ** meses;
    const pesos = disponible * toneladas * tc * (1 + mensual(tnaPf)) ** meses;
    const alts: Alternativa[] = [
      { nombre: "Vender hoy y hacer plazo fijo en pesos", valor: pesos / tcFin,
        detalle: `Dólar a ${meses} meses: $ ${n(tcFin)} (devaluación ${n(devMes, 1)} % mensual)` },
      { nombre: "Vender hoy y hacer plazo fijo en dólares", valor: disponible * toneladas * (1 + mensual(tnaPfUsd)) ** meses,
        detalle: `Tasa ${n(tnaPfUsd, 2)} % anual en dólares` },
      { nombre: "Guardar y vender a futuro (cubierto)", valor: (futuro - almacenaje * meses) * toneladas,
        detalle: `Precio futuro USD ${n(futuro)} menos almacenaje USD ${n(almacenaje * meses, 1)}/t` },
    ];
    // Devaluación que iguala el plazo fijo en pesos con la venta a futuro
    const neto = (futuro - almacenaje * meses) * toneladas;
    const tcEquilibrio = pesos / neto;
    const devEquilibrio = ((tcEquilibrio / tc) ** (1 / meses) - 1) * 100;
    const mejorHoy = Math.max(alts[0].valor, alts[1].valor);
    const futuroEquilibrio = mejorHoy / toneladas + almacenaje * meses;
    return { alts, devEquilibrio, futuroEquilibrio };
  }, [tc, devMes, meses, disponible, toneladas, tnaPf, tnaPfUsd, futuro, almacenaje]);

  const insumos = useMemo(() => {
    const m = mesesCosecha;
    const tcFin = tc * (1 + devMes / 100) ** m;
    const oportunidad = (1 + mensual(tnaPfUsd)) ** m;
    const enPesos = (montoInsumos * tc * (1 + mensual(tnaPesos) * m)) / tcFin;
    const alts: Alternativa[] = [
      { nombre: "Contado con descuento", valor: montoInsumos * (1 - descuento / 100) * oportunidad,
        detalle: `${n(descuento, 1)} % de descuento; se pierde el interés del plazo fijo en dólares` },
      { nombre: "Crédito en pesos (documento a sola firma)", valor: enPesos,
        detalle: `TNA ${n(tnaPesos, 1)} %; se paga con el dólar a $ ${n(tcFin)}` },
      { nombre: "Crédito en dólares", valor: montoInsumos * (1 + mensual(tnaUsd) * m), detalle: `TNA ${n(tnaUsd, 1)} % en dólares` },
      { nombre: "Financiación del proveedor a cosecha", valor: montoInsumos * (1 + mensual(tasaProveedor) * m),
        detalle: `Tasa ${n(tasaProveedor, 1)} % anual en dólares` },
      { nombre: "Canje por grano", valor: (montoInsumos / precioCanje) * futuroCosecha,
        detalle: `${n(montoInsumos / precioCanje)} t entregadas a USD ${n(precioCanje)}; valen USD ${n(futuroCosecha)}/t a cosecha` },
    ];
    // Devaluación mensual que iguala el crédito en pesos con el crédito en dólares
    const tcEq = (montoInsumos * tc * (1 + mensual(tnaPesos) * m)) / (montoInsumos * (1 + mensual(tnaUsd) * m));
    const devEq = ((tcEq / tc) ** (1 / m) - 1) * 100;
    return { alts, devEq };
  }, [tc, devMes, mesesCosecha, montoInsumos, tnaPfUsd, tnaPesos, tnaUsd, descuento, tasaProveedor, precioCanje, futuroCosecha]);

  const tasaReal = (((1 + mensual(tnaPf)) / (1 + infMes / 100)) ** 12 - 1) * 100;
  const capital = prendarios.filter((o) => o.destino?.toLowerCase().includes("capital de trabajo"));
  const [verTodos, setVerTodos] = useState(false);
  const ofertas = (verTodos ? prendarios : capital).slice(0, verTodos ? 60 : 25);

  const mejorVenta = [...venta.alts].sort((a, b) => b.valor - a.valor)[0];
  const mejorInsumo = [...insumos.alts].sort((a, b) => a.valor - b.valor)[0];

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <header>
        <h1 className="text-[18px] font-semibold">Finanzas del productor</h1>
        <p className="text-[12.5px] text-[var(--color-ink-muted)]">
          Compara alternativas de venta de granos y de financiación de insumos con los precios y tasas del día.
          Los supuestos de dólar e inflación los decidís vos: el resultado cambia con ellos.
        </p>
      </header>

      <div className="rounded-lg border border-[var(--color-positive)] bg-[var(--color-surface)] p-4 text-[13px]">
        <p className="font-semibold">Con estos supuestos</p>
        <p>
          Para vender {n(toneladas)} t de {grano.toLowerCase()} conviene <b>{mejorVenta.nombre.toLowerCase()}</b>{" "}
          (USD {n(mejorVenta.valor)} a {meses} meses).{" "}
          {Number.isFinite(venta.devEquilibrio) &&
            `Guardar y vender a futuro le gana al plazo fijo en pesos si el dólar sube más de ${n(venta.devEquilibrio, 1)} % por mes.`}
        </p>
        <p className="mt-1">
          Para pagar USD {n(montoInsumos)} de insumos conviene <b>{mejorInsumo.nombre.toLowerCase()}</b> (USD{" "}
          {n(mejorInsumo.valor)} a cosecha, {n(mejorInsumo.valor / futuroCosecha, 1)} t de grano).{" "}
          {Number.isFinite(insumos.devEq) &&
            `El crédito en pesos sale más barato que en dólares mientras el dólar suba menos de ${n(insumos.devEq, 1)} % por mes.`}
        </p>
        <p className="mt-2 text-[11px] text-[var(--color-ink-faint)]">
          Es una simulación de escenarios con datos públicos, no una recomendación de inversión. No incluye impuestos,
          comisiones, retenciones ni el riesgo de no cosechar lo previsto.
        </p>
      </div>

      <Caja titulo="Supuestos">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Numero etiqueta="Dólar hoy ($)" valor={tc} onChange={setTc} nota="mayorista BCRA" />
          <Numero etiqueta="Devaluación esperada (% mensual)" valor={devMes} onChange={setDevMes} paso={0.1} />
          <Numero etiqueta="Inflación esperada (% mensual)" valor={infMes} onChange={setInfMes} paso={0.1} nota={`última ${n(v(27), 1)} %`} />
          <Numero etiqueta="Plazo fijo en pesos (TNA %)" valor={tnaPf} onChange={setTnaPf} paso={0.5} />
          <Numero etiqueta="Plazo fijo en dólares (TNA %)" valor={tnaPfUsd} onChange={setTnaPfUsd} paso={0.1} />
        </div>
        <p className="text-[11.5px] text-[var(--color-ink-muted)]">
          Tasa real del plazo fijo en pesos con esa inflación: <b className="mono">{n(tasaReal, 1)} %</b> anual.
        </p>
      </Caja>

      <div className="grid gap-4 lg:grid-cols-2">
        <Caja titulo="Venta de granos">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px]">
              Grano
              <select value={grano} onChange={(e) => elegirGrano(e.target.value)} className={campo}>
                {(granos.length ? granos : [{ grano: "Soja" }]).map((g) => (
                  <option key={g.grano}>{g.grano}</option>
                ))}
              </select>
            </label>
            <Numero etiqueta="Toneladas" valor={toneladas} onChange={setToneladas} />
            {lotes.length > 0 && (
              <label className="col-span-2 block text-[12px]">
                Estimar con un lote (rinde esperable P50 × ha)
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
            <Numero etiqueta="Disponible (USD/t)" valor={disponible} onChange={setDisponible} nota={pizarra.fecha ? `pizarra ${pizarra.fecha}` : "a mano"} />
            <Numero etiqueta="Futuro (USD/t)" valor={futuro} onChange={setFuturo} nota="posición en A3" />
            <Numero etiqueta="Meses hasta la posición" valor={meses} onChange={(x) => setMeses(Math.max(1, x))} />
            <Numero etiqueta="Almacenaje (USD/t por mes)" valor={almacenaje} onChange={setAlmacenaje} paso={0.5} />
          </div>
          <Ranking items={venta.alts} unidad="USD" />
          <p className="text-[11.5px] text-[var(--color-ink-muted)]">
            Para que guardar convenga, el futuro tiene que superar USD {n(venta.futuroEquilibrio)}/t.
          </p>
        </Caja>

        <Caja titulo="Financiación de insumos">
          <div className="grid grid-cols-2 gap-3">
            <Numero etiqueta="Monto de insumos (USD)" valor={montoInsumos} onChange={setMontoInsumos} paso={1000} />
            <Numero etiqueta="Meses hasta cosecha" valor={mesesCosecha} onChange={(x) => setMesesCosecha(Math.max(1, x))} />
            <Numero etiqueta="Descuento por contado (%)" valor={descuento} onChange={setDescuento} paso={0.5} />
            <Numero etiqueta="Crédito en pesos (TNA %)" valor={tnaPesos} onChange={setTnaPesos} paso={0.5} nota="doc. a sola firma" />
            <Numero etiqueta="Crédito en dólares (TNA %)" valor={tnaUsd} onChange={setTnaUsd} paso={0.25} />
            <Numero etiqueta="Tasa del proveedor (% anual USD)" valor={tasaProveedor} onChange={setTasaProveedor} paso={0.5} />
            <Numero etiqueta="Precio de canje (USD/t)" valor={precioCanje} onChange={setPrecioCanje} />
            <Numero etiqueta="Precio esperado a cosecha (USD/t)" valor={futuroCosecha} onChange={setFuturoCosecha} />
          </div>
          <Ranking items={insumos.alts} unidad="USD" menorEsMejor />
          <p className="text-[11.5px] text-[var(--color-ink-muted)]">Costo de cada alternativa medido en dólares a la fecha de cosecha.</p>
        </Caja>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Caja titulo="Tasas y precios de referencia">
          <table className="w-full text-[12px]">
            <tbody>
              {variables.map((x) => (
                <tr key={x.id} className="border-t border-[var(--color-border)]">
                  <td className="py-1">{x.nombre}</td>
                  <td className="mono py-1 text-right">{n(x.valor, x.unidad === "$/USD" ? 0 : 2)} {x.unidad}</td>
                  <td className="py-1 pl-2 text-right text-[11px] text-[var(--color-ink-faint)]">{x.fecha}</td>
                </tr>
              ))}
              {dolares.filter((d) => ["oficial", "bolsa", "contadoconliqui"].includes(d.casa)).map((d) => (
                <tr key={d.casa} className="border-t border-[var(--color-border)]">
                  <td className="py-1">Dólar {d.nombre}</td>
                  <td className="mono py-1 text-right">{n(d.venta)} $/USD</td>
                  <td className="py-1 pl-2 text-right text-[11px] text-[var(--color-ink-faint)]">{d.fechaActualizacion.slice(0, 10)}</td>
                </tr>
              ))}
              {pizarra.precios.map((p) => (
                <tr key={p.grano} className="border-t border-[var(--color-border)]">
                  <td className="py-1">Pizarra Rosario {p.grano.toLowerCase()}</td>
                  <td className="mono py-1 text-right">{p.dolares ? `${n(p.dolares, 1)} USD/t` : "S/C"}</td>
                  <td className="py-1 pl-2 text-right text-[11px] text-[var(--color-ink-faint)]">{pizarra.fecha}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-[var(--color-ink-faint)]">
            Fuentes: BCRA (API de estadísticas), dolarapi.com y Cámara Arbitral de la Bolsa de Comercio de Rosario.
            Los futuros se cargan a mano: no hay una fuente gratuita y abierta.
          </p>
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
            Tasas máximas que cada banco informa al BCRA (Régimen de Transparencia), ordenadas por costo financiero
            total. La tasa final depende de la calificación de cada cliente.
          </p>
        </Caja>
      </div>
    </div>
  );
}

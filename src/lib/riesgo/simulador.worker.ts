/// <reference lib="webworker" />
/**
 * Simulación 2D de anegamiento con el modelo inercial de Bates et al. (2010), el de LISFLOOD-FP.
 *
 * Lluvia uniforme de intensidad constante; la parte que escurre sale del número de curva
 * (SCS-CN) y se reparte sobre la grilla de cotas, donde el agua corre según la pendiente de
 * la superficie libre y la rugosidad de Manning. Es una simulación simplificada: no hay
 * canales, alcantarillas ni infiltración posterior a la lluvia.
 *
 * Mientras calcula manda "cuadros" (profundidad en cm de toda la grilla en ese instante) para
 * que la pantalla muestre cómo avanza el agua, como una película.
 */

export type Pedido = {
  cotas: Float32Array; // m
  dentro: Uint8Array; // 1 = celda del lote (grilla fina)
  ancho: number;
  alto: number;
  dx: number;
  dy: number;
  lluviaMm: number;
  duracionH: number;
  horasTotal: number;
  cn: number;
  manning: number;
  bordesAbiertos: boolean;
  cuadros: boolean; // false en la calibración: solo interesa el resultado final
  celdasMax?: number; // la calibración usa una grilla más gruesa para ir más rápido
};

export type Cuadro = {
  hora: number;
  lluviaMm: number; // acumulada
  escurridoMm: number; // lámina que escurrió (acumulada)
  ha5: number; // ha del lote con más de 5 cm en ese instante
  ha20: number;
  cm: Uint8Array; // profundidad en cm (0-255) de la grilla gruesa
};

export type Respuesta =
  | { tipo: "inicio"; ancho: number; alto: number; factor: number; dentro: Uint8Array }
  | { tipo: "avance"; fraccion: number }
  | { tipo: "cuadro"; cuadro: Cuadro }
  | { tipo: "fin"; profMax: Float32Array; ancho: number; alto: number; factor: number; dentro: Uint8Array };

const G = 9.81;
const CELDAS_MAX = 30000;
const CUADROS = 120;
const PASOS_MAX = 400000;

function escorrentia(pMm: number, cn: number) {
  const s = 25400 / cn - 254;
  const ia = 0.2 * s;
  return pMm > ia ? ((pMm - ia) ** 2 / (pMm + 0.8 * s)) / 1000 : 0; // m
}

/** Agrupa celdas de k×k (promedio de cota; el lote, si la celda del centro cae adentro). */
function engrosar(z: Float32Array, dentro: Uint8Array, ancho: number, alto: number, k: number) {
  const a = Math.ceil(ancho / k);
  const b = Math.ceil(alto / k);
  const out = new Float32Array(a * b);
  const den = new Uint8Array(a * b);
  for (let i = 0; i < b; i++)
    for (let j = 0; j < a; j++) {
      let s = 0;
      let n = 0;
      for (let di = 0; di < k; di++)
        for (let dj = 0; dj < k; dj++) {
          const y = i * k + di;
          const x = j * k + dj;
          if (y < alto && x < ancho) {
            s += z[y * ancho + x];
            n++;
          }
        }
      out[i * a + j] = s / n;
      const yc = Math.min(alto - 1, i * k + (k >> 1));
      const xc = Math.min(ancho - 1, j * k + (k >> 1));
      den[i * a + j] = dentro[yc * ancho + xc];
    }
  return { z: out, dentro: den, ancho: a, alto: b };
}

function simular(p: Pedido) {
  const k = Math.max(1, Math.ceil(Math.sqrt((p.ancho * p.alto) / (p.celdasMax ?? CELDAS_MAX))));
  const g = k > 1 ? engrosar(p.cotas, p.dentro, p.ancho, p.alto, k) : { z: p.cotas, dentro: p.dentro, ancho: p.ancho, alto: p.alto };
  const { z, dentro, ancho: W, alto: H } = g;
  postMessage({ tipo: "inicio", ancho: W, alto: H, factor: k, dentro: dentro.slice() } satisfies Respuesta);

  const dx = p.dx * k;
  const dy = p.dy * k;
  const haCelda = (dx * dy) / 10000;
  const n2 = p.manning * p.manning;
  const h = new Float64Array(W * H);
  const hMax = new Float32Array(W * H);
  const qx = new Float64Array(H * (W + 1));
  const qy = new Float64Array((H + 1) * W);
  const tFin = p.horasTotal * 3600;
  const tLluvia = p.duracionH * 3600;
  const cadaCuadro = tFin / CUADROS;
  let proximoCuadro = 0;
  let t = 0;
  let qPrev = 0;
  let ultimoAviso = 0;

  const flujo = (q: number, za: number, ha: number, zb: number, hb: number, d: number, dt: number) => {
    const ea = za + ha;
    const eb = zb + hb;
    const hf = (ea > eb ? ea : eb) - (za > zb ? za : zb);
    if (hf <= 1e-4) return 0;
    const pend = (eb - ea) / d;
    // hf^(7/3) = hf² · ∛hf (Math.pow es varias veces más lento)
    let nuevo = (q - G * hf * dt * pend) / (1 + (G * dt * n2 * (q < 0 ? -q : q)) / (hf * hf * Math.cbrt(hf)));
    // No puede salir de una celda más agua de la que tiene en este paso.
    const tope = ((ea > eb ? ha : hb) * d) / (4 * dt);
    if (nuevo > tope) nuevo = tope;
    else if (nuevo < -tope) nuevo = -tope;
    return nuevo;
  };

  const emitir = () => {
    const cm = new Uint8Array(W * H);
    let n5 = 0;
    let n20 = 0;
    for (let c = 0; c < h.length; c++) {
      const v = h[c];
      cm[c] = v >= 2.55 ? 255 : Math.round(v * 100);
      if (dentro[c]) {
        if (v >= 0.05) n5++;
        if (v >= 0.2) n20++;
      }
    }
    const lluvia = p.lluviaMm * Math.min(t / tLluvia, 1);
    const cuadro: Cuadro = {
      hora: t / 3600,
      lluviaMm: lluvia,
      escurridoMm: escorrentia(lluvia, p.cn) * 1000,
      ha5: n5 * haCelda,
      ha20: n20 * haCelda,
      cm,
    };
    postMessage({ tipo: "cuadro", cuadro } satisfies Respuesta, { transfer: [cm.buffer] });
  };

  // Se corta a medio segundo del final: con pasos de tiempo ínfimos el redondeo dejaba el bucle
  // girando para siempre cerca del 98 %.
  let nCuadro = 0;
  let pasos = 0;
  let hm = 0;
  while (tFin - t > 0.5 && pasos < PASOS_MAX) {
    pasos++;
    if (p.cuadros && t >= proximoCuadro - 0.5) {
      emitir();
      nCuadro++;
      proximoCuadro = nCuadro * cadaCuadro;
    }
    let dt = (0.7 * Math.min(dx, dy)) / Math.sqrt(G * Math.max(hm, 0.005));
    dt = Math.min(dt, 120, tFin - t, p.cuadros ? Math.max(proximoCuadro - t, 1) : Infinity);
    if (!Number.isFinite(dt) || dt < 0.05) dt = Math.max(Math.min(1, tFin - t), 0.05);

    // Lluvia efectiva de este paso
    const pAcum = p.lluviaMm * Math.min((t + dt) / tLluvia, 1);
    const qAcum = escorrentia(pAcum, p.cn);
    const lamina = qAcum - qPrev;
    qPrev = qAcum;
    if (lamina > 0) {
      for (let c = 0; c < h.length; c++) h[c] += lamina;
      hm += lamina;
    }

    for (let i = 0; i < H; i++)
      for (let j = 1; j < W; j++) {
        const a = i * W + j - 1;
        const b = a + 1;
        const f = i * (W + 1) + j;
        qx[f] = flujo(qx[f], z[a], h[a], z[b], h[b], dx, dt);
      }
    for (let i = 1; i < H; i++)
      for (let j = 0; j < W; j++) {
        const a = (i - 1) * W + j;
        const b = a + W;
        const f = i * W + j;
        qy[f] = flujo(qy[f], z[a], h[a], z[b], h[b], dy, dt);
      }
    // Bordes: abiertos = el agua sale con el caudal de la cara vecina; cerrados = no sale.
    if (p.bordesAbiertos) {
      for (let i = 0; i < H; i++) {
        qx[i * (W + 1)] = h[i * W] > 1e-4 ? Math.min(qx[i * (W + 1) + 1], 0) : 0;
        qx[i * (W + 1) + W] = h[i * W + W - 1] > 1e-4 ? Math.max(qx[i * (W + 1) + W - 1], 0) : 0;
      }
      for (let j = 0; j < W; j++) {
        qy[j] = h[j] > 1e-4 ? Math.min(qy[W + j], 0) : 0;
        qy[H * W + j] = h[(H - 1) * W + j] > 1e-4 ? Math.max(qy[(H - 1) * W + j], 0) : 0;
      }
    }

    hm = 0;
    for (let i = 0; i < H; i++)
      for (let j = 0; j < W; j++) {
        const c = i * W + j;
        const fx = i * (W + 1) + j;
        const fy = i * W + j;
        const v = h[c] + dt * ((qx[fx] - qx[fx + 1]) / dx + (qy[fy] - qy[fy + W]) / dy);
        h[c] = v > 0 && v < 50 ? v : v >= 50 ? 50 : 0;
        if (h[c] > hMax[c]) hMax[c] = h[c];
        if (h[c] > hm) hm = h[c];
      }

    t += dt;
    if (t - ultimoAviso > tFin / 100) {
      ultimoAviso = t;
      postMessage({ tipo: "avance", fraccion: t / tFin } satisfies Respuesta);
    }
  }
  t = tFin;
  postMessage({ tipo: "avance", fraccion: 1 } satisfies Respuesta);
  if (p.cuadros) emitir();
  return { profMax: hMax, ancho: W, alto: H, factor: k, dentro };
}

self.onmessage = (e: MessageEvent<Pedido>) => {
  const r = simular(e.data);
  postMessage({ tipo: "fin", ...r } satisfies Respuesta, { transfer: [r.profMax.buffer] });
};

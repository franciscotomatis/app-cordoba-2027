/// <reference lib="webworker" />
/**
 * Simulación 2D de anegamiento con el modelo inercial de Bates et al. (2010), el de LISFLOOD-FP.
 *
 * Lluvia uniforme de intensidad constante; la parte que escurre sale del número de curva
 * (SCS-CN) y se reparte sobre la grilla de cotas, donde el agua corre según la pendiente de
 * la superficie libre y la rugosidad de Manning. Es una simulación simplificada: no hay
 * canales, alcantarillas ni infiltración posterior a la lluvia.
 */

export type Pedido = {
  cotas: Float32Array; // m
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
};

export type Respuesta =
  | { tipo: "avance"; fraccion: number }
  | { tipo: "fin"; profMax: Float32Array; profFinal: Float32Array; ancho: number; alto: number; factor: number };

const G = 9.81;
const CELDAS_MAX = 30000;

function escorrentia(pMm: number, cn: number) {
  const s = 25400 / cn - 254;
  const ia = 0.2 * s;
  return pMm > ia ? ((pMm - ia) ** 2 / (pMm + 0.8 * s)) / 1000 : 0; // m
}

/** Agrupa celdas de k×k (promedio) para que la simulación termine en segundos. */
function engrosar(z: Float32Array, ancho: number, alto: number, k: number) {
  const a = Math.ceil(ancho / k);
  const b = Math.ceil(alto / k);
  const out = new Float32Array(a * b);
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
    }
  return { z: out, ancho: a, alto: b };
}

function simular(p: Pedido) {
  const k = Math.max(1, Math.ceil(Math.sqrt((p.ancho * p.alto) / CELDAS_MAX)));
  const { z, ancho: W, alto: H } = k > 1 ? engrosar(p.cotas, p.ancho, p.alto, k) : { z: p.cotas, ancho: p.ancho, alto: p.alto };
  const dx = p.dx * k;
  const dy = p.dy * k;
  const n2 = p.manning * p.manning;
  const h = new Float64Array(W * H);
  const hMax = new Float32Array(W * H);
  const qx = new Float64Array(H * (W + 1)); // caras verticales: (i, j) está entre j-1 y j
  const qy = new Float64Array((H + 1) * W); // caras horizontales: (i, j) está entre i-1 e i
  const tFin = p.horasTotal * 3600;
  const tLluvia = p.duracionH * 3600;
  let t = 0;
  let qPrev = 0;
  let ultimoAviso = 0;

  const flujo = (q: number, za: number, ha: number, zb: number, hb: number, d: number, dt: number) => {
    const ea = za + ha;
    const eb = zb + hb;
    const hf = Math.max(ea, eb) - Math.max(za, zb);
    if (hf <= 1e-4) return 0;
    const pend = (eb - ea) / d;
    let nuevo = (q - G * hf * dt * pend) / (1 + (G * dt * n2 * Math.abs(q)) / Math.pow(hf, 7 / 3));
    // No puede salir de una celda más agua de la que tiene en este paso.
    const tope = (ea > eb ? ha : hb) * d / (4 * dt);
    if (Math.abs(nuevo) > tope) nuevo = Math.sign(nuevo) * tope;
    return nuevo;
  };

  while (t < tFin) {
    let hm = 0;
    for (let c = 0; c < h.length; c++) if (h[c] > hm) hm = h[c];
    let dt = (0.7 * Math.min(dx, dy)) / Math.sqrt(G * Math.max(hm, 0.005));
    dt = Math.min(dt, 120, tFin - t);

    // Lluvia efectiva de este paso
    const pAcum = p.lluviaMm * Math.min((t + dt) / tLluvia, 1);
    const qAcum = escorrentia(pAcum, p.cn);
    const lamina = qAcum - qPrev;
    qPrev = qAcum;
    if (lamina > 0) for (let c = 0; c < h.length; c++) h[c] += lamina;

    // Caudales en caras internas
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
    // Bordes: abiertos = el agua sale con la pendiente de la celda vecina; cerrados = no sale.
    if (p.bordesAbiertos) {
      for (let i = 0; i < H; i++) {
        const iz = i * W;
        const de = i * W + W - 1;
        qx[i * (W + 1)] = Math.min(qx[i * (W + 1) + 1], 0);
        qx[i * (W + 1) + W] = Math.max(qx[i * (W + 1) + W - 1], 0);
        if (h[iz] <= 1e-4) qx[i * (W + 1)] = 0;
        if (h[de] <= 1e-4) qx[i * (W + 1) + W] = 0;
      }
      for (let j = 0; j < W; j++) {
        qy[j] = h[j] > 1e-4 ? Math.min(qy[W + j], 0) : 0;
        qy[H * W + j] = h[(H - 1) * W + j] > 1e-4 ? Math.max(qy[(H - 1) * W + j], 0) : 0;
      }
    }

    // Continuidad
    for (let i = 0; i < H; i++)
      for (let j = 0; j < W; j++) {
        const c = i * W + j;
        const fx = i * (W + 1) + j;
        const fy = i * W + j;
        const dh = dt * ((qx[fx] - qx[fx + 1]) / dx + (qy[fy] - qy[fy + W]) / dy);
        const v = h[c] + dh;
        h[c] = v > 0 ? v : 0;
        if (h[c] > hMax[c]) hMax[c] = h[c];
      }

    t += dt;
    if (t - ultimoAviso > tFin / 50) {
      ultimoAviso = t;
      postMessage({ tipo: "avance", fraccion: t / tFin } satisfies Respuesta);
    }
  }
  const profFinal = Float32Array.from(h);
  return { profMax: hMax, profFinal, ancho: W, alto: H, factor: k };
}

self.onmessage = (e: MessageEvent<Pedido>) => {
  const r = simular(e.data);
  postMessage({ tipo: "fin", ...r } satisfies Respuesta, { transfer: [r.profMax.buffer, r.profFinal.buffer] });
};

// QA de la sección Rindes: filtros, mapa, tabla y detalle; simulador en un punto y sus variables.
// Uso: node scripts/qa-rindes.cjs [baseUrl] [historico|simulador]
const { chromium } = require("playwright");
const fs = require("fs");
process.loadEnvFile?.(".env.local");
const BASE = process.argv[2] || "http://localhost:3000";
const PARTE = process.argv[3];
const DIR = ".qa/rindes";

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errores = [];
  page.on("console", (m) => m.type() === "error" && errores.push(m.text()));
  page.on("pageerror", (e) => errores.push(String(e)));
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', process.env.MULTIRIESGO_USER);
  await page.fill('input[type="password"]', process.env.MULTIRIESGO_PASS);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("login"), { timeout: 60000 });
  await page.goto(`${BASE}/rindes`);
  await page.getByText("departamentos ·").waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);

  if (PARTE !== "simulador") {
    await page.screenshot({ path: `${DIR}/1-historico.png`, fullPage: true });
    await page.getByRole("button", { name: "Niño", exact: true }).first().click();
    await page.getByRole("button", { name: "Frente a lo esperable", exact: true }).first().click();
    await page.locator("tbody tr").first().click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${DIR}/2-nino.png`, fullPage: true });
    await page.getByLabel("Cultivo").first().selectOption("trigo-total");
    await page.getByLabel("Provincia").selectOption("Córdoba");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${DIR}/3-trigo-cordoba.png`, fullPage: true });
    console.log("filas trigo Córdoba:", await page.locator("tbody tr").count());
  }
  if (PARTE !== "historico") {
    await page.getByRole("tab", { name: "Simulador" }).click();
    const mapa = page.locator(".leaflet-container:visible");
    await mapa.waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    const c = await mapa.boundingBox();
    const t0 = Date.now();
    await mapa.click({ position: { x: c.width / 2 + 5, y: c.height / 2 - 20 } });
    await page.getByText("Lo más probable").waitFor({ timeout: 60000 });
    console.log("simulación lista en", Date.now() - t0, "ms");
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${DIR}/4-simulador.png`, fullPage: true });
    const g = await page.locator("svg[role=img]").boundingBox();
    await page.mouse.move(g.x + g.width * 0.8, g.y + g.height * 0.5);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${DIR}/5-ayuda.png` });
    await page.getByRole("button", { name: "Agua en el suelo" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${DIR}/6-agua.png` });
    await page.getByRole("button", { name: "Rinde", exact: true }).last().click();
    await page.locator("select:visible").first().selectOption("maiz");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${DIR}/7-maiz.png`, fullPage: true });
    await page.locator("select:visible").first().selectOption("trigo-total");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${DIR}/8-trigo.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${DIR}/9-celular.png`, fullPage: true });
    console.log("desborde en celular:", await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  }
  console.log("errores:", errores.length ? [...new Set(errores)].slice(0, 8) : "ninguno");
  await browser.close();
})().catch((e) => { console.error(String(e).slice(0, 600)); process.exit(1); });

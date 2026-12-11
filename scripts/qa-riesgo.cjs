// QA de la app Riesgo de lote: login → elegir app → lotes → ficha (todas las pestañas, simulador) → finanzas.
// Uso: node scripts/qa-riesgo.cjs [baseUrl]   (toma MULTIRIESGO_USER / MULTIRIESGO_PASS de .env.local)
const { chromium } = require("playwright");
const fs = require("fs");
process.loadEnvFile?.(".env.local");

const BASE = process.argv[2] || "http://localhost:3000";
const DIR = ".qa/riesgo";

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
  await page.waitForURL((u) => !u.pathname.includes("login"), { timeout: 30000 });
  await page.waitForLoadState("networkidle");
  console.log("después del login:", new URL(page.url()).pathname);
  await page.screenshot({ path: `${DIR}/1-elegir.png` });

  await page.goto(`${BASE}/riesgo`, { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${DIR}/2-lotes.png` });

  const enlaces = await page.$$eval('a[href^="/riesgo/lote/"]', (as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  console.log("lotes:", enlaces.length);
  for (const [k, href] of enlaces.slice(-1).entries()) {
    await page.goto(`${BASE}${href}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    for (const pest of ["Resumen", "Cultivos", "Agua", "Relieve y simulador", "Rinde", "Suelo y clima"]) {
      await page.getByRole("button", { name: pest, exact: true }).click();
      await page.waitForTimeout(pest === "Agua" || pest.startsWith("Relieve") ? 4000 : 1200);
      await page.screenshot({ path: `${DIR}/3-lote${k}-${pest.split(" ")[0].toLowerCase()}.png`, fullPage: true });
      if (pest.startsWith("Relieve")) {
        await page.getByRole("button", { name: "Simular", exact: true }).click();
        await page.waitForTimeout(5000);
        await page.screenshot({ path: `${DIR}/3-lote${k}-pelicula.png`, fullPage: true });
        await page.waitForFunction(() => /ha<\/b> con más de 5 cm/.test(document.body.innerHTML), null, { timeout: 240000 });
        await page.screenshot({ path: `${DIR}/3-lote${k}-simulacion.png`, fullPage: true });
        const txt = await page.locator("text=con más de 5 cm").first().locator("..").locator("..").innerText();
        console.log("simulación:", txt.replace(/\n/g, " | "));
      }
    }
  }

  await page.goto(`${BASE}/riesgo/finanzas`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${DIR}/4-finanzas.png`, fullPage: true });
  await page.getByRole("button", { name: "Editar" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/4-finanzas-editar.png` });
  await page.goto(`${BASE}/riesgo/nuevo`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${DIR}/5-nuevo.png` });

  console.log("errores de consola:", errores.length ? errores.slice(0, 10) : "ninguno");
  await browser.close();
})();

import { test, expect, type Page } from "@playwright/test";

async function installSerialMock(page: Page) {
  await page.addInitScript(() => {
    const encoder = new TextEncoder();
    let controller: ReadableStreamDefaultController<Uint8Array>;
    let probeActive = false;
    const writes: string[] = [];
    const emit = (text: string) => {
      for (const char of text) controller.enqueue(encoder.encode(char));
    };
    const status = () => `<Idle|MPos:0.000,0.000,0.000|WPos:0.000,0.000,0.000${probeActive ? "|Pn:P" : ""}>\r\n`;
    const readable = new ReadableStream<Uint8Array>({ start(value) { controller = value } });
    const writable = new WritableStream<Uint8Array>({
      write(bytes) {
        if (bytes.length === 1 && bytes[0] === 0x85) { writes.push("<JOG_CANCEL>"); emit(status()); return }
        if (bytes.length === 1 && bytes[0] === 0x18) { writes.push("<RESET>"); emit("Grbl 1.1h ['$' for help]\r\n"); return }
        const raw = new TextDecoder().decode(bytes);
        if (raw === "?") { writes.push("?"); emit(status()); return }
        if (raw === "!") { writes.push("!"); emit("<Hold:0|MPos:0,0,0|WPos:0,0,0>\r\n"); return }
        const line = raw.trim(); writes.push(line);
        const responses: Record<string,string> = {
          "$I":"[VER:1.1h.20261125:P5-BROWSER-MOCK]\r\nok\r\n",
          "$$":"$6=0\r\n$20=0\r\n$21=0\r\n$22=0\r\n$30=10000\r\n$31=0\r\n$100=800\r\n$101=800\r\n$102=800\r\n$110=1000\r\n$111=1000\r\n$112=200\r\n$120=50\r\n$121=50\r\n$122=20\r\n$130=300\r\n$131=180\r\n$132=45\r\nok\r\n",
          "$G":"[GC:G0 G54 G17 G21 G90 G94 M5 M9]\r\nok\r\n",
          "$#":"[G54:0,0,0]\r\n[PRB:0,0,0:0]\r\nok\r\n",
          "$N":"$N0=\r\n$N1=\r\nok\r\n",
        };
        if (responses[line]) { emit(responses[line]); return }
        if (line.startsWith("$J=")) { emit("ok\r\n<Idle|MPos:0.010,0,0|WPos:0.010,0,0>\r\n"); return }
        if (line.includes("G38.2")) { probeActive=true; emit("[PRB:0.000,0.000,-0.050:1]\r\nok\r\n"); return }
        if (line.startsWith("G0 Z")) probeActive=false;
        emit("ok\r\n");
      },
    });
    const port = { readable, writable, async open(){ emit("Grbl 1.1h ['$' for help]\r\n") }, async close(){}, getInfo(){return {usbVendorId:6790,usbProductId:29987}} };
    Object.defineProperty(navigator,"serial",{configurable:true,value:{requestPort:async()=>port,addEventListener(){},removeEventListener(){}}});
    Object.assign(window,{__serialWrites:writes,__setProbeActive:(value:boolean)=>{probeActive=value}});
  });
}

test("P5 affiche directement la grille 20 × 20 mm de 25 points sans assistant P4", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Atelier CNC", exact: true }).click();
  await expect(page.getByRole("region", { name: "Auto-Level P5" })).toBeVisible();
  await expect(page.getByText(/25 points · durée estimée/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Test 20 × 20 mm · 25 points" })).toBeVisible();
  await expect(page.getByText(/Première mise en service/)).toHaveCount(0);
  await expect(page.getByLabel("Carte de hauteur 2D").locator("circle")).toHaveCount(25);
  await page.getByRole("button", { name: "Palper et définir Z0", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Connecter la CNC avant le palpage Z0");
});

test("P5 cartographie 25 points, affiche 2D/3D et produit un G-Code compensé analysé", async ({ page }) => {
  test.setTimeout(60_000);
  await installSerialMock(page);
  await page.setViewportSize({ width: 1900, height: 1400 });
  await page.goto("/");
  await page.getByRole("button", { name: "Atelier CNC", exact: true }).click();
  const source = [
    "G17 G21 G90 G94",
    "M3 S10000",
    "G0 X0 Y0 Z2",
    "G1 Z-0.1 F30",
    "G1 X20 Y0 F100",
    "G1 X20 Y20",
    "G1 X0 Y20",
    "G1 X0 Y0",
    "G0 Z2",
    "M5",
    "M30",
  ].join("\n");
  await page.getByLabel("Mode machine").selectOption("real");
  await page.getByRole("button", { name: "Connecter USB", exact: true }).click();
  await page.getByText(/J’autorise uniquement/).click();
  await page.getByRole("button", { name: "Lire le diagnostic", exact: true }).click();
  await page.getByText(/Broche arrêtée, zone libre, main/).click();
  await page.getByRole("button", { name: "Armer les mouvements réels", exact: true }).click();

  const panel = page.getByRole("region", { name: "Auto-Level P5" });
  await panel.getByLabel("Broche arrêtée et zone libre", { exact: true }).check();
  await expect(panel.getByRole("button", { name: "Lancer la cartographie", exact: true })).toBeDisabled();
  await panel.getByRole("button", { name: "Palper et définir Z0", exact: true }).click();
  await expect(panel.getByText("Z0 contrôlé · cartographie autorisée", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Sonde ouverte|Contact outil-cuivre|Retour inactif/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Lancer la cartographie", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Carte réelle enregistrée : 25 points", { timeout: 20_000 });
  await expect(panel.getByText(/Valides 25 · invalides 0/)).toBeVisible();
  await expect(panel.getByLabel("Surface de hauteur 3D amplifiée")).toBeVisible();
  await page.locator('input[type="file"][accept=".nc,.gcode,.tap,.ngc"]').setInputFiles({
    name: "p5-20x20.nc",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await panel.getByRole("button", { name: "Générer et analyser le G-Code compensé", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("G-Code compensé relu sans erreur", { timeout: 10_000 });
  await expect(panel.getByText(/Analyse P3 : 0 erreur/)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Exporter original" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Exporter compensé" })).toBeVisible();
  await page.getByLabel("Version du G-Code").selectOption("compensated");
  const p6 = page.getByRole("region", { name: "Exécution réelle de fabrication" });
  await expect(p6.getByText(/Chaque opération est lancée séparément/)).toBeVisible();
  await expect(p6.getByRole("button", { name: "Lancer le parcours à vide" })).toBeDisabled();
  await expect(p6.getByRole("button", { name: "Lancer la gravure réelle" })).toBeDisabled();
  await page.screenshot({ path: "reports/P5-auto-level.png", fullPage: true });
});

test("P6 exécute le parcours à vide compensé du coupon avec broche neutralisée", async ({ page }) => {
  test.setTimeout(120_000);
  await installSerialMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Charger le coupon de fabrication P2" }).click();
  await expect(page.getByRole("status", { name: "État du calcul P1" })).toHaveText("Calcul vérifié");
  await page.getByRole("button", { name: "Paramètres", exact: true }).click();
  await page.getByLabel("Origine X").fill("0");
  await page.getByLabel("Origine Y").fill("0");
  await page.getByLabel("Largeur de plaque").fill("80");
  await page.getByLabel("Hauteur de plaque").fill("60");
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.getByRole("button", { name: "Atelier CNC", exact: true }).click();
  await page.getByLabel("Mode machine").selectOption("real");
  await page.getByRole("button", { name: "Connecter USB", exact: true }).click();
  await page.getByText(/J’autorise uniquement/).click();
  await page.getByRole("button", { name: "Lire le diagnostic", exact: true }).click();
  await page.getByText(/Broche arrêtée, zone libre, main/).click();
  await page.getByRole("button", { name: "Armer les mouvements réels", exact: true }).click();
  const autoLevel = page.getByRole("region", { name: "Auto-Level P5" });
  await autoLevel.getByLabel("Zone minX").fill("0");
  await autoLevel.getByLabel("Zone maxX").fill("68.2");
  await autoLevel.getByLabel("Zone minY").fill("0");
  await autoLevel.getByLabel("Zone maxY").fill("48.2");
  await autoLevel.getByLabel("Espacement de cartographie").selectOption("10");
  await autoLevel.getByLabel("Broche arrêtée et zone libre", { exact: true }).check();
  await autoLevel.getByRole("button", { name: "Palper et définir Z0", exact: true }).click();
  await autoLevel.getByRole("button", { name: "Lancer la cartographie", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Carte réelle enregistrée : 48 points", { timeout: 25_000 });
  await autoLevel.getByRole("button", { name: "Générer et analyser le G-Code compensé", exact: true }).click();
  await page.getByLabel("Version du G-Code").selectOption("compensated");
  const p6 = page.getByRole("region", { name: "Exécution réelle de fabrication" });
  await p6.getByText("La plaque est restée fixée, sans déplacement", { exact: true }).click();
  await p6.getByText("L’origine XY commune est conservée", { exact: true }).click();
  await p6.getByText("Toutes les pinces crocodiles sont retirées", { exact: true }).click();
  await p6.getByText("Coupure physique immédiatement accessible", { exact: true }).click();
  await expect(p6.getByRole("button", { name: "Lancer le parcours à vide" })).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await p6.getByRole("button", { name: "Lancer le parcours à vide" }).click();
  await expect(page.getByRole("alert")).toContainText("Parcours à vide lancé", { timeout: 10_000 });
  await expect(page.getByText("Exécution complète confirmée à Idle", { exact: true })).toBeVisible({ timeout: 10_000 });
  const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
  expect(writes.some((line) => /\bM0?[34]\b/.test(line))).toBe(false);
  await expect(page.getByRole("alert")).toContainText("L’opération réelle reste en attente");
  await expect(page.locator(".manufacturing-program-list button").first()).toContainText("PRÊTE");
  await page.screenshot({ path: "reports/P6-real-dry-run.png", fullPage: true });
});

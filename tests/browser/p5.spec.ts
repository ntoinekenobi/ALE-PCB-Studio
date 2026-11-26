import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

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

test("le panneau principal indique immédiatement pourquoi la fabrication est bloquée", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Outils techniques et exemples", { exact: true })).toHaveCount(0);
  await expect(page.getByText("CNC déconnectée", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  await expect(page.getByText("VUE DU CIRCUIT", { exact: true })).toBeVisible();
  await expect(cnc.getByText("À faire : Calculer les trajectoires.", { exact: true })).toBeVisible();
  await expect(cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true })).toBeDisabled();
});

test("parcours utilisateur vide jusqu’au lancement de sa gravure sur transport simulé", async ({ page }) => {
  test.setTimeout(90_000);
  await installSerialMock(page);
  await page.goto("/");
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles({
    name: "Mon-circuit-F_Cu.gbr",
    mimeType: "text/plain",
    buffer: await fs.readFile(path.resolve("public/fixtures/p1/demo-F_Cu.gbr")),
  });
  await page.getByRole("button", { name: "Calculer les trajectoires", exact: true }).click();
  await expect(page.getByRole("status", { name: "État du calcul" })).toHaveText("Calcul vérifié");
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  await expect(cnc.getByText("Dimensions de plaque non renseignées", { exact: true })).toBeVisible();
  await cnc.getByRole("button", { name: "Renseigner les dimensions", exact: true }).click();
  await page.getByLabel("Largeur de plaque", { exact: true }).fill("30");
  await page.getByLabel("Hauteur de plaque", { exact: true }).fill("30");
  await page.getByLabel("Épaisseur de plaque", { exact: true }).fill("1.6");
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(cnc.getByText("À faire : Connecter la CNC.", { exact: true })).toBeVisible({ timeout: 15_000 });
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
  await cnc.getByRole("button", { name: /Auto-Level · Non effectué/ }).click();
  const autoLevel = page.getByRole("region", { name: "Auto-Level" });
  await autoLevel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await expect(page.getByText(/Auto-Level terminé : \d+ points mesurés et G-Code compensé prêt/)).toBeVisible({ timeout: 30_000 });
  await expect(cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true })).toBeEnabled();
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("gravure réelle lancé");
  const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
  expect(writes.some(line=>/^M3\b/.test(line))).toBe(true);
});

test("un projet préparé se cartographie puis lance la gravure compensée depuis la même page", async ({ page }) => {
  test.setTimeout(120_000);
  await installSerialMock(page);
  await page.setViewportSize({ width: 1900, height: 1400 });
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Charger le coupon de fabrication" }).click();
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
  await cnc.getByRole("button", { name: /Auto-Level · Non effectué/ }).click();
  const panel = page.getByRole("region", { name: "Auto-Level" });
  await expect(panel.getByLabel("Zone de cartographie")).toHaveCount(0);
  await panel.getByLabel("Marge intérieure de cartographie").fill("3");
  await panel.getByLabel("Espacement de cartographie").fill("10");
  await expect(panel.getByText(/\d+ × \d+ = \d+ points · environ/)).toBeVisible();
  await expect(panel.getByText(/Zone CNC mesurée : 0\.0 à 84\.0 mm en X · 0\.0 à 64\.0 mm en Y/)).toBeVisible();
  await expect(page.getByTestId("usable-area")).toContainText("Cadre utile CNC : X0.0–84.0 · Y0.0–64.0");
  await expect(page.getByTestId("gerber-origin")).toHaveText("Zéro CNC = point Gerber X3.0 Y3.0 · source inchangée");
  await expect(panel.getByLabel("Décalage X du dessin")).toHaveCount(0);
  await panel.getByLabel("Marge intérieure de cartographie").fill("50");
  await expect(panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("aucune zone de mesure");
  await panel.getByLabel("Marge intérieure de cartographie").fill("3");
  await expect(panel.getByText("Test 20 × 20 mm · 25 points", { exact: true })).toHaveCount(0);
  await expect(panel.getByLabel("Broche arrêtée et zone libre", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Sonde ouverte|Contact outil-cuivre|Retour inactif/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await expect(page.getByText(/Auto-Level terminé : \d+ points mesurés et G-Code compensé prêt/)).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText(/Valides \d+ · invalides 0/)).toBeVisible();
  await expect(panel.getByLabel("Surface de hauteur 3D amplifiée")).toBeVisible();
  await expect(panel.getByText(/Correction .* mm/)).toBeVisible();
  await expect(cnc.getByRole("button", { name: /Auto-Level · Terminé/ })).toBeVisible();
  await expect(cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true })).toBeEnabled();
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("gravure réelle lancé", { timeout: 10_000 });
  const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
  expect(writes.some(line=>/^M3\b/.test(line))).toBe(true);
  await page.screenshot({ path: "reports/P5-auto-level.png", fullPage: true });
});

test("la vérification rapide parcourt seulement le périmètre avec broche arrêtée", async ({ page }) => {
  test.setTimeout(60_000);
  await installSerialMock(page);
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Charger le coupon de fabrication" }).click();
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
  page.once("dialog", dialog=>dialog.accept());
  await cnc.getByRole("button", { name: "Vérifier le périmètre", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Vérification rapide du périmètre lancée");
  const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
  expect(writes.some((line) => /\bM0?[34]\b/.test(line))).toBe(false);
  expect(writes.filter(line=>/^G0 X/.test(line)).length).toBeGreaterThanOrEqual(4);
  await page.screenshot({ path: "reports/P6-real-dry-run.png", fullPage: true });
});

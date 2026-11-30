import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";


async function confirmProbe(page: Page) {
  await page.getByRole("dialog", { name: "Avez-vous fixé la sonde ?" })
    .getByRole("button", { name: /^Sonde fixée/ }).click();
}
async function confirmRemoval(page: Page) {
  await page.getByRole("dialog", { name: "Retirez la sonde et les pinces" })
    .getByRole("button", { name: "Sonde et pinces retirées", exact: true }).click();
}
async function confirmLaunch(page: Page) {
  await page.getByRole("dialog", { name: "Sonde et pinces retirées ?" })
    .getByRole("button", { name: "Tout est retiré — lancer", exact: true }).click();
}

async function installSerialMock(page: Page) {
  await page.addInitScript(() => {
    const encoder = new TextEncoder();
    let controller: ReadableStreamDefaultController<Uint8Array>;
    let probeActive = false;
    let probeFault: "alarm" | "pending" | null = null;
    let alarm = false;
    let probePending = false;
    let holding = false;
    let spindleRunning = false;
    let deferSpindleAck = false;
    let deferredAcks = 0;
    let workX = 0, workY = 0;
    const writes: string[] = [];
    const emit = (text: string) => {
      for (const char of text) controller.enqueue(encoder.encode(char));
    };
    const status = () => `<${alarm ? "Alarm" : holding ? "Hold:0" : probePending ? "Run" : "Idle"}|MPos:${workX},${workY},0.000|WPos:${workX},${workY},0.000${probeActive ? "|Pn:P" : ""}${spindleRunning ? "|A:S" : ""}>\r\n`;
    const readable = new ReadableStream<Uint8Array>({ start(value) { controller = value } });
    const writable = new WritableStream<Uint8Array>({
      write(bytes) {
        if (bytes.length === 1 && bytes[0] === 0x85) { writes.push("<JOG_CANCEL>"); emit(status()); return }
        if (bytes.length === 1 && bytes[0] === 0x9e) {
          writes.push("<SPINDLE_STOP>");
          spindleRunning = false;
          return;
        }
        if (bytes.length === 1 && bytes[0] === 0x18) {
          writes.push("<RESET>");
          holding = false;
          alarm = false;
          probePending = false;
          spindleRunning = false;
          deferSpindleAck = false;
          deferredAcks = 0;
          emit("Grbl 1.1h ['$' for help]\r\n");
          return;
        }
        const raw = new TextDecoder().decode(bytes);
        if (raw === "?") { writes.push("?"); emit(status()); return }
        if (raw === "!") { writes.push("!"); holding = true; emit(status()); return }
        const line = raw.trim(); writes.push(line);
        if (/^M3\b/.test(line)) spindleRunning = true;
        if (/^M5\b/.test(line)) spindleRunning = false;
        if (deferSpindleAck && (deferredAcks > 0 || /^M3\b/.test(line))) {
          deferredAcks++;
          return;
        }
        const responses: Record<string,string> = {
          "$I":"[VER:1.1h.20261125:P5-BROWSER-MOCK]\r\nok\r\n",
          "$$":"$6=0\r\n$20=0\r\n$21=0\r\n$22=0\r\n$30=10000\r\n$31=0\r\n$100=800\r\n$101=800\r\n$102=800\r\n$110=1000\r\n$111=1000\r\n$112=200\r\n$120=50\r\n$121=50\r\n$122=20\r\n$130=300\r\n$131=180\r\n$132=45\r\nok\r\n",
          "$G":"[GC:G0 G54 G17 G21 G90 G94 M5 M9]\r\nok\r\n",
          "$#":"[G54:0,0,0]\r\n[PRB:0,0,0:0]\r\nok\r\n",
          "$N":"$N0=\r\n$N1=\r\nok\r\n",
        };
        if (responses[line]) { emit(responses[line]); return }
        if (line.startsWith("$J=")) { emit("ok\r\n<Idle|MPos:0.010,0,0|WPos:0.010,0,0>\r\n"); return }
        if(line==="$X") { alarm=false; holding=false; emit("ok\r\n"); return; }
        if(line.includes("G38.2") && probeFault) {
          if(probeFault==="pending") { probePending=true; return; }
          alarm=true; emit("ALARM:5\r\n"); return;
        }
        if (line.includes("G38.2")) { probeActive=true; emit("[PRB:0.000,0.000,-0.050:1]\r\nok\r\n"); return }
        if (line.startsWith("G0 Z")) probeActive=false;
        emit("ok\r\n");
      },
    });
    const port = { readable, writable, async open(){ emit("Grbl 1.1h ['$' for help]\r\n") }, async close(){}, getInfo(){return {usbVendorId:6790,usbProductId:29987}} };
    Object.defineProperty(navigator,"serial",{configurable:true,value:{requestPort:async()=>port,addEventListener(){},removeEventListener(){}}});
    Object.assign(window,{
      __serialWrites:writes,
      __setProbeFault:(value:"alarm"|"pending")=>{probeFault=value},
      __setWorkPosition:(x:number,y:number)=>{workX=x;workY=y;emit(status())},
      __setProbeActive:(value:boolean)=>{probeActive=value},
      __deferSpindleAck:()=>{deferSpindleAck=true},
      __controllerRestart:()=>emit("Grbl 1.1h ['$' for help]\r\n"),
    });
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
  await expect(cnc.getByRole("button", { name: "Aucune opération sélectionnée", exact: true })).toBeDisabled();
});

test("grave après un palpage Z simple sans imposer l’Auto-Level", async ({ page }) => {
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
  await expect(cnc.getByLabel("Utiliser la compensation Auto-Level")).not.toBeChecked();
  const motionWrites = () => page.evaluate(() =>
    (window as unknown as { __serialWrites: string[] }).__serialWrites.filter(line => /G38\.2|^M3\b|^G0\b/.test(line)));
  const beforeProbe = await motionWrites();
  for (const cancel of ["Annuler", "Fermer", "Escape"]) {
    await cnc.getByRole("button", { name: "Palper Z", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Avez-vous fixé la sonde ?" });
    await expect(dialog).toBeVisible();
    expect(await motionWrites()).toEqual(beforeProbe);
    if (cancel === "Escape") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await motionWrites()).toEqual(beforeProbe);
  }
  await cnc.getByRole("button", { name: "Palper Z", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "Avez-vous fixé la sonde ?" });
  const bounds = await prompt.boundingBox();
  const viewport = page.viewportSize()!;
  expect(Math.abs(bounds!.x + bounds!.width / 2 - viewport.width / 2)).toBeLessThan(2);
  expect(Math.abs(bounds!.y + bounds!.height / 2 - viewport.height / 2)).toBeLessThan(2);
  await page.screenshot({ path: test.info().outputPath("probe-confirmation.png") });
  await confirmProbe(page);
  await expect(page.getByRole("dialog", { name: "Retirez la sonde et les pinces" })).toBeVisible();
  expect((await motionWrites()).some(line => /^M3\b/.test(line))).toBe(false);
  await confirmRemoval(page);
  await expect(cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true })).toBeEnabled();
  const beforeLaunch = await motionWrites();
  await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
  await page.getByRole("dialog", { name: "Sonde et pinces retirées ?" }).getByRole("button", { name: "Annuler" }).click();
  expect(await motionWrites()).toEqual(beforeLaunch);
  await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
  await confirmLaunch(page);
  await expect(page.getByRole("alert")).toContainText("gravure réelle lancé");
  const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
  expect(writes.some(line=>/^M3\b/.test(line))).toBe(true);
  expect(writes.filter(line=>line.includes("G38.2"))).toHaveLength(2); // Two contacts at the same XY, no mapping grid.
});

test("un projet préparé se cartographie puis lance la gravure compensée depuis la même page", async ({ page }) => {
  test.setTimeout(120_000);
  await installSerialMock(page);
  await page.setViewportSize({ width: 1900, height: 1400 });
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Charger le coupon de fabrication" }).click();
  await expect(page.locator(".layer-item")).toHaveCount(6);
  await expect(page.getByRole("status", { name: "État du calcul" })).toHaveText("Calcul vérifié");
  // Rectangular physical board, without the historical coupon's internal opening.
  const outline = (await fs.readFile(path.resolve("public/fixtures/p2/coupon-Edge_Cuts.gbr"), "utf8")).split("X30000000Y25000000D02*")[0] + "M02*\n";
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles({ name: "coupon-Edge_Cuts.gbr", mimeType: "text/plain", buffer: Buffer.from(outline) });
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
  await expect(panel.getByText(/Zone CNC mesurée :/)).toBeVisible();
  await expect(panel.getByText(/Zone CNC mesurée : 0\.0 à 84\.0/)).toHaveCount(0);
  await expect(page.getByTestId("usable-area")).toContainText("Cadre utile CNC : X3.0–87.0 · Y3.0–67.0");
  await expect(page.getByTestId("gerber-origin")).toHaveText("Zéro CNC = point Gerber X0.0 Y0.0 · source inchangée");
  await expect(panel.getByLabel("Décalage X du dessin")).toHaveCount(0);
  await panel.getByLabel("Marge intérieure de cartographie").fill("50");
  await expect(panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("fixations");
  await panel.getByLabel("Marge intérieure de cartographie").fill("3");
  await expect(panel.getByText("Test 20 × 20 mm · 25 points", { exact: true })).toHaveCount(0);
  await expect(panel.getByLabel("Broche arrêtée et zone libre", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Sonde ouverte|Contact outil-cuivre|Retour inactif/ })).toHaveCount(0);
  await expect(cnc.getByRole("region", {name:"Lancement de la fabrication"})).toContainText("T01");
  await cnc.getByLabel("Mode de palpage intégré").selectOption("direct-copper");
  await cnc.getByRole("button", {name:"Palper Z",exact:true}).click();
  await confirmProbe(page);
  await confirmRemoval(page);
  await expect(cnc.getByRole("alert")).toContainText("Z renouvelé");
  const mapStart = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites.length);
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  const attach = page.getByRole("dialog", { name: "Avez-vous fixé la sonde ?" });
  await expect(attach).toBeVisible();
  await attach.getByRole("button", { name: "Annuler" }).click();
  const cancelledMap = await page.evaluate(start => (window as unknown as {__serialWrites:string[]}).__serialWrites.slice(start), mapStart);
  expect(cancelledMap.some(line => /G38\.2|^G0\b/.test(line))).toBe(false);
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await confirmProbe(page);
  await confirmRemoval(page);
  await expect(page.getByText(/Auto-Level terminé : \d+ points mesurés et G-Code compensé prêt/)).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText(/Valides \d+ · invalides 0/)).toBeVisible();
  await expect(cnc.getByRole("alert")).toContainText("Retour XY0 effectué");
  const mappingWrites = await page.evaluate((start) => (window as unknown as {__serialWrites:string[]}).__serialWrites.slice(start), mapStart);
  expect(mappingWrites.filter((line)=>line.includes("G92"))).toEqual([]);
  const firstProbe=mappingWrites.findIndex((line)=>line.includes("G38.2"));
  const firstXY=mappingWrites.findIndex((line)=>/^G0 X/.test(line));
  expect(firstXY).toBeGreaterThan(mappingWrites.indexOf("G0 Z5.000"));
  expect(firstProbe).toBeGreaterThan(firstXY);
  expect(mappingWrites[firstXY]).not.toBe("G0 X0.000 Y0.000");
  expect(mappingWrites).toContain("G0 X0");
  expect(mappingWrites).toContain("G0 Y0");
  await expect(cnc.getByRole("button", { name: "Retour XY0", exact: true })).toBeEnabled();
  await expect(panel.getByLabel("Surface de hauteur 3D amplifiée")).toBeVisible();
  await panel.getByLabel("Amplification Z", { exact: true }).press("End");
  const relief = panel.getByLabel("Surface de hauteur 3D amplifiée");
  expect(await relief.evaluate((svg) => Array.from(svg.querySelectorAll("circle")).every((point) => {
    const viewport = svg.getBoundingClientRect(), bounds = point.getBoundingClientRect();
    return bounds.left >= viewport.left && bounds.right <= viewport.right &&
      bounds.top >= viewport.top && bounds.bottom <= viewport.bottom;
  }))).toBe(true);
  await expect(panel.getByText(/Correction .* mm/)).toBeVisible();
  await expect(cnc.getByRole("button", { name: /Auto-Level · Terminé/ })).toBeVisible();
  await expect(panel.getByText(/G-Code compensé prêt · calculé à/)).toBeVisible();
  await panel.getByRole("button", { name: "Voir le lancement de la gravure" }).click();
  const launch = cnc.getByRole("region", { name: "Lancement de la fabrication" });
  await expect(launch).toBeFocused();
  await expect(launch.getByText("Programme sélectionné · G-Code compensé Auto-Level")).toBeVisible();
  await expect(cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true })).toBeEnabled();
  await page.evaluate(() => (window as unknown as {__deferSpindleAck:()=>void}).__deferSpindleAck());
  await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
  await confirmLaunch(page);
  await expect(page.getByRole("alert")).toContainText("gravure réelle lancé", { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as {__serialWrites:string[]}).__serialWrites.some(line=>/^M3\b/.test(line)),
  )).toBe(true);
  await cnc.getByRole("button", { name: "Replier le panneau CNC" }).click();
  await expect(launch).toBeHidden();
  await expect(cnc.getByText("CNC Run")).toBeVisible();
  await expect(cnc.getByRole("button", { name: "Arrêter", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connexion CNC", exact: true })).toHaveCount(0);
  await cnc.getByRole("button", { name: "Déplier le panneau CNC" }).click();
  await expect(launch).toBeVisible();
  await expect(cnc.getByRole("button", { name: "Déconnecter", exact: true })).toBeVisible();
  await launch.getByRole("button", { name: "Arrêter", exact: true }).click();
  await expect(cnc.getByRole("alert")).toContainText("Retour XY0 disponible", { timeout: 10_000 });
  expect(await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites)).toContain("<SPINDLE_STOP>");
  await expect(cnc.getByRole("button", { name: "Retour XY0", exact: true })).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await cnc.getByRole("button", { name: "Retour XY0", exact: true }).click();
  await expect(cnc.getByRole("alert")).toContainText("Retour XY0 terminé");
  const launchEngraving = launch.getByRole("button", { name: "LANCER LA GRAVURE", exact: true });
  const spindleStarts = () => page.evaluate(() =>
    (window as unknown as { __serialWrites: string[] }).__serialWrites.filter(line => /^M3\b/.test(line)).length,
  );
  await expect(launchEngraving).toBeEnabled();
  expect(await spindleStarts()).toBe(1);
  await launchEngraving.click();
  await confirmLaunch(page);
  await expect.poll(spindleStarts).toBe(2);

  await page.evaluate(() => (window as unknown as { __controllerRestart: () => void }).__controllerRestart());
  await expect(launchEngraving).toBeDisabled();
  await expect(cnc.getByRole("button", { name: "Retour XY0", exact: true })).toBeDisabled();
  page.once("dialog", dialog => dialog.accept());
  await cnc.getByRole("button", { name: "Préparer la CNC", exact: true }).click();
  await expect(cnc.getByRole("button", { name: "Zéro XY", exact: true })).toBeEnabled();
  await expect(launchEngraving).toBeDisabled();
  expect(await spindleStarts()).toBe(2);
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

for (const { afterEngraving, manualZ } of [
  { afterEngraving: false, manualZ: false },
  { afterEngraving: true, manualZ: false },
  { afterEngraving: false, manualZ: true },
  { afterEngraving: true, manualZ: true },
]) {
  test(`le perçage Ø0,8 démarre dans l’atelier ${afterEngraving ? "après changement d’outil" : "en premier"} avec ${manualZ ? "un Z0 manuel" : "palpage"}`, async ({ page }) => {
    test.setTimeout(90_000);
    await installSerialMock(page);
    await page.goto("/?developer=1");
    await page.getByText("Outils techniques et exemples", { exact: true }).click();
    await page.getByRole("button", { name: "Charger le coupon de fabrication" }).click();
    await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
    const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
    page.once("dialog", (dialog) => dialog.accept());
    await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
    await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
    if (afterEngraving) {
      await cnc.getByRole("button", { name: "Palper Z", exact: true }).click();
      await confirmProbe(page);
      await confirmRemoval(page);
      await cnc.getByRole("button", { name: "LANCER LA GRAVURE", exact: true }).click();
      await confirmLaunch(page);
      await expect(cnc.getByRole("alert")).toContainText("Opération terminée : broche arrêtée, outil relevé et retour XY0 effectué");
    }
    const writes = () => page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
    const drillStart = (await writes()).length;
    await page.getByRole("button", { name: /Sélectionner Perçage.*Ø0\.800/ }).click();
    await page.getByLabel("Profondeur de perçage", {exact:true}).fill("3");
    await page.getByRole("button", {name:"Calculer les trajectoires",exact:true}).click();
    await expect(page.getByRole("status", {name:"État du calcul"})).toHaveText("Calcul vérifié");
    const launch = cnc.getByRole("button", { name: "LANCER LE PERÇAGE", exact: true });
    await expect(launch).toBeDisabled();
    const prepareChange = cnc.getByRole("button", { name: "Préparer le changement d’outil", exact: true });
    if (afterEngraving) {
      await expect(prepareChange).toBeVisible();
      if (!manualZ) {
        await prepareChange.click();
        await page.getByRole("dialog", { name: "Préparer le changement d’outil" })
          .getByRole("button", { name: "Sonde retirée — dégager Z" }).click();
        await page.getByRole("dialog", { name: "Montez le nouvel outil" })
          .getByRole("button", { name: "Nouvel outil monté et serré" }).click();
      }
    } else {
      await expect(prepareChange).toHaveCount(0);
    }
    await expect(cnc.getByRole("region", { name: "Auto-Level" })).toHaveCount(0);
    if (manualZ) {
      await expect(cnc.getByRole("button", { name: "Définir Z0 manuellement", exact: true })).toHaveCount(0);
      await cnc.getByRole("button", { name: "Zéro Z", exact: true }).click();
      if (afterEngraving) await page.getByRole("dialog", { name: "Montez le nouvel outil" })
        .getByRole("button", { name: "Outil en place — enregistrer Z0" }).click();
      await expect(cnc.getByRole("alert")).toContainText("Zéro Z enregistré.");
    } else {
      await cnc.getByRole("button", { name: "Palper Z", exact: true }).click();
      await confirmProbe(page);
      await confirmRemoval(page);
      await expect(cnc.getByRole("alert")).toContainText("Z renouvelé pour Foret PCB Ø0,8 mm");
    }
    await expect(launch).toBeEnabled();
    await launch.click();
    await confirmLaunch(page);
    await expect(cnc.getByRole("alert")).toContainText(/perçage réel lancé|Opération terminée/);
    const drillCommands = (await writes()).slice(drillStart);
    expect(drillCommands.some((line) => /\bG38\.2\b/.test(line))).toBe(!manualZ);
    if (manualZ) expect(drillCommands).toContain("G92 Z0");
    expect(drillCommands.some((line) => /^G92.*[XY]/.test(line))).toBe(false);
    expect(drillCommands.some((line) => /^M3\b/.test(line))).toBe(true);
    expect(drillCommands.some((line) => /G1 Z-3(?:\s|$)/.test(line))).toBe(true);
  });
}

for (const withCopper of [false, true]) {
  test(`charge et lance un Excellon sans dimensions de plaque ${withCopper ? "avec le cuivre masqué" : "sans Gerber"}`, async ({ page }) => {
    await installSerialMock(page);
    await page.goto("/");
    const files = [{
      name: "Percages.drl",
      mimeType: "text/plain",
      buffer: await fs.readFile(path.resolve("public/fixtures/p2/coupon-PTH.drl")),
    }];
    if (withCopper) files.unshift({
      name: "Cuivre-B_Cu.gbr",
      mimeType: "text/plain",
      buffer: await fs.readFile(path.resolve("public/fixtures/p2/coupon-B_Cu.gbr")),
    });
    await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles(files);
    const drill = page.getByRole("button", { name: /Sélectionner Perçage.*Ø0\.800/ });
    await expect(drill).toBeVisible();
    if (withCopper) {
      const copper = page.getByRole("button", { name: /Sélectionner Isolation.*Cuivre/ });
      await expect(copper).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Percer ce fichier", exact: true }).click();
      await expect(drill).toHaveAttribute("aria-pressed", "true");
      await copper.click();
      await page.getByLabel("Visibilité Cuivre-B_Cu.gbr").uncheck();
    }
    await expect(drill).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Profondeur de perçage", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
    const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
    await expect(cnc.getByText("Dimensions de plaque non renseignées")).toHaveCount(0);
    await expect(cnc.getByText("Zone de palpage intacte et accessible")).toHaveCount(0);
    const launch = cnc.getByRole("button", { name: "LANCER LE PERÇAGE", exact: true });
    await expect(cnc.getByText("Profondeur programmée : 2 mm sous Z0", { exact: true })).toBeVisible();
    await expect(launch).toBeDisabled();
    page.once("dialog", (dialog) => dialog.accept());
    await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
    await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
    await cnc.getByRole("button", { name: "Zéro Z", exact: true }).click();
    await expect(launch).toBeEnabled();
    await launch.click();
    await confirmLaunch(page);
    await expect(cnc.getByRole("alert")).toContainText("retour XY0 effectué");
    const writes = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
    expect(writes).toContain("G92 Z0");
    const end = writes.indexOf("M30");
    expect(end).toBeGreaterThan(0);
    expect(writes.slice(0, end).filter((line) => !line.startsWith("?")).slice(-4))
      .toEqual(["M5", "G90 G21", "G0 Z5.0000", "G0 X0 Y0"]);
    expect(writes.some((line) => /G38\.2/.test(line))).toBe(false);
    expect(writes.some((line) => /^G1\s+Z-2(?:\.0+)?\b/.test(line))).toBe(true);
    {
      await cnc.getByRole("button", { name: "Perçage suivant · Ø1 mm", exact: true }).click();
      await expect(cnc.getByText(/Monter Foret PCB Ø1 mm, puis définir le zéro Z/)).toBeVisible();
      await expect(launch).toBeDisabled();
      await cnc.getByRole("button", { name: "Zéro Z", exact: true }).click();
      await page.getByRole("dialog", { name: "Montez le nouvel outil" })
        .getByRole("button", { name: "Outil en place — enregistrer Z0" }).click();
      await expect(launch).toBeEnabled();
      await launch.click();
      await confirmLaunch(page);
      await expect(cnc.getByRole("alert")).toContainText("retour XY0 effectué");
      const nextWrites = await page.evaluate(() => (window as unknown as {__serialWrites:string[]}).__serialWrites);
      expect(nextWrites.filter((line) => /^G92 X0 Y0$/.test(line))).toHaveLength(1);
      expect(nextWrites.filter((line) => /^G92 Z0$/.test(line))).toHaveLength(2);
      expect(nextWrites.filter((line) => /^M3\b/.test(line))).toHaveLength(2);
      expect(nextWrites.filter((line) => line === "G0 X0 Y0")).toHaveLength(2);
    }
  });
}


test("la marge physique interdit le palpage des bordures avant toute commande de sonde", async ({ page }) => {
  await installSerialMock(page);
  await page.goto("/");
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles([
    path.resolve("public/fixtures/p1/demo-F_Cu.gbr"),
    path.resolve("public/fixtures/p1/demo-Edge_Cuts.gbr"),
  ]);
  await expect(page.getByRole("button", { name: /Sélectionner Isolation/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Paramètres", exact: true }).click();
  await page.getByLabel("Largeur de plaque", { exact: true }).fill("30");
  await page.getByLabel("Hauteur de plaque", { exact: true }).fill("30");
  await page.getByLabel("Épaisseur de plaque", { exact: true }).fill("1.6");
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  page.once("dialog", dialog => dialog.accept());
  await cnc.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await cnc.getByRole("button", { name: "Zéro XY", exact: true }).click();
  await cnc.getByRole("button", { name: /Auto-Level · Non effectué/ }).click();
  const panel = page.getByRole("region", { name: "Auto-Level" });
  await panel.getByLabel("Marge intérieure de cartographie").fill("5");
  await panel.getByRole("button", { name: "Lancer l’Auto-Level", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("fixations");
  const writes = await page.evaluate(() => (window as unknown as { __serialWrites: string[] }).__serialWrites);
  expect(writes.filter(line => line.includes("G38.2"))).toHaveLength(0);
});

test("un mauvais foret affiche l’erreur de diamètre sans réclamer les dimensions de plaque", async ({ page }) => {
  await installSerialMock(page);
  await page.goto("/");
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles(path.resolve("public/fixtures/p2/coupon-PTH.drl"));
  await page.getByRole("button", { name: /Sélectionner Perçage.*Ø1\.000/ }).click();
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
  const cnc = page.getByRole("region", { name: "Pilotage CNC intégré" });
  await expect(cnc).toBeVisible();
  await page.getByText("Paramètres avancés", { exact: true }).click();
  await page.getByLabel("Outil d’usinage", { exact: true }).selectOption("drill08");
  await expect(cnc.getByText(/Corriger l’opération : Le diamètre du foret/)).toBeVisible();
  await expect(cnc.getByText("Dimensions de plaque non renseignées")).toHaveCount(0);
  await expect(cnc.getByRole("button", { name: "LANCER LE PERÇAGE", exact: true })).toBeDisabled();
});

test("un dessin plus petit et décalé sur la plaque reste exportable sans marge fictive autour d’Edge.Cuts", async ({page}) => {
  await page.goto("/");
  await page.getByLabel("Importer Gerber et Excellon", {exact:true}).setInputFiles([
    path.resolve("public/fixtures/p2/coupon-B_Cu.gbr"),
    path.resolve("public/fixtures/p2/coupon-Edge_Cuts.gbr"),
  ]);
  await expect(page.getByRole("button", { name: /Sélectionner Isolation/ }).first()).toBeVisible();
  await page.getByRole("button", {name:"Paramètres",exact:true}).click();
  await page.getByLabel("Largeur de plaque", {exact:true}).fill("100");
  await page.getByLabel("Hauteur de plaque", {exact:true}).fill("70");
  await page.getByLabel("Épaisseur de plaque", {exact:true}).fill("1.6");
  await page.getByLabel("Décalage PCB X", {exact:true}).fill("5");
  await page.getByLabel("Décalage PCB Y", {exact:true}).fill("5");
  await page.getByRole("button", {name:"Fermer",exact:true}).click();
  await page.getByRole("button", {name:"Calculer les trajectoires",exact:true}).click();
  await expect(page.getByRole("status", {name:"État du calcul"})).toHaveText("Calcul vérifié");
  await expect(page.getByRole("button", {name:"Exporter le G-Code GRBL",exact:true})).toBeEnabled();
  await expect(page.getByTestId("usable-area")).toContainText("X3.0–97.0 · Y3.0–67.0");
});

for(const fault of ["alarm","pending"] as const) test(`récupère l’Auto-Level ${fault} et garde Retour XY0 disponible`,async({page})=>{
  test.setTimeout(60_000);
  await installSerialMock(page);
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples",{exact:true}).click();
  await page.getByRole("button",{name:"Charger le coupon de fabrication"}).click();
  await expect(page.getByRole("status",{name:"État du calcul"})).toHaveText("Calcul vérifié");
  await page.getByRole("button",{name:"Connexion CNC",exact:true}).click();
  const cnc=page.getByRole("region",{name:"Pilotage CNC intégré"});
  page.once("dialog",dialog=>dialog.accept());
  await cnc.getByRole("button",{name:"Connecter la CNC",exact:true}).click();
  await cnc.getByRole("button",{name:"Zéro XY",exact:true}).click();
  await cnc.getByLabel("Mode de palpage intégré").selectOption("direct-copper");
  await cnc.getByRole("button",{name:"Palper Z",exact:true}).click();
  await confirmProbe(page);
  await confirmRemoval(page);
  await expect(cnc.locator(".integrated-message")).toContainText("Z renouvelé");
  await cnc.getByRole("button",{name:/Auto-Level · Non effectué/}).click();
  const panel=page.getByRole("region",{name:"Auto-Level"});
  await page.evaluate(value=>(window as unknown as {__setProbeFault:(v:"alarm"|"pending")=>void}).__setProbeFault(value),fault);
  const start=await page.evaluate(()=>(window as unknown as {__serialWrites:string[]}).__serialWrites.length);
  await panel.getByRole("button",{name:"Lancer l’Auto-Level",exact:true}).click();
  await confirmProbe(page);
  await expect.poll(()=>page.evaluate(start=>(window as unknown as {__serialWrites:string[]}).__serialWrites.slice(start).some(line=>line.includes("G38.2")),start)).toBe(true);
  if(fault==="alarm")await expect(panel.getByRole("alert")).toContainText("ALARM:5");
  // General stop also works while a probe response is still outstanding, with panel collapsed.
  await cnc.getByRole("button",{name:"Replier le panneau CNC"}).click();
  const stop=cnc.locator(".integrated-cnc-header-actions").getByRole("button",{name:"Arrêter",exact:true});
  await expect(stop).toBeEnabled();
  await stop.click();
  await cnc.getByRole("button",{name:"Déplier le panneau CNC"}).click();
  await expect(cnc.locator(".integrated-message")).toContainText("Repère conservé et vérifié");
  await expect(cnc.getByRole("button",{name:"Retour XY0",exact:true})).toBeEnabled();
  const commands=await page.evaluate(start=>(window as unknown as {__serialWrites:string[]}).__serialWrites.slice(start),start);
  expect(commands.filter(line=>line.includes("G38.2"))).toHaveLength(1);
  if(fault==="alarm"){
    expect(commands).toContain("$X");
    expect(commands).not.toContain("<RESET>");
    expect(commands.some(line=>line.includes("G92"))).toBe(false);
  }else expect(commands).toContain("<RESET>");
  page.once("dialog",dialog=>dialog.accept());
  await cnc.getByRole("button",{name:"Retour XY0",exact:true}).click();
  await expect(cnc.locator(".integrated-message")).toContainText("Retour XY0 terminé, origines conservées");
});

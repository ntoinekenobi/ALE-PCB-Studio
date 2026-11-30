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
          "$I":"[VER:1.1h.20261125:BROWSER-MOCK]\r\nok\r\n",
          "$$":"$6=0\r\n$20=0\r\n$21=0\r\n$22=0\r\n$30=10000\r\n$31=0\r\n$100=800\r\n$101=800\r\n$102=800\r\n$110=1000\r\n$111=1000\r\n$112=200\r\n$120=50\r\n$121=50\r\n$122=20\r\n$130=300\r\n$131=180\r\n$132=45\r\nok\r\n",
          "$G":"[GC:G0 G54 G17 G21 G90 G94 M5 M9]\r\nok\r\n",
          "$#":"[G54:0,0,0]\r\n[PRB:0,0,0:0]\r\nok\r\n",
          "$N":"$N0=\r\n$N1=\r\nok\r\n",
        };
        if (responses[line]) { emit(responses[line]); return }
        if (line.startsWith("$J=")) { emit("ok\r\n<Idle|MPos:0.010,0,0|WPos:0.010,0,0>\r\n"); return }
        if (line.includes("G38.2")) { probeActive=true; emit("[PRB:0.010,0.000,-0.850:1]\r\nok\r\n"); return }
        if (line.startsWith("G0 Z")) probeActive=false;
        emit("ok\r\n");
      },
    });
    const port = { readable, writable, async open(){ emit("Grbl 1.1h ['$' for help]\r\n") }, async close(){}, getInfo(){return {usbVendorId:6790,usbProductId:29987}} };
    Object.defineProperty(navigator,"serial",{configurable:true,value:{requestPort:async()=>port,addEventListener(){},removeEventListener(){}}});
    Object.assign(window,{__serialWrites:writes,__setProbeActive:(value:boolean)=>{probeActive=value}});
  });
}

async function openMachine(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Connexion CNC", exact: true }).click();
}

test("le panneau CNC intégré connecte, diagnostique et arme sans changer de page", async ({ page }) => {
  await installSerialMock(page);
  await page.setViewportSize({ width: 1900, height: 1300 });
  await openMachine(page);
  const panel = page.getByRole("region", { name: "Pilotage CNC intégré" });
  await expect(page.getByText("VUE DU CIRCUIT", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "X+", exact: true })).toBeDisabled();
  page.once("dialog", dialog=>dialog.accept());
  await panel.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await expect(panel.getByText(/CNC Idle/)).toBeVisible();
  await panel.getByLabel("Pas CNC intégré").selectOption("0.01");
  await panel.getByRole("button", { name: "X+", exact: true }).click();
  await panel.getByText("Informations techniques", { exact: true }).click();
  await expect(page.getByLabel("Console GRBL technique")).toContainText("$J=G91 G21 X0.010 F100");
  await expect(page.getByRole("button", { name: "Zéro XY", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Zéro XY", exact: true }).click();
  await expect(page.getByLabel("Console GRBL technique")).toContainText("G92 X0 Y0");
  await page.screenshot({ path: "reports/P4-real-control.png", fullPage: true });
});
test("le palpage Z reste directement accessible dans la page principale", async ({ page }) => {
  await installSerialMock(page); await openMachine(page);
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles("public/fixtures/p2/coupon-PTH.drl");
  const panel = page.getByRole("region", { name: "Pilotage CNC intégré" });
  page.once("dialog", dialog=>dialog.accept());
  await panel.getByRole("button", { name: "Connecter la CNC", exact: true }).click();
  await panel.getByRole("button", { name: "Palper Z", exact: true }).click();
  await page.getByRole("dialog", { name: "Avez-vous fixé la sonde ?" }).getByRole("button", { name: /^Sonde fixée/ }).click();
  await page.getByRole("dialog", { name: "Retirez la sonde et les pinces" }).getByRole("button", { name: "Sonde et pinces retirées", exact: true }).click();
  await panel.getByText("Informations techniques", { exact: true }).click();
  await expect(page.getByLabel("Console GRBL technique")).toContainText("G91");
  await expect(page.getByLabel("Console GRBL technique")).toContainText("G92 Z2.800");
  await expect(page.getByRole("alert")).toContainText("Z renouvelé");
});

test("P4 détecte proprement l’absence de Web Serial", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator,"serial",{configurable:true,value:undefined}));
  await openMachine(page);
  const panel = page.getByRole("region", { name: "Pilotage CNC intégré" });
  await expect(panel.getByRole("button", { name: "Connecter la CNC", exact: true })).toBeDisabled();
  await expect(panel.getByText(/Utiliser un navigateur compatible Web Serial/)).toBeVisible();
});

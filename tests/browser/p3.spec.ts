import { test, expect } from "@playwright/test";

async function openMachineWithCoupon(page: import("@playwright/test").Page) {
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Charger le coupon de fabrication" }).click();
  await expect(page.getByRole("status", { name: "État du calcul" })).toHaveText("Calcul vérifié");
  await page.getByRole("button", { name: "Ouvrir le simulateur technique", exact: true }).click();
  await expect(page.getByText("MACHINE VIRTUELLE", { exact: true })).toBeVisible();
}

test("P3 analyse et simule successivement les cinq programmes P2", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 1200 });
  await openMachineWithCoupon(page);
  await expect(page.getByLabel("Programme G-Code analysé").locator("option")).toHaveCount(5);
  await expect(page.getByText("Analyse compatible", { exact: true })).toBeVisible();
  await expect(page.getByText(/0 erreur\(s\)/)).toBeVisible();
  await page.getByLabel("Enchaîner uniquement la simulation").check();
  await page.getByRole("button", { name: "Lire", exact: true }).click();
  await expect(page.getByLabel("Lignes du G-Code").locator(".active")).toBeVisible();
  await page.getByRole("button", { name: "Connecter le simulateur", exact: true }).click();
  await expect(page.locator(".controller-state")).toHaveText("Idle");
  await page.getByLabel("Pas de déplacement").selectOption("0.1");
  await page.locator(".jog-panel").getByRole("button", { name: "+0.1", exact: true }).first().click();
  await expect(page.getByLabel("Console GRBL virtuelle")).toContainText("$J=G91 G21 X0.100 F100");
  await page.getByRole("button", { name: "Exécuter virtuellement", exact: true }).click();
  await expect(page.getByLabel("Console GRBL virtuelle")).toContainText("TX");
  await expect(page.getByLabel("Console GRBL virtuelle")).toContainText("ok");
  await expect(page.getByText("TRANSPORT VIRTUEL · AUCUN MATÉRIEL", { exact: true })).toBeVisible();
  await expect(page.getByText(/ne sont jamais un arrêt d’urgence physique/)).toBeVisible();
  await expect(page.getByLabel("Profil machine", { exact: true })).toHaveValue("ale-cnc3018-real");
  await expect(page.getByLabel("Profil travelX")).toHaveValue("");
  await expect(page.getByLabel("Disponibilité du homing")).toHaveValue("false");
  await page.screenshot({ path: "reports/P3-machine-virtual.png", fullPage: true });
});

test("P3 importe un G-Code externe avec arcs sans modifier le fichier", async ({ page }) => {
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Ouvrir le simulateur technique", exact: true }).click();
  const source = [
    "(EXTERNAL-UNCHANGED)",
    "G21 G17 G90 G94 G54",
    "G0 Z5",
    "G0 X20 Y10",
    "M3 S5000",
    "G1 Z-0.2 F100",
    "G3 X10 Y20 I-10 J0",
    "G0 Z5",
    "M5",
    "M30",
  ].join("\n");
  await page.locator('input[type="file"][accept=".nc,.gcode,.tap,.ngc"]').setInputFiles({
    name: "external-arcs.ngc",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await expect(page.getByLabel("Programme G-Code analysé")).toHaveValue("0");
  await expect(page.getByText("Analyse compatible", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Lignes du G-Code")).toContainText("EXTERNAL-UNCHANGED");
  await expect(page.getByLabel("Lignes du G-Code")).toContainText("G3 X10 Y20 I-10 J0");
  await page.getByLabel("Ligne active du G-Code").fill("6");
  await expect(page.locator(".machine-position")).toContainText("Broche cw");
});

test("P3 bloque les commandes externes inconnues et persiste le profil indicatif", async ({ page }) => {
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page.getByRole("button", { name: "Ouvrir le simulateur technique", exact: true }).click();
  await page.locator('input[type="file"][accept=".nc,.gcode,.tap,.ngc"]').setInputFiles({
    name: "unsupported.tap",
    mimeType: "text/plain",
    buffer: Buffer.from("G21 G17 G90 G94\nG81 X10 Y10 Z-1\nM30\n"),
  });
  await expect(page.getByText("Programme bloqué", { exact: true })).toBeVisible();
  await expect(page.getByText(/UNSUPPORTED_G/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Exécuter virtuellement", exact: true })).toBeDisabled();
  await page.getByLabel("Pas de déplacement").selectOption("custom");
  await page.getByLabel("Pas personnalisé").fill("0.25");
  await page.getByLabel("Vitesse de déplacement").fill("75");
  await expect(page.locator(".jog-panel").getByRole("button", { name: "+0.25", exact: true }).first()).toBeVisible();
  await page.getByLabel("Profil travelX").fill("275");
  await page.getByRole("button", { name: "Enregistrer le profil", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Profil machine enregistré localement");
  await page.getByLabel("Mode de palpage préparé").selectOption("direct-copper");
  await expect(page.getByLabel("Épaisseur de contact")).toHaveValue("0");
  await expect(page.getByLabel("Épaisseur de contact")).toBeDisabled();
  await page.getByRole("button", { name: "Valider les paramètres synthétiques", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Sonde non testée matériellement");
  await page.screenshot({ path: "reports/P3-gcode-blocked.png", fullPage: true });
});

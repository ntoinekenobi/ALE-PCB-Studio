import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";

const status = (page: import("@playwright/test").Page) =>
  page.getByRole("status", { name: "État du calcul" });

async function coupon(page: import("@playwright/test").Page) {
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page
    .getByRole("button", { name: "Charger le coupon de fabrication" })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page.getByText("Paramètres avancés", { exact: true }).click();
}

test("P2 coupon complet, perçage sans cycle fixe, découpe et ZIP multi-outil", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1680, height: 1200 });
  await coupon(page);
  await expect(page.getByText("VUE DU CIRCUIT", { exact: true })).toBeVisible();
  await expect(page.locator(".layer-item")).toHaveCount(6);
  await expect(page.locator(".operation-list > div")).toHaveCount(5);
  await expect(page.getByTestId("board-dimensions")).toHaveText(
    "60.000 × 40.000 mm",
  );

  await page
    .getByLabel("Opération sélectionnée")
    .selectOption({ label: "Perçage Ø0.800 mm · coupon-PTH.drl" });
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page.getByText(/Inspecter le G-Code/).click();
  await expect(page.locator(".bottom-panel pre")).not.toContainText("G81");
  await expect(page.locator(".bottom-panel pre")).not.toContainText("G83");
  await expect(page.locator(".bottom-panel pre")).toContainText("Z-1.7");

  // Only an explicit technical action creates a cutout.
  await page.getByLabel("Type de nouvelle opération").selectOption("cutout");
  await page.getByLabel("Ajouter une isolation").click();
  await page
    .getByLabel("Opération sélectionnée")
    .selectOption({ label: "Découpe · coupon-Edge_Cuts.gbr" });
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await expect(page.getByText(/4 \/ 1\.000 mm/)).toBeVisible();

  await page.getByRole("button", { name: "Paramètres", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: "Exporter tous les programmes",
      exact: true,
    })
    .click();
  const archive = await download,
    bytes = await fs.readFile((await archive.path())!),
    storedText = bytes.toString("utf8");
  expect(archive.suggestedFilename()).toContain("fabrication.zip");
  expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  expect(storedText).toContain("RAPPORT_CONTROLE.md");
  expect(storedText).toContain("LISTE_OUTILS.csv");
  expect(storedText).toContain("01-isolation");
  expect(storedText).toContain("02-percage");
  expect(storedText).toContain("05-percage");
  expect(storedText).toContain("06-decoupe");
  expect(storedText).toContain("référencement Z0");
  await page.screenshot({ path: "reports/P2-manufacturing.png", fullPage: true });
});

test("P2 miroir B.Cu explicite et source conservée", async ({ page }) => {
  await coupon(page);
  await page
    .getByLabel("Type de nouvelle opération")
    .selectOption("isolation");
  await page.getByLabel("Ajouter une isolation").click();
  await page
    .getByLabel("Couche de l’opération")
    .selectOption({ label: "coupon-B_Cu.gbr" });
  await expect(page.getByLabel("Face d’usinage")).toHaveText("Dessous · B.Cu");
  await page.getByLabel("Transformation B.Cu").selectOption("mirror-x");
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await expect(page.getByRole("log")).toContainText(
    "contrôles logiciels réussis",
  );
  await expect(page.getByLabel("Rôle coupon-B_Cu.gbr")).toHaveValue("bottom");
});

test("P2 plaque brute et fixation bloquent un perçage", async ({ page }) => {
  await coupon(page);
  await page
    .getByLabel("Opération sélectionnée")
    .selectOption({ label: "Perçage Ø0.800 mm · coupon-PTH.drl" });
  await page.getByRole("button", { name: "Paramètres", exact: true }).click();
  await page
    .getByRole("button", { name: "Ajouter une zone interdite", exact: true })
    .click();
  await page.getByLabel("x de la zone Fixation 1").fill("17");
  await page.getByLabel("y de la zone Fixation 1").fill("17");
  await page.getByLabel("width de la zone Fixation 1").fill("2");
  await page.getByLabel("height de la zone Fixation 1").fill("2");
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Export bloqué");
  await expect(page.getByRole("alert")).toContainText("zone interdite");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await page.screenshot({ path: "reports/P2-stock-zones.png", fullPage: true });
});

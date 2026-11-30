import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import fs from "node:fs/promises";
const fixture = (name: string) => path.resolve("public/fixtures/p1", name);
const status = (page: Page) =>
  page.getByRole("status", { name: "État du calcul" });
async function demo(page: Page) {
  await page.goto("/?developer=1");
  await page.getByText("Outils techniques et exemples", { exact: true }).click();
  await page
    .getByRole("button", { name: "Charger la carte de démonstration" })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page.getByText("Paramètres avancés", { exact: true }).click();
}

test("P1 atelier français, quatre couches alignées et capture réelle", async ({
  page,
}) => {
  const localOrigin = new URL(test.info().project.use.baseURL!).origin;
  const errors: string[] = [],
    remote: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== localOrigin) remote.push(r.url());
  });
  await page.setViewportSize({ width: 1600, height: 1120 });
  await demo(page);
  await expect(
    page.getByText("CNC déconnectée", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".layer-item")).toHaveCount(4);
  await expect(page.getByTestId("board-dimensions")).toHaveText(
    "16.000 × 16.000 mm",
  );
  await expect(page.getByTestId("p1-collisions")).toHaveText("0");
  await expect(page.getByLabel("Rôle demo-B_Cu.gbr")).toHaveValue("bottom");
  await page
    .getByLabel("Largeur théorique de gravure", { exact: true })
    .check();
  await page.screenshot({ path: "reports/P1-desktop.png", fullPage: true });
  expect(errors).toEqual([]);
  expect(remote).toEqual([]);
});

test("P1 import simultané par glisser-déposer, visibilité et suppression", async ({
  page,
}) => {
  await page.goto("/");
  const sources = await Promise.all(
    [
      "demo-F_Cu.gbr",
      "demo-B_Cu.gbr",
      "demo-Edge_Cuts.gbr",
      "demo-PTH.drl",
    ].map(async (name) => ({
      name,
      text: await fs.readFile(fixture(name), "utf8"),
    })),
  );
  const data = await page.evaluateHandle((sources) => {
    const dt = new DataTransfer();
    for (const s of sources)
      dt.items.add(new File([s.text], s.name, { type: "text/plain" }));
    return dt;
  }, sources);
  await page.locator("main").dispatchEvent("drop", { dataTransfer: data });
  await expect(page.locator(".layer-item")).toHaveCount(4);
  await expect(
    page.getByRole("button", {
      name: "Calculer les trajectoires",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(page.getByTestId("board-dimensions")).toHaveText(
    "16.000 × 16.000 mm",
  );
  await page.getByLabel("Visibilité demo-B_Cu.gbr", { exact: true }).uncheck();
  await expect(
    page.getByLabel("Visibilité demo-B_Cu.gbr", { exact: true }),
  ).not.toBeChecked();
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page
    .getByRole("button", { name: "Supprimer demo-PTH.drl", exact: true })
    .click();
  await expect(page.locator(".layer-item")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
});

test("P1 importe un lot KiCad décimal avec Gerber Job et noms personnalisés", async ({
  page,
}) => {
  await page.goto("/");
  const copper = await fs.readFile(fixture("demo-F_Cu.gbr"), "utf8"),
    outline = await fs.readFile(fixture("demo-Edge_Cuts.gbr"), "utf8"),
    drill = [
      "M48",
      ";TYPE=PLATED",
      "METRIC",
      "T1C0.800",
      "%",
      "G90",
      "T1",
      "X5.000Y5.000",
      "X15.000Y5.000",
      "X5.000Y15.000",
      "X15.000Y15.000",
      "M30",
    ].join("\n"),
    job = JSON.stringify({
      Header: { GenerationSoftware: { Vendor: "KiCad" } },
      FilesAttributes: [
        {
          Path: "Cuivre_CNC.gbr",
          FileFunction: "Copper,L1,Top",
          FilePolarity: "Positive",
        },
        {
          Path: "Contour_CNC.gbr",
          FileFunction: "Profile,NP",
          FilePolarity: "Positive",
        },
      ],
    });
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles([
      {
        name: "Cuivre_CNC.gbr",
        mimeType: "text/plain",
        buffer: Buffer.from(copper),
      },
      {
        name: "Contour_CNC.gbr",
        mimeType: "text/plain",
        buffer: Buffer.from(outline),
      },
      {
        name: "Percages_CNC.drl",
        mimeType: "text/plain",
        buffer: Buffer.from(drill),
      },
      {
        name: "CAM_MIROIR-job.gbrjob",
        mimeType: "application/json",
        buffer: Buffer.from(job),
      },
    ]);
  await expect(page.locator(".layer-item")).toHaveCount(4);
  await expect(page.locator(".error-inline")).toHaveCount(0);
  await expect(page.getByLabel("Rôle Cuivre_CNC.gbr")).toHaveValue("top");
  await expect(page.getByLabel("Rôle Contour_CNC.gbr")).toHaveValue("outline");
  await expect(page.getByLabel("Rôle Percages_CNC.drl")).toHaveValue("drill");
  await expect(page.getByLabel("Rôle CAM_MIROIR-job.gbrjob")).toHaveValue(
    "job",
  );
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await expect(page.getByTestId("p1-collisions")).toHaveText("0");
});

test("P1 paramètres invalidants, simulation et rapport avant export", async ({
  page,
}) => {
  await demo(page);
  await page.getByLabel("Vitesse d’avance", { exact: true }).fill("150");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Vitesse de plongée", { exact: true }).fill("40");
  await page.getByLabel("Vitesse de broche", { exact: true }).fill("9000");
  await page.getByLabel("Hauteur de sécurité", { exact: true }).fill("3");
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page
    .getByLabel("Vitesse de simulation", { exact: true })
    .selectOption("4");
  await page
    .getByRole("button", { name: "Lire la simulation", exact: true })
    .click();
  await expect(page.getByTestId("simulation-progress")).not.toHaveText("0 %");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = await page.getByTestId("simulation-progress").textContent();
  await page.waitForTimeout(150);
  await expect(page.getByTestId("simulation-progress")).toHaveText(paused!);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Exporter le G-Code GRBL", exact: true })
    .click();
  const file = await download,
    text = await fs.readFile((await file.path())!, "utf8");
  expect(file.suggestedFilename()).toMatch(/\.nc$/);
  expect(text).toContain("ALE PCB Studio");
  expect(text).not.toContain("NOT VALIDATED FOR HARDWARE");
  expect(text).toContain("F150");
  expect(text).toContain("F40");
  expect(text).toContain("S9000");
});

test("P1 fichier projet et restauration complète après rechargement", async ({
  page,
}) => {
  await demo(page);
  await page
    .getByLabel("Nom du projet", { exact: true })
    .fill("Projet persistant P1");
  await page.getByLabel("Profondeur de gravure", { exact: true }).fill("0.12");
  await page.getByLabel("Visibilité demo-B_Cu.gbr", { exact: true }).uncheck();
  await page.getByLabel("Déplacements rapides", { exact: true }).check();
  const separator = page.getByRole("separator", {
    name: "Largeur du panneau projet",
  });
  await separator.focus();
  await page.keyboard.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "280");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Enregistrer le projet", exact: true }).click();
  const saved = await downloading;
  await page.reload();
  await page.getByRole("button", { name: "Ouvrir un projet", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ouvrir un fichier .ale-pcb.json", exact: true })).toBeVisible();
  await page.getByLabel("Importer une sauvegarde ALE", { exact: true }).setInputFiles((await saved.path())!);
  await expect(page.getByLabel("Nom du projet", { exact: true })).toHaveValue(
    "Projet persistant P1",
  );
  await expect(
    page.getByLabel("Profondeur de gravure", { exact: true }),
  ).toHaveValue("0.12");
  await expect(
    page.getByLabel("Visibilité demo-B_Cu.gbr", { exact: true }),
  ).not.toBeChecked();
  await expect(
    page.getByLabel("Déplacements rapides", { exact: true }),
  ).toBeChecked();
  await expect(separator).toHaveAttribute("aria-valuenow", "280");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
});

test("P1 bibliothèque créer modifier dupliquer supprimer et persister", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Bibliothèque d’outils", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Mes outils", exact: true })).toBeVisible();
  await expect(page.getByText("T01 · CncFraises PJ1D30EVOMAX", { exact: true })).toBeVisible();
  await expect(page.getByText("T02 · CncFraises FC2D1004FTEVO", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Modifier T01 · CncFraises PJ1D30EVOMAX", exact: true }).click();
  await expect(page.getByLabel("Outil · Profondeur expérimentale", { exact: true })).toHaveValue("0.11");
  await page.getByLabel("Outil · Profondeur expérimentale", { exact: true }).fill("0.07");
  await page.getByRole("button", { name: "Enregistrer l’outil", exact: true }).click();
  await page.getByRole("button", { name: "Modifier T02 · CncFraises FC2D1004FTEVO", exact: true }).click();
  await expect(page.locator(".tool-editor select")).toHaveValue("endmill");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await page
    .getByRole("button", { name: "Créer un outil", exact: true })
    .click();
  await page
    .getByLabel("Nom de l’outil", { exact: true })
    .fill("Pointe personnalisée");
  await page.getByLabel("Outil · Angle total", { exact: true }).fill("20");
  await page
    .getByRole("button", { name: "Enregistrer l’outil", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Modifier Pointe personnalisée",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Modifier Pointe personnalisée", exact: true })
    .click();
  await page
    .getByLabel("Outil · Diamètre de l’extrémité", { exact: true })
    .fill("0.15");
  await page
    .getByRole("button", { name: "Enregistrer l’outil", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Dupliquer Pointe personnalisée",
      exact: true,
    })
    .click();
  await page
    .getByLabel("Nom de l’outil", { exact: true })
    .fill("Copie à supprimer");
  await page
    .getByRole("button", { name: "Enregistrer l’outil", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Supprimer Copie à supprimer", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Modifier Copie à supprimer",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Bibliothèque d’outils", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Modifier Pointe personnalisée", exact: true })
    .click();
  await expect(
    page.getByLabel("Outil · Angle total", { exact: true }),
  ).toHaveValue("20");
  await expect(
    page.getByLabel("Outil · Diamètre de l’extrémité", { exact: true }),
  ).toHaveValue("0.15");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await page.getByRole("button", { name: "Modifier T01 · CncFraises PJ1D30EVOMAX", exact: true }).click();
  await expect(page.getByLabel("Outil · Profondeur expérimentale", { exact: true })).toHaveValue("0.07");
  await page.getByLabel("Outil · Profondeur expérimentale", { exact: true }).fill("0.11");
  await page.getByRole("button", { name: "Enregistrer l’outil", exact: true }).click();
  await page.getByRole("button", { name: "Modifier T01 · CncFraises PJ1D30EVOMAX", exact: true }).click();
  await page.locator(".tool-table").evaluate(el=>{el.scrollTop=0});
  await page.screenshot({ path: "reports/P1-tools.png", fullPage: true });
});

test("P1 projet portable, round-trip et rejet version future", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await demo(page);
  await page.getByLabel("Nom du projet", { exact: true }).fill("Transfert ALE");
  await page.getByLabel("Angle total", { exact: true }).fill("60");
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Enregistrer le projet", exact: true })
    .click();
  const saved = await downloading,
    content = await fs.readFile((await saved.path())!, "utf8");
  expect(saved.suggestedFilename()).toBe("Transfert-ALE.ale-pcb.json");
  const json = JSON.parse(content);
  expect(json.layers).toHaveLength(4);
  expect(json.tools.find((t: { id: string }) => t.id === "cncfraises-pj1d30evomax").angle).toBe(60);
  expect(json.gcode).toBeUndefined();
  await page
    .getByRole("button", { name: "Nouveau projet", exact: true })
    .click();
  await page.getByRole("button", { name: "Ouvrir un projet", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ouvrir un fichier .ale-pcb.json", exact: true })).toBeVisible();
  await page
    .getByLabel("Importer une sauvegarde ALE", { exact: true })
    .setInputFiles({
      name: "transfer.ale-pcb.json",
      mimeType: "application/json",
      buffer: Buffer.from(content),
    });
  await expect(page.getByLabel("Nom du projet", { exact: true })).toHaveValue(
    "Transfert ALE",
  );
  await expect(page.getByLabel("Angle total", { exact: true })).toHaveValue(
    "60",
  );
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Importer une sauvegarde ALE", { exact: true })
    .setInputFiles({
      name: "future.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...json, version: 999 })),
    });
  await expect(page.getByRole("log")).toContainText(
    "version de projet ALE non pris en charge",
  );
  await expect(page.getByLabel("Nom du projet", { exact: true })).toHaveValue(
    "Transfert ALE",
  );
});

test("P1 ambiguïtés explicites, collision inaccessible et export verrouillé", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles(path.resolve("public/fixtures/narrow-gap.gbr"));
  await expect(page.getByRole("alert")).toContainText("Une couche est ambiguë");
  await page
    .getByLabel("Rôle narrow-gap.gbr", { exact: true })
    .selectOption("top");
  await expect(
    page.getByRole("button", {
      name: "Calculer les trajectoires",
      exact: true,
    }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Export bloqué");
  await expect(page.getByRole("alert")).toContainText("zone(s) inaccessible(s) ou espacement(s) insuffisant(s)");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: "reports/P1-geometry-warning.png",
    fullPage: true,
  });
});

test("P1 zoom ancré, déplacement, mesure métrique et panneaux redimensionnables", async ({
  page,
}) => {
  await demo(page);
  const stage = page.getByTestId("pcb-stage"),
    box = (await stage.boundingBox())!;
  const scaleBefore = await page.getByTestId("zoom-scale").textContent();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -250);
  await expect(page.getByTestId("zoom-scale")).not.toHaveText(scaleBefore!);
  const before = await page.getByTestId("cursor").textContent();
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 40,
    box.y + box.height / 2 + 20,
  );
  await page.mouse.up();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("cursor")).not.toHaveText(before!);
  await page
    .getByRole("button", { name: "Mesurer une distance", exact: true })
    .click();
  const scale = parseFloat(
    (await page.getByTestId("zoom-scale").textContent())!,
  );
  await page.mouse.click(box.x + 100, box.y + 100);
  await page.mouse.click(box.x + 200, box.y + 100);
  const measure = await page.getByTestId("measurement").textContent();
  expect(Number(/Distance : ([\d.]+)/.exec(measure!)![1])).toBeCloseTo(
    100 / scale,
    1,
  );
  const separator = page.getByRole("separator", {
    name: "Largeur du panneau paramètres",
  });
  const initial = Number(await separator.getAttribute("aria-valuenow"));
  const sep = (await separator.boundingBox())!;
  await page.mouse.move(sep.x + 2, sep.y + 100);
  await page.mouse.down();
  await page.mouse.move(sep.x - 35, sep.y + 100);
  await page.mouse.up();
  expect(Number(await separator.getAttribute("aria-valuenow"))).toBeGreaterThan(
    initial,
  );
  await expect(page.getByTestId("board-dimensions")).toHaveText(
    "16.000 × 16.000 mm",
  );
});

test("P1 source remplacée invalide le résultat et masque les outils incompatibles", async ({
  page,
}) => {
  await demo(page);
  const text = (await fs.readFile(fixture("demo-F_Cu.gbr"), "utf8")).replace(
    "%ADD10C,2*%",
    "%ADD10C,2.2*%",
  );
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles({
      name: "demo-F_Cu.gbr",
      mimeType: "text/plain",
      buffer: Buffer.from(text),
    });
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".layer-item")).toHaveCount(4);
  await expect(
    page.getByRole("button", {
      name: "Calculer les trajectoires",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    page
      .getByLabel("Outil d’usinage", { exact: true })
      .locator('option[value="endmill1"]'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
});

test("sélectionne T01 sur un Gerber utilisateur importé seul et invalide le calcul", async ({
  page,
}) => {
  await page.goto("/");
  const gerber = await fs.readFile(fixture("demo-F_Cu.gbr"));
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles({
      name: "Mon-vrai-circuit-F_Cu.gbr",
      mimeType: "text/plain",
      buffer: gerber,
    });
  await page.getByText("Paramètres avancés", { exact: true }).click();

  const toolSelector = page.getByLabel("Outil d’usinage", { exact: true });
  await expect(page.getByLabel("Face d’usinage", { exact: true })).toHaveText(
    "Dessus · F.Cu",
  );
  await expect(page.getByLabel("Transformation B.Cu")).toHaveCount(0);
  await expect(toolSelector).toHaveValue("cncfraises-pj1d30evomax");
  await expect(page.getByTestId("selected-operation-tool")).toContainText(
    "PJ1D30EVOMAX",
  );
  await expect(page.getByTestId("selected-operation-tool")).toContainText(
    "Référence : PJ1D30EVOMAX",
  );
  await expect(page.getByLabel("Angle total", { exact: true })).toHaveValue("30");
  await expect(
    page.getByLabel("Diamètre de l’extrémité", { exact: true }),
  ).toHaveValue("0.1");
  await expect(page.getByLabel("Profondeur de gravure", { exact: true })).toHaveValue("0.11");
  await expect(page.getByLabel("Vitesse d’avance", { exact: true })).toHaveValue("100");
  await expect(page.getByLabel("Vitesse de plongée", { exact: true })).toHaveValue("30");

  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page.getByLabel("Vitesse d’avance", { exact: true }).fill("95");
  await expect(status(page)).toHaveText("Trajectoires à recalculer");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();

  await expect(
    toolSelector.locator('option[value="cncfraises-fc2d1004ftevo"]'),
  ).toHaveCount(0);
  await expect(toolSelector.locator('option[value^="drill"]')).toHaveCount(0);
});

test("crée directement l’isolation d’un unique Gerber B.Cu et explicite ses trois vues", async ({
  page,
}) => {
  await page.goto("/");
  const gerber = await fs.readFile(fixture("demo-F_Cu.gbr"));
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles({
      name: "Mon-circuit-B_Cu.gbr",
      mimeType: "text/plain",
      buffer: gerber,
    });
  await page.getByText("Paramètres avancés", { exact: true }).click();

  await expect(page.locator(".operation-list > div")).toHaveCount(1);
  await expect(page.getByLabel("Couche de l’opération")).toHaveValue(/.+/);
  await expect(page.getByLabel("Face d’usinage", { exact: true })).toHaveText(
    "Dessous · B.Cu",
  );
  await expect(page.getByLabel("Transformation B.Cu")).toHaveValue("none");
  await expect(page.getByTestId("effective-transform")).toContainText(
    "Aucune transformation",
  );
  await expect(page.getByText(/Gerber B.Cu standard/)).toBeVisible();

  await page.getByLabel("Vue géométrique").selectOption("source");
  await expect(page.getByTestId("view-transformation")).toContainText(
    "coordonnées du fichier Gerber",
  );
  await page.getByLabel("Transformation B.Cu").selectOption("mirror-x");
  await page.getByLabel("Vue géométrique").selectOption("physical");
  await expect(page.getByTestId("view-transformation")).toContainText(
    "Vue physique côté cuivre",
  );
  await expect(page.getByTestId("view-transformation")).toContainText(
    "gauche/droite",
  );
  await page.getByLabel("Vue géométrique").selectOption("machining");
  await expect(page.getByTestId("view-transformation")).toContainText(
    "Vue d’usinage et G-Code",
  );
  await page
    .getByRole("button", { name: "Calculer les trajectoires", exact: true })
    .click();
  await expect(status(page)).toHaveText("Calcul vérifié");
  await page.getByLabel("Transformation B.Cu").selectOption("mirror-y");
  await expect(status(page)).toHaveText("Trajectoires à recalculer");
  await expect(
    page.getByRole("button", { name: "Exporter le G-Code GRBL", exact: true }),
  ).toBeDisabled();
});

test("un Gerber renommé crée son isolation dès que son rôle B.Cu est identifié", async ({
  page,
}) => {
  await page.goto("/");
  const gerber = await fs.readFile(fixture("demo-F_Cu.gbr"));
  await page
    .getByLabel("Importer Gerber et Excellon", { exact: true })
    .setInputFiles({
      name: "Cuivre_CNC.gbr",
      mimeType: "text/plain",
      buffer: gerber,
    });
  await expect(page.getByLabel("Rôle Cuivre_CNC.gbr")).toHaveValue("unknown");
  await expect(page.locator(".operation-list > div")).toHaveCount(0);
  await page.getByLabel("Rôle Cuivre_CNC.gbr").selectOption("bottom");
  await expect(page.locator(".operation-list > div")).toHaveCount(1);
  await page.getByText("Paramètres avancés", { exact: true }).click();
  await expect(page.getByLabel("Face d’usinage", { exact: true })).toHaveText(
    "Dessous · B.Cu",
  );
  await expect(page.getByLabel("Couche de l’opération")).toHaveValue(/.+/);
});

test("importe Edge.Cuts comme référence sans créer de découpe dans la fabrication", async ({ page }) => {
  await page.goto("/");
  const p2 = (name: string) => path.resolve("public/fixtures/p2", name);
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles([
    { name: "Cuivre_CNC.gbr", mimeType: "text/plain", buffer: await fs.readFile(p2("coupon-B_Cu.gbr")) },
    { name: "Percages_CNC-PTH.drl", mimeType: "text/plain", buffer: await fs.readFile(p2("coupon-PTH.drl")) },
    { name: "Percages_CNC-NPTH.drl", mimeType: "text/plain", buffer: await fs.readFile(p2("coupon-NPTH.drl")) },
    { name: "Carte-Edge_Cuts.gbr", mimeType: "text/plain", buffer: await fs.readFile(p2("coupon-Edge_Cuts.gbr")) },
  ]);
  await page.getByLabel("Rôle Cuivre_CNC.gbr").selectOption("bottom");
  await page.getByRole("button", { name: "Préparer la gravure et les perçages", exact: true }).click();
  await expect(page.locator(".operation-list > div")).toHaveCount(5, { timeout: 20_000 });
  const operations = page.locator(".operation-list > div");
  await expect(operations.nth(0)).toContainText("Isolation");
  await expect(operations.nth(1)).toContainText("Perçage PTH");
  await expect(operations.nth(4)).toContainText("Perçage NPTH");
  await expect(operations).not.toContainText(["Découpe"]);
  await expect(page.getByLabel("Rôle Carte-Edge_Cuts.gbr")).toHaveValue("outline");
  await expect(page.getByLabel("Type de nouvelle opération").locator('option[value="cutout"]')).toHaveCount(0);
  await expect(operations.nth(0)).toContainText(/trajectoire.*prête/);
  await expect(operations.nth(1)).toContainText(/trou.*prête/);
});

test("P1 calcul local sans origines distantes, interface étroite sans débordement", async ({
  page,
  context,
}) => {
  const localOrigin = new URL(test.info().project.use.baseURL!).origin;
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === localOrigin
      ? route.continue()
      : route.abort(),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await expect(
    page.getByRole("button", { name: /connecter|palper|démarrer la broche/i }),
  ).toHaveCount(0);
});

test("P1 le fichier projet s’enregistre même si IndexedDB est indisponible", async ({ page }) => {
  await demo(page);
  await page.getByLabel("Nom du projet", { exact: true }).fill("Projet hors base locale");
  await page.evaluate(() => {
    indexedDB.open = () => { throw new DOMException("Base de test indisponible"); };
  });
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Enregistrer le projet", exact: true }).click();
  expect((await downloading).suggestedFilename()).toBe("Projet-hors-base-locale.ale-pcb.json");
});


test("la bibliothèque expose les forets courants et accepte un diamètre libre", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Bibliothèque d’outils", exact: true }).click();
  for (const diameter of ["0,9", "1", "1,1", "2,2"]) {
    await expect(page.getByRole("button", { name: `Modifier Foret PCB Ø${diameter} mm`, exact: true })).toBeAttached();
  }
  await page.getByLabel("Diamètre du foret à ajouter").fill("0,35");
  await page.getByRole("button", { name: "Ajouter ou modifier ce foret", exact: true }).click();
  await expect(page.getByLabel("Nom de l’outil", { exact: true })).toHaveValue("Foret PCB Ø0,35 mm");
  await page.getByRole("button", { name: "Enregistrer l’outil", exact: true }).click();
  await expect(page.getByRole("button", { name: "Modifier Foret PCB Ø0,35 mm", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Bibliothèque d’outils", exact: true }).click();
  await expect(page.getByRole("button", { name: "Modifier Foret PCB Ø0,35 mm", exact: true })).toBeAttached();
});

test("l’Excellon crée le foret exact pour chaque diamètre intermédiaire", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Importer Gerber et Excellon", { exact: true }).setInputFiles({
    name: "Diametres-libres.drl", mimeType: "text/plain",
    buffer: Buffer.from("M48\nMETRIC,TZ\nT01C0.35\nT02C4.25\n%\nT01\nX10.0Y10.0\nT02\nX20.0Y20.0\nM30\n"),
  });
  await expect(page.locator(".operation-list > div")).toHaveCount(2);
  await expect(page.getByTestId("selected-operation-tool")).toContainText("Foret PCB Ø0,35 mm");
  await page.getByRole("button", { name: /Sélectionner Perçage.*Ø4\.250/ }).click();
  await page.getByRole("button", { name: "Calculer les trajectoires", exact: true }).click();
  await expect(page.getByTestId("selected-operation-tool")).toContainText("Foret PCB Ø4,25 mm");
  await expect(status(page)).toHaveText("Calcul vérifié");
});

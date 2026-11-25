import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, platform } from "node:os";
import {
  calculateManufacturingPackage,
  calculateWorkshop,
  importLayers,
  parseLayer,
} from "../src/cam/workshop-adapter";
import { detectKinds } from "../src/project/detection";
import {
  createOperation,
  newProject,
  type Layer,
  type OperationKind,
  type Project,
} from "../src/project/model";

const fixtureNames = [
  "coupon-F_Cu.gbr",
  "coupon-B_Cu.gbr",
  "coupon-Edge_Cuts.gbr",
  "coupon-PTH.drl",
  "coupon-NPTH.drl",
  "coupon-job.gbrjob",
];
const readFixture = (name: string) =>
  readFileSync(`public/fixtures/p2/${name}`, "utf8");

function coupon(): Project {
  const project = newProject();
  const sources = fixtureNames.map((name) => ({ name, text: readFixture(name) }));
  const kinds = detectKinds(sources);
  project.name = "Coupon asymétrique P2";
  project.layers = sources.map((source, index) => ({
    ...source,
    id: `p2-${index}`,
    kind: kinds.get(source.name)!,
    visible: true,
  }));
  project.manufacturing = {
    ...project.manufacturing,
    stockConfigured: true,
    stockWidth: 90,
    stockHeight: 70,
    stockThickness: 1.6,
    copperThickness: 0.035,
  };
  assert.deepEqual(importLayers(project.layers).issues, []);
  return project;
}

function add(
  project: Project,
  kind: OperationKind,
  layerKind: Layer["kind"],
  targetDiameter?: number,
) {
  const layer = project.layers.find((candidate) => candidate.kind === layerKind);
  assert(layer);
  const operation = createOperation(layer, project.tools, kind, targetDiameter);
  project.operations.push(operation);
  return operation;
}

rmSync("reports/p2/gcode", { recursive: true, force: true });
mkdirSync("reports/p2/gcode", { recursive: true });
const p1Commit = execFileSync("git", ["rev-parse", "alp-p1-validated^{}"], {
  encoding: "utf8",
}).trim();
const p1Package = JSON.parse(
  execFileSync("git", ["show", "alp-p1-validated:package.json"], {
    encoding: "utf8",
  }),
);
const currentPackage = JSON.parse(readFileSync("package.json", "utf8"));
assert.deepEqual(currentPackage.dependencies, p1Package.dependencies);
assert.deepEqual(currentPackage.devDependencies, p1Package.devDependencies);
assert.equal(
  createHash("sha256").update(readFileSync("package-lock.json")).digest("hex"),
  createHash("sha256")
    .update(execFileSync("git", ["show", "alp-p1-validated:package-lock.json"]))
    .digest("hex"),
);

const project = coupon();
const isolation = add(project, "isolation", "top");
isolation.params.width = 0.2;
for (const diameter of [0.8, 1, 1.2]) {
  const drilling = add(project, "drill", "drill", diameter);
  drilling.params.depth = 1.7;
}
const npth = project.layers.find((layer) => layer.name === "coupon-NPTH.drl")!;
const npthDrilling = createOperation(npth, project.tools, "drill", 3.2);
npthDrilling.params.depth = 1.7;
project.operations.push(npthDrilling);
const cutout = add(project, "cutout", "outline");
cutout.params.depth = 1.7;
cutout.params.stepDown = 0.5;
cutout.params.tabCount = 4;
cutout.params.tabWidth = 3;
cutout.params.tabHeight = 0.4;

const results = project.operations.map((operation) => {
  const result = calculateWorkshop(project, operation.id);
  assert(result.cam.exportAllowed, result.cam.warnings.join("; "));
  return {
    operation: operation.name,
    kind: operation.kind,
    tool: project.tools.find((tool) => tool.id === operation.toolId)?.name,
    passes: result.passes,
    movements: result.cam.analysis.segments.length,
    minZ: result.cam.analysis.minZ,
    lengthMm: result.length,
    estimatedSeconds: result.estimatedSeconds,
    collisions: result.cam.clearance.collisions,
    removedProtectedCopperMm2: result.removedArea,
    report: result.geometryReport,
  };
});

const mirrorProject = coupon();
const bottom = mirrorProject.layers.find((layer) => layer.kind === "bottom")!;
const rawBottom = parseLayer(bottom);
const mirroredOperation = add(mirrorProject, "isolation", "bottom");
mirroredOperation.side = "bottom";
mirrorProject.manufacturing.bottomTransform = "mirror-x";
const mirrored = calculateWorkshop(mirrorProject, mirroredOperation.id);
assert(mirrored.cam.exportAllowed);
assert.equal(bottom.text, readFixture("coupon-B_Cu.gbr"));

const bundle = calculateManufacturingPackage(project);
for (const program of bundle.programs)
  writeFileSync(`reports/p2/gcode/${program.fileName}`, program.gcode);
writeFileSync("reports/p2/RAPPORT_CONTROLE.md", bundle.report + "\n");
writeFileSync("reports/p2/LISTE_OUTILS.csv", bundle.toolList + "\n");

const unit = JSON.parse(readFileSync("reports/unit-results.json", "utf8"));
const browser = JSON.parse(readFileSync("reports/browser-results.json", "utf8"));
const browserDev = JSON.parse(
  readFileSync("reports/browser-dev-results.json", "utf8"),
);
assert.equal(unit.numFailedTests, 0);
assert.equal(browser.stats.unexpected, 0);
assert.equal(browserDev.stats.unexpected, 0);

const result = {
  phase: "P2",
  date: "2026-11-25",
  executedAt: new Date().toISOString(),
  baselineCommit: p1Commit,
  baselineTag: "alp-p1-validated",
  environment: {
    node: process.version,
    os: platform(),
    architecture: arch(),
    cpu: cpus()[0]?.model,
  },
  dependenciesUnchanged: true,
  lockfileUnchanged: true,
  hardwareValidated: false,
  tests: {
    unitPassed: unit.numPassedTests,
    browserProductionPassed: browser.stats.expected,
    browserDevelopmentPassed: browserDev.stats.expected,
  },
  sourceOutlineMm: { minX: 10, minY: 10, maxX: 70, maxY: 50 },
  mirroredBottomBoundsMm: mirrored.cam.board.bounds,
  sourceBottomBoundsMm: rawBottom.bounds,
  operations: results,
  programs: bundle.programs.map((program) => ({
    fileName: program.fileName,
    kind: program.kind,
    side: program.side,
    tool: program.toolName,
  })),
};
writeFileSync("reports/p2/results.json", JSON.stringify(result, null, 2) + "\n");
writeFileSync(
  "reports/P2_GEOMETRY_RESULTS.md",
  `# Résultats géométriques P2\n\nExécution : ${result.executedAt}. Référence P1 : \`${p1Commit}\`, tag \`alp-p1-validated\`. Qualification purement logicielle ; aucun accès CNC et aucune validation matérielle.\n\n| Opération | Type | Outil | Passes | Mouvements | Z min (mm) | Longueur 3D (mm) | Collisions | Cuivre protégé retiré (mm²) |\n| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |\n${results
    .map(
      (entry) =>
        `| ${entry.operation} | ${entry.kind} | ${entry.tool} | ${entry.passes} | ${entry.movements} | ${entry.minZ.toFixed(3)} | ${entry.lengthMm.toFixed(3)} | ${entry.collisions} | ${entry.removedProtectedCopperMm2.toFixed(6)} |`,
    )
    .join("\n")}\n\n## Transformations et dimensions\n\n- Contour source : 60.000 × 40.000 mm, bornes X 10.000–70.000 et Y 10.000–50.000 mm.\n- Découpe extérieure compensée par la fraise Ø1.000 mm : borne attendue X 9.500–70.500 mm, contrôlée par test automatisé.\n- Découpe à 1.700 mm en quatre profondeurs maximales de 0.500 mm, avec quatre attaches extérieures.\n- B.Cu est miroir uniquement sur demande autour de X=40.000 mm ; ses bornes X deviennent ${(mirrored.cam.board.bounds.minX).toFixed(4)}–${(mirrored.cam.board.bounds.maxX).toFixed(4)} mm. Le texte source reste byte-identique en mémoire.\n- Perçages PTH groupés et exportés séparément en Ø0.800, Ø1.000 et Ø1.200 mm ; NPTH en Ø3.200 mm. Aucun G81/G83 n’est émis.\n- Les zones interdites sont dilatées du rayon de l’outil avant le test d’intersection.\n\n## Contrôles\n\nLes ${bundle.programs.length} programmes sont analysés avec le vérificateur G-Code ALE indépendant du postprocesseur. Les collisions avec le cuivre protégé, les bornes de plaque, les fixations, les profondeurs et le sous-ensemble GRBL sont bloquants. Les mesures n’intègrent ni faux-rond, ni flexion, ni tolérance de foret, ni accélération GRBL et ne valent pas qualification de fabrication.\n`,
);

console.log(
  JSON.stringify(
    {
      baseline: p1Commit,
      tests: result.tests,
      operations: results.length,
      programs: bundle.programs.length,
      dependenciesUnchanged: true,
      lockfileUnchanged: true,
    },
    null,
    2,
  ),
);

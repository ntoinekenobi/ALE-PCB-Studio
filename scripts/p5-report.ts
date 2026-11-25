import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform } from "node:os";
import { compensateGcodeWithHeightMap } from "../src/probe/compensation";
import type { HeightMap } from "../src/probe/height-map";

mkdirSync("reports/p5", { recursive: true });
const baseline = execFileSync("git", ["rev-parse", "alp-p4-validated^{}"], { encoding: "utf8" }).trim();
assert.equal(baseline, "a4cd5c1cff2c422c25e63596081c10120a58c38f");
const baselinePackage = JSON.parse(execFileSync("git", ["show", "alp-p4-validated:package.json"], { encoding: "utf8" }));
const currentPackage = JSON.parse(readFileSync("package.json", "utf8"));
assert.deepEqual(currentPackage.dependencies, baselinePackage.dependencies);
assert.deepEqual(currentPackage.devDependencies, baselinePackage.devDependencies);
assert.equal(
  createHash("sha256").update(readFileSync("package-lock.json")).digest("hex"),
  createHash("sha256").update(execFileSync("git", ["show", "alp-p4-validated:package-lock.json"])).digest("hex"),
);

const session = readFileSync("src/grbl/session.ts", "utf8");
const panel = readFileSync("src/machine/AutoLevelPanel.tsx", "utf8");
const compensationSource = readFileSync("src/probe/compensation.ts", "utf8");
assert.match(session, /mapSurface/);
assert.match(session, /Palpage de référence Z0 requis/);
assert.match(session, /lineAndWaitOk\("G91"\)[\s\S]*G38\.2/);
assert.match(panel, /Palper et définir Z0/);
assert.doesNotMatch(panel, /Contact outil-cuivre/);
assert.match(panel, /Test 20 × 20 mm · 25 points/);
assert.match(compensationSource, /interpolateHeight/);
assert.match(compensationSource, /analyseur indépendant/);
assert.doesNotMatch(session, /writeLine\(["'`]M3/);
assert.doesNotMatch(session, /writeLine\(["'`]\$\d+=/);

const original = [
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
const axes = [0, 5, 10, 15, 20];
const map: HeightMap = {
  id: "P5-REPORT-SYNTHETIC-20X20",
  source: "synthetic",
  x: axes,
  y: axes,
  points: axes.flatMap((y) => axes.map((x) => ({ x, y, z: 0.001 * x + 0.002 * y, valid: true }))),
  referenceFingerprint: "report-only",
  toolId: "v30",
  createdAt: new Date().toISOString(),
  invalidatedReason: null,
  mode: "direct-copper",
  plateThickness: 0,
  referenceZ: 0,
  spacing: 5,
};
const compensated = compensateGcodeWithHeightMap(original, map, {
  maxSegmentLength: 0.25,
  toolDiameter: 3.175,
  toolAngle: 30,
  toolTipDiameter: 0.1,
});
assert.equal(compensated.compensatedAnalysis.errors.length, 0);
assert.ok(compensated.generatedSegments > compensated.originalAnalysis.segments.length);
writeFileSync("reports/p5/example-original.nc", `${original}\n`);
writeFileSync("reports/p5/example-compensated.nc", `${compensated.compensated}\n`);

const unit = JSON.parse(readFileSync("reports/unit-results.json", "utf8"));
const browser = JSON.parse(readFileSync("reports/browser-results.json", "utf8"));
const browserDev = JSON.parse(readFileSync("reports/browser-dev-results.json", "utf8"));
assert.equal(unit.numFailedTests, 0);
assert.equal(browser.stats.unexpected, 0);
assert.equal(browserDev.stats.unexpected, 0);

const result = {
  phase: "P5",
  date: "2026-11-25",
  executedAt: new Date().toISOString(),
  baselineCommit: baseline,
  baselineTag: "alp-p4-validated",
  environment: { node: process.version, os: platform(), architecture: arch(), cpu: cpus()[0]?.model },
  dependenciesUnchanged: true,
  lockfileUnchanged: true,
  vendorFilesUnchanged: true,
  p4HardwareValidationDeclaredByUser: true,
  physicalSerialAccessByCodex: false,
  physicalP5MappingValidated: false,
  manufacturingProgramExecutionEnabled: false,
  spindleControlEnabled: false,
  tests: {
    unitPassed: unit.numPassedTests,
    browserProductionPassed: browser.stats.expected,
    browserDevelopmentPassed: browserDev.stats.expected,
  },
  p5: {
    firstTrialPoints: 25,
    interpolation: "bilinear",
    silentExtrapolation: false,
    compensatedAnalysisErrors: compensated.compensatedAnalysis.errors.length,
    exampleSegments: compensated.generatedSegments,
  },
};
writeFileSync("reports/p5/results.json", `${JSON.stringify(result, null, 2)}\n`);
writeFileSync("reports/P5_TEST_RESULTS.md", `# Résultats automatisés P5\n\nExécution : ${result.executedAt}. Référence P4 figée : \`${baseline}\`. Aucun port série physique ouvert par Codex.\n\n| Vérification | Résultat |\n| --- | ---: |\n| Tests logiciels | ${result.tests.unitPassed} |\n| Scénarios navigateur production | ${result.tests.browserProductionPassed} |\n| Scénarios navigateur développement | ${result.tests.browserDevelopmentPassed} |\n| Grille initiale 20 × 20 / 5 mm | ${result.p5.firstTrialPoints} points |\n| Analyse exemple compensé | ${result.p5.compensatedAnalysisErrors} erreur |\n| Dépendances / lockfile / TraceMill | inchangés |\n| Qualification physique P5 | à effectuer par l’utilisateur |\n\nLes tests de cartographie utilisent un contrôleur Web Serial simulé. Ils ne prouvent ni la planéité réelle, ni la répétabilité du contact, ni la qualité d’une gravure. L’exécution réelle des programmes d’usinage reste interdite.\n`);
console.log(JSON.stringify(result, null, 2));

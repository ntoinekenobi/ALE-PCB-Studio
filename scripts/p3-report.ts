import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform } from "node:os";
import { analyzeGcodeProgram } from "../src/gcode/analyzer";
import { cloneAleProfile, cloneGenericProfile } from "../src/machine/profile";
import { GrblSession } from "../src/grbl/session";
import { VirtualGrblTransport, type VirtualGrblFaults } from "../src/grbl/virtual";

mkdirSync("reports/p3", { recursive: true });
const baseline = execFileSync("git", ["rev-parse", "alp-p2-validated^{}"], { encoding: "utf8" }).trim(),
  baselinePackage = JSON.parse(execFileSync("git", ["show", "alp-p2-validated:package.json"], { encoding: "utf8" })),
  currentPackage = JSON.parse(readFileSync("package.json", "utf8"));
assert.deepEqual(currentPackage.dependencies, baselinePackage.dependencies);
assert.deepEqual(currentPackage.devDependencies, baselinePackage.devDependencies);
assert.equal(
  createHash("sha256").update(readFileSync("package-lock.json")).digest("hex"),
  createHash("sha256").update(execFileSync("git", ["show", "alp-p2-validated:package-lock.json"])).digest("hex"),
);

const programs = [
  ["01-isolation-coupon-f-cu-gbr-T1-SIMULATION-NON-VALIDE.nc", 3.175],
  ["02-percage-0-800-mm-coupon-pth-drl-T2-SIMULATION-NON-VALIDE.nc", 0.8],
  ["03-percage-1-000-mm-coupon-pth-drl-T3-SIMULATION-NON-VALIDE.nc", 1],
  ["04-percage-1-200-mm-coupon-pth-drl-T4-SIMULATION-NON-VALIDE.nc", 1.2],
  ["05-percage-3-200-mm-coupon-npth-drl-T5-SIMULATION-NON-VALIDE.nc", 3.2],
  ["06-decoupe-coupon-edge-cuts-gbr-T6-SIMULATION-NON-VALIDE.nc", 1],
] as const;
const machine = cloneGenericProfile(),
  aleMachine = cloneAleProfile();
assert.equal(aleMachine.name, "ALE CNC 3018");
assert.equal(aleMachine.limitSwitches, false);
assert.equal(aleMachine.homingAvailable, false);
assert.equal(aleMachine.probePlateThickness, 0.8);
assert.equal(aleMachine.travelX, null);
assert.equal(aleMachine.maxFeedXY, null);
assert.equal(aleMachine.firmware, null);
const analyzed = programs.map(([name, toolDiameter]) => {
  const text = readFileSync(`reports/p2/gcode/${name}`, "utf8"),
    report = analyzeGcodeProgram(text, { policy: "external", machine, toolDiameter });
  assert.equal(report.errors.length, 0, `${name}: ${report.errors.map((item) => item.message).join("; ")}`);
  return {
    name,
    toolDiameter,
    sourceBytes: new TextEncoder().encode(text).length,
    lines: report.lines,
    states: report.states.length,
    segments: report.segments.length,
    minZ: report.minZ,
    maxZ: report.maxZ,
    cutLengthMm: report.cutLength,
    estimatedSeconds: report.estimatedSeconds,
    errors: report.errors.length,
    warnings: report.warnings.length,
  };
});

const external = ["external-arcs.ngc", "relative-inch.nc", "invalid-cycle.tap"].map((name) => {
  const text = readFileSync(`public/fixtures/p3/${name}`, "utf8"),
    report = analyzeGcodeProgram(text, { policy: "external", machine, toolDiameter: 1 });
  return {
    name,
    sourceSha256: createHash("sha256").update(text).digest("hex"),
    segments: report.segments.length,
    errors: report.errors.map((item) => item.code),
    warnings: report.warnings.map((item) => item.code),
  };
});
assert.equal(external[0].errors.length, 0);
assert.equal(external[1].errors.length, 0);
assert(external[2].errors.includes("UNSUPPORTED_G"));

const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
async function failureScenario(name: string, faults: VirtualGrblFaults, action?: "pause" | "reset") {
  const transport = new VirtualGrblTransport({ responseDelayMs: 5, fragmentSize: 3, ...faults }),
    session = new GrblSession(transport, machine);
  await session.connect();
  session.load("G21\nG90\nG94\nG17\nG0 Z5\nG0 X1\nG0 X2\nM30");
  await session.start();
  if (action === "pause") {
    await session.pause();
    assert.equal(session.snapshot().state, "Hold");
    await session.resume();
  }
  if (action === "reset") await session.reset();
  await wait(80);
  const snapshot = session.snapshot();
  session.dispose();
  return {
    name,
    finalState: snapshot.state,
    completed: snapshot.completed,
    total: snapshot.total,
    requiresReload: snapshot.requiresReload,
    bufferPeakBounded: snapshot.bufferUsed <= snapshot.bufferSize,
    logTail: snapshot.log.slice(-8).map((entry) => `${entry.direction} ${entry.text}`),
  };
}
const failures = [
  await failureScenario("nominal-fragmenté", {}),
  await failureScenario("pause-reprise-explicite", {}, "pause"),
  await failureScenario("erreur-commande", { errorOnLine: 6 }),
  await failureScenario("alarme-mouvement", { alarmOnLine: 6 }),
  await failureScenario("déconnexion-programme", { disconnectOnLine: 6 }),
  await failureScenario("reset-programme", {}, "reset"),
];
assert(failures.find((item) => item.name === "déconnexion-programme")?.requiresReload);
assert(failures.find((item) => item.name === "reset-programme")?.requiresReload);

const unit = JSON.parse(readFileSync("reports/unit-results.json", "utf8")),
  browser = JSON.parse(readFileSync("reports/browser-results.json", "utf8")),
  browserDev = JSON.parse(readFileSync("reports/browser-dev-results.json", "utf8"));
assert.equal(unit.numFailedTests, 0);
assert.equal(browser.stats.unexpected, 0);
assert.equal(browserDev.stats.unexpected, 0);
const result = {
  phase: "P3",
  date: "2026-11-25",
  executedAt: new Date().toISOString(),
  baselineCommit: baseline,
  baselineTag: "alp-p2-validated",
  environment: { node: process.version, os: platform(), architecture: arch(), cpu: cpus()[0]?.model },
  dependenciesUnchanged: true,
  lockfileUnchanged: true,
  vendorFilesUnchanged: true,
  hardwareValidated: false,
  serialImplementationPresent: false,
  tests: {
    unitPassed: unit.numPassedTests,
    browserProductionPassed: browser.stats.expected,
    browserDevelopmentPassed: browserDev.stats.expected,
  },
  machineProfile: machine,
  realMachineProfile: aleMachine,
  programs: analyzed,
  external,
  failureScenarios: failures,
};
writeFileSync("reports/p3/results.json", JSON.stringify(result, null, 2) + "\n");
writeFileSync(
  "reports/P3_GCODE_RESULTS.md",
  `# Résultats de qualification G-Code P3\n\nExécution : ${result.executedAt}. Référence P2 : \`${baseline}\`. Analyse indépendante du générateur CAM ; aucune validation matérielle.\n\n| Programme | Outil (mm) | Lignes | États | Segments | Z min/max (mm) | Coupe (mm) | Temps théorique (s) | Erreurs |\n| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |\n${analyzed.map((item) => `| ${item.name} | ${item.toolDiameter.toFixed(3)} | ${item.lines} | ${item.states} | ${item.segments} | ${item.minZ.toFixed(3)} / ${item.maxZ.toFixed(3)} | ${item.cutLengthMm.toFixed(3)} | ${item.estimatedSeconds.toFixed(2)} | ${item.errors} |`).join("\n")}\n\nLes arcs externes sont segmentés avec une flèche cible de 0,02 mm. Les temps divisent les longueurs par les avances et les rapides du profil ; l’accélération, la latence et la cinématique physique ne sont pas simulées.\n`,
);
writeFileSync(
  "reports/P3_FAILURE_SCENARIOS.md",
  `# Scénarios de défaillance GRBL virtuels\n\nTransport virtuel uniquement. Ces scénarios ne prouvent aucun comportement du contrôleur physique.\n\n| Scénario | État final | Lignes acquittées | Rechargement requis | Buffer borné |\n| --- | --- | ---: | --- | --- |\n${failures.map((item) => `| ${item.name} | ${item.finalState} | ${item.completed}/${item.total} | ${item.requiresReload ? "oui" : "non"} | ${item.bufferPeakBounded ? "oui" : "non"} |`).join("\n")}\n\nAprès déconnexion, reset, erreur ou alarme, aucune reprise automatique n’est autorisée. Pause/hold et interruption logicielle ne sont pas des arrêts d’urgence physiques. Les journaux détaillés sont dans [p3/results.json](p3/results.json).\n`,
);
console.log(JSON.stringify({ baseline, tests: result.tests, programs: analyzed.length, failures: failures.length, dependenciesUnchanged: true }, null, 2));

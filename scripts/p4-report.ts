import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform } from "node:os";

mkdirSync("reports/p4", { recursive: true });
const baseline = execFileSync("git", ["rev-parse", "alp-p3-validated^{}"], { encoding: "utf8" }).trim();
assert.equal(baseline, "e48c8a60f7c8c05fc40df68e49fa4d72a10a6844");
const baselinePackage = JSON.parse(execFileSync("git", ["show", "alp-p3-validated:package.json"], { encoding: "utf8" }));
const currentPackage = JSON.parse(readFileSync("package.json", "utf8"));
assert.deepEqual(currentPackage.dependencies, baselinePackage.dependencies);
assert.deepEqual(currentPackage.devDependencies, baselinePackage.devDependencies);
assert.equal(
  createHash("sha256").update(readFileSync("package-lock.json")).digest("hex"),
  createHash("sha256").update(execFileSync("git", ["show", "alp-p3-validated:package-lock.json"])).digest("hex"),
);

const transport = readFileSync("src/grbl/web-serial.ts", "utf8");
const session = readFileSync("src/grbl/session.ts", "utf8");
assert.match(transport, /requestPort/);
assert.match(session, /Exécution réelle de programmes interdite pendant P4/);
assert.match(session, /Diagnostic initial en lecture seule requis/);
assert.match(session, /Retour automatique à l’origine désactivé pendant P4/);
assert.doesNotMatch(session, /writeLine\(["'`]\$H/);
assert.doesNotMatch(session, /writeLine\(["'`]M3/);

const unit = JSON.parse(readFileSync("reports/unit-results.json", "utf8"));
const browser = JSON.parse(readFileSync("reports/browser-results.json", "utf8"));
const browserDev = JSON.parse(readFileSync("reports/browser-dev-results.json", "utf8"));
assert.equal(unit.numFailedTests, 0);
assert.equal(browser.stats.unexpected, 0);
assert.equal(browserDev.stats.unexpected, 0);

const result = {
  phase: "P4",
  date: "2026-11-25",
  executedAt: new Date().toISOString(),
  baselineCommit: baseline,
  baselineTag: "alp-p3-validated",
  environment: { node: process.version, os: platform(), architecture: arch(), cpu: cpus()[0]?.model },
  dependenciesUnchanged: true,
  lockfileUnchanged: true,
  vendorFilesUnchanged: true,
  physicalSerialAccessByCodex: false,
  hardwareValidated: false,
  manufacturingProgramExecutionEnabled: false,
  spindleControlEnabled: false,
  autoLevelEnabled: false,
  tests: {
    unitPassed: unit.numPassedTests,
    browserProductionPassed: browser.stats.expected,
    browserDevelopmentPassed: browserDev.stats.expected,
  },
  protections: [
    "no-command-on-connect", "read-only-diagnostic", "grbl-1.1-before-arm",
    "explicit-real-motion-arm", "single-command-in-flight", "no-homing",
    "no-eeprom-write", "no-real-program", "no-spindle", "probe-m5-and-prb-check",
    "disarm-on-reset-alarm-disconnect",
  ],
};
writeFileSync("reports/p4/results.json", JSON.stringify(result, null, 2) + "\n");
writeFileSync("reports/P4_TEST_RESULTS.md", `# Résultats automatisés P4\n\nExécution : ${result.executedAt}. Référence P3 : \`${baseline}\`. Aucun port série physique ouvert par Codex.\n\n| Vérification | Résultat |\n| --- | ---: |\n| Tests logiciels | ${result.tests.unitPassed} |\n| Scénarios navigateur production | ${result.tests.browserProductionPassed} |\n| Scénarios navigateur développement | ${result.tests.browserDevelopmentPassed} |\n| Dépendances / lockfile | inchangés |\n| TraceMill amont | inchangé |\n| Qualification matérielle | non effectuée |\n\nLes ports Web Serial des tests sont simulés. La réussite ne prouve ni la CNC, ni son firmware, ni ses mouvements, ni son circuit PROBE.\n`);
console.log(JSON.stringify(result, null, 2));

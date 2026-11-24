import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { EXPECTED_SKILL_COUNT, listSkillRecords } from "../scripts/validate-plugin.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async (relative) => JSON.parse(await fs.readFile(path.join(root, relative), "utf8"));

test("fork and upstream identities remain separate", async () => {
  const [manifest, packageJson, lock] = await Promise.all([
    readJson(".codex-plugin/plugin.json"),
    readJson("package.json"),
    readJson("upstream.lock.json"),
  ]);
  assert.equal(manifest.version, "0.6.0");
  assert.equal(packageJson.version, "0.6.0");
  const packageLock = await readJson("package-lock.json");
  assert.equal(packageLock.version, packageJson.version);
  assert.equal(packageLock.packages[""].version, packageJson.version);
  assert.deepEqual(packageLock.packages[""].engines, packageJson.engines);
  assert.equal(lock.source.version, "0.15.48");
  assert.equal(lock.source.commit, "005d8f6e8ec057b738adcd08a08b30db0478402d");
  assert.equal(lock.inventory.fileCount, 554);
});

test("inventory accounts for every upstream file, skill, and playbook", async () => {
  const [lock, compatibility, records] = await Promise.all([
    readJson("upstream.lock.json"),
    readJson("compatibility/pstack-map.json"),
    listSkillRecords(root),
  ]);
  assert.equal(new Set(lock.files.map((entry) => entry.path)).size, 554);
  assert.equal(compatibility.entries.length, 554);
  assert.deepEqual(
    new Set(compatibility.entries.map((entry) => entry.upstreamPath)),
    new Set(lock.files.map((entry) => entry.path)),
  );

  const upstreamSkills = lock.files
    .map((entry) => entry.path.match(/^skills\/([^/]+)\/SKILL\.md$/)?.[1])
    .filter(Boolean)
    .sort();
  assert.equal(upstreamSkills.length, 59);
  assert.equal(records.length, EXPECTED_SKILL_COUNT);
  assert.deepEqual(
    records.map((record) => record.directory).filter((name) => name !== "setup-benny").sort(),
    upstreamSkills,
  );
  assert.equal(records.filter((record) => record.directory === "setup-benny").length, 1);

  const playbooks = lock.files
    .map((entry) => entry.path.match(/^skills\/poteto-mode\/playbooks\/([^/]+)\.md$/)?.[1])
    .filter(Boolean)
    .sort();
  assert.equal(playbooks.length, 22);
});

test("behavioral coverage maps all 59 upstream skills and all 22 playbooks", async () => {
  const [lock, coverage, representative] = await Promise.all([
    readJson("upstream.lock.json"),
    readJson("evals/cases/coverage.yaml"),
    readJson("evals/cases/representative.yaml"),
  ]);
  const upstreamSkills = lock.files
    .map((entry) => entry.path.match(/^skills\/([^/]+)\/SKILL\.md$/)?.[1])
    .filter(Boolean)
    .sort();
  const playbooks = lock.files
    .map((entry) => entry.path.match(/^skills\/poteto-mode\/playbooks\/([^/]+)\.md$/)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(coverage.upstream_skills.map((entry) => entry.id.slice(6)).sort(), upstreamSkills);
  assert.deepEqual(coverage.playbooks.map((entry) => entry.id.slice(9)).filter((name) => name !== "orchestrate").sort(), playbooks);
  for (const entry of [...coverage.upstream_skills, ...coverage.playbooks]) {
    assert.equal(entry.verdict, "passed-offline-contract");
    assert.match(entry.disposition, /explicit-only/);
    assert.ok(entry.positive_outcome.length > 20);
    for (const dimension of ["workflow", "role", "authority", "evidence", "stop_condition"]) {
      assert.equal(entry.grades[dimension], "required");
    }
    for (const boundary of ["authority", "capability", "negative-trigger"]) {
      assert.ok(entry.boundaries.includes(boundary), `${entry.id} lacks ${boundary}`);
    }
  }
  assert.deepEqual(
    new Set(representative.cases.map((entry) => entry.category)),
    new Set(["direct", "indirect", "incomplete-input", "negative-trigger", "unsupported-action", "setup", "hook", "connector-boundary"]),
  );
  for (const entry of representative.cases) {
    assert.deepEqual(Object.keys(entry.expected).sort(), ["authority", "evidence", "role", "stop_condition", "workflow"]);
  }
});

test("repository contains no abandoned host or generated-profile artifacts", async () => {
  const prohibited = [
    ".cursor-plugin",
    ".cursor",
    ".codex/agents",
    ".codex/plugins",
    ".codex/automations",
    "agents",
    "worktrees",
  ];
  for (const relative of prohibited) {
    const stat = await fs.stat(path.join(root, relative)).catch(() => null);
    assert.equal(stat, null, `${relative} must not ship`);
  }
});

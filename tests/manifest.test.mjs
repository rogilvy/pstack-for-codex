import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateManifest, validateMarketplace } from "../scripts/validate-plugin.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Codex manifest and repo marketplace expose the root plugin", async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(root, ".codex-plugin/plugin.json"), "utf8"));
  const marketplace = JSON.parse(await fs.readFile(path.join(root, ".agents/plugins/marketplace.json"), "utf8"));

  assert.deepEqual(await validateManifest(root, manifest), []);
  assert.deepEqual(await validateMarketplace(root, marketplace), []);
  assert.equal(manifest.name, "pstack-for-codex");
  assert.equal(manifest.skills, "./skills/");
  assert.equal(marketplace.plugins[0].source.path, "./");
  await assert.rejects(fs.stat(path.join(root, ".cursor-plugin/plugin.json")), { code: "ENOENT" });
});

test("manifest validation rejects unsupported fields and unsafe paths", async (context) => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "pstack-manifest-test-"));
  context.after(() => fs.rm(temporary, { recursive: true, force: true }));
  await fs.mkdir(path.join(temporary, "skills"));

  const errors = await validateManifest(temporary, {
    name: "pstack-for-codex",
    version: "0.5.0",
    description: "test",
    skills: "../skills",
    agents: "./agents/",
  });
  assert.match(errors.join("\n"), /unsupported manifest field: agents/);
  assert.match(errors.join("\n"), /skills path must be \.\/skills\//);
});

test("Antigravity manifest matches plugin metadata and ships enabled", async () => {
  const codexManifest = JSON.parse(await fs.readFile(path.join(root, ".codex-plugin/plugin.json"), "utf8"));
  const agManifest = JSON.parse(await fs.readFile(path.join(root, ".antigravity-plugin/plugin.json"), "utf8"));
  const allowedKeys = new Set([
    "name",
    "displayName",
    "version",
    "description",
    "logo",
    "author",
    "homepage",
    "repository",
    "suggestedPrompts",
    "disabled",
  ]);

  for (const key of Object.keys(agManifest)) {
    assert.ok(allowedKeys.has(key), `unsupported Antigravity manifest field: ${key}`);
  }
  assert.equal(agManifest.name, codexManifest.name);
  assert.equal(agManifest.version, codexManifest.version);
  assert.equal(typeof agManifest.description, "string");
  assert.ok(agManifest.description.trim().length > 0);
  assert.notEqual(agManifest.disabled, true);
  assert.equal(agManifest.logo, "assets/logo.png");
  const logoStat = await fs.stat(path.join(root, agManifest.logo));
  assert.ok(logoStat.isFile());
});

test("Codex-only setup skills declare explicit fail-closed guards for non-Codex hosts", async () => {
  for (const skill of ["setup-pstack", "setup-benny"]) {
    const content = await fs.readFile(path.join(root, "skills", skill, "SKILL.md"), "utf8");
    const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
    assert.match(frontmatter, /^description:\s*"Codex-only:.*fail closed on non-Codex hosts\."$/m, skill);
    assert.match(content, /## Host boundary \(Codex-only\)/, skill);
    assert.match(content, /Antigravity or any other non-Codex host, \*\*fail closed\*\*/i, skill);
    assert.match(content, /without .*\.codex\//i, skill);
  }
});

test("README documents clean tracked-export install and Antigravity discovery semantics", async () => {
  const readme = await fs.readFile(path.join(root, "README.md"), "utf8");
  assert.match(readme, /git -C \/path\/to\/pstack-for-codex archive HEAD/);
  assert.match(readme, /copies the entire target directory/i);
  assert.match(readme, /explicit-only.*`agents\/openai\.yaml`/i);
  assert.match(readme, /Antigravity ignores `agents\/openai\.yaml` and automatically discovers all 61/i);
  assert.match(readme, /setup-pstack` and `setup-benny` are installed and discoverable/i);
  assert.match(readme, /prove packaging and discovery only/i);
});

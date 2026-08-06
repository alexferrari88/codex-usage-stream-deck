import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pluginDirectory = new URL("../com.thealexferrari.codex-usage.sdPlugin/", import.meta.url);

test("manifest wires the public action to mode and global Codex path settings", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.json", pluginDirectory), "utf8"));
  const action = manifest.Actions.find(
    (candidate: { UUID?: string }) => candidate.UUID === "com.thealexferrari.codex-usage.usage"
  );

  assert.equal(manifest.UUID, "com.thealexferrari.codex-usage");
  assert.equal(manifest.Nodejs.Version, "20");
  assert.equal(manifest.Version, "1.0.1.0");
  assert.equal(action.PropertyInspectorPath, "ui/codex-remaining.html");

  const propertyInspector = await readFile(
    new URL(action.PropertyInspectorPath, pluginDirectory),
    "utf8"
  );
  assert.match(propertyInspector, /Display mode/);
  assert.match(propertyInspector, /setting="displayMode"[^>]*default="usage"/);
  assert.match(propertyInspector, /<option value="usage">Usage left<\/option>/);
  assert.match(propertyInspector, /<option value="reset-exact">Reset: exact date and time<\/option>/);
  assert.match(propertyInspector, /<option value="reset-countdown">Reset: time remaining<\/option>/);
  assert.equal((propertyInspector.match(/<sdpi-select\b/g) ?? []).length, 1);
  assert.match(propertyInspector, /Codex executable/);
  assert.match(propertyInspector, /setting="codexExecutablePath"[^>]*global/);
  assert.match(propertyInspector, /<script src="sdpi-components\.js"><\/script>/);
  assert.doesNotMatch(propertyInspector, /<script[^>]+src="https?:/);
  assert.ok((await readFile(new URL("ui/sdpi-components.js", pluginDirectory), "utf8")).length > 10_000);
  assert.doesNotMatch(propertyInspector, /Usage endpoint URL|usageEndpointUrl/);
});

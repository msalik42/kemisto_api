import test from "node:test";
import assert from "node:assert/strict";
import { designNames, storePatch } from "../src/utils/workspaceValidation.js";
test("All twelve pharmacy designs, including three dark designs, can be saved", () => {
  assert.equal(designNames.length, 12);
  for (const template of designNames)
    assert.equal(storePatch.safeParse({ template }).success, true, template);
  for (const template of ["Midnight Blue", "Forest After Dark", "Plum Night"])
    assert(designNames.includes(template));
  assert.equal(
    storePatch.safeParse({ template: "unregistered-theme" }).success,
    false,
  );
});

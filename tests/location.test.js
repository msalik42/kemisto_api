import test from "node:test";
import assert from "node:assert/strict";
import { storePatch } from "../src/utils/workspaceValidation.js";
test("Store pins accept valid coordinates including the equator, and can be removed", () => {
  assert.equal(
    storePatch.safeParse({
      location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
    }).success,
    true,
  );
  assert.equal(
    storePatch.safeParse({ location: { latitude: -90, longitude: 180 } })
      .success,
    true,
  );
  assert.equal(storePatch.safeParse({ location: null }).success, true);
});
test("Store pins reject invalid coordinates, accuracy and extra metadata", () => {
  for (const location of [
    { latitude: 91, longitude: 20 },
    { latitude: 12, longitude: -181 },
    { latitude: NaN, longitude: 20 },
    { latitude: 12, longitude: Infinity },
    { latitude: "12", longitude: 20 },
    { latitude: 12, longitude: 20, accuracyMeters: -1 },
    { latitude: 12, longitude: 20, accuracyMeters: Infinity },
    { latitude: 12, longitude: 20, businessId: 99 },
  ])
    assert.equal(storePatch.safeParse({ location }).success, false);
});

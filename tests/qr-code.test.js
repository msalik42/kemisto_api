import test from "node:test";
import assert from "node:assert/strict";
import { storePatch } from "../src/utils/workspaceValidation.js";
test("Branch QR display settings validate text, booleans and unknown fields", () => {
  const qrCode = {
    heading: "Scan our pharmacy website",
    caption: "Check medicine availability",
    showPhone: true,
  };
  assert.equal(storePatch.safeParse({ qrCode }).success, true);
  assert.equal(storePatch.safeParse({ qrCode: null }).success, true);
  for (const value of [
    { ...qrCode, heading: "" },
    { ...qrCode, caption: "a".repeat(181) },
    { ...qrCode, showPhone: "yes" },
    { ...qrCode, url: "https://example.com" },
  ])
    assert.equal(storePatch.safeParse({ qrCode: value }).success, false);
});

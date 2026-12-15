import test from "node:test";
import assert from "node:assert/strict";
import {
  qrDisplaySvg,
  qrPrintPdf,
} from "../src/services/qr-artwork.service.js";
test("print artwork embeds stable branding and PDFs paginate all four layouts", async (t) => {
  const previous = process.env.QR_PUBLIC_ORIGIN;
  process.env.QR_PUBLIC_ORIGIN = "https://kemisto.com";
  t.after(() => {
    if (previous === undefined) delete process.env.QR_PUBLIC_ORIGIN;
    else process.env.QR_PUBLIC_ORIGIN = previous;
  });
  const svg = await qrDisplaySvg("ABCD234567");
  assert(svg.includes("Display ID: ABCD234567"));
  assert(svg.includes("kemisto.com"));
  assert(svg.includes("Scan to check medicine"));
  assert(!svg.includes("LifeCare"));
  assert(!svg.includes("phone"));
  for (const [layout, count, pages] of [
    ["A5", 2, 2],
    ["A4-1", 2, 2],
    ["A4-2", 3, 2],
    ["A4-4", 5, 2],
  ]) {
    const codes = Array.from({ length: count }, () => ({ code: "ABCD234567" }));
    const pdf = await qrPrintPdf(codes, layout);
    assert(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
    assert(pdf.length > 1000);
    const body = pdf.toString("latin1");
    assert.equal((body.match(/\/Type \/Page\b/g) || []).length, pages);
  }
});

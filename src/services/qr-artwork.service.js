import {
  kemistoSmallArtwork,
  kemistoWhiteHorizontalArtwork,
} from "../assets/kemisto-brand.js";
import { qrPublicUrl, qrCodeSchema } from "../utils/qrCodes.js";
const xml = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
// Vector artwork is shared by previews and PDFs; no pharmacy data is printed.
export async function qrDisplaySvg(code) {
  qrCodeSchema.parse(code);
  const { default: QRCode } = await import("qrcode");
  const url = qrPublicUrl(code);
  const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
  const size = qr.modules.size,
    dimension = size + 8;
  let path = "";
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (qr.modules.get(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  const logoSize = Math.max(7, Math.floor(size * 0.16) | 1);
  const logoStart = 4 + (size - logoSize) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="594" viewBox="0 0 420 594">
  <rect width="420" height="594" fill="#fff"/><rect x="8" y="8" width="404" height="578" rx="6" fill="#0b1d3a"/>
  <svg x="54" y="33" width="312" height="54" viewBox="0 0 1497 256">${kemistoWhiteHorizontalArtwork}</svg>
  <rect x="26" y="111" width="368" height="444" rx="14" fill="#fff"/>
  <text x="210" y="149" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="18" font-weight="bold" fill="#0b1d3a">Scan to check medicine</text>
  <text x="210" y="173" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="18" font-weight="bold" fill="#0b1d3a">availability</text>
  <svg x="56" y="193" width="308" height="308" viewBox="0 0 ${dimension} ${dimension}"><rect width="${dimension}" height="${dimension}" fill="#fff"/><path d="${path}" fill="#000" shape-rendering="crispEdges"/>
  <rect x="${logoStart}" y="${logoStart}" width="${logoSize}" height="${logoSize}" fill="#fff"/>
  <g transform="translate(${logoStart + 1} ${logoStart + 1}) scale(${(logoSize - 2) / 256})">${kemistoSmallArtwork}</g></svg>
  <text x="210" y="523" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="16" font-weight="bold" fill="#0b1d3a">Display ID: ${xml(code)}</text>
  <text x="210" y="576" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="11" fill="#fff">kemisto.com</text></svg>`;
}
export async function qrPrintPdf(codes, layout) {
  const layouts = {
    A5: { size: "A5", orientation: "portrait", columns: 1, rows: 1 },
    "A4-1": { size: "A4", orientation: "portrait", columns: 1, rows: 1 },
    "A4-2": { size: "A4", orientation: "landscape", columns: 2, rows: 1 },
    "A4-4": { size: "A4", orientation: "portrait", columns: 2, rows: 2 },
  };
  const config = layouts[layout];
  if (!config) throw new Error("Unsupported QR print layout");
  const [{ default: PDFDocument }, { default: SVGtoPDF }] = await Promise.all([
    import("pdfkit"),
    import("svg-to-pdfkit"),
  ]);
  const doc = new PDFDocument({
    size: config.size,
    layout: config.orientation,
    margin: 0,
    autoFirstPage: false,
    info: { Title: "Kemisto QR counter displays", Author: "Kemisto.com" },
    compress: true,
  });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on("data", (part) => chunks.push(part));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  try {
    const perPage = config.columns * config.rows;
    for (let i = 0; i < codes.length; i++) {
      if (i % perPage === 0) doc.addPage();
      const margin = 14,
        gap = 12;
      const cellWidth =
        (doc.page.width - margin * 2 - gap * (config.columns - 1)) /
        config.columns;
      const cellHeight =
        (doc.page.height - margin * 2 - gap * (config.rows - 1)) / config.rows;
      const scale = Math.min(cellWidth / 420, cellHeight / 594);
      const width = 420 * scale,
        height = 594 * scale;
      const slot = i % perPage;
      const x =
        margin +
        (slot % config.columns) * (cellWidth + gap) +
        (cellWidth - width) / 2;
      const y =
        margin +
        Math.floor(slot / config.columns) * (cellHeight + gap) +
        (cellHeight - height) / 2;
      SVGtoPDF(doc, await qrDisplaySvg(codes[i].code), x, y, {
        width,
        height,
        preserveAspectRatio: "xMidYMid meet",
      });
    }
    doc.end();
  } catch (error) {
    doc.destroy(error);
  }
  return completed;
}

import * as service from "../services/qr-codes.service.js";
import { qrDisplaySvg, qrPrintPdf } from "../services/qr-artwork.service.js";
import { qrCodeSchema } from "../utils/qrCodes.js";
export const list = async (req, res) =>
  res.json(await service.listQrCodes(req.query, req));
export const generate = async (req, res) =>
  res.status(201).json(await service.generateQrCodes(req.body, req));
export const update = async (req, res) =>
  res.json(await service.mapQrCode(req.params.code, req.body, req));
export const history = async (req, res) =>
  res.json(await service.qrHistory(req.params.code, req));
export const businessList = async (req, res) =>
  res.json(await service.businessQrCodes(req.query.storeId, req));
export const resolve = async (req, res) =>
  res
    .set("Cache-Control", "no-store, max-age=0")
    .json(await service.resolveQrCode(req.params.code));
export const artwork = async (req, res) => {
  const code = qrCodeSchema.parse(req.params.code);
  await service.printableQrCodes({ codes: [code], layout: "A5" }, req);
  res
    .type("image/svg+xml")
    .set("Cache-Control", "private, no-store")
    .send(await qrDisplaySvg(code));
};
export const print = async (req, res) => {
  const input = await service.printableQrCodes(req.body, req);
  const pdf = await qrPrintPdf(input.codes, input.layout);
  res
    .type("application/pdf")
    .set(
      "Content-Disposition",
      'attachment; filename="kemisto-qr-displays.pdf"',
    )
    .send(pdf);
};

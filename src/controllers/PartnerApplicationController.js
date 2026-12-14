import * as service from "../services/partner-applications.service.js";
export const submit = async (req, res) =>
  res.status(201).json(await service.submitPartnerApplication(req.body));
export const list = async (req, res) =>
  res.json(await service.listPartnerApplications(req.query));
export const detail = async (req, res) =>
  res.json(await service.getPartnerApplication(req.params.id));
export const review = async (req, res) =>
  res.json(
    await service.reviewPartnerApplication(req.params.id, req.body, req.owner),
  );

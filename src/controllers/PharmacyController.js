import { businessWrite } from "../services/businessWrite.service.js";
import { Op } from "sequelize";
import { Pharmacy, Medicine, Licence, Pharmacist } from "../models/index.js";
import { pharmacySchema } from "../utils/validation.js";
import { fail } from "../utils/response.js";
export const getProfile = async (req, res) =>
  res.json(
    await Pharmacy.findByPk(req.owner.pharmacyId, {
      attributes: { exclude: ["domainToken"] },
    }),
  );
export const updateProfile = async (req, res) => {
  const input = pharmacySchema.parse(req.body);
  const pharmacy = await Pharmacy.findByPk(req.owner.pharmacyId);
  if (input.published && (!input.address || !input.phone))
    throw fail(422, "Add your address and phone number before publishing.");
  await businessWrite(req.owner, (transaction) =>
    pharmacy.update(input, { transaction }),
  );
  res.json(pharmacy);
};
export const getSummary = async (req, res) => {
  const where = { pharmacyId: req.owner.pharmacyId };
  const [total, inStock, licences, pharmacists] = await Promise.all([
    Medicine.count({ where }),
    Medicine.count({ where: { ...where, quantity: { [Op.gt]: 0 } } }),
    Licence.count({ where }),
    Pharmacist.count({ where }),
  ]);
  res.json({
    total,
    inStock,
    outOfStock: total - inStock,
    licences,
    pharmacists,
  });
};

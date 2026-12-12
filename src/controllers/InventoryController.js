import { Op } from "sequelize";
import { businessWrite } from "../services/businessWrite.service.js";
import { Pharmacy } from "../models/index.js";
import { pagination } from "../utils/validation.js";
import { fail } from "../utils/response.js";
export default function InventoryController(Model, schema, name) {
  const list = async (req, res) => {
    const { page, q } = pagination.parse(req.query);
    const where = { pharmacyId: req.owner.pharmacyId };
    if (q)
      where[name === "licences" ? "number" : "name"] = {
        [Op.like]: "%" + q.replace(/[\%_]/g, "\$&") + "%",
      };
    const result = await Model.findAndCountAll({
      where,
      limit: 50,
      offset: (page - 1) * 50,
      order: [["id", "DESC"]],
    });
    res.json({ items: result.rows, total: result.count, page });
  };
  const create = async (req, res) => {
    const input = schema.parse(req.body);
    const item = await businessWrite(req.owner, async (transaction) => {
      const item = await Model.create(
        { ...input, pharmacyId: req.owner.pharmacyId },
        { transaction },
      );
      if (name === "medicines")
        await Pharmacy.update(
          { stockUpdatedAt: new Date() },
          { where: { id: req.owner.pharmacyId }, transaction },
        );
      return item;
    });
    res.status(201).json(item);
  };
  const mutate = (method) => async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) throw fail(400, "Invalid record.");
    const input = method === "put" ? schema.parse(req.body) : null;
    await businessWrite(req.owner, async (transaction) => {
      const item = await Model.findOne({
        where: { id: req.params.id, pharmacyId: req.owner.pharmacyId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!item) throw fail(404, "Record not found.");
      if (input) await item.update(input, { transaction });
      else await item.destroy({ transaction });
      if (name === "medicines")
        await Pharmacy.update(
          { stockUpdatedAt: new Date() },
          { where: { id: req.owner.pharmacyId }, transaction },
        );
    });
    res.status(204).end();
  };
  return { list, create, update: mutate("put"), remove: mutate("delete") };
}

import { Op } from "sequelize";
import { Pharmacy, Medicine, Licence, Pharmacist } from "../models/index.js";
import { pagination } from "../utils/validation.js";
import { validSlug } from "../utils/tenancy.js";
import { fail } from "../utils/response.js";
const PUBLIC_STOCK_PAGE_SIZE = 8;
export const getStore = async (req, res) => {
  if (!validSlug(req.params.slug)) throw fail(404, "Pharmacy not found.");
  const pharmacy = await Pharmacy.findOne({
    where: { slug: req.params.slug, published: true, suspended: false },
    attributes: [
      "id",
      "slug",
      "name",
      "description",
      "address",
      "city",
      "phone",
      "email",
      "hours",
      "stockUpdatedAt",
      "settings",
    ],
  });
  if (!pharmacy) throw fail(404, "Pharmacy not found.");
  const { page, q } = pagination.parse(req.query);
  const where = { pharmacyId: pharmacy.id };
  if (q) where.name = { [Op.like]: "%" + q.replace(/[\%_]/g, "\$&") + "%" };
  const [stock, licences, pharmacists] = await Promise.all([
    Medicine.findAndCountAll({
      where,
      attributes: ["id", "name", "pack", "quantity", "price"],
      limit: PUBLIC_STOCK_PAGE_SIZE,
      offset: (page - 1) * PUBLIC_STOCK_PAGE_SIZE,
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
    }),
    Licence.findAll({
      where: { pharmacyId: pharmacy.id, visible: true },
      attributes: ["id", "number", "holder", "premises"],
    }),
    Pharmacist.findAll({
      where: { pharmacyId: pharmacy.id, visible: true },
      attributes: ["id", "name", "qualification", "registration", "photo"],
    }),
  ]);
  const store = pharmacy.toJSON();
  delete store.id;
  store.template = store.settings?.template || "Emerald Healthcare";
  store.logo = store.settings?.logo || "";
  store.storePhoto = store.settings?.storePhoto || "";
  store.openingHours = store.settings?.openingHours || null;
  store.location = store.settings?.location || null;
  delete store.settings;
  res.json({
    store,
    medicines: stock.rows.map((row) => ({
      id: row.id,
      name: row.name,
      pack: row.pack,
      price: row.price,
      inStock: row.quantity > 0,
    })),
    total: stock.count,
    page,
    pageSize: PUBLIC_STOCK_PAGE_SIZE,
    licences,
    pharmacists,
  });
};

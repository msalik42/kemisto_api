import { searchMedicines } from "../services/medicine-search.service.js";
export async function search(req, res) {
  res.json(await searchMedicines(req.body));
}

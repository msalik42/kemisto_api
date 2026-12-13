import { createBusinessAccount } from "../services/platform-business.service.js";
export async function create(req, res) {
  res
    .status(201)
    .json(
      await createBusinessAccount(req.body, {
        realm: req.realm,
        actor: req.owner,
      }),
    );
}

import db from "../config/database.js";
import {
  workspaceState,
  applyBusinessCommands,
} from "../services/workspace.service.js";
export const getState = async (req, res) =>
  res.json(
    await db.transaction((transaction) =>
      workspaceState(req.owner, false, transaction),
    ),
  );
export const command = async (req, res) =>
  res.json(await applyBusinessCommands(req.owner, req.body));

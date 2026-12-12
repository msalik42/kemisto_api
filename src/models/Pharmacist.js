import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = () => ({
  type: DataTypes.INTEGER.UNSIGNED,
  primaryKey: true,
  autoIncrement: true,
});
const Pharmacist = db.define("Pharmacist", {
  id: id(),
  name: { type: DataTypes.STRING(160), allowNull: false },
  photo: DataTypes.TEXT("medium"),
  qualification: DataTypes.STRING(160),
  registration: { type: DataTypes.STRING(100), allowNull: false },
  visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});

export default Pharmacist;

import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = () => ({
  type: DataTypes.INTEGER.UNSIGNED,
  primaryKey: true,
  autoIncrement: true,
});
const Licence = db.define("Licence", {
  id: id(),
  number: { type: DataTypes.STRING(100), allowNull: false },
  holder: { type: DataTypes.STRING(160), allowNull: false },
  premises: DataTypes.STRING(500),
  visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});

export default Licence;

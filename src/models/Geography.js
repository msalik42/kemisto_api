import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = { type: DataTypes.INTEGER, primaryKey: true, allowNull: false };
const name = { type: DataTypes.STRING(255), allowNull: false };
export const GeoCountry = db.define(
  "GeoCountry",
  {
    id,
    name,
    iso2: { type: DataTypes.CHAR(2), allowNull: false, unique: true },
    iso3: DataTypes.CHAR(3),
    phonecode: DataTypes.STRING(20),
    currency: DataTypes.STRING(10),
  },
  { tableName: "geo_country", timestamps: false },
);
export const GeoState = db.define(
  "GeoState",
  {
    id,
    name,
    countryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_country", key: "id" },
    },
    countryCode: DataTypes.CHAR(2),
    iso2: DataTypes.STRING(20),
    type: DataTypes.STRING(191),
  },
  {
    tableName: "geo_state",
    timestamps: false,
    indexes: [{ fields: ["country_id", "name"] }],
  },
);
export const GeoCity = db.define(
  "GeoCity",
  {
    id,
    name,
    stateId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_state", key: "id" },
    },
    countryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_country", key: "id" },
    },
    stateCode: DataTypes.STRING(255),
    countryCode: DataTypes.CHAR(2),
    latitude: DataTypes.DECIMAL(10, 8),
    longitude: DataTypes.DECIMAL(11, 8),
    timezone: DataTypes.STRING(255),
  },
  {
    tableName: "geo_city",
    timestamps: false,
    indexes: [{ fields: ["state_id", "name"] }, { fields: ["country_id"] }],
  },
);

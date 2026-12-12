import { Sequelize } from "sequelize";

for (const key of ["DB_NAME", "DB_USER", "DB_PASS"]) {
  if (process.env[key] === undefined) throw new Error(key + " is required");
}
const database = new Sequelize(
  process.env.DB_NAME,
  process.env.DB_USER,
  process.env.DB_PASS,
  {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    dialect: "mysql",
    logging: false,
    define: { underscored: true },
    pool: { max: 10 },
  },
);
export default database;

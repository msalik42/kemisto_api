import { deliverMail } from "../src/services/account.service.js";
import db from "../src/config/database.js";
try {
  console.log(await deliverMail());
} finally {
  await db.close();
}

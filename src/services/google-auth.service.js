import db from "../config/database.js";
import { User } from "../models/index.js";
import { firebaseIdentity } from "./firebase.service.js";
import { createSession } from "./session.service.js";
import { fail } from "../utils/response.js";

export async function googleLogin(idToken) {
  const identity = await firebaseIdentity.verify(idToken);
  return db.transaction(async (transaction) => {
    // Never query PlatformAdmin or create a platform session here.
    let account = await User.findOne({
      where: { firebaseUid: identity.uid },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    account ||= await User.findOne({
      where: { email: identity.email },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!account)
      return {
        registrationRequired: true,
        email: identity.email,
        name: identity.name,
      };
    if (
      account.email.toLowerCase() !== identity.email ||
      (account.firebaseUid && account.firebaseUid !== identity.uid) ||
      account.status !== "Active" ||
      !account.businessId ||
      !["Owner", "Manager", "Viewer"].includes(account.role)
    )
      throw fail(
        403,
        "This account cannot sign in. Contact your pharmacy owner.",
      );
    if (!account.firebaseUid)
      await account.update({ firebaseUid: identity.uid }, { transaction });
    return {
      account,
      token: await createSession(account, "business", transaction),
    };
  });
}

import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { fail } from "../utils/response.js";

export const firebaseAdmin = { getApps, initializeApp, getAuth };

// A dedicated app/project prevents identities from another product being trusted.
export const firebaseIdentity = {
  async verify(idToken) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST)
      throw fail(503, "Google sign-in is not configured.");
    const app =
      firebaseAdmin
        .getApps()
        .find((item) => item.name === "kemisto-business-auth") ||
      firebaseAdmin.initializeApp({ projectId }, "kemisto-business-auth");
    if (app.options.projectId !== projectId)
      throw fail(503, "Google sign-in configuration changed. Restart the API.");
    try {
      // Verifies signature, expiry, audience and issuer for the configured project.
      const claims = await firebaseAdmin.getAuth(app).verifyIdToken(idToken);
      if (
        claims.firebase?.sign_in_provider !== "google.com" ||
        claims.email_verified !== true ||
        typeof claims.email !== "string" ||
        !claims.uid ||
        claims.uid.length > 128 ||
        claims.firebase?.tenant
      )
        throw fail(401, "Use a Google account with a verified email address.");
      return {
        uid: claims.uid,
        email: claims.email.trim().toLowerCase(),
        name: claims.name || "",
      };
    } catch (error) {
      if (error.status) throw error;
      if (
        ["auth/internal-error", "auth/invalid-credential"].includes(error.code)
      )
        throw fail(503, "Google sign-in is temporarily unavailable.");
      throw fail(
        401,
        "Google sign-in could not be verified. Please try again.",
      );
    }
  },
};

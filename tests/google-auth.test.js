import test from "node:test";
import assert from "node:assert/strict";
import {
  firebaseAdmin,
  firebaseIdentity,
} from "../src/services/firebase.service.js";

function configured(t) {
  const keys = ["FIREBASE_PROJECT_ID", "FIREBASE_AUTH_EMULATOR_HOST"];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.FIREBASE_PROJECT_ID = "kemisto-unit-test";
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  t.after(() => {
    for (const key of keys)
      saved[key] === undefined
        ? delete process.env[key]
        : (process.env[key] = saved[key]);
  });
}
const claims = {
  uid: "google-user-1",
  email: "OWNER@example.test",
  email_verified: true,
  name: "Owner",
  firebase: { sign_in_provider: "google.com" },
};
function verifier(t, result = claims) {
  configured(t);
  const app = {
    name: "kemisto-business-auth",
    options: { projectId: "kemisto-unit-test" },
  };
  t.mock.method(firebaseAdmin, "getApps", () => [app]);
  return t.mock.method(firebaseAdmin, "getAuth", (value) => {
    assert.equal(value, app);
    return {
      verifyIdToken: async (token) => {
        assert.equal(token, "firebase-id-token");
        if (result instanceof Error) throw result;
        return result;
      },
    };
  });
}
test("Google identity uses Firebase signature verification for the dedicated project", async (t) => {
  const verify = verifier(t);
  assert.deepEqual(await firebaseIdentity.verify("firebase-id-token"), {
    uid: "google-user-1",
    email: "owner@example.test",
    name: "Owner",
  });
  assert.equal(verify.mock.callCount(), 1);
});
test("Google sign-in fails closed without a project or with an unsigned-token emulator", async (t) => {
  configured(t);
  delete process.env.FIREBASE_PROJECT_ID;
  await assert.rejects(firebaseIdentity.verify("x"), (e) => e.status === 503);
  process.env.FIREBASE_PROJECT_ID = "kemisto-unit-test";
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "localhost:9099";
  await assert.rejects(firebaseIdentity.verify("x"), (e) => e.status === 503);
});
for (const [label, result] of [
  ["unverified email", { ...claims, email_verified: false }],
  [
    "another provider",
    { ...claims, firebase: { sign_in_provider: "password" } },
  ],
  [
    "unconfigured tenant",
    {
      ...claims,
      firebase: { sign_in_provider: "google.com", tenant: "other" },
    },
  ],
  ["missing email", { ...claims, email: undefined }],
  [
    "expired token",
    Object.assign(new Error("secret-token-details"), {
      code: "auth/id-token-expired",
    }),
  ],
])
  test("Google sign-in rejects " + label, async (t) => {
    verifier(t, result);
    await assert.rejects(
      firebaseIdentity.verify("firebase-id-token"),
      (e) => e.status === 401 && !e.message.includes("secret-token-details"),
    );
  });

async function loginFixture(t, account) {
  process.env.DB_NAME ||= "unused_google_unit_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const { default: db } = await import("../src/config/database.js");
  const { User, Session, PlatformAdmin, PlatformSession } =
    await import("../src/models/index.js");
  const { googleLogin } =
    await import("../src/services/google-auth.service.js");
  t.mock.method(firebaseIdentity, "verify", async () => ({
    uid: claims.uid,
    email: claims.email.toLowerCase(),
    name: claims.name,
  }));
  t.mock.method(db, "transaction", async (action) =>
    action({ LOCK: { UPDATE: "UPDATE" } }),
  );
  const queries = [];
  t.mock.method(User, "findOne", async ({ where }) => {
    queries.push(where);
    return account &&
      (where.firebaseUid === account.firebaseUid ||
        where.email === account.email)
      ? account
      : null;
  });
  const sessions = [];
  t.mock.method(Session, "create", async (data) => {
    sessions.push(data);
  });
  t.mock.method(PlatformAdmin, "findOne", () => {
    throw new Error("Platform accounts must not be queried");
  });
  t.mock.method(PlatformSession, "create", () => {
    throw new Error("Platform sessions must not be created");
  });
  return { googleLogin, sessions, queries };
}
function businessUser(overrides = {}) {
  return {
    id: 1,
    email: "owner@example.test",
    businessId: 2,
    role: "Owner",
    status: "Active",
    firebaseUid: null,
    async update(data) {
      Object.assign(this, data);
    },
    ...overrides,
  };
}
test("Google links a verified existing business email and creates only a business session", async (t) => {
  const user = businessUser();
  const { googleLogin, sessions } = await loginFixture(t, user);
  const result = await googleLogin("token");
  assert.equal(user.firebaseUid, claims.uid);
  assert.equal(result.account, user);
  assert.match(result.token, /^[a-f0-9]{64}$/);
  assert.equal(sessions[0].userId, user.id);
  assert(!("platformAdminId" in sessions[0]));
});
test("New Google users receive a registration continuation, not an account or session", async (t) => {
  const { googleLogin, sessions } = await loginFixture(t, null);
  assert.deepEqual(await googleLogin("token"), {
    registrationRequired: true,
    email: "owner@example.test",
    name: "Owner",
  });
  assert.equal(sessions.length, 0);
});
for (const [label, changes] of [
  ["inactive", { status: "Inactive" }],
  ["invited", { status: "Invited" }],
  ["no business", { businessId: null }],
  ["platform role", { role: "Superadmin" }],
  ["different linked identity", { firebaseUid: "another-uid" }],
])
  test("Google business login rejects " + label + " accounts", async (t) => {
    const { googleLogin, sessions } = await loginFixture(
      t,
      businessUser(changes),
    );
    await assert.rejects(googleLogin("token"), (e) => e.status === 403);
    assert.equal(sessions.length, 0);
  });

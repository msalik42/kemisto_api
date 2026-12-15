import { scryptSync } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { tenantFromHost, validSlug } from "../src/utils/tenancy.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";
test("Wildcard hosts accept one tenant label and reject reserved or deceptive hosts", () => {
  assert.equal(
    tenantFromHost("LifeCare.kemisto.com:3002", "kemisto.com"),
    "lifecare",
  );
  assert.equal(tenantFromHost("store.localhost:3002", "localhost"), "store");
  for (const host of [
    "kemisto.com",
    "admin.kemisto.com",
    "superadmin.kemisto.com",
    "x.y.kemisto.com",
    "x.kemisto.com.attacker.test",
    "x.kemisto.com,evil.test",
    "x.kemisto.com/evil",
  ])
    assert.equal(tenantFromHost(host, "kemisto.com"), null);
  assert.equal(validSlug("-bad"), false);
});
test("Passwords are salted and reject an incorrect password", async () => {
  const a = await hashPassword("long-example-password");
  const b = await hashPassword("long-example-password");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("long-example-password", a), true);
  assert.equal(await verifyPassword("incorrect-password", a), false);
  const salt = "1".repeat(32),
    legacy =
      salt + ":" + scryptSync("legacy-password", salt, 64).toString("hex");
  assert.equal(await verifyPassword("legacy-password", legacy), true);
});
test(
  "Database roles, tenant isolation, atomic writes, invitations, billing and sync",
  { skip: !process.env.TEST_DB_NAME },
  async (t) => {
    process.env.DB_NAME = process.env.TEST_DB_NAME;
    process.env.ADMIN_ORIGIN = "http://localhost:3001";
    process.env.SUPERADMIN_ORIGIN = "http://localhost:3003";
    const { default: db } = await import("../src/config/database.js");
    const { Pharmacy, User, Session, Medicine, Licence, Pharmacist } =
      await import("../src/models/index.js");
    const {
      PlatformAdmin,
      PlatformSession,
      Business,
      AccountToken,
      MailMessage,
      Invoice,
      RegistrationChallenge,
    } = await import("../src/models/index.js");
    for (const model of [
      Pharmacy,
      User,
      Session,
      Medicine,
      Licence,
      Pharmacist,
    ])
      await model.sync();
    await (await import("../src/services/db.service.js")).syncDB();
    const otpEnvironment = [
      "REGISTRATION_OTP_SECRET",
      "WHATSAPP_OTP_DELIVERY_URL",
      "WHATSAPP_OTP_DELIVERY_TOKEN",
    ];
    const originalEnvironment = Object.fromEntries(
      otpEnvironment.map((key) => [key, process.env[key]]),
    );
    t.after(() => {
      for (const key of otpEnvironment) {
        if (originalEnvironment[key] === undefined) delete process.env[key];
        else process.env[key] = originalEnvironment[key];
      }
    });
    process.env.REGISTRATION_OTP_SECRET =
      "isolated-database-test-otp-secret-32-characters";
    process.env.WHATSAPP_OTP_DELIVERY_URL =
      "https://registration-delivery.example.test/otp";
    process.env.WHATSAPP_OTP_DELIVERY_TOKEN = "isolated-test-token";
    const originalFetch = globalThis.fetch;
    let latestCode;
    const registrationChallenges = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
      if (String(url) === process.env.WHATSAPP_OTP_DELIVERY_URL) {
        latestCode = JSON.parse(options.body).code;
        return Response.json({
          accepted: true,
          messageId: "isolated-test-message",
        });
      }
      return originalFetch(url, options);
    });
    const { app } = await import("../src/app.js");
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    const prefix = "test-" + Date.now();
    const owners = [];
    let platformAccount, memberAccount;
    const businessIds = [];
    async function call(path, method = "GET", body, cookie, extraHeaders = {}) {
      const r = await fetch(base + path, {
        method,
        headers: {
          Origin: path.startsWith("/platform")
            ? process.env.SUPERADMIN_ORIGIN
            : process.env.ADMIN_ORIGIN,
          "Content-Type": "application/json",
          Cookie: cookie || "",
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: r.status,
        data: r.status === 204 ? null : await r.json(),
        cookie: r.headers.get("set-cookie")?.split(";")[0],
      };
    }
    try {
      for (const n of ["a", "b"]) {
        const slug = prefix + "-" + n;
        owners.push(slug);
        const started = await call("/auth/register", "POST", {
          name: "Test Pharmacy " + n,
          slug,
          email: slug + "@example.test",
          password: "a-long-test-password",
          phone:
            "+919" + String(Date.now()).slice(-8) + (n === "a" ? "1" : "2"),
          whatsappConsent: true,
        });
        assert.equal(started.status, 202);
        registrationChallenges.push(started.data.challengeId);
        assert(!started.cookie);
        const result = await call("/auth/register/verify", "POST", {
          challengeId: started.data.challengeId,
          code: latestCode,
        });
        assert.equal(result.status, 201);
        owners[owners.length - 1] = { slug, cookie: result.cookie };
      }
      const [a, b] = owners;
      const created = await call(
        "/admin/medicines",
        "POST",
        {
          name: "Test medicine",
          sku: "TEST",
          pack: "10 tablets",
          quantity: 8,
          price: 12,
        },
        a.cookie,
      );
      assert.equal(created.status, 201);
      const id = created.data.id;
      assert.equal(
        (await call("/admin/medicines/" + id, "DELETE", undefined, b.cookie))
          .status,
        404,
      );
      assert.equal(
        (await call("/admin/medicines", "GET", undefined, b.cookie)).data.total,
        0,
      );
      assert.equal((await call("/public/stores/" + a.slug)).status, 404);
      assert.equal(
        (
          await call(
            "/admin/profile",
            "PUT",
            { name: "Test Pharmacy", published: true },
            a.cookie,
          )
        ).status,
        422,
      );
      assert.equal(
        (
          await call(
            "/admin/profile",
            "PUT",
            {
              name: "Test Pharmacy",
              address: "Test Road",
              phone: "1234567890",
              published: true,
            },
            a.cookie,
          )
        ).status,
        200,
      );
      const listing = await call("/public/stores/" + a.slug);
      assert.equal(listing.status, 200);
      assert.equal(listing.data.medicines[0].inStock, true);
      assert.equal(listing.data.medicines[0].quantity, undefined);
      assert.equal(
        (
          await call(
            "/admin/licences",
            "POST",
            { number: "PRIVATE", holder: "Owner", visible: false },
            a.cookie,
          )
        ).status,
        201,
      );
      assert.equal(
        (await call("/public/stores/" + a.slug)).data.licences.length,
        0,
      );

      // Independent realms: business credentials, cookies and payload claims cannot create platform access.
      const ownerAccount = await User.findOne({
        where: { email: a.slug + "@example.test" },
      });
      businessIds.push(
        ownerAccount.businessId,
        (await User.findOne({ where: { email: b.slug + "@example.test" } }))
          .businessId,
      );
      platformAccount = await PlatformAdmin.create({
        email: prefix + "-platform@example.test",
        passwordHash: await hashPassword("a-long-platform-password"),
      });
      assert.equal(
        (
          await call("/platform/auth/login", "POST", {
            email: ownerAccount.email,
            password: "a-long-test-password",
          })
        ).status,
        401,
      );
      assert.equal(
        (await call("/platform/state", "GET", undefined, a.cookie)).status,
        401,
      );
      assert.equal(
        (
          await call(
            "/platform/state",
            "GET",
            undefined,
            a.cookie.replace("kemisto_session", "kemisto_platform"),
          )
        ).status,
        401,
      );
      assert.equal(
        (
          await call("/auth/register", "POST", {
            name: "Bad role",
            slug: prefix + "-bad",
            email: prefix + "bad@example.test",
            password: "a-long-test-password",
            role: "Superadmin",
            phone: "+919100000001",
            whatsappConsent: true,
          })
        ).status,
        422,
      );
      const platformLogin = await call("/platform/auth/login", "POST", {
        email: platformAccount.email,
        password: "a-long-platform-password",
      });
      assert.equal(platformLogin.status, 200);
      const platformCookie = platformLogin.cookie;
      assert.equal(
        (await call("/business/state", "GET", undefined, platformCookie))
          .status,
        401,
      );
      assert.equal(
        (await call("/platform/state", "GET", undefined, platformCookie))
          .status,
        200,
      );
      let state = (await call("/business/state", "GET", undefined, a.cookie))
        .data;
      const storeId = state.data.stores[0].id;
      // A branch photo persists through the business API and is exposed publicly.
      const photo =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=";
      const badPhoto = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "store.update",
              storeId,
              data: { storePhoto: "data:image/svg+xml;base64,PHN2Zz4=" },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(badPhoto.status, 422);
      const savedPhoto = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "store.update",
              storeId,
              data: { storePhoto: photo, template: "Clinical Blue" },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(savedPhoto.status, 200);
      let publicPhoto = (await call("/public/stores/" + a.slug)).data;
      assert.equal(publicPhoto.store.storePhoto, photo);
      assert.equal(publicPhoto.store.template, "Clinical Blue");
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.equal(state.data.stores[0].storePhoto, photo);
      const removedPhoto = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            { kind: "store.update", storeId, data: { storePhoto: "" } },
          ],
        },
        a.cookie,
      );
      assert.equal(removedPhoto.status, 200);
      assert.equal(
        (await call("/public/stores/" + a.slug)).data.store.storePhoto,
        "",
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      const weeklyHours = {
        timezone: "Asia/Kolkata",
        days: Array.from({ length: 7 }, (_, day) => ({
          day,
          status: day === 6 ? "closed" : "open",
          periods:
            day === 6
              ? []
              : [{ open: "09:00", close: "21:00", nextDay: false }],
        })),
      };
      const savedHours = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "store.update",
              storeId,
              data: { openingHours: weeklyHours },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(savedHours.status, 200);
      assert.deepEqual(
        (await call("/public/stores/" + a.slug)).data.store.openingHours,
        weeklyHours,
      );
      assert.equal((await call("/public/stores/" + b.slug)).status, 404);
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.deepEqual(state.data.stores[0].openingHours, weeklyHours);
      const invalidHours = structuredClone(weeklyHours);
      invalidHours.days[0].periods[0].close = "08:00";
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "store.update",
                  storeId,
                  data: { openingHours: invalidHours },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        422,
      );
      for (const template of [
        "Midnight Blue",
        "Forest After Dark",
        "Plum Night",
        "Warm Sand",
        "Coastal Sky",
        "Slate Studio",
      ]) {
        assert.equal(
          (
            await call(
              "/business/commands",
              "POST",
              {
                revision: state.revision,
                operations: [
                  { kind: "store.update", storeId, data: { template } },
                ],
              },
              a.cookie,
            )
          ).status,
          200,
        );
        assert.equal(
          (await call("/public/stores/" + a.slug)).data.store.template,
          template,
        );
        state = (await call("/business/state", "GET", undefined, a.cookie))
          .data;
      }
      const storeLocation = {
        latitude: 18.52043,
        longitude: 73.856744,
        accuracyMeters: 15,
      };
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "store.update",
                  storeId,
                  data: { location: storeLocation },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.deepEqual(state.data.stores[0].location, storeLocation);
      assert.deepEqual(
        (await call("/public/stores/" + a.slug)).data.store.location,
        storeLocation,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "store.update",
                  storeId,
                  data: {
                    description:
                      "Profile update preserves the separately saved location",
                  },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.deepEqual(state.data.stores[0].location, storeLocation);
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "store.update",
                  storeId,
                  data: { location: { latitude: 100, longitude: 20 } },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        422,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { location: null } },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/public/stores/" + a.slug)).data.store.location,
        null,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      const qrSettings = {
        heading: "Scan our pharmacy website",
        caption: "Check medicine availability",
        showPhone: true,
      };
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { qrCode: qrSettings } },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.deepEqual(state.data.stores[0].qrCode, qrSettings);
      assert.equal(new URL(state.storefrontOrigin).protocol, "http:");
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "store.update",
                  storeId,
                  data: { qrCode: { ...qrSettings, heading: "" } },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        422,
      );
      const otherStore = (
        await call("/business/state", "GET", undefined, b.cookie)
      ).data.data.stores[0].id;
      assert.equal(
        (
          await call(
            "/business/subdomain?storeId=" + storeId + "&slug=" + a.slug,
          )
        ).status,
        401,
      );
      const checkAddress = async (slug, account = a, id = storeId) =>
        call(
          "/business/subdomain?" + new URLSearchParams({ storeId: id, slug }),
          "GET",
          undefined,
          account.cookie,
        );
      assert.equal((await checkAddress(a.slug)).data.current, true);
      assert.equal((await checkAddress(b.slug)).data.available, false);
      assert.equal((await checkAddress("admin")).status, 422);
      assert.equal((await checkAddress("invalid.slug")).status, 422);
      assert.equal((await checkAddress(a.slug, a, otherStore)).status, 404);
      const newAddress = prefix + "-new-address";
      assert.equal((await checkAddress(newAddress)).data.available, true);
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { slug: b.slug } },
              ],
            },
            a.cookie,
          )
        ).status,
        409,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { slug: newAddress } },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      assert.equal((await call("/public/stores/" + newAddress)).status, 200);
      assert.equal((await call("/public/stores/" + a.slug)).status, 404);
      assert.equal(
        (await checkAddress(newAddress, b, otherStore)).data.available,
        false,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.equal(state.data.stores[0].slug, newAddress);
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { slug: a.slug } },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.equal((await call("/public/stores/" + a.slug)).status, 200);
      const raceAddress = prefix + "-race";
      const otherState = (
        await call("/business/state", "GET", undefined, b.cookie)
      ).data;
      assert.equal((await checkAddress(raceAddress)).data.available, true);
      assert.equal(
        (await checkAddress(raceAddress, b, otherStore)).data.available,
        true,
      );
      const claims = await Promise.all([
        call(
          "/business/commands",
          "POST",
          {
            revision: state.revision,
            operations: [
              { kind: "store.update", storeId, data: { slug: raceAddress } },
            ],
          },
          a.cookie,
        ),
        call(
          "/business/commands",
          "POST",
          {
            revision: otherState.revision,
            operations: [
              {
                kind: "store.update",
                storeId: otherStore,
                data: { slug: raceAddress },
              },
            ],
          },
          b.cookie,
        ),
      ]);
      assert.deepEqual(
        claims.map((result) => result.status).sort(),
        [200, 409],
      );
      for (const [account, id] of [
        [a, storeId],
        [b, otherStore],
      ]) {
        const fresh = (
          await call("/business/state", "GET", undefined, account.cookie)
        ).data;
        if (fresh.data.stores[0].slug !== account.slug)
          assert.equal(
            (
              await call(
                "/business/commands",
                "POST",
                {
                  revision: fresh.revision,
                  operations: [
                    {
                      kind: "store.update",
                      storeId: id,
                      data: { slug: account.slug },
                    },
                  ],
                },
                account.cookie,
              )
            ).status,
            200,
          );
      }
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      const medicine = {
        name: "Atomic medicine",
        sku: "ATOMIC",
        pack: "10 tablets",
        quantity: 5,
        price: 20,
      };
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "medicines.create",
                  storeId: otherStore,
                  data: medicine,
                },
              ],
            },
            a.cookie,
          )
        ).status,
        404,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "store.update", storeId, data: { suspended: false } },
              ],
            },
            a.cookie,
          )
        ).status,
        422,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "staff.create",
                  storeId,
                  data: {
                    name: "Bad",
                    email: prefix + "badstaff@example.test",
                    role: "Superadmin",
                  },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        422,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "medicines.create", storeId, data: medicine },
              ],
            },
            a.cookie,
            { Origin: "https://attacker.example" },
          )
        ).status,
        403,
      );
      const concurrent = await Promise.all([
        call(
          "/business/commands",
          "POST",
          {
            revision: state.revision,
            operations: [{ kind: "medicines.create", storeId, data: medicine }],
          },
          a.cookie,
        ),
        call(
          "/business/commands",
          "POST",
          {
            revision: state.revision,
            operations: [
              {
                kind: "medicines.create",
                storeId,
                data: { ...medicine, sku: "OTHER" },
              },
            ],
          },
          a.cookie,
        ),
      ]);
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      const beforeCount = state.data.stores[0].medicines.length;
      const rollback = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "medicines.create",
              storeId,
              data: { ...medicine, sku: "ROLLBACK" },
            },
            {
              kind: "medicines.create",
              storeId,
              data: { ...medicine, quantity: -1 },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(rollback.status, 422);
      assert.equal(
        (await call("/business/state", "GET", undefined, a.cookie)).data.data
          .stores[0].medicines.length,
        beforeCount,
      );
      const imported = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "medicines.bulk",
              storeId,
              data: {
                rows: [
                  { ...medicine, sku: "IMPORT1" },
                  { ...medicine, sku: "IMPORT2" },
                ],
              },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(imported.status, 200);
      state = imported.data;
      // Invitations activate only through one-use, realm-scoped tokens.
      const invite = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [
            {
              kind: "staff.create",
              storeId,
              data: {
                name: "Viewer",
                email: prefix + "member@example.test",
                role: "Viewer",
              },
            },
          ],
        },
        a.cookie,
      );
      assert.equal(invite.status, 200);
      memberAccount = await User.findOne({
        where: { email: prefix + "member@example.test" },
      });
      const mail = await MailMessage.findOne({
        where: { recipient: memberAccount.email },
      });
      const token = /token=([a-f0-9]{64})/.exec(mail.body)[1];
      assert.equal(
        (
          await call("/platform/auth/reset-password", "POST", {
            token,
            password: "new-long-member-password",
          })
        ).status,
        422,
      );
      assert.equal(
        (
          await call("/auth/reset-password", "POST", {
            token,
            password: "new-long-member-password",
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await call("/auth/reset-password", "POST", {
            token,
            password: "new-long-member-password",
          })
        ).status,
        422,
      );
      const member = await call("/auth/login", "POST", {
        email: memberAccount.email,
        password: "new-long-member-password",
      });
      assert.equal(member.status, 200);
      assert.equal(
        (
          await call(
            "/business/subdomain?" +
              new URLSearchParams({ storeId, slug: a.slug }),
            "GET",
            undefined,
            member.cookie,
          )
        ).status,
        403,
      );

      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: invite.data.revision,
              operations: [
                { kind: "medicines.create", storeId, data: medicine },
              ],
            },
            member.cookie,
          )
        ).status,
        403,
      );
      assert.equal(
        (await call("/admin/medicines", "POST", medicine, member.cookie))
          .status,
        403,
      );
      await memberAccount.update({ role: "Manager" });
      try {
        assert.equal(
          (
            await call(
              "/business/subdomain?" +
                new URLSearchParams({ storeId, slug: a.slug }),
              "GET",
              undefined,
              member.cookie,
            )
          ).status,
          403,
        );
        const managerState = (
          await call("/business/state", "GET", undefined, member.cookie)
        ).data;
        assert.equal(
          (
            await call(
              "/business/commands",
              "POST",
              {
                revision: managerState.revision,
                operations: [
                  {
                    kind: "store.update",
                    storeId,
                    data: { slug: prefix + "-manager" },
                  },
                ],
              },
              member.cookie,
            )
          ).status,
          403,
        );
      } finally {
        await memberAccount.update({ role: "Viewer" });
      }
      assert.equal(
        (
          await call("/platform/auth/login", "POST", {
            email: memberAccount.email,
            password: "new-long-member-password",
          })
        ).status,
        401,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      const requested = await call(
        "/business/commands",
        "POST",
        {
          revision: state.revision,
          operations: [{ kind: "subscription.request", storeId, data: {} }],
        },
        a.cookie,
      );
      assert.equal(requested.status, 200);
      assert.equal(requested.data.data.stores[0].plan, "Kemisto Complete");
      assert(
        requested.data.data.tickets.some(
          (t) => t.subject === "Kemisto Complete activation request",
        ),
      );
      const invoice = await Invoice.create({
        pharmacyId: Number(storeId),
        plan: "Kemisto Complete",
        amount: 500,
        status: "Awaiting payment",
      });
      assert.equal(invoice.status, "Awaiting payment");
      assert.equal(
        (
          await call(
            "/platform/commands",
            "POST",
            {
              operations: [
                {
                  kind: "invoice.mark-paid",
                  id: invoice.id,
                  data: { reference: "TEST-REFERENCE" },
                },
              ],
            },
            platformCookie,
          )
        ).status,
        200,
      );
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.equal(state.data.stores[0].plan, "Kemisto Complete");
      // Agent tokens are scoped, revocable and idempotent.
      const agent = await call(
        "/business/agent",
        "POST",
        { storeId, action: "issue" },
        a.cookie,
      );
      assert.equal(agent.status, 200);
      const syncBody = {
        batchId: "test-batch",
        rows: [{ ...medicine, sku: "SYNC" }],
      };
      const agentHeaders = { Authorization: "Bearer " + agent.data.token };
      assert.equal(
        (
          await call(
            "/agent/inventory",
            "POST",
            syncBody,
            undefined,
            agentHeaders,
          )
        ).status,
        200,
      );
      const replay = await call(
        "/agent/inventory",
        "POST",
        syncBody,
        undefined,
        agentHeaders,
      );
      assert.equal(replay.data.replayed, true);
      assert.equal(
        (
          await call(
            "/agent/inventory",
            "POST",
            { ...syncBody, rows: [{ ...medicine, sku: "DIFFERENT" }] },
            undefined,
            agentHeaders,
          )
        ).status,
        409,
      );
      await call(
        "/business/agent",
        "POST",
        { storeId, action: "revoke" },
        a.cookie,
      );
      assert.equal(
        (
          await call(
            "/agent/inventory",
            "POST",
            syncBody,
            undefined,
            agentHeaders,
          )
        ).status,
        401,
      );
      const pageEvent = await call(
        "/public/stores/" + a.slug + "/events",
        "POST",
        { type: "visit" },
        undefined,
        { Origin: "http://" + a.slug + ".localhost:3002" },
      );
      assert.equal(pageEvent.status, 204);
      assert.equal(
        (
          await call(
            "/business/analytics?storeId=" + storeId + "&days=7",
            "GET",
            undefined,
            a.cookie,
          )
        ).data.totals.visits,
        1,
      );
      assert.equal(
        (
          await call(
            "/business/analytics?storeId=" + otherStore,
            "GET",
            undefined,
            a.cookie,
          )
        ).status,
        404,
      );
      // Explicit revision counters reject stale platform writes even in the same second.
      const currentPlatform = (
        await call("/platform/state", "GET", undefined, platformCookie)
      ).data.data.stores.find((row) => row.id === storeId);
      const platformPatch = {
        operations: [
          {
            kind: "pharmacy.update",
            id: storeId,
            expectedVersion: currentPlatform.recordVersion,
            data: { plan: "Kemisto Complete" },
          },
        ],
      };
      assert.equal(
        (
          await call(
            "/platform/commands",
            "POST",
            platformPatch,
            platformCookie,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call(
            "/platform/commands",
            "POST",
            platformPatch,
            platformCookie,
          )
        ).status,
        409,
      );
      // Platform suspension affects both writes and public availability.
      let platformState = (
        await call("/platform/state", "GET", undefined, platformCookie)
      ).data;
      let pharmacy = platformState.data.stores.find(
        (row) => row.id === storeId,
      );
      assert.equal(
        (
          await call(
            "/platform/commands",
            "POST",
            {
              operations: [
                {
                  kind: "pharmacy.update",
                  id: storeId,
                  expectedVersion: pharmacy.recordVersion,
                  data: { suspended: true },
                },
              ],
            },
            platformCookie,
          )
        ).status,
        200,
      );
      assert.equal((await call("/public/stores/" + a.slug)).status, 404);
      state = (await call("/business/state", "GET", undefined, a.cookie)).data;
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                { kind: "medicines.create", storeId, data: medicine },
              ],
            },
            a.cookie,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            "/business/commands",
            "POST",
            {
              revision: state.revision,
              operations: [
                {
                  kind: "ticket.create",
                  storeId,
                  data: {
                    subject: "Appeal",
                    message: "Please review our pharmacy.",
                  },
                },
              ],
            },
            a.cookie,
          )
        ).status,
        200,
      );
      const rotated = await call(
        "/platform/auth/change-password",
        "POST",
        {
          currentPassword: "a-long-platform-password",
          password: "a-new-platform-password",
        },
        platformCookie,
      );
      assert.equal(rotated.status, 200);
      assert.equal(
        (await call("/platform/state", "GET", undefined, platformCookie))
          .status,
        401,
      );
      assert.equal(
        (await call("/platform/auth/logout", "POST", undefined, rotated.cookie))
          .status,
        204,
      );

      assert.equal(
        (await call("/platform/state", "GET", undefined, platformCookie))
          .status,
        401,
      );
      assert.equal(
        (await call("/auth/logout", "POST", undefined, a.cookie)).status,
        204,
      );
      assert.equal(
        (await call("/admin/profile", "GET", undefined, a.cookie)).status,
        401,
      );
    } finally {
      if (registrationChallenges.length)
        await RegistrationChallenge.destroy({
          where: { id: registrationChallenges },
        });
      if (memberAccount) {
        await AccountToken.destroy({
          where: { accountId: memberAccount.id, realm: "business" },
        });
        await MailMessage.destroy({
          where: { recipient: memberAccount.email },
        });
      }
      if (platformAccount)
        await PlatformAdmin.destroy({ where: { id: platformAccount.id } });
      for (const owner of owners)
        await Pharmacy.destroy({
          where: { slug: typeof owner === "string" ? owner : owner.slug },
        });
      await new Promise((resolve) => server.close(resolve));
      for (const businessId of businessIds)
        await Business.destroy({ where: { id: businessId } });
      await db.close();
    }
  },
);

import { fail } from "../utils/response.js";

/** Provider boundary. Connect the chosen vendor here when its API details are supplied.
 * An optional private delivery gateway can implement the documented contract below.
 */
export function whatsappConfiguration() {
  const endpoint = process.env.WHATSAPP_OTP_DELIVERY_URL;
  const token = process.env.WHATSAPP_OTP_DELIVERY_TOKEN;
  if (!endpoint || !token)
    throw fail(
      503,
      "WhatsApp OTP delivery is not configured yet. Please try again after setup.",
    );
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw fail(503, "WhatsApp OTP delivery configuration is invalid.");
  }
  if (url.protocol !== "https:")
    throw fail(503, "WhatsApp OTP delivery requires an HTTPS endpoint.");
  return { endpoint: url.href, token };
}
export async function sendRegistrationOtp(
  { phone, code },
  { fetchImpl = fetch } = {},
) {
  const config = whatsappConfiguration();
  let response;
  try {
    response = await fetchImpl(config.endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
      },
      body: JSON.stringify({
        to: phone,
        code,
        purpose: "business_registration",
        expiresInSeconds: 300,
        brand: "Kemisto",
      }),
    });
    const result = await response.json();
    if (
      !response.ok ||
      result.accepted !== true ||
      typeof result.messageId !== "string" ||
      !result.messageId
    )
      throw new Error("Delivery not accepted");
  } catch {
    // Never expose provider bodies, access tokens or OTPs in errors or logs.
    throw fail(
      502,
      "Could not send the WhatsApp code. Please try again shortly.",
    );
  }
}

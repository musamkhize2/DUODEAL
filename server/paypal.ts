import { createHash, randomUUID } from "node:crypto";

const BASE = "https://api-m.sandbox.paypal.com";
export function paypalBaseUrl() { return BASE; }
export function amountFromTerms(terms: Record<string, unknown>) {
  const unit = String(terms.unitPrice ?? "");
  const quantity = Number(terms.quantity);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(unit) || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Accepted terms have invalid payment amount.");
  const [whole, fraction = ""] = unit.split(".");
  let cents = (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))) * BigInt(quantity);
  if (terms.deliveryCharge !== undefined && terms.deliveryCharge !== null) {
    const charge = String(terms.deliveryCharge);
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(charge)) throw new Error("Accepted delivery charge is invalid.");
    const [chargeWhole, chargeFraction = ""] = charge.split(".");
    cents += BigInt(chargeWhole) * 100n + BigInt(chargeFraction.padEnd(2, "0"));
  }
  if (cents <= 0n || cents > 999999999999n) throw new Error("Accepted terms exceed supported payment amount.");
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
export function hasSeparatePaymentConsent(value: unknown): value is true { return value === true; }
export function validCurrency(value: unknown): value is string { return typeof value === "string" && /^[A-Z]{3}$/.test(value); }
export function requestKey(acceptanceId: number, buyerId: number) { return createHash("sha256").update(`duodeal-sandbox:${acceptanceId}:${buyerId}`).digest("hex"); }
export function newPaymentId() { return randomUUID(); }

let tokenCache: { token: string; expires: number } | undefined;
async function accessToken() {
  const id = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) throw new Error("PayPal sandbox credentials are missing: configure PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in Webdev Development secrets.");
  if (tokenCache && tokenCache.expires > Date.now() + 30000) return tokenCache.token;
  const response = await fetch(`${BASE}/v1/oauth2/token`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
  if (!response.ok) throw new Error("PayPal sandbox authentication failed.");
  const body = await response.json() as { access_token: string; expires_in: number };
  tokenCache = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return tokenCache.token;
}
async function paypal(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  const response = await fetch(`${BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`PayPal sandbox request failed (${response.status}).`);
  return body as any;
}
export async function createOrder(amount: string, currency: string, acceptanceId: number, idempotency: string, returnUrl: string, cancelUrl: string) {
  return paypal("/v2/checkout/orders", { method: "POST", headers: { "PayPal-Request-Id": idempotency }, body: JSON.stringify({ intent: "CAPTURE", purchase_units: [{ reference_id: String(acceptanceId), custom_id: String(acceptanceId), amount: { currency_code: currency, value: amount } }], application_context: { return_url: returnUrl, cancel_url: cancelUrl, user_action: "PAY_NOW" } }) });
}
export async function captureOrder(orderId: string, idempotency: string) { return paypal(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", headers: { "PayPal-Request-Id": idempotency }, body: "{}" }); }
export async function verifyWebhook(headers: Record<string, string | string[] | undefined>, event: unknown) {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) throw new Error("PayPal sandbox webhook verification is unavailable: configure PAYPAL_WEBHOOK_ID in Webdev Development secrets.");
  const h = (key: string) => { const v = headers[key]; return Array.isArray(v) ? v[0] : v; };
  const result = await paypal("/v1/notifications/verify-webhook-signature", { method: "POST", body: JSON.stringify({ auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"), transmission_id: h("paypal-transmission-id"), transmission_sig: h("paypal-transmission-sig"), transmission_time: h("paypal-transmission-time"), webhook_id: webhookId, webhook_event: event }) });
  return result.verification_status === "SUCCESS";
}

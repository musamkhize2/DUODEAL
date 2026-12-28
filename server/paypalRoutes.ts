import type { Express, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { createContext } from "./_core/context";
import { getDb } from "./db";
import { dealRequests, paypalPayments, paypalWebhookEvents, quotationAcceptances } from "../drizzle/schema";
import { amountFromTerms, captureOrder, createOrder, newPaymentId, requestKey, validCurrency, verifyWebhook, hasSeparatePaymentConsent } from "./paypal";

export function registerPaypalRoutes(app: Express) {
  app.post("/api/paypal/webhook", async (req: Request, res: Response) => {
    try {
      const event = req.body as any;
      if (!event?.id || !event?.event_type || !await verifyWebhook(req.headers, event)) return res.sendStatus(400);
      const db = await getDb(); if (!db) return res.sendStatus(503);
      await db.transaction(async tx => {
        const [seen] = await tx.select({ eventId: paypalWebhookEvents.eventId }).from(paypalWebhookEvents).where(eq(paypalWebhookEvents.eventId, event.id)).limit(1);
        if (seen) return;
        await tx.insert(paypalWebhookEvents).values({ eventId: event.id, eventType: event.event_type });
        const orderId = event.resource?.supplementary_data?.related_ids?.order_id || event.resource?.id;
        const capStatus = event.resource?.status;
        if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
          await tx.update(paypalPayments).set({ status: "approved" }).where(and(eq(paypalPayments.providerOrderId, orderId), eq(paypalPayments.status, "created")));
        }
        if (event.event_type === "PAYMENT.CAPTURE.COMPLETED" && capStatus === "COMPLETED") {
          const [payment] = await tx.select().from(paypalPayments).where(eq(paypalPayments.providerOrderId, orderId)).limit(1);
          const cap = event.resource?.amount;
          if (payment && cap?.value === payment.amount && cap?.currency_code === payment.currency) await tx.update(paypalPayments).set({ status: "completed", capturedAt: new Date() }).where(eq(paypalPayments.id, payment.id));
        }
        if (["PAYMENT.CAPTURE.DENIED", "PAYMENT.CAPTURE.DECLINED"].includes(event.event_type)) await tx.update(paypalPayments).set({ status: "failed" }).where(eq(paypalPayments.providerOrderId, orderId));
      });
      return res.sendStatus(200);
    } catch { return res.sendStatus(400); }
  });
  app.post("/api/paypal/orders", async (req, res) => {
    try {
      const ctx = await createContext({ req, res } as any); if (!ctx.user) return res.sendStatus(401);
      if (!hasSeparatePaymentConsent(req.body?.consent) || !Number.isSafeInteger(req.body?.acceptanceId)) return res.status(400).json({ error: "Separate explicit buyer payment consent is required." });
      const db = await getDb(); if (!db) return res.sendStatus(503);
      const [acceptance] = await db.select().from(quotationAcceptances).where(and(eq(quotationAcceptances.id, req.body.acceptanceId), eq(quotationAcceptances.buyerUserId, ctx.user.id))).limit(1);
      if (!acceptance) return res.sendStatus(404);
      const terms = acceptance.termsSnapshot as Record<string, unknown>;
      if (!["inclusive", "not_applicable"].includes(String(terms.taxTreatment)) || terms.deliveryCharge === undefined || terms.deliveryCharge === null) return res.status(409).json({ error: "Checkout is unavailable until accepted tax treatment and delivery charge are explicit." });
      const amount = amountFromTerms(terms); const currency = terms.currency;
      if (!validCurrency(currency)) return res.status(400).json({ error: "Accepted quote currency is invalid." });
      const [prior] = await db.select().from(paypalPayments).where(eq(paypalPayments.acceptanceId, acceptance.id)).limit(1);
      if (prior?.providerOrderId) return res.json({ paymentId: prior.id, orderId: prior.providerOrderId, status: prior.status });
      const paymentId = prior?.id ?? newPaymentId();
      if (!prior) await db.insert(paypalPayments).values({ id: paymentId, acceptanceId: acceptance.id, buyerUserId: ctx.user.id, amount, currency, status: "creating", consentAt: new Date() });
      const configuredOrigin = process.env.PAYPAL_APP_ORIGIN;
      const origin = configuredOrigin ? new URL(configuredOrigin) : null;
      if (!origin || origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash) return res.status(503).json({ error: "A trusted HTTPS sandbox return origin is not configured: set PAYPAL_APP_ORIGIN to this Development app origin." });
      const returnUrl = new URL("/", origin); returnUrl.searchParams.set("paypal_return", paymentId);
      const cancelUrl = new URL("/", origin); cancelUrl.searchParams.set("paypal_cancel", paymentId);
      const order = await createOrder(amount, currency, acceptance.id, requestKey(acceptance.id, ctx.user.id), returnUrl.toString(), cancelUrl.toString());
      const link = order.links?.find((x: any) => x.rel === "approve")?.href;
      if (!order.id || !link) throw new Error("PayPal did not return an approval link.");
      await db.update(paypalPayments).set({ providerOrderId: order.id, status: "created" }).where(eq(paypalPayments.id, paymentId));
      return res.json({ paymentId, orderId: order.id, approveUrl: link, status: "created" });
    } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : "Unable to create sandbox checkout." }); }
  });
  app.get("/api/paypal/status/:paymentId", async (req, res) => {
    try {
      const ctx = await createContext({ req, res } as any); if (!ctx.user) return res.sendStatus(401);
      const db = await getDb(); if (!db) return res.sendStatus(503);
      const [payment] = await db.select({ status: paypalPayments.status }).from(paypalPayments).where(and(eq(paypalPayments.id, req.params.paymentId), eq(paypalPayments.buyerUserId, ctx.user.id))).limit(1);
      if (!payment) return res.sendStatus(404);
      return res.json({ status: payment.status });
    } catch { return res.sendStatus(503); }
  });
  app.post("/api/paypal/capture", async (req, res) => {
    try {
      const ctx = await createContext({ req, res } as any); if (!ctx.user) return res.sendStatus(401);
      if (typeof req.body?.paymentId !== "string") return res.sendStatus(400);
      const db = await getDb(); if (!db) return res.sendStatus(503);
      const [payment] = await db.select().from(paypalPayments).where(and(eq(paypalPayments.id, req.body.paymentId), eq(paypalPayments.buyerUserId, ctx.user.id))).limit(1);
      if (!payment?.providerOrderId) return res.sendStatus(404);
      if (payment.status === "completed") return res.json({ status: "completed" });
      if (["created", "approved"].includes(payment.status)) await captureOrder(payment.providerOrderId, `${payment.id}-capture`);
      // Capture response/redirect is not authoritative locally; signed webhook sets final status.
      return res.json({ status: "pending_webhook_confirmation" });
    } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : "Unable to request sandbox capture." }); }
  });
}

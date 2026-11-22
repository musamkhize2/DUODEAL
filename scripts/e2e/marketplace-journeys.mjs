#!/usr/bin/env node
/**
 * DUODEAL marketplace end-to-end journey harness.
 *
 * IMPORTANT: this script performs persistent writes through the real application API.
 * Run it only against a dedicated disposable staging deployment backed by an isolated
 * database and dedicated test accounts. The managed project database is shared with
 * production and must never be used by this script.
 *
 * The harness intentionally does not delete records: the current API has no safe
 * test-data cleanup workflow. Use a disposable database/snapshot and reset that
 * database through its own administration tooling after the run.
 */
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const REQUIRED_CONFIRMATION = "I_CONFIRM_DISPOSABLE_ISOLATED_TEST_DATABASE";
const baseUrl = process.env.DUODEAL_E2E_BASE_URL;
const confirmation = process.env.DUODEAL_E2E_DATASET_CONFIRMATION;
const freshAccounts = process.env.DUODEAL_E2E_FRESH_ACCOUNTS;
const allowWrites = process.env.DUODEAL_E2E_ALLOW_WRITES;
const buyerCookie = process.env.DUODEAL_E2E_BUYER_COOKIE;
const sellerCookie = process.env.DUODEAL_E2E_SELLER_COOKIE;
const merchantCookie = process.env.DUODEAL_E2E_MERCHANT_COOKIE;

function refuse(message) {
  console.error(`E2E preflight refused: ${message}`);
  process.exit(2);
}

if (process.argv.includes("--help")) {
  console.log(`DUODEAL marketplace journey harness (writes test records)

Required environment:
  DUODEAL_E2E_BASE_URL              Dedicated staging app URL (never a Manus Preview URL)
  DUODEAL_E2E_ALLOW_WRITES          Set exactly to 1
  DUODEAL_E2E_DATASET_CONFIRMATION  Set exactly to ${REQUIRED_CONFIRMATION}
  DUODEAL_E2E_FRESH_ACCOUNTS        Set exactly to 1 for three newly provisioned test users
  DUODEAL_E2E_BUYER_COOKIE          Full webdev_app_session cookie pair for the buyer test account
  DUODEAL_E2E_SELLER_COOKIE         Full webdev_app_session cookie pair for the seller test account
  DUODEAL_E2E_MERCHANT_COOKIE       Full webdev_app_session cookie pair for the merchant test account

All three accounts must be distinct and dedicated to this test. The selected app must
use a disposable database isolated from development and production. The harness writes
merchant profiles, offers, requests, GroupBuy rows, quotations and negotiation events.
It intentionally leaves generated rows behind; reset the disposable DB snapshot after
running. No cookie values are printed or stored in this script.

Run with: pnpm test:e2e:marketplace
`);
  process.exit(0);
}

if (!baseUrl) refuse("DUODEAL_E2E_BASE_URL is required.");
if (allowWrites !== "1") refuse("writes are disabled; set DUODEAL_E2E_ALLOW_WRITES=1 only after confirming the target is disposable.");
if (confirmation !== REQUIRED_CONFIRMATION) refuse("the isolated disposable-database confirmation is missing or incorrect.");
if (freshAccounts !== "1") refuse("DUODEAL_E2E_FRESH_ACCOUNTS=1 is required; use three newly provisioned test accounts with no existing merchant profile or test data.");
for (const [name, value] of Object.entries({ buyerCookie, sellerCookie, merchantCookie })) {
  if (!value?.trim()) refuse(`missing session cookie environment value for ${name}.`);
}

let parsedBase;
try { parsedBase = new URL(baseUrl); } catch { refuse("DUODEAL_E2E_BASE_URL must be a valid absolute URL."); }
if (!["http:", "https:"].includes(parsedBase.protocol)) refuse("only HTTP(S) staging URLs are supported.");
if (parsedBase.username || parsedBase.password) refuse("credentials must not be embedded in DUODEAL_E2E_BASE_URL.");
const host = parsedBase.hostname.toLowerCase();
if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
  refuse("localhost is not accepted because the local app may still use the shared managed database; use a separately provisioned disposable staging environment.");
}
if (host.endsWith(".manus.computer") || host.endsWith(".manus.space") || host.endsWith(".manus.ai")) {
  refuse("Manus Preview/managed origins are not accepted because their database may be shared with production.");
}
if (buyerCookie === sellerCookie || buyerCookie === merchantCookie || sellerCookie === merchantCookie) {
  refuse("buyer, seller, and merchant cookies must represent three distinct accounts.");
}
if (!buyerCookie.includes("webdev_app_session=") || !sellerCookie.includes("webdev_app_session=") || !merchantCookie.includes("webdev_app_session=")) {
  refuse("each session value must be a full webdev_app_session cookie pair.");
}

const base = parsedBase.toString().replace(/\/$/, "");
const runId = `E2E-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
const accounts = {
  buyer: { cookie: buyerCookie },
  seller: { cookie: sellerCookie },
  merchant: { cookie: merchantCookie },
};
let checks = 0;

function pass(label) {
  checks += 1;
  console.log(`PASS ${label}`);
}

function assertEqual(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  pass(label);
}

async function trpc(account, procedure, input, { mutation = false, expectError = false } = {}) {
  const url = new URL(`${base}/api/trpc/${procedure}`);
  const headers = {
    cookie: account?.cookie ?? "",
    accept: "application/json",
  };
  const options = { method: mutation ? "POST" : "GET", headers };
  if (mutation) {
    headers["content-type"] = "application/json";
    options.body = JSON.stringify({ json: input ?? null });
  } else if (input !== undefined) {
    url.searchParams.set("input", JSON.stringify({ json: input }));
  }
  const response = await fetch(url, options);
  let envelope;
  try { envelope = await response.json(); } catch { throw new Error(`${procedure}: response was not JSON (HTTP ${response.status}).`); }
  const error = envelope?.error?.json;
  if (expectError) {
    assert.ok(error, `${procedure}: expected an API error, received a success response.`);
    return { response, error };
  }
  if (!response.ok || error) {
    // Do not dump response bodies: they can include private participant data.
    throw new Error(`${procedure}: HTTP ${response.status}; ${error?.data?.code ?? "API_ERROR"}: ${error?.message ?? "request failed"}`);
  }
  const result = envelope?.result?.data;
  return result && Object.hasOwn(result, "json") ? result.json : result;
}

function futureIso(ms) { return new Date(Date.now() + ms).toISOString(); }
function findByTitle(rows, title, pick = x => x) {
  const found = rows.find(row => pick(row).title === title);
  assert.ok(found, `Expected test record not found: ${title}`);
  return found;
}

try {
  console.log(`DUODEAL isolated E2E run ${runId}`);
  console.log(`Target host: ${host} (session cookie values are never logged)`);

  // An anonymous attempt must fail before performing a protected profile write.
  const anonymousMutation = await trpc(null, "deal.profile.create", {
    businessName: `${runId} anonymous attempt`, businessType: "test", countryCode: "ZA", city: "Durban",
  }, { mutation: true, expectError: true });
  assert.equal(anonymousMutation.error.data?.code, "UNAUTHORIZED");
  pass("anonymous profile mutation is rejected before a write");

  // 1. Establish three real, separate authenticated identities.
  const [buyerUser, sellerUser, merchantUser] = await Promise.all([
    trpc(accounts.buyer, "auth.me"),
    trpc(accounts.seller, "auth.me"),
    trpc(accounts.merchant, "auth.me"),
  ]);
  for (const [label, user] of [["buyer", buyerUser], ["seller", sellerUser], ["merchant", merchantUser]]) {
    assert.ok(user?.id, `${label} session did not resolve to an authenticated user.`);
  }
  assert.equal(new Set([buyerUser.id, sellerUser.id, merchantUser.id]).size, 3, "the three session cookies must resolve to three different users.");
  pass("three distinct authenticated roles");

  // 2. Merchant profile and offer publication/discovery.
  const businessName = `${runId} Trade House`;
  await trpc(accounts.merchant, "deal.profile.create", {
    businessName, businessType: "Wholesale supplier", countryCode: "ZA", city: "Durban",
  }, { mutation: true });
  const profile = await trpc(accounts.merchant, "deal.profile.mine");
  assert.equal(profile?.businessName, businessName);
  assert.equal(profile?.verificationStatus, "pending", "new merchant must never appear verified by default.");
  pass("merchant profile created and correctly pending review");

  const merchantOfferTitle = `${runId} Merchant bulk bolts`;
  await trpc(accounts.merchant, "deal.listings.create", {
    title: merchantOfferTitle,
    description: `${runId} test listing; no fulfilment implied.`,
    category: "Building & hardware",
    price: 12.5,
    currency: "zar",
    quantityAvailable: 1000,
    minimumOrder: 25,
    countryCode: "za",
    city: "Durban",
    deliveryTerms: "Test-only terms",
    expiresAt: futureIso(60 * 60 * 1000),
  }, { mutation: true });
  const merchantListings = await trpc(accounts.merchant, "deal.listings.mine");
  findByTitle(merchantListings, merchantOfferTitle);
  const publicListings = await trpc(null, "deal.listings.browse", { search: runId });
  assert.ok(publicListings.some(row => row.listing.title === merchantOfferTitle), "published merchant offer should be discoverable.");
  pass("merchant offer ownership and public discovery");
  const sellerListings = await trpc(accounts.seller, "deal.listings.mine");
  assert.ok(!sellerListings.some(row => row.title === merchantOfferTitle), "seller must not see merchant-owned offer in private listings.");
  pass("offer ownership isolation");

  // 3. Buyer request -> seller quotation -> negotiation -> explicit buyer decision.
  const requestTitle = `${runId} bulk packaging request`;
  await trpc(accounts.buyer, "deal.requests.create", {
    title: requestTitle,
    description: `${runId} test request for sealed packaging.`,
    category: "FMCG & groceries",
    quantity: 500,
    targetPrice: 7.25,
    maximumPrice: 9.5,
    currency: "ZAR",
    countryCode: "ZA",
    city: "Durban",
    deliveryRequirements: "Staging journey only",
    requiredBy: futureIso(30 * 24 * 60 * 60 * 1000),
    allowsGroupPurchase: true,
  }, { mutation: true });
  const buyerRequests = await trpc(accounts.buyer, "deal.requests.mine");
  const request = findByTitle(buyerRequests, requestTitle);
  assert.equal(Number(request.maximumPrice), 9.5);
  pass("buyer request persists with owner-only maximum authorized price");

  const sellerRequestFeed = await trpc(null, "deal.requests.openForSellers");
  const publicRequest = findByTitle(sellerRequestFeed, requestTitle);
  assert.equal(publicRequest.maximumPrice, undefined, "public seller request feed must not expose private price ceiling.");
  pass("public request feed omits buyer maximum price");

  await trpc(accounts.seller, "deal.quotations.create", {
    dealRequestId: request.id,
    unitPrice: 8.75,
    quantity: 500,
    currency: "ZAR",
    deliveryDays: 8,
    terms: `${runId} initial quote; transport terms to be agreed.`,
  }, { mutation: true });
  const sellerQuotes = await trpc(accounts.seller, "deal.quotations.mine");
  const quoteRow = sellerQuotes.find(row => row.request.title === requestTitle);
  assert.ok(quoteRow, "seller quotation should appear in seller's private workspace.");
  const quotationId = quoteRow.quotation.id;
  assert.equal(quoteRow.request.maximumPrice, null, "seller must not receive buyer maximum price through quotation response.");
  pass("seller quotation ownership and seller-safe response");

  const merchantQuoteView = await trpc(accounts.merchant, "deal.quotations.mine");
  assert.ok(!merchantQuoteView.some(row => row.quotation.id === quotationId), "nonparticipant merchant must not see buyer/seller quotation.");
  const merchantReadDenied = await trpc(accounts.merchant, "deal.quotations.events", { quotationId }, { expectError: true });
  assert.match(merchantReadDenied.error.message, /not a participant/i);
  pass("nonparticipant cannot list or read negotiation events");

  await trpc(accounts.seller, "deal.quotations.sendMessage", {
    quotationId, message: `${runId} clarification: delivery estimate excludes unloading.`, price: 8.25,
  }, { mutation: true });
  const buyerQuotes = await trpc(accounts.buyer, "deal.quotations.mine");
  const buyerQuote = buyerQuotes.find(row => row.quotation.id === quotationId);
  assert.equal(buyerQuote.request.maximumPrice, "9.50");
  assert.equal(Number(buyerQuote.quotation.unitPrice), 8.25, "counteroffer must become the current proposed unit price.");
  await trpc(accounts.buyer, "deal.quotations.decide", { quotationId, decision: "accepted" }, { mutation: true });
  const sellerQuoteAfterDecision = await trpc(accounts.seller, "deal.quotations.mine");
  const acceptedQuote = sellerQuoteAfterDecision.find(row => row.quotation.id === quotationId);
  assert.equal(acceptedQuote?.quotation.status, "accepted");
  const events = await trpc(accounts.buyer, "deal.quotations.events", { quotationId });
  assert.ok(events.some(row => row.event.eventType === "counteroffer" && Number(row.event.price) === 8.25), "counteroffer must be auditable.");
  assert.ok(events.some(row => row.event.eventType === "accepted" && row.event.actorUserId === buyerUser.id), "buyer acceptance must be attributable and auditable.");
  pass("counteroffer update, buyer authorization, and negotiation event history");

  const sellerDecisionDenied = await trpc(accounts.seller, "deal.quotations.decide", { quotationId, decision: "rejected" }, { mutation: true, expectError: true });
  assert.match(sellerDecisionDenied.error.message, /only the buyer/i, "seller must not decide for buyer.");
  const closedQuoteMessageDenied = await trpc(accounts.seller, "deal.quotations.sendMessage", { quotationId, message: `${runId} after closure` }, { mutation: true, expectError: true });
  assert.ok(closedQuoteMessageDenied.error, "closed quote must reject new messages.");
  pass("wrong-party decision and post-acceptance message are rejected");

  // 4. Seller's direct offer workflow, separate from the merchant profile journey.
  const sellerOfferTitle = `${runId} Seller surplus stock`;
  await trpc(accounts.seller, "deal.listings.create", {
    title: sellerOfferTitle,
    description: `${runId} surplus stock staging listing.`,
    category: "Wholesale & surplus",
    price: 21,
    currency: "ZAR",
    quantityAvailable: 240,
    minimumOrder: 20,
    countryCode: "ZA",
    city: "Pietermaritzburg",
    deliveryTerms: "Inspection required; test-only record",
  }, { mutation: true });
  const sellerOfferCheck = await trpc(null, "deal.listings.browse", { search: runId });
  assert.ok(sellerOfferCheck.some(row => row.listing.title === sellerOfferTitle));
  pass("individual seller offer publication and discovery");

  // 5. GroupBuy interest vs commitment and aggregate accounting.
  const groupTitle = `${runId} pooled packaging order`;
  const deadline = futureIso(32_000);
  await trpc(accounts.buyer, "deal.groups.create", {
    title: groupTitle,
    description: `${runId} group purchase journey test.`,
    category: "FMCG & groceries",
    targetQuantity: 4,
    unitPrice: 8.25,
    targetUnitPrice: 7.5,
    currency: "ZAR",
    countryCode: "ZA",
    city: "Durban",
    commitmentDeadline: deadline,
  }, { mutation: true });
  let groups = await trpc(null, "deal.groups.browse");
  let group = findByTitle(groups, groupTitle);
  const groupId = group.id;
  await trpc(accounts.merchant, "deal.groups.join", { groupId, quantity: 2, participation: "interest" }, { mutation: true });
  groups = await trpc(null, "deal.groups.browse");
  group = findByTitle(groups, groupTitle);
  assert.equal(group.currentQuantity, 0, "interest must not count as committed quantity.");
  assert.equal(group.interestedCount, 2, "creator and merchant are both stored as interested participants.");
  await trpc(accounts.seller, "deal.groups.join", { groupId, quantity: 4, participation: "committed" }, { mutation: true });
  groups = await trpc(null, "deal.groups.browse");
  group = findByTitle(groups, groupTitle);
  assert.equal(group.currentQuantity, 4);
  assert.equal(group.committedCount, 1);
  assert.equal(group.status, "target_reached");
  pass("GroupBuy interest and commitment tallies remain distinct");

  // The API only accepts future deadlines at creation. Wait for the short test deadline
  // rather than mutating the shared DB or fabricating an expired record.
  const expiryAt = Date.parse(deadline);
  await sleep(Math.max(0, expiryAt - Date.now() + 750));
  groups = await trpc(null, "deal.groups.browse");
  group = findByTitle(groups, groupTitle);
  assert.equal(group.status, "closed", "expired group should be presented as closed.");
  const expiredJoin = await trpc(accounts.merchant, "deal.groups.join", { groupId, quantity: 3, participation: "committed" }, { mutation: true, expectError: true });
  assert.ok(expiredJoin.error, "expired group must reject a new commitment.");
  pass("GroupBuy deadline closes public status and rejects late participation");

  // 6. Listing expiry behavior: create a record already past expiry in the disposable
  // database and verify it is filtered from public discovery.
  const expiredOfferTitle = `${runId} expired listing`;
  await trpc(accounts.seller, "deal.listings.create", {
    title: expiredOfferTitle,
    description: `${runId} expired listing exclusion check.`,
    category: "Other",
    price: 1,
    currency: "ZAR",
    quantityAvailable: 1,
    minimumOrder: 1,
    countryCode: "ZA",
    city: "Durban",
    deliveryTerms: "Not for sale",
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  }, { mutation: true });
  const activeOnly = await trpc(null, "deal.listings.browse", { search: runId });
  assert.ok(!activeOnly.some(row => row.listing.title === expiredOfferTitle), "expired offer must be hidden from public listing results.");
  pass("expired listing is absent from public marketplace");

  console.log(`\n${checks} assertions passed for ${runId}.`);
  console.log("Reminder: test data is retained. Reset only the disposable staging database using its separate snapshot/admin workflow.");
} catch (error) {
  console.error(`\nFAIL after ${checks} assertions: ${error instanceof Error ? error.message : "unknown failure"}`);
  console.error("No automatic cleanup was attempted. Treat created records as retained test data and reset only the isolated disposable database.");
  process.exitCode = 1;
}

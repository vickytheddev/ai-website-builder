import { describe, it, before, after, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.SECRET_KEY = "test-secret-key-for-unit-tests";
process.env.RAZORPAY_KEY_ID = "rzp_test_key";
process.env.RAZORPAY_SECRET = "rzp_test_secret";
process.env.FRONTEND_URL = "http://localhost:5173";
process.env.OPENROUTER_API_KEY = "test-openrouter-key";

const { default: app } = await import("../index.js");
const { default: extractJson } = await import("../utils/extractJson.js");
const { PLANS } = await import("../config/plan.js");
const { User } = await import("../models/userModel.js");
const { Website } = await import("../models/websiteModel.js");
const { Payment } = await import("../models/paymentModel.js");
const { default: razorpayInstance } = await import("../config/razorpay.js");

let server;
let baseUrl;

const TEST_USER_ID = new mongoose.Types.ObjectId();
const TEST_WEBSITE_ID = new mongoose.Types.ObjectId();
const TEST_PAYMENT_ID = new mongoose.Types.ObjectId();

function makeAuthCookie(userId = TEST_USER_ID) {
  const token = jwt.sign({ id: userId.toString() }, process.env.SECRET_KEY, { expiresIn: "1h" });
  return `token=${token}`;
}

describe("extractJson utility", () => {
  it("TC-UTIL-01: parses raw JSON object", async () => {
    const res = await extractJson('{"message":"ok","code":"<html></html>"}');
    assert.deepEqual(res, { message: "ok", code: "<html></html>" });
  });

  it("TC-UTIL-02: strips markdown code fences and surrounding prose", async () => {
    const res = await extractJson('Here is the output:\n```json\n{"message":"done","code":"<h1>Hi</h1>"}\n```\nEnjoy!');
    assert.deepEqual(res, { message: "done", code: "<h1>Hi</h1>" });
  });

  it("TC-UTIL-03: returns null on malformed JSON without throwing", async () => {
    const res = await extractJson('{"message": "broken", code: unquoted}');
    assert.equal(res, null);
  });

  it("TC-UTIL-04: returns null on empty or non-string input", async () => {
    assert.equal(await extractJson(""), null);
    assert.equal(await extractJson(null), null);
    assert.equal(await extractJson("no braces here"), null);
  });
});

describe("PLANS configuration", () => {
  it("TC-CFG-01: defines free, pro, and enterprise plans with valid prices and credits", () => {
    assert.equal(PLANS.free.price, 0);
    assert.equal(PLANS.pro.price, 499);
    assert.equal(PLANS.pro.credits, 500);
    assert.equal(PLANS.enterprise.price, 1499);
    assert.equal(PLANS.enterprise.credits, 1000);
  });
});

describe("Backend API Integration Tests", () => {
  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("TC-API-01: GET /api/health returns 200 ok", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { status: "ok" });
  });

  it("TC-AUTH-01: GET /api/auth/me without cookie returns 401", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(res.status, 401);
  });

  it("TC-AUTH-02: GET /api/auth/me with valid cookie returns user", async () => {
    mock.method(User, "findById", async () => ({
      _id: TEST_USER_ID,
      name: "Test User",
      email: "test@example.com",
      credits: 100,
      plan: "free",
    }));

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: makeAuthCookie() },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.email, "test@example.com");
  });

  it("TC-AUTH-03: GET /api/auth/me returns 401 if user was deleted from DB", async () => {
    mock.method(User, "findById", async () => null);

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: makeAuthCookie() },
    });
    assert.equal(res.status, 401);
  });

  it("TC-AUTH-04: POST /api/auth/google rejects forged body without idToken", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "victim@example.com", name: "Attacker" }),
    });
    assert.equal(res.status, 400);
  });

  it("TC-AUTH-05: POST /api/auth/google rejects invalid idToken", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "not-a-valid-jwt" }),
    });
    assert.equal(res.status, 401);
  });

  it("TC-PAY-01: POST /api/payment/order rejects free or invalid plan", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));

    const resFree = await fetch(`${baseUrl}/api/payment/order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ planId: "free" }),
    });
    assert.equal(resFree.status, 400);

    const resUnknown = await fetch(`${baseUrl}/api/payment/order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ planId: "hacked", amount: 1, credits: 999999 }),
    });
    assert.equal(resUnknown.status, 400);
  });

  it("TC-PAY-02: POST /api/payment/order enforces server-side plan price and credits", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));

    let capturedOrderOptions = null;
    mock.method(razorpayInstance.orders, "create", async (opts) => {
      capturedOrderOptions = opts;
      return { id: "order_test_123", amount: opts.amount, currency: opts.currency };
    });

    let capturedPaymentDoc = null;
    mock.method(Payment, "create", async (doc) => {
      capturedPaymentDoc = doc;
      return doc;
    });

    const res = await fetch(`${baseUrl}/api/payment/order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ planId: "pro", amount: 1, credits: 999999 }),
    });

    assert.equal(res.status, 200);
    assert.equal(capturedOrderOptions.amount, 49900);
    assert.equal(capturedPaymentDoc.amount, 499);
    assert.equal(capturedPaymentDoc.credits, 500);
  });

  it("TC-PAY-02B: POST /api/payment/order surfaces Razorpay SDK error description", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));
    mock.method(razorpayInstance.orders, "create", async () => {
      throw { statusCode: 401, error: { description: "Authentication failed" } };
    });

    const res = await fetch(`${baseUrl}/api/payment/order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ planId: "pro" }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.message, "Authentication failed");
  });

  it("TC-PAY-03: POST /api/payment/verify rejects tampered signature", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));

    const res = await fetch(`${baseUrl}/api/payment/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({
        razorpay_order_id: "order_123",
        razorpay_payment_id: "pay_123",
        razorpay_signature: "0".repeat(64),
      }),
    });
    assert.equal(res.status, 400);
  });

  it("TC-PAY-04: POST /api/payment/verify accepts valid signature and credits user", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));
    mock.method(Payment, "findOne", async () => ({
      _id: TEST_PAYMENT_ID,
      userId: TEST_USER_ID,
      planId: "pro",
      credits: 500,
      status: "pending",
    }));
    mock.method(Payment, "findOneAndUpdate", async () => ({
      _id: TEST_PAYMENT_ID,
      status: "paid",
    }));
    mock.method(User, "findByIdAndUpdate", async () => ({
      _id: TEST_USER_ID,
      credits: 600,
      plan: "pro",
    }));

    const orderId = "order_valid_1";
    const paymentId = "pay_valid_1";
    const sig = crypto
      .createHmac("sha256", process.env.RAZORPAY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const res = await fetch(`${baseUrl}/api/payment/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.user.credits, 600);
  });

  it("TC-WEB-01: GET /api/website/getbyslug/:slug is public and projects only safe fields", async () => {
    let selectedFields = null;
    mock.method(Website, "findOne", (query) => {
      assert.equal(query.deployed, true);
      return {
        select: async (fields) => {
          selectedFields = fields;
          return {
            title: "My Site",
            latestCode: "<html><body>Hello</body></html>",
            slug: "mysite123",
            deployed: true,
          };
        },
      };
    });

    const res = await fetch(`${baseUrl}/api/website/getbyslug/mysite123`);
    assert.equal(res.status, 200);
    assert.ok(selectedFields.includes("latestCode"));
    assert.ok(!selectedFields.includes("conversation"));
    const body = await res.json();
    assert.equal(body.title, "My Site");
  });

  it("TC-WEB-02: GET /api/website/getbyid/:id rejects invalid ObjectId with 400", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID }));

    const res = await fetch(`${baseUrl}/api/website/getbyid/not-an-objectid`, {
      headers: { Cookie: makeAuthCookie() },
    });
    assert.equal(res.status, 400);
  });

  it("TC-WEB-03: POST /api/website/generate refunds credits if AI returns invalid JSON", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID, credits: 100 }));
    mock.method(User, "findOneAndUpdate", async () => ({ _id: TEST_USER_ID, credits: 90 }));

    let refundInc = null;
    mock.method(User, "findByIdAndUpdate", async (_id, update) => {
      refundInc = update.$inc?.credits;
      return { _id: TEST_USER_ID, credits: 100 };
    });

    const originalFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (url, opts) => {
      if (String(url).includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "not json at all" } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(url, opts);
    });

    const res = await fetch(`${baseUrl}/api/website/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ prompt: "Build a portfolio site" }),
    });

    assert.equal(res.status, 502);
    assert.equal(refundInc, 10);
  });

  it("TC-WEB-04: POST /api/website/generate creates website and deducts 10 credits", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID, credits: 100 }));
    mock.method(User, "findOneAndUpdate", async () => ({ _id: TEST_USER_ID, credits: 90 }));
    mock.method(Website, "create", async (doc) => ({
      _id: TEST_WEBSITE_ID,
      ...doc,
    }));

    const originalFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (url, opts) => {
      if (String(url).includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    message: "Created portfolio",
                    code: "<!doctype html><html><body>Portfolio</body></html>",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(url, opts);
    });

    const res = await fetch(`${baseUrl}/api/website/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ prompt: "Build a portfolio site" }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.websiteId, TEST_WEBSITE_ID.toString());
    assert.equal(body.remainingCredits, 90);
  });

  it("TC-WEB-05: POST /api/website/update/:id appends user message before ai message", async () => {
    mock.method(User, "findById", async () => ({ _id: TEST_USER_ID, credits: 90 }));
    mock.method(User, "findOneAndUpdate", async () => ({ _id: TEST_USER_ID, credits: 85 }));

    const mockWebsite = {
      _id: TEST_WEBSITE_ID,
      user: TEST_USER_ID,
      latestCode: "<html><body>Old</body></html>",
      conversation: [{ role: "user", content: "Initial" }],
      save: async function () {
        return this;
      },
    };
    mock.method(Website, "findOne", async () => mockWebsite);

    const originalFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (url, opts) => {
      if (String(url).includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    message: "Updated hero",
                    code: "<html><body>New</body></html>",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(url, opts);
    });

    const res = await fetch(`${baseUrl}/api/website/update/${TEST_WEBSITE_ID}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeAuthCookie() },
      body: JSON.stringify({ prompt: "Make hero darker" }),
    });

    assert.equal(res.status, 200);
    assert.equal(mockWebsite.conversation[1].role, "user");
    assert.equal(mockWebsite.conversation[1].content, "Make hero darker");
    assert.equal(mockWebsite.conversation[2].role, "ai");
    assert.equal(mockWebsite.conversation[2].content, "Updated hero");
  });
});

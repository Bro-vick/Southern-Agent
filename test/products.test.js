import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { getCatalog, listProducts } from "../src/catalog.js";
import { getStock } from "../src/stock.js";
import { createApp } from "../src/server.js";

const catalog = getCatalog();
const stock = getStock();

async function withServer(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await run(server.address().port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function getProducts(port, path) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  const body = await response.json();
  return { status: response.status, body, headers: response.headers };
}

describe("listProducts", () => {
  it("returns every sample product when there is no filter", () => {
    const result = listProducts(catalog, {}, stock);

    assert.match(result.notice, /SAMPLE DATA/);
    assert.equal(result.currency, "NGN");
    assert.equal(result.products.length, catalog.products.length);
    assert.deepEqual(Object.keys(result.products[0]).sort(), [
      "colour",
      "coverage_m2_per_litre",
      "finish",
      "id",
      "name",
      "price_ngn",
      "tin_litres",
      "tins_on_hand",
      "use",
    ]);
  });

  it("filters by finish, ignoring case", () => {
    const result = listProducts(catalog, { finish: "MATT" }, stock);
    assert.equal(result.products.length, 2);
    assert.equal(result.products.every((product) => product.finish === "matt"), true);
  });

  it("filters by finish and use together", () => {
    const result = listProducts(catalog, { finish: "silk", use: "Interior Walls" }, stock);
    assert.equal(result.products.length, 2);
    assert.equal(result.products.every((product) => product.finish === "silk"), true);
  });

  it("returns an empty list when a filter matches nothing", () => {
    const result = listProducts(catalog, { finish: "gloss" }, stock);
    assert.deepEqual(result.products, []);
  });

  it("rejects an unknown query key and an empty filter", () => {
    assert.throws(() => listProducts(catalog, { colour: "white" }, stock), /Unknown query key/);
    assert.throws(() => listProducts(catalog, { finish: "  " }, stock), /finish must be a non-empty/);
  });
});

describe("GET /api/products", () => {
  it("serves the unfiltered catalog without calling the model", async () => {
    await withServer(createApp({
      runChat: async () => {
        throw new Error("runChat should not be called");
      },
    }), async (port) => {
      const { status, body, headers } = await getProducts(port, "/api/products");
      assert.equal(status, 200);
      assert.equal(body.products.length, 5);
      assert.match(headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
    });
  });

  it("applies one filter, both filters, and a filter with no matches", async () => {
    await withServer(createApp(), async (port) => {
      const matt = await getProducts(port, "/api/products?finish=matt");
      assert.equal(matt.status, 200);
      assert.equal(matt.body.products.length, 2);

      const silkInterior = await getProducts(port, "/api/products?finish=silk&use=interior%20walls");
      assert.equal(silkInterior.status, 200);
      assert.equal(silkInterior.body.products.length, 2);

      const none = await getProducts(port, "/api/products?finish=gloss");
      assert.equal(none.status, 200);
      assert.deepEqual(none.body.products, []);
    });
  });

  it("rejects an unknown query key with 400", async () => {
    await withServer(createApp(), async (port) => {
      const { status, body } = await getProducts(port, "/api/products?colour=white");
      assert.equal(status, 400);
      assert.match(body.error, /Unknown query key "colour"/);
    });
  });

  it("is not counted by the chat rate limit", async () => {
    const clock = { value: 5_000_000 };
    const app = createApp({
      rateLimit: {
        max: 1,
        windowMs: 60_000,
        now: () => clock.value,
        key: () => "same-ip",
      },
      runChat: async () => ({ reply: "Noted.", iterations: 1, stop: "completed", tools: [] }),
    });

    await withServer(app, async (port) => {
      const chat = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      assert.equal(chat.status, 200);
      const limited = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello again" }),
      });
      assert.equal(limited.status, 429);

      const products = await getProducts(port, "/api/products?finish=matt");
      assert.equal(products.status, 200);
      assert.equal(products.body.products.length, 2);
    });
  });
});

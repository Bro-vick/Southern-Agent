import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { buildSystemPrompt } from "../src/prompt.js";
import { searchProducts } from "../src/search.js";
import { createTools } from "../src/tools.js";
import { getStock } from "../src/stock.js";

const catalog = getCatalog();

describe("searchProducts", () => {
  it("finds both silk tins and leaves the matt tins out", () => {
    const result = searchProducts({ query: "SILK" }, catalog);

    assert.equal(result.sample_data, true);
    assert.equal(result.query, "SILK");
    assert.deepEqual(
      result.products.map((product) => product.id),
      ["southern-silk-4", "southern-silk-20"],
    );
    assert.equal(result.products[0].price_ngn, 14200);
    assert.match(result.summary, /₦14,200/);
    assert.match(result.summary, /₦62,000/);
  });

  it("ranks the 20 L matt tin ahead of the 4 L tin when the query says 20", () => {
    const result = searchProducts({ query: "standard matt 20" }, catalog);

    const ids = result.products.map((product) => product.id);
    assert.equal(ids[0], "southern-standard-matt-20");
    assert.ok(ids.indexOf("southern-standard-matt-20") < ids.indexOf("southern-standard-matt-4"));
    assert.ok(ids.indexOf("southern-standard-matt-4") < ids.indexOf("southern-silk-20"));
    assert.equal(ids.includes("southern-silk-4"), false);
  });

  it("matches a word that only appears in the description", () => {
    const result = searchProducts({ query: "washable" }, catalog);

    assert.deepEqual(
      result.products.map((product) => product.id),
      ["southern-silk-4", "southern-silk-20"],
    );
  });

  it("returns no rows for a product the catalog does not sell", () => {
    const result = searchProducts({ query: "gloss" }, catalog);

    assert.equal(result.count, 0);
    assert.deepEqual(result.products, []);
    assert.match(result.summary, /No sample products match "gloss"/);
  });

  it("treats 20l as a 20 litre tin and honours a small limit", () => {
    const result = searchProducts({ query: "20l", limit: 1 }, catalog);

    assert.equal(result.count, 1);
    assert.equal(result.products[0].tin_litres, 20);
  });

  it("rejects an empty query", () => {
    assert.throws(() => searchProducts({ query: "   " }, catalog), /query must be text/);
  });

  it("is offered first, and the prompt no longer lists product ids", () => {
    const names = createTools(catalog, getStock()).definitions.map((tool) => tool.function.name);
    assert.equal(names[0], "search_products");
    const prompt = buildSystemPrompt(catalog);
    assert.match(prompt, /search_products/);
    assert.doesNotMatch(prompt, /southern-exterior-20/);
  });
});

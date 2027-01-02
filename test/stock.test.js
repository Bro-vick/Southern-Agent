import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { buildSystemPrompt } from "../src/prompt.js";
import { checkStock, getStock, loadStock, LOW_STOCK_TINS } from "../src/stock.js";
import { createTools } from "../src/tools.js";

const catalog = getCatalog();
const stock = getStock();

describe("checkStock", () => {
  it("reports 18 tins of 20 L standard matt as in stock", () => {
    const result = checkStock({ product_id: "southern-standard-matt-20" }, { catalog, stock });

    assert.equal(result.sample_data, true);
    assert.match(result.stock_notice, /SAMPLE DATA/);
    assert.equal(result.product.tin_litres, 20);
    assert.equal(result.tins_on_hand, 18);
    assert.equal(result.tins_requested, 1);
    assert.equal(result.can_fill, true);
    assert.equal(result.shortfall_tins, 0);
    assert.equal(result.status, "in_stock");
    assert.match(result.summary, /18 tins/);
    assert.match(result.summary, /sample stock/i);
  });

  it("treats 6 tins of 20 L silk as low stock", () => {
    const result = checkStock({ product_id: "southern-silk-20", tins: 1 }, { catalog, stock });

    assert.equal(LOW_STOCK_TINS, 6);
    assert.equal(result.tins_on_hand, 6);
    assert.equal(result.can_fill, true);
    assert.equal(result.status, "low");
    assert.match(result.summary, /level is low/);
  });

  it("reports the 4 L silk as out of stock", () => {
    const result = checkStock({ product_id: "southern-silk-4" }, { catalog, stock });

    assert.equal(result.tins_on_hand, 0);
    assert.equal(result.can_fill, false);
    assert.equal(result.shortfall_tins, 1);
    assert.equal(result.status, "out_of_stock");
    assert.match(result.summary, /Nothing is available/);
  });

  it("counts the shortfall when the request is larger than the shelf", () => {
    const result = checkStock(
      { product_id: "southern-standard-matt-20", tins: "20" },
      { catalog, stock },
    );

    assert.equal(result.tins_requested, 20);
    assert.equal(result.tins_on_hand, 18);
    assert.equal(result.can_fill, false);
    assert.equal(result.shortfall_tins, 2);
    assert.equal(result.status, "not_enough");
    assert.match(result.summary, /2 tins short/);
  });

  it("rejects a missing product, a bad tin count, and an unknown id", () => {
    assert.throws(() => checkStock({}, { catalog, stock }), /product_id is required/);
    assert.throws(() => checkStock({ product_id: "southern-exterior-20", tins: 0 }, { catalog, stock }), /tins/);
    assert.throws(() => checkStock({ product_id: "nope" }, { catalog, stock }), /Unknown product "nope"/);
  });
});

describe("sample stock file", () => {
  it("covers every catalog product and is marked as a sample", () => {
    assert.match(stock.notice, /SAMPLE DATA/);
    assert.equal(stock.items.length, catalog.products.length);
    for (const product of catalog.products) {
      const row = stock.items.find((item) => item.product_id === product.id);
      assert.ok(row);
      assert.equal(Number.isInteger(row.tins_on_hand), true);
      assert.equal(row.tins_on_hand >= 0, true);
    }
  });

  it("refuses a stock list that is not a sample or that misses a product", () => {
    assert.throws(() => loadStock({ notice: "Live warehouse", items: [] }), /sample data/i);
    assert.throws(
      () =>
        loadStock(
          {
            notice: "SAMPLE DATA",
            items: [{ product_id: "southern-standard-matt-20", tins_on_hand: 1 }],
          },
          catalog,
        ),
      /Stock is missing/,
    );
  });

  it("offers check_stock next to the calculator and tells the model to choose", () => {
    const prompt = buildSystemPrompt(catalog);
    assert.match(prompt, /check_stock/);
    assert.match(prompt, /calculate_paint/);
    assert.doesNotMatch(prompt, /Stock checks are not available/);

    const tools = createTools(catalog, stock);
    const names = tools.definitions.map((tool) => tool.function.name);
    assert.deepEqual(names, ["search_products", "calculate_paint", "calculate_multi_room", "recommend_tin_mix", "find_paints_within_budget", "compare_products", "check_stock", "check_order_stock", "price_order", "list_low_stock", "rank_paints_by_value", "inventory_summary", "suggest_restock", "draft_quote", "draft_multi_room_quote", "draft_order_quote"]);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { getStock, inventorySummary } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("inventorySummary", () => {
  it("summarises the whole sample warehouse", () => {
    const result = inventorySummary({}, { catalog, stock });

    assert.equal(result.sample_data, true);
    assert.match(result.stock_notice, /SAMPLE DATA/);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.product_count, 5);
    assert.equal(result.total_tins_on_hand, 75);
    assert.equal(result.total_litres_on_hand, 860);
    assert.equal(result.sample_stock_value_ngn, 1967800);
    assert.equal(result.out_of_stock_count, 1);
  });

  it("filters by finish", () => {
    const result = inventorySummary({ finish: "MATT" }, { catalog, stock });
    assert.equal(result.product_count, 2);
    assert.equal(result.total_tins_on_hand, 58);
    assert.equal(result.total_litres_on_hand, 520);
    assert.equal(result.sample_stock_value_ngn, 993000);
    assert.equal(result.out_of_stock_count, 0);
  });

  it("returns zero totals when no product matches", () => {
    const result = inventorySummary({ finish: "gloss" }, { catalog, stock });
    assert.equal(result.product_count, 0);
    assert.equal(result.total_tins_on_hand, 0);
    assert.equal(result.total_litres_on_hand, 0);
    assert.equal(result.sample_stock_value_ngn, 0);
    assert.equal(result.out_of_stock_count, 0);
    assert.deepEqual(result.by_finish, []);
  });

  it("counts a catalog product with no stock row as 0", () => {
    const thinStock = {
      notice: stock.notice,
      items: stock.items.filter((item) => item.product_id !== "southern-exterior-20"),
    };
    const result = inventorySummary({}, { catalog, stock: thinStock });
    assert.equal(result.product_count, 5);
    assert.equal(result.total_tins_on_hand, 64);
    assert.equal(result.out_of_stock_count, 2);
    assert.equal(result.sample_stock_value_ngn, 1967800 - 602800);
  });

  it("breaks tins and value down by finish", () => {
    const result = inventorySummary({}, { catalog, stock });
    const matt = result.by_finish.find((row) => row.finish === "matt");
    const silk = result.by_finish.find((row) => row.finish === "silk");
    const acrylic = result.by_finish.find((row) => row.finish === "acrylic");

    assert.deepEqual(matt, { finish: "matt", tins_on_hand: 58, sample_value_ngn: 993000 });
    assert.deepEqual(silk, { finish: "silk", tins_on_hand: 6, sample_value_ngn: 372000 });
    assert.deepEqual(acrylic, { finish: "acrylic", tins_on_hand: 11, sample_value_ngn: 602800 });
  });

  it("rejects an empty filter", () => {
    assert.throws(() => inventorySummary({ finish: "  " }, { catalog, stock }), /finish must be a non-empty/);
    assert.throws(() => inventorySummary({ use: "" }, { catalog, stock }), /use must be a non-empty/);
  });
});

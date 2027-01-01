import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { DEFAULT_RESTOCK_TARGET, getStock, RESTOCK_NOTE, suggestRestock } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("suggestRestock", () => {
  it("uses the default threshold and target, including the zero-stock silk tin", () => {
    const result = suggestRestock({}, { catalog, stock });

    assert.equal(DEFAULT_RESTOCK_TARGET, 20);
    assert.equal(result.sample_data, true);
    assert.match(result.stock_notice, /SAMPLE DATA/);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.note, RESTOCK_NOTE);
    assert.equal(result.threshold, 5);
    assert.equal(result.target_tins, 20);
    assert.equal(result.lines.length, 1);
    assert.deepEqual(result.lines[0], {
      product_id: "southern-silk-4",
      name: "Southern Silk Sheen Emulsion",
      tin_litres: 4,
      tins_on_hand: 0,
      tins_to_order: 20,
      sample_cost_ngn: 284000,
    });
    assert.equal(result.total_tins_to_order, 20);
    assert.equal(result.sample_total_ngn, 284000);
  });

  it("uses a custom target above the threshold", () => {
    const result = suggestRestock({ threshold: 6, target_tins: 10 }, { catalog, stock });

    assert.equal(result.lines.length, 2);
    assert.equal(result.lines[0].product_id, "southern-silk-4");
    assert.equal(result.lines[0].tins_to_order, 10);
    assert.equal(result.lines[1].product_id, "southern-silk-20");
    assert.equal(result.lines[1].tins_on_hand, 6);
    assert.equal(result.lines[1].tins_to_order, 4);
    assert.equal(result.total_tins_to_order, 14);
    assert.equal(result.sample_total_ngn, 10 * 14200 + 4 * 62000);
  });

  it("returns empty lines and zero totals when nothing is low", () => {
    const fullStock = {
      notice: stock.notice,
      items: stock.items.map((item) => ({ ...item, tins_on_hand: 12 })),
    };
    const result = suggestRestock({ threshold: 5, target_tins: 20 }, { catalog, stock: fullStock });

    assert.deepEqual(result.lines, []);
    assert.equal(result.total_tins_to_order, 0);
    assert.equal(result.sample_total_ngn, 0);
  });

  it("rejects a target that is not above the threshold, and other bad input", () => {
    assert.throws(() => suggestRestock({ threshold: 5, target_tins: 5 }, { catalog, stock }), /target_tins/);
    assert.throws(() => suggestRestock({ threshold: 6, target_tins: 4 }, { catalog, stock }), /target_tins/);
    assert.throws(() => suggestRestock({ target_tins: 0 }, { catalog, stock }), /target_tins/);
    assert.throws(() => suggestRestock({ target_tins: 201 }, { catalog, stock }), /target_tins/);
    assert.throws(() => suggestRestock({ threshold: 1.5 }, { catalog, stock }), /threshold/);
  });
});

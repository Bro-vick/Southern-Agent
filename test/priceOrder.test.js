import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { priceOrder, SAMPLE_ORDER_WARNING } from "../src/priceOrder.js";
import { getStock } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("priceOrder", () => {
  it("merges duplicate ids and adds the sample line totals", () => {
    const result = priceOrder(
      {
        lines: [
          { product_id: "southern-standard-matt-20", tins: 1 },
          { product_id: "southern-standard-matt-4", tins: 3 },
          { product_id: "southern-standard-matt-20", tins: 1 },
        ],
      },
      { catalog, stock },
    );

    assert.equal(result.sample_data, true);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.warning, SAMPLE_ORDER_WARNING);
    assert.equal(result.lines.length, 2);
    assert.deepEqual(result.lines[0], {
      name: "Southern Standard Matt Emulsion",
      tin_litres: 20,
      tins: 2,
      unit_price_ngn: 36500,
      line_total_ngn: 73000,
    });
    assert.equal(result.lines[1].line_total_ngn, 25200);
    assert.equal(result.total_tins, 5);
    assert.equal(result.total_litres, 52);
    assert.equal(result.sample_grand_total_ngn, 98200);
    assert.equal(result.can_fill_order, true);
    assert.deepEqual(result.short_lines, []);
  });

  it("still prices an order the warehouse cannot fill", () => {
    const result = priceOrder(
      { lines: [{ product_id: "southern-silk-4", tins: 1 }] },
      { catalog, stock },
    );

    assert.equal(result.can_fill_order, false);
    assert.equal(result.sample_grand_total_ngn, 14200);
    assert.equal(result.total_tins, 1);
    assert.equal(result.total_litres, 4);
    assert.equal(result.short_lines[0].product_id, "southern-silk-4");
    assert.equal(result.short_lines[0].shortfall_tins, 1);
  });

  it("rejects an empty list, an unknown id, and a bad tin count", () => {
    assert.throws(() => priceOrder({ lines: [] }, { catalog, stock }), /lines/);
    assert.throws(
      () => priceOrder({ lines: [{ product_id: "nope", tins: 1 }] }, { catalog, stock }),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => priceOrder({ lines: [{ product_id: "southern-silk-20", tins: 1.5 }] }, { catalog, stock }),
      /tins/,
    );
  });
});

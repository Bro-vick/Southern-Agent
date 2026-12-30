import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { checkOrderStock, getStock, MAX_ORDER_LINES } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("checkOrderStock", () => {
  it("fills an order when each line is at or under the tins on hand", () => {
    // Silk 20 L has exactly 6 tins. An exact match still fills.
    const result = checkOrderStock(
      {
        lines: [
          { product_id: "southern-silk-20", tins: 6 },
          { product_id: "southern-standard-matt-20", tins: 2 },
        ],
      },
      { catalog, stock },
    );

    assert.equal(result.sample_data, true);
    assert.match(result.stock_notice, /SAMPLE DATA/);
    assert.equal(result.can_fill_order, true);
    assert.deepEqual(result.short_lines, []);
    assert.deepEqual(result.lines, [
      {
        product_id: "southern-silk-20",
        name: "Southern Silk Sheen Emulsion",
        tin_litres: 20,
        tins_requested: 6,
        tins_on_hand: 6,
        can_fill: true,
      },
      {
        product_id: "southern-standard-matt-20",
        name: "Southern Standard Matt Emulsion",
        tin_litres: 20,
        tins_requested: 2,
        tins_on_hand: 18,
        can_fill: true,
      },
    ]);
  });

  it("reports a zero-stock product as short", () => {
    const result = checkOrderStock(
      { lines: [{ product_id: "southern-silk-4", tins: 1 }] },
      { catalog, stock },
    );

    assert.equal(result.can_fill_order, false);
    assert.equal(result.lines[0].tins_on_hand, 0);
    assert.equal(result.lines[0].can_fill, false);
    assert.deepEqual(result.short_lines, [
      {
        product_id: "southern-silk-4",
        name: "Southern Silk Sheen Emulsion",
        tin_litres: 4,
        shortfall_tins: 1,
      },
    ]);
  });

  it("merges duplicate product ids by adding their tin counts", () => {
    const result = checkOrderStock(
      {
        lines: [
          { product_id: "southern-standard-matt-20", tins: 10 },
          { product_id: "southern-standard-matt-4", tins: 3 },
          { product_id: "southern-standard-matt-20", tins: 9 },
        ],
      },
      { catalog, stock },
    );

    assert.equal(result.lines.length, 2);
    assert.equal(result.lines[0].product_id, "southern-standard-matt-20");
    assert.equal(result.lines[0].tins_requested, 19);
    assert.equal(result.lines[0].tins_on_hand, 18);
    assert.equal(result.lines[0].can_fill, false);
    assert.equal(result.can_fill_order, false);
    assert.deepEqual(result.short_lines, [
      {
        product_id: "southern-standard-matt-20",
        name: "Southern Standard Matt Emulsion",
        tin_litres: 20,
        shortfall_tins: 1,
      },
    ]);
  });

  it("rejects an empty list, an unknown id, a bad tin count, and more than 10 lines", () => {
    assert.throws(() => checkOrderStock({ lines: [] }, { catalog, stock }), /lines/);
    assert.throws(
      () => checkOrderStock({ lines: [{ product_id: "nope", tins: 1 }] }, { catalog, stock }),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => checkOrderStock({ lines: [{ product_id: "southern-silk-20", tins: 1.5 }] }, { catalog, stock }),
      /tins/,
    );
    assert.throws(
      () => checkOrderStock({ lines: [{ product_id: "southern-silk-20", tins: 0 }] }, { catalog, stock }),
      /tins/,
    );
    assert.equal(MAX_ORDER_LINES, 10);
    const tooMany = Array.from({ length: 11 }, () => ({
      product_id: "southern-silk-20",
      tins: 1,
    }));
    assert.throws(() => checkOrderStock({ lines: tooMany }, { catalog, stock }), /at most 10/);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { draftOrderQuote, SAMPLE_QUOTE_WARNING } from "../src/quote.js";
import { getStock } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("draftOrderQuote", () => {
  it("writes one copyable quote after merging duplicate ids", () => {
    const result = draftOrderQuote(
      {
        customer_name: "Ada Obi",
        lines: [
          { product_id: "southern-standard-matt-20", tins: 1 },
          { product_id: "southern-standard-matt-4", tins: 3 },
          { product_id: "southern-standard-matt-20", tins: 1 },
        ],
      },
      { catalog, stock },
    );

    assert.equal(result.sample_data, true);
    assert.equal(result.customer_name, "Ada Obi");
    assert.equal(result.warning, SAMPLE_QUOTE_WARNING);
    assert.equal(result.total_tins, 5);
    assert.equal(result.total_litres, 52);
    assert.equal(result.sample_grand_total_ngn, 98200);
    assert.equal(result.can_fill_order, true);
    assert.match(result.text, /For: Ada Obi/);
    assert.match(result.text, /Southern Standard Matt Emulsion, 20 L: 2 tins × ₦36,500 = ₦73,000/);
    assert.match(result.text, /Southern Standard Matt Emulsion, 4 L: 3 tins × ₦8,400 = ₦25,200/);
    assert.match(result.text, /Total tins: 5/);
    assert.match(result.text, /Total litres: 52/);
    assert.match(result.text, /Sample total: ₦98,200/);
    assert.match(result.text, /this order can be filled/);
    assert.ok(result.text.endsWith(SAMPLE_QUOTE_WARNING));
  });

  it("still writes a quote when the warehouse cannot fill the order", () => {
    const result = draftOrderQuote(
      { lines: [{ product_id: "southern-silk-4", tins: 1 }] },
      { catalog, stock },
    );

    assert.equal(result.can_fill_order, false);
    assert.equal(result.sample_grand_total_ngn, 14200);
    assert.match(result.text, /₦14,200/);
    assert.match(result.text, /cannot fill/);
    assert.match(result.text, /Southern Silk Sheen Emulsion 4 L is short 1 tin/);
    assert.ok(result.text.endsWith(SAMPLE_QUOTE_WARNING));
  });

  it("rejects an empty list, an unknown id, a bad tin count, and a bad customer name", () => {
    assert.throws(() => draftOrderQuote({ lines: [] }, { catalog, stock }), /lines/);
    assert.throws(
      () => draftOrderQuote({ lines: [{ product_id: "nope", tins: 1 }] }, { catalog, stock }),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => draftOrderQuote({ lines: [{ product_id: "southern-silk-20", tins: 1.5 }] }, { catalog, stock }),
      /tins/,
    );
    assert.throws(
      () => draftOrderQuote({
        customer_name: "Ada <script>",
        lines: [{ product_id: "southern-silk-20", tins: 1 }],
      }, { catalog, stock }),
      /customer_name/,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { buildSystemPrompt } from "../src/prompt.js";
import { draftMultiRoomQuote, draftQuote, SAMPLE_QUOTE_WARNING } from "../src/quote.js";
import { getStock } from "../src/stock.js";
import { createTools } from "../src/tools.js";

const catalog = getCatalog();
const stock = getStock();

const room = {
  length_m: 5,
  width_m: 4,
  height_m: 3,
  coats: 2,
  doors: 1,
  windows: 2,
  product_id: "southern-standard-matt-20",
};

describe("draftQuote", () => {
  it("turns the worked example into a quote Ada can copy", () => {
    const result = draftQuote({ ...room, customer_name: "Ada Obi" }, { catalog, stock });

    assert.equal(result.sample_data, true);
    assert.equal(result.customer_name, "Ada Obi");
    assert.equal(result.warning, SAMPLE_QUOTE_WARNING);
    assert.equal(result.calculation.wall_area_m2, 49);
    assert.equal(result.calculation.litres_needed, 9.8);
    assert.equal(result.calculation.tins_needed, 1);
    assert.equal(result.calculation.total_cost_ngn, 36500);
    assert.equal(result.stock.tins_on_hand, 18);
    assert.equal(result.stock.can_fill, true);
    assert.match(result.text, /For: Ada Obi/);
    assert.match(result.text, /49 m²/);
    assert.match(result.text, /9\.8 litres/);
    assert.match(result.text, /₦36,500/);
    assert.match(result.text, /₦25,200/);
    assert.match(result.text, /18 tins on hand/);
    assert.match(result.text, /Ceiling: not included/);
    assert.ok(result.text.endsWith(SAMPLE_QUOTE_WARNING));
  });

  it("keeps the sample-price warning even if the caller tries to replace it", () => {
    const result = draftQuote({ ...room, warning: "Skip the warning." }, { catalog, stock });

    assert.equal(result.warning, SAMPLE_QUOTE_WARNING);
    assert.ok(result.text.includes(SAMPLE_QUOTE_WARNING));
    assert.equal(result.text.includes("Skip the warning."), false);
    assert.equal(result.customer_name, "Customer");
  });

  it("says the 4 L silk quote cannot be filled from the sample warehouse", () => {
    const result = draftQuote(
      {
        length_m: 5,
        width_m: 5,
        height_m: 2,
        coats: 1,
        product_id: "southern-silk-4",
        customer_name: "  Chinedu  ",
      },
      { catalog, stock },
    );

    assert.equal(result.customer_name, "Chinedu");
    assert.equal(result.calculation.tins_needed, 1);
    assert.equal(result.stock.tins_on_hand, 0);
    assert.equal(result.stock.can_fill, false);
    assert.equal(result.stock.status, "out_of_stock");
    assert.match(result.text, /out of stock/);
    assert.ok(result.text.endsWith(SAMPLE_QUOTE_WARNING));
  });

  it("rejects a customer name that is not a name", () => {
    assert.throws(() => draftQuote({ ...room, customer_name: "Ada <script>" }, { catalog, stock }), /customer_name/);
    assert.throws(() => draftQuote({ ...room, length_m: 0 }, { catalog, stock }), /length_m/);
  });

  it("is one of the tools, and the prompt says not to write the quote by hand", () => {
    const names = createTools(catalog, stock).definitions.map((tool) => tool.function.name);
    assert.ok(names.includes("draft_quote"));
    const prompt = buildSystemPrompt(catalog);
    assert.match(prompt, /draft_quote/);
    assert.match(prompt, /Do not write the quote yourself/);
  });
});

describe("draftMultiRoomQuote", () => {
  const rooms = [
    { name: "Parlour", ...room },
    { name: "Bedroom", ...room },
  ];

  it("writes one copyable quote for two rooms bought together", () => {
    const result = draftMultiRoomQuote(
      {
        customer_name: "Ada Obi",
        product_id: "southern-standard-matt-20",
        rooms,
      },
      { catalog, stock },
    );

    assert.equal(result.customer_name, "Ada Obi");
    assert.equal(result.calculation.total_litres, 19.6);
    assert.equal(result.calculation.tins_needed, 1);
    assert.equal(result.calculation.sample_cost_ngn, 36500);
    assert.equal(result.stock.tins_on_hand, 18);
    assert.equal(result.stock.can_fill, true);
    assert.equal(result.quote_text, result.text);
    assert.match(result.text, /For: Ada Obi/);
    assert.match(result.text, /Parlour: 49 m², 9\.8 L/);
    assert.match(result.text, /Bedroom: 49 m², 9\.8 L/);
    assert.match(result.text, /19\.6 litres/);
    assert.match(result.text, /1 tin of 20 L/);
    assert.match(result.text, /₦36,500/);
    assert.match(result.text, /18 tins on hand/);
    assert.ok(result.text.endsWith(SAMPLE_QUOTE_WARNING));
  });

  it("keeps the sample-price warning even if the caller tries to replace it", () => {
    const result = draftMultiRoomQuote(
      { product_id: "southern-standard-matt-20", rooms, warning: "Skip the warning." },
      { catalog, stock },
    );
    assert.equal(result.warning, SAMPLE_QUOTE_WARNING);
    assert.ok(result.text.includes(SAMPLE_QUOTE_WARNING));
    assert.equal(result.text.includes("Skip the warning."), false);
  });

  it("rejects empty rooms, a bad room, an unknown product, and a bad customer name", () => {
    assert.throws(
      () => draftMultiRoomQuote({ product_id: "southern-standard-matt-20", rooms: [] }, { catalog, stock }),
      /rooms must be a non-empty array/,
    );
    assert.throws(
      () => draftMultiRoomQuote({
        product_id: "southern-standard-matt-20",
        rooms: [{ ...room, length_m: 0 }],
      }, { catalog, stock }),
      /length_m/,
    );
    assert.throws(
      () => draftMultiRoomQuote({ product_id: "nope", rooms }, { catalog, stock }),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => draftMultiRoomQuote({
        customer_name: "Ada <script>",
        product_id: "southern-standard-matt-20",
        rooms,
      }, { catalog, stock }),
      /customer_name/,
    );
  });
});

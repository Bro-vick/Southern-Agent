import { calculatePaint, DEFAULT_PRODUCT_ID } from "./paint.js";
import { checkStock, LOW_STOCK_TINS } from "./stock.js";

/**
 * Tools the model is allowed to ask for.
 * The schema is the contract. The execute function is the implementation.
 */
export function createTools(catalog, stock) {
  const productIds = catalog.products.map((product) => product.id);

  return {
    definitions: [
      {
        type: "function",
        function: {
          name: "calculate_paint",
          description: `Estimate paintable wall area, litres, tins, and sample cost for one rectangular room. Measurements are metres. Defaults to product ${DEFAULT_PRODUCT_ID} and 2 coats when those are omitted. Each door is 2 square metres and each window is 1.5 square metres. Ceilings are not included. This does not check the warehouse. Use check_stock for availability.`,
          parameters: {
            type: "object",
            properties: {
              length_m: {
                type: "number",
                description: "Room length in metres.",
              },
              width_m: {
                type: "number",
                description: "Room width in metres.",
              },
              height_m: {
                type: "number",
                description: "Room height from floor to ceiling in metres.",
              },
              coats: {
                type: "integer",
                description: "Number of coats, from 1 to 5. Defaults to 2.",
              },
              doors: {
                type: "integer",
                description: "Number of doors to subtract. Defaults to 0.",
              },
              windows: {
                type: "integer",
                description: "Number of windows to subtract. Defaults to 0.",
              },
              product_id: {
                type: "string",
                enum: productIds,
                description: `Catalog product id. Omit to use ${DEFAULT_PRODUCT_ID}.`,
              },
            },
            required: ["length_m", "width_m", "height_m"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "check_stock",
          description: `Look up how many tins of one catalog product are in the sample warehouse. Use this when the customer asks if a paint is in stock, how many tins are on hand, or whether a number of tins can be filled. ${LOW_STOCK_TINS} or fewer tins is low stock. Zero is out of stock. Do not use this to estimate how much paint a room needs.`,
          parameters: {
            type: "object",
            properties: {
              product_id: {
                type: "string",
                enum: productIds,
                description: "Catalog product id to look up.",
              },
              tins: {
                type: "integer",
                description: "How many tins the customer wants. Defaults to 1. Use this when they ask if a specific number can be filled.",
              },
            },
            required: ["product_id"],
            additionalProperties: false,
          },
        },
      },
    ],

    async execute(name, args) {
      if (name === "calculate_paint") {
        return calculatePaint(args ?? {}, catalog);
      }
      if (name === "check_stock") {
        return checkStock(args ?? {}, { catalog, stock });
      }
      throw new Error(`Unknown tool: ${name}.`);
    },
  };
}

import { calculatePaint, DEFAULT_PRODUCT_ID } from "./paint.js";

/**
 * Tools the model is allowed to ask for.
 * The schema is the contract. The execute function is the implementation.
 */
export function createTools(catalog) {
  const productIds = catalog.products.map((product) => product.id);

  return {
    definitions: [
      {
        type: "function",
        function: {
          name: "calculate_paint",
          description: `Estimate paintable wall area, litres, tins, and sample cost for one rectangular room. Measurements are metres. Defaults to product ${DEFAULT_PRODUCT_ID} and 2 coats when those are omitted. Each door is 2 square metres and each window is 1.5 square metres. Ceilings are not included.`,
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
    ],

    async execute(name, args) {
      if (name !== "calculate_paint") {
        throw new Error(`Unknown tool: ${name}.`);
      }
      return calculatePaint(args ?? {}, catalog);
    },
  };
}

# Learning log

A short note for every change in this repo, written so you can explain the idea in an interview.

## 2026-12-14 — Paint calculator and the agent loop

14 December 2026.

### What was built

This is the first real feature in Southern Agent, the customer and sales assistant for Southern Paints.

- An Express server with `POST /api/chat` and a single-page chat UI.
- The official `openai` package pointed at Groq (`https://api.groq.com/openai/v1`), model `openai/gpt-oss-20b` unless `.env` says otherwise. The key is `GROQ_API_KEY`. `.env` is gitignored. `.env.example` has the names and no secrets.
- A tool-calling loop in `src/agent.js`, written by hand. No LangChain, no agent framework.
- One tool, `calculate_paint`. Given length, width, and height in metres, plus optional coats, doors, and windows, it returns paintable wall area, litres, tins, and a sample price in naira.
- A sample catalog, `src/data/products.json`, with matt, silk, and exterior emulsion. The file says SAMPLE DATA at the top. Those prices are for learning, not for quoting a customer.
- Tests for the formula and for the loop. The model is faked, so `npm test` passes with no API key. GitHub Actions runs the same command on push.

### The idea, in plain words

A normal function runs because *you* call it. A tool-calling model cannot run your function. It can only hand you a note that says “please run `calculate_paint` with these arguments.” Your code runs the function, then you hand the result back as another message. If the model is happy, it writes the answer the customer sees. If it wants another tool, you repeat. That repeat is the agent loop.

Here is the shape, smaller than the real file:

```js
for (let step = 0; step < maxSteps; step++) {
  const response = await model(messages, tools);
  messages.push(response.message);

  if (!response.message.tool_calls) {
    return response.message.content; // this is the answer
  }

  for (const call of response.message.tool_calls) {
    const result = await runTool(call); // a thrown error becomes { error: "..." }
    messages.push({ role: "tool", tool_call_id: call.id, content: result });
  }
}
```

Three details that matter:

1. **The schema is a contract.** `src/tools.js` describes the arguments in JSON. The model uses that description to decide what to send. `src/paint.js` does not trust it blindly. It still checks the numbers.
2. **A failed tool is a message, not a crash.** If the length is zero, the calculator throws. The loop catches that and sends `{ "error": "..." }` back. The model can then ask the customer to correct it. Look at the test named “sends a tool error back to the model instead of crashing.”
3. **There is a step limit.** `DEFAULT_MAX_ITERATIONS` is 6. If the model keeps asking for tools, we stop and say so. Otherwise one bad reply could loop until the request times out.

Why the maths is not left to the model: models mis-count, and they invent prices. Litres and naira are the business. They live in a pure function a test can run with no network. The model’s job is the counter job: decide that this question needs the calculator, pick a product, and explain the result in plain English. The system prompt in `src/prompt.js` tells it that, and it includes the sample catalog so it can answer “matt or silk?” without guessing a price.

Groq’s `openai/gpt-oss-20b` is a reasoning model. Their docs say tool calls must not use the raw reasoning format, or the API returns 400. `buildCompletionParams` sets `reasoning_format` to `"hidden"` and `reasoning_effort` to `"low"` for that model family. Low effort is enough here because the hard arithmetic is in our code. If you later point `GROQ_MODEL` at a model that is not gpt-oss, those two fields are left off so the request stays portable.

The chat page resends recent user and assistant turns. The server does not store them, and it drops any `system` or `tool` message a browser tries to send. The instructions stay on the server.

### Why this matters to an employer

A lot of portfolio chatbots are a text box wired straight to a model. This one has a boundary. The model can ask for a calculation. It cannot invent the tin price, and a unit test fails if 5 × 4 × 3 stops equalling 9.8 litres.

That is the pattern production agents use: the model chooses a tool, your code talks to the catalog or the database, and tests cover the code with the model mocked. You can draw the loop from `src/agent.js` on a whiteboard in an interview. Being able to walk through “who does the arithmetic, and what happens when the tool throws” is worth more than naming a framework.

It also fits the MERN work you already know. Express is the API. The new piece is the loop in front of one route, not a new stack.

### Try this yourself

Add an optional ceiling. Do the change yourself, then run the tests. Do not paste in a finished answer from somewhere else.

1. In `calculatePaint` (`src/paint.js`), read a boolean `include_ceiling`. When the field is missing, treat it as `false`, which is today’s behaviour, so the existing tests stay green.
2. When it is `true`, add the ceiling area as well. Use the same number of coats as the walls: ceiling area is `length × width × coats`. Write that choice in `assumptions` (`ceiling_included: true` or `false`) and in the summary sentence that currently always says the ceiling is left out.
3. Add `include_ceiling` to the tool schema in `src/tools.js`, as a boolean, not required. If it is missing from the schema, the model is not supposed to send it.
4. Add one test. Room 5 × 4 × 3, no doors or windows, 2 coats, ceiling on, standard matt at 10 m² per litre.
   - Walls: 54 × 2 = 108 m²
   - Ceiling: 20 × 2 = 40 m²
   - Total to cover: 148 m²
   - Litres: 14.8
   - Still one 20 L tin, sample cost ₦36,500
5. Run `npm test`. If a number moved, the assertion message tells you which one.

Then start the app and ask: “Add the ceiling for a 5 by 4 metre room, 3 metres high, two coats of standard matt.” The tool card should show 14.8 litres. If the assistant does the maths in its head instead of calling the tool, the schema description is the first place to look.

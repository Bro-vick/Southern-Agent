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

## 14 December 2026, PM build

### What was built

A second tool, `check_stock`.

The sample warehouse lives in `src/data/stock.json`, separate from the price list. The lookup itself is `checkStock` in `src/stock.js`. `src/tools.js` now publishes two schemas, and `execute` sends the call to the matching function. The chat page shows the sample counts next to each tin.

The file is marked SAMPLE DATA. These are not live Southern Paints warehouse figures.

Counts you can check by hand:

| Product | Tins | What the tool says for 1 tin |
| --- | --- | --- |
| Standard matt, 20 L | 18 | in stock |
| Standard matt, 4 L | 40 | in stock |
| Silk, 20 L | 6 | low (6 or fewer, and more than zero) |
| Silk, 4 L | 0 | out of stock |
| Exterior acrylic, 20 L | 11 | in stock |

Asking for 20 tins of the 20 L matt is `not_enough`, short by 2, even though 18 would have been "in stock" for a single tin. The status depends on the request, not only on the shelf.

### The idea, in plain words

Yesterday the model had one tool, so "which tool?" was not a real choice. Today it has two. Your loop did not change. It still runs whatever the model asks for. The new skill is giving the model a way to tell the tools apart.

That way is the description on each schema. `calculate_paint` says it estimates a room and does not check the warehouse. `check_stock` says it looks up tins and does not estimate a room. The model reads those sentences and picks. If both descriptions said "help the customer with paint", it would call the wrong one, and the customer would get litres when they asked "do you have it?"

You can see the choice in the test "runs the stock tool the model asked for and leaves the calculator alone". The fake model requests `check_stock` for the 4 L silk. The loop runs that function. The result says 0 tins. `calculate_paint` is offered on the same request, and it is not called, because the model did not ask for it.

A customer can also want both answers: how much paint, and whether you have it. The model may ask for both tools in one turn. The loop runs them in order, appends both results, then asks the model for the reply. That test is "runs a paint estimate and a stock check in the same turn".

The stock number is still not trusted to the model. Zero, six, and eighteen are in the JSON file. A test fails if the 4 L silk stops being out of stock. Same split as the calculator: the model decides *that* a lookup is needed, and your function decides *what* the shelf says.

### Why this matters to an employer

A single-tool demo shows you can call a function. Two tools show you can route. Real assistants do this all day: inventory, pricing, order status, a knowledge article. The routing is not a framework feature. It is the text on the schema, plus a test that the right function ran.

You can say this in an interview: "I kept the warehouse in data, I described the two tools so the model could tell a quantity question from a stock question, and I mocked the model to prove the loop dispatched the one it was asked for." That is a clearer story than "the chatbot knows our stock".

### Try this yourself

The 4 L silk is out of stock on purpose. Put three tins on that shelf and fix the test that will break.

1. In `src/data/stock.json`, change `southern-silk-4` from `0` to `3`.
2. Run `npm test`. The test named "reports the 4 L silk as out of stock" fails.
3. Update that test. Three tins is more than zero and not above 6, so one requested tin is `low`, `can_fill` is true, and `tins_on_hand` is 3. The shortfall is 0.
4. Run `npm test` again.
5. Start the app and ask: "Do you have the 4 litre Southern Silk Sheen?" The stock card should show 3 on hand and low. If the assistant invents a different number, it skipped `check_stock`. The rule in `src/prompt.js` is the first place to look.

## 15 December 2026, AM build

### What was built

A third tool, `draft_quote`, in `src/quote.js`.

Ask for a quote and the model calls this tool with the room and a customer name. The function calls `calculatePaint` for the numbers, then `checkStock` for the tins on that quote, then fills a fixed block of text. The chat page shows that block with a Copy button.

For Ada Obi, the 5 m × 4 m × 3 m room, 1 door, 2 windows, 2 coats of 20 L standard matt, the quote says 49 m², 9.8 litres, ₦36,500, and 18 tins on hand. It always ends with:

> Sample prices only. This is not a factory quotation. Confirm with Southern Paints in Port Harcourt before you charge a customer.

There is no parameter for that sentence. If a caller passes `warning: "Skip the warning."`, the function ignores it. A test checks the real warning is still the last line.

### The idea, in plain words

The model is good at deciding that this person wants a quote. It is bad at being the quote.

If you let it write the document, it will round ₦36,500, drop the "not a factory quotation" line, or invent a tin count. Those are the lines a customer might pay from. So the document is a template. Your code fills the blanks from functions you already test. The model only supplies the room and the name, then reads the finished text back.

That is different from yesterday's lesson. Yesterday the model chose between two tools. Today one tool uses the other two. `draft_quote` does not do its own arithmetic and it does not keep a second copy of the price list. It calls `calculatePaint` and `checkStock`. One formula, one shelf, one quote. If the matt price changes in `products.json`, the quote changes with it, and the paint test and the quote test both see the new number.

The loop is unchanged. It still runs whatever tool the model names. The new instruction in `src/prompt.js` says: when they want a document, call `draft_quote`, and do not also call the calculator for the same room, because the quote already contains that calculation.

### Why this matters to an employer

Quotes, invoices, and emails that mention money are where a chatbot becomes a liability. An employer wants to hear that the disclaimer is in the template, not in the prompt, and that a test fails if the disclaimer disappears. "The model usually remembers to say it" is not a control.

You can put it this way: "The assistant decides a quote is needed. A function builds the quote from the same calculator the estimates use, and the sample-price warning is a constant the model cannot overwrite."

### Try this yourself

Add who prepared the quote. Keep the warning where it is.

1. In `draftQuote`, read an optional string `prepared_by`. When it is missing, use `Southern Agent`. Use the same kind of name check as `customer_name` (letters, spaces, apostrophes, hyphens, 80 characters or fewer).
2. In the quote text, after the `For:` line, add `Prepared by: Southern Agent` (or whatever name was passed).
3. Add `prepared_by` to the `draft_quote` schema in `src/tools.js` as an optional string, so the model is allowed to send it.
4. Add two assertions to the Ada quote test. With no `prepared_by`, the text contains `Prepared by: Southern Agent`. With `prepared_by: "Adaeze"`, it contains `Prepared by: Adaeze`. In both cases the text still ends with `SAMPLE_QUOTE_WARNING`.
5. Run `npm test`.

Then ask the app: "Draft a quote for Ada Obi, prepared by Adaeze, for a 5 by 4 by 3 metre room." The copied text should show both names and the sample-price warning.

## 15 December 2026, PM build

### What was built

A fourth tool, `search_products`, in `src/search.js`.

The sample catalog is no longer copied into the system prompt. When someone asks what you sell, how matt differs from silk, or what a tin costs, the model calls `search_products` with their words. The function returns the matching rows, including the product id and the sample price. The other tools still do the maths, the shelf, and the quote. They take a `product_id` the search returned. Guessing an id is rejected.

A few lookups you can check by hand:

| Query | What comes back |
| --- | --- |
| `silk` | the 4 L silk tin, then the 20 L silk tin |
| `washable` | the same two silk tins, because that word is only in their descriptions |
| `standard matt 20` | the 20 L matt tin first, then the 4 L matt tin. A 20 L tin of another paint can match the number further down |
| `gloss` | no rows |

Words in the name count for more than the same word buried in a description, so a query that says `20` ranks the 20 L tin ahead of the 4 L tin of the same paint.

### The idea, in plain words

Five products fit in a prompt. Five hundred do not. A long pasted list costs tokens, goes stale, and the model still invents a product that was never in it. The grown-up pattern is retrieval: you keep the catalog in a file, and a tool returns the few rows that match what the customer said.

The model is choosing again, the way it did with stock. This time the choice is "look it up" before "calculate". The lookup is ordinary code. It lowercases the query, splits it into words, and keeps a product when those words appear in the name, the finish, the colour, or the description. A test fails if `silk` starts returning matt. The price in the answer has to come from that result, because `₦36,500` is no longer sitting in the prompt for the model to copy.

That is why `product_id` on the other tools is no longer a menu of every id. The menu was another copy of the catalog. The model is told to pass an id that search just returned.

### Why this matters to an employer

Any assistant that sits on a catalog, a help centre, or a price list runs into this. Stuffing the whole database into the prompt is the demo version. Retrieval is the production version: the model asks, your code searches, the model answers from the rows you handed back. You can say: "I took the products out of the prompt and made the model call a search tool. The test checks that a silk query cannot see the matt tins."

### Try this yourself

Add an optional finish filter so "white" can be narrowed to matt.

1. In `searchProducts`, read an optional string `finish`. When it is missing or blank, keep today's behaviour.
2. When it is set, keep only products whose `finish` is that word, after lowercasing both sides. Do this before the word scoring, so a matt filter cannot return silk even if the query is `white`.
3. Add `finish` to the `search_products` schema in `src/tools.js` as an optional string.
4. Add one test: query `white` with `finish: "matt"` returns the two standard matt tins and no silk tin. Query `white` with no finish still returns the silk tins as well, because their colour is Brilliant White.
5. Run `npm test`.

Then ask the app: "Show me the white matt tins." The search card should name the matt emulsion and not the silk.

## 2026-12-16 — The server remembers the chat

16 December 2026.

### What was built

Conversation memory. The page used to keep the thread in a JavaScript array. Refresh the browser and the array was gone, so the next question had no earlier turns.

Now the server keeps each chat in a `Map` in `src/memory.js`. The first reply includes a `session_id`. The page stores that id in `sessionStorage` and sends it with the next message. The server appends the new line to that session and sends the saved turns to the model. Refresh calls `GET /api/sessions/:id` and draws the same lines again. Restarting the server clears the `Map`. New chat drops the id and starts another session.

The history is capped. Groq's free tier is about 8,000 tokens per minute, and every request resends the thread. We estimate one token as four characters and keep the newest turns that fit in 1,200 tokens, plus a small overhead of 4 per message. Older lines fall off the front. A single message is also limited to 500 characters, and a `session_id` has to be a UUID we issued.

### The idea, in plain words

The model does not remember you between HTTP requests. Each call is a fresh envelope. If the second envelope does not contain the first question, the model cannot know the room size you already gave.

Memory here is not a database and not a trick inside the model. It is a list.

```txt
You: The room is 5 by 4 by 3.
Assistant: Noted. Which paint?
You: Use silk.
```

On "Use silk" the server puts all three lines in the request. The model can see the room. The loop and the tools are unchanged. We only changed what arrives in `messages` before the loop starts.

A small example of the cap: three messages of 40 characters are 10 tokens each, plus 4 of overhead, so 14 each. A budget of 30 keeps the last two and drops the first. That is `trimToTokenBudget` in `src/memory.js`.

### Why this matters to an employer

A customer does not repeat the room on every message. An assistant that forgets the last turn feels broken, and one that resends an unbounded transcript will trip a rate limit or a bill. The interview line is: "The model is stateless. I store the turns, I send them back on the next request, and I cap the size so one chat cannot use the whole token budget."

Say that the store is in memory on purpose. It is easy to read, and it disappears on restart. A later step would be a database. The idea stays the same.

### Try this yourself

The overhead number is what makes a message "cost" more than its letters.

1. Open the test "drops the oldest turns when the token budget is full" in `test/memory.test.js`. Three messages, budget 30, overhead 4. Two survive.
2. In that same call, change `overhead: 4` to `overhead: 20`. Each message then costs 10 + 20 = 30. The budget fits only the newest one.
3. Run `npm test`. Update the expected letters from `["b", "c"]` to `["c"]` so the test describes the new cost.
4. Run `npm test` again.
5. Do not change `HISTORY_TOKEN_BUDGET` for this exercise. 1,200 is what the running server uses. The test passes a smaller budget so you can see the cut without writing a huge chat.

## 2026-12-16 (PM) — Check the request before the model sees it

16 December 2026, evening.

### What was built

Stricter input validation on `POST /api/chat`.

The paint calculator already refuses a room length of zero. That check runs only after the model has called `calculate_paint`. This change runs earlier. `validateChatBody` in `src/validateChat.js` looks at the JSON body and either lets it through or returns one sentence about what is wrong. The route turns that sentence into HTTP 400 and does not call Groq.

The checks are small:

- The body has to be a JSON object, not a list.
- `message` has to be text. A number is rejected with "message must be text."
- The text has to be non-empty, at most 500 characters, and free of control characters. Newlines are allowed.
- `messages`, when you send a thread, has to be a list of at most 30 turns, and each user or assistant turn needs text.
- A `system` turn is still allowed in the list so the route can drop it. That part did not change.

The box on the page now stops at 500 characters and shows a count, the same limit the server enforces.

### The idea, in plain words

A route is a door. Validation is the person at the door with a short list. If the request is the wrong shape, you say what is wrong and you stop. You do not ask the model to guess what a number in the message field was supposed to mean.

That is a different moment from tool errors. A tool error happens in the middle of the loop, and we hand it back so the model can explain it. A validation error happens before the loop. There is no model call, so there is no token spent and no half-written session.

A small example:

```json
{ "message": 12 }
```

The response is `400` and the body is `{ "error": "message must be text." }`. The test "does not call the model when the message is not text" fails if `runChat` runs anyway.

### Why this matters to an employer

Every public endpoint gets bad input: a form bug, a script, a client that sends the wrong type. Employers want the failure to be boring. Status 400, a sentence that names the field, and no work done downstream. You can say: "I validate the chat body in one function before the agent loop. The test uses a fake model and checks that the fake is never called."

### Try this yourself

Add a minimum length, so a one-letter message is not enough.

1. In `validateChatBody`, after the message has passed `checkText`, reject it when the trimmed text is shorter than 2 characters. Use the sentence `Say a little more than one character.`
2. Add a test in `test/validateChat.test.js` that `{ message: "k" }` fails with that sentence, and that `{ message: "ok" }` still passes.
3. Run `npm test`. The new test fails until the check exists, then it passes.
4. Do not change the 500-character maximum. That limit stays.

Then try the page: the counter should move as you type, and it should stop at 500.

## 2026-12-23 (AM) — Show the reply as it is written

23 December 2026, morning.

### What was built

Streaming responses.

Until now the page waited for the whole answer, then drew it in one go. `runAgent` can now ask the model for a stream. `collectStream` in `src/agent.js` reads the chunks. Each piece of the final answer is an event `{ type: "text", text }`. The chat route, when the body says `"stream": true`, writes those events as server-sent events:

```txt
event: text
data: {"type":"text","text":"You "}

event: text
data: {"type":"text","text":"need one tin."}

event: done
data: {"reply":"You need one tin.","session_id":"..."}
```

The page appends each `text` onto the assistant bubble. `done` still carries the full reply and the session id, so memory works the same way.

Tool calls are different. The loop cannot run a tool until the arguments have arrived. Those chunks are joined into one call and are not shown as the reply. If a few words arrive and then a tool call, the page gets `clear` and those words are taken back. After the tool runs, the next model turn can stream the real answer. A tool event is sent when the tool finishes, so the calculator card can appear before the words.

Tests that do not pass `onEvent` still use a normal, non-streaming response. That is why the older tests did not have to change.

### The idea, in plain words

A normal response is a letter. You wait until it is finished, then you read it. A stream is someone reading the letter aloud as they write it. You hear "You ", then "need one tin.", and you already know where the sentence is going.

The model is still the same model. The loop is still the same loop. The only new piece is that the last step, the plain-text answer, is delivered in pieces. The tools stay on the old rule: do not act until the request is complete. Half of a JSON argument is not a room measurement.

A small example from the test: two chunks, `"You "` and `"need one tin."`, become one reply, `"You need one tin."`, and the events list those two strings in that order.

### Why this matters to an employer

People judge a chat by the wait before the first word. Streaming does not make the model smarter. It makes the wait feel shorter, and it is how production chat apps work. You can say: "Tool calls are buffered until the arguments are complete. The final answer is streamed to the browser as server-sent events. The tests feed a fake stream, so they never call Groq."

### Try this yourself

Whitespace-only chunks currently count as text, because a newline is still a string.

1. In `collectStream`, skip a content chunk when `delta.content.trim()` is empty. A newline-only chunk should not be forwarded and should not be added to the reply.
2. Add a test next to "reports the reply in the order the chunks arrive". Stream three chunks: `"Hi"`, `"\n\n"`, and `" there"`. Assert the events are only `"Hi"` and `" there"`, and the message content is `"Hi there"`.
3. Run `npm test`. It fails until the skip is in place.
4. Do not skip chunks that contain a real word with spaces around it, such as `" need "`. Those must still be shown.

## 2026-12-23 (PM) — Wait, then try the model again

23 December 2026, evening.

### What was built

Rate limit handling.

Groq sometimes answers **429**. That status means "you sent too many requests, pause." Until this build, the chat turned that into an error and the turn was over. `withRateLimitRetry` in `src/retry.js` now wraps each model call. On a 429 it waits, then calls the model again. It tries the original call, then up to two more times. If Groq is still limiting after that, the server says so and the customer can try again.

The wait is short on purpose. If the error carries a `Retry-After` header, that many seconds is used, capped at 2 seconds. If there is no header, the first wait is 400 ms and the next is 800 ms. A 401, a bad key, is not retried. Waiting will not make a wrong key right.

Tests pass a fake `sleep` that records the delay and returns at once. `npm test` does not sit on a real timer, and it still does not call Groq.

### The idea, in plain words

A rate limit is a queue, not a broken answer. The shop is busy. Coming back in a moment is the right move. Hammering the counter again immediately makes the queue worse.

The loop already retries in a different sense: it calls the model again after a tool result. This retry is only for the case where the model call itself never started. The conversation is unchanged. Nothing has been appended yet. So trying the same call again is safe.

A small example from the test: the fake model throws 429 on the first call, then returns `"Hello after the pause."` The agent waits 400 ms (the test only records that number) and the customer gets that sentence. The model was called twice.

### Why this matters to an employer

Free and cheap model APIs have tight limits. A demo that dies on the first 429 looks unfinished. A small retry with a cap shows you know the difference between "try again" and "give up after a few tries." You can say: "A 429 waits and retries twice. Other errors are returned immediately. The tests inject the clock, so they stay fast."

### Try this yourself

The retry count lives in one constant.

1. In `src/retry.js`, change `MAX_RATE_LIMIT_RETRIES` from `2` to `0`.
2. Run `npm test`. The test "retries the model call and returns the answer" should fail, because the first 429 is now the end of the turn.
3. Change the constant back to `2` and run `npm test` again. It should pass.
4. Leave the cap of 2 seconds alone. A chat that waits a minute is a chat the customer has already left.

## 2026-12-24 (AM) — Forget the last room

24 December 2026, morning.

### What was built

New conversation reset. This is the first Phase 2 feature.

The page already had a New chat button. It cleared the bubbles and the session id saved in the browser. The server still remembered the old turns. If the same id was sent again, the next quote could pick up the last room's measurements.

`DELETE /api/sessions/:id` now clears that chat in the in-memory store. The id is checked with the same `parseSessionId` used by the rest of the chat. A bad id returns 400. A real id returns 204, even when that chat was already empty. Deleting something that is already gone is still a success: the chat is not there, which is what the customer asked for.

The New chat button calls that route, then clears the saved session id and the messages. The next send has no `session_id`, so the server creates a new one.

### The idea, in plain words

HTTP has verbs. `GET` reads. `POST` sends a new message. `DELETE` asks the server to forget something. The browser cannot clear the server's memory by itself. It has to ask.

Server-side state is anything the process keeps after the request ends. Here that is the `Map` of sessions. A refresh can load it again. A restart wipes it. New chat is the customer choosing to wipe one session on purpose.

A small example from the test: the first message is `"The room is 5 by 4 by 3."` After `DELETE`, the same session id is used with `"How much paint for a different room?"` The fake model sees only that second sentence. The old room is gone.

### Why this matters to an employer

Chat apps keep context on the server. If "new conversation" only clears the screen, the next answer can leak the previous customer's details, or the previous room. You can say: "New chat sends DELETE. The server drops that session. The next message starts with an empty history. A bad id is rejected, and deleting an empty session still succeeds."

### Try this yourself

Deleting a session that is already gone should stay quiet.

1. In the `DELETE /api/sessions/:id` route, return 404 when `memory.read(parsed.id)` is null, instead of always calling `memory.clear` and returning 204.
2. Run `npm test`. The test "deletes a session so the next message does not see the old room" should fail on the second delete, because that session is already empty.
3. Put the route back: clear the id, and return 204 whether or not the session was there.
4. Run `npm test` again. It should pass. Clicking New chat twice should not show an error.

## 2026-12-24 (PM) — Say the server is up, and write down each request

24 December 2026, evening.

### What was built

Health and request logs. This is the second Phase 2 feature.

`GET /api/health` already said whether a Groq key was set. It now also returns `status: "ok"` and `uptime_seconds`, how long this process has been running. A monitor, or you with `curl`, can ask that question without sending a chat.

Every request also writes one line when the response finishes:

```txt
POST /api/chat 200 15ms
```

The line has the method, the path, the status, and the duration. It does not have the chat message, the session id from the body, or `GROQ_API_KEY`. Those are either private or useless in a log.

The logger is Express middleware in `src/log.js`. Middleware is a function that sees the request, calls `next()`, and can also run later, when the response is finished. Tests pass a fake `log` and a fake clock, so `npm test` does not depend on the real console or on waiting.

### The idea, in plain words

A health check is a knock on the door: is the shop open? Uptime answers a second question: did it just restart? A log is the notebook by the till. You write what came in and how it ended. You do not copy the customer's measurements into that notebook.

A small example from the test: the clock starts at 1,000,000. The first health check reports uptime 0. The clock moves forward 2,500 ms. The next health check reports uptime 2. A chat that says `"The room is 5 by 4 by 3."` produces a log line `POST /api/chat 200 …ms`, and that line does not contain `5 by 4`.

### Why this matters to an employer

When a demo fails, the first questions are "is the process up?" and "what did the last request return?" A health route and a short request log answer both. Leaving secrets and message bodies out of the log is the habit that keeps a log safe to share. You can say: "Health reports status and uptime. Each request logs method, path, status, and duration. The tests capture those lines and check that the chat text is not in them."

### Try this yourself

Health checks can be noisy if a monitor asks every few seconds.

1. In `requestLogger`, skip the log line when `req.path` is `/api/health`.
2. Add a test that `GET /api/health` writes no log line, and that `GET /api/products` still writes one.
3. Run `npm test`. The new test fails until the skip is in place.
4. Do not skip `/api/chat`. A failed chat is the line you most want to see.

## 2026-12-25 (AM) — Slow one visitor down before Groq has to

25 December 2026, morning.

### What was built

Per-IP rate limiting on `POST /api/chat`. This is the third Phase 2 feature.

`createRateLimiter` in `src/rateLimit.js` is a fixed window. It remembers, for each IP, when the current minute started and how many chats that IP has sent. The default is 10 chats per 60 seconds. Request 11 gets HTTP **429**, a `Retry-After` header, and this JSON:

```json
{ "error": "Too many requests. Please wait a moment before sending another message." }
```

`Retry-After` is the whole seconds left in the window, rounded up, and never less than 1. The model is not called. Health, the catalog, and session reads and deletes are not limited, so a throttled visitor can still check the server and start a new chat.

Each `createApp()` builds its own limiter. Tests pass a smaller `max` and a fake `now` clock, so they do not wait a real minute.

### The idea, in plain words

A rate limit is a door policy. One visitor may ask ten times a minute. The eleventh time, you say "wait" instead of walking to the stock room again. The count is per IP, so one noisy client does not lock out everyone else.

This 429 is ours. The earlier retry code handles a 429 that *Groq* sends us. Our limiter tries to stop that from happening: extra chats never leave this server, so they never spend the Groq quota.

Time-based code is awkward to test with the real clock. A test that sleeps 60 seconds is slow, and a slow machine can make it flake. Injecting `now` means the test says "it is 3,000,000" and later "it is 3,060,000". The window has ended, and the same IP is allowed again. The assertion is about the rule, not about how fast the laptop is.

A small example from the test: `max` is 2. Two chats from `203.0.113.10` succeed. The third returns 429 and does not call the fake model. A chat from `203.0.113.20` still succeeds. After the clock moves forward by the window, `203.0.113.10` can chat again.

### Why this matters to an employer

A public chat box with no limit is an easy way to burn an API key. Per-IP limiting, a 429, and `Retry-After` are the usual HTTP answer. You can say: "Chat is limited to 10 requests per IP per minute. Extra requests get 429 and Retry-After, and they never call Groq. The tests move a fake clock instead of sleeping."

### Try this yourself

The limit belongs on chat, not on the health check.

1. In `src/server.js`, also put `chatLimiter` on `GET /api/health`.
2. Run `npm test`. The test "leaves GET /api/health open when chat is rate-limited" should fail, because health now returns 429 too.
3. Take the limiter back off the health route.
4. Run `npm test` again. It should pass. A monitor can still ask if the server is up while chat is paused.

## 2026-12-25 (PM) — Forget a chat that nobody came back to

25 December 2026, evening.

### What was built

Session expiry and a memory cap. This is the fourth Phase 2 feature.

`createMemoryStore` in `src/memory.js` still keeps chats in a `Map`. Each session now also stores `lastActiveAt`. The default time-to-live is 30 minutes. Reading or writing a live session refreshes that timestamp, so a customer who keeps chatting stays remembered. A session that sits unused for 30 minutes is removed. `GET /api/sessions/:id` then returns an empty history, and the next `POST /api/chat` with that id starts without the old room measurements.

The store also keeps at most 200 sessions. When a new chat would go over that cap, expired sessions are pruned first. If the store is still full, the least recently used session is dropped.

`createApp()` accepts `memoryOptions`, so a test can pass a short `ttlMs` and a fake `now` clock. `npm test` does not wait 30 minutes.

### The idea, in plain words

A Node server that never forgets will keep every abandoned chat until the process runs out of memory. A `Map` does not expire on its own. You have to decide when an entry is dead.

TTL means time-to-live: after this much idle time, the entry is gone. LRU means least recently used: when the shelf is full, throw out the chat nobody has touched for the longest time. Together they cap memory on a long-running server.

A small example from the test: the idle limit is 1,000 ms. A read at 800 ms refreshes the session. A later read at 1,600 ms still finds the room, because only 800 ms have passed since that refresh. After the clock moves a full idle period past the last touch, the same read returns an empty history and the session is gone from the store.

### Why this matters to an employer

In-memory session stores are fine for a demo and dangerous if they grow forever. TTL and LRU are the usual pair: idle data expires, and a hard cap protects the process if many chats arrive at once. You can say: "Sessions expire after 30 minutes of inactivity. The store keeps 200 chats and evicts the least recently used one. Tests move a fake clock instead of waiting."

### Try this yourself

A read should count as activity.

1. In `read`, stop updating `lastActiveAt` and stop moving the session to the end of the `Map`.
2. Run `npm test`. The test "keeps a session alive when activity refreshes the expiry window" should fail, because the read no longer extends the idle time.
3. Put the refresh back.
4. Run `npm test` again. It should pass. A customer who reloads the page should not lose a chat that is still inside the 30 minutes.

## 2026-12-26 (AM) — Add the litres before you buy the tins

26 December 2026, morning.

### What was built

Multi-room paint estimate. This is the fifth Phase 2 feature.

`calculateMultiRoom` in `src/paint.js` takes one `product_id` and a list of rooms. Each room uses the same validation and the same wall-area and litres maths as `calculate_paint`. The new tool then adds the litres, and only after that does it round up to tins and price the sample cost.

Two of the sample rooms each need 9.8 L. Priced separately, each room buys its own 20 L tin: 2 tins, ₦73,000. Priced together, 19.6 L fits in one 20 L tin: ₦36,500.

`src/tools.js` offers `calculate_multi_room`. The prompt tells the model to use it for two or more rooms together, and `calculate_paint` for one room.

### The idea, in plain words

A tin is a whole object. You cannot buy 0.98 of a tin. If you round up in each room and then add the tins, you charge for paint the customer will never open. The shop adds the litres for the job, then buys enough tins for that total.

The formula lives in one helper. `calculate_paint` and `calculate_multi_room` both call it. If a door is still 2 m², both answers change together. A second copy of the formula is how two tools start disagreeing.

A small example from the test: two rooms named from the input, or `Room 2` when the name is omitted. Each room reports 49 m² and 9.8 L. The total is 98 m² and 19.6 L, one tin, ₦36,500.

### Why this matters to an employer

Business rules often depend on the order of the steps. Rounding too early is a real overcharge. Reusing one helper is how you keep that rule in one place. You can say: "Multi-room estimates sum the litres first, then round up to tins once. Both calculators share the single-room formula. The test checks that two 9.8 L rooms buy one 20 L tin, not two."

### Try this yourself

Rounding each room on its own is the bug this tool exists to avoid.

1. In `calculateMultiRoom`, set `tins_needed` to the sum of `Math.ceil(room.litres / product.tin_litres)` for each room, instead of rounding once on `total_litres`.
2. Run `npm test`. The test "buys one 20 L tin for two rooms that each need 9.8 litres" should fail, because each room would count as its own tin.
3. Put the single round-up on the combined litres back.
4. Run `npm test` again. It should pass. Two rooms that fit in one tin should stay one tin.

## 2026-12-26 (PM) — Stop waiting when the model goes quiet

26 December 2026, evening.

### What was built

Model request timeout. This is the sixth Phase 2 feature.

`withTimeout` in `src/timeout.js` starts an `AbortController` and a timer. The agent passes that `AbortSignal` into the OpenAI client as `{ signal }`. If Groq has not answered in time, the timer aborts the controller, the HTTP call is cancelled, and the chat throws an error with `status = 504` and `code = "MODEL_TIMEOUT"`.

The default wait is 15 seconds. `timeoutMs` can override it for a test. `GROQ_TIMEOUT_MS` can override it for the running server. The timer is cleared in `finally`, whether the call succeeded, failed, or timed out.

`withRateLimitRetry` still retries only a 429. A timeout is not a "try again immediately" error. `POST /api/chat` returns HTTP 504 and `The assistant took too long to reply. Please try again.` If the reply was already streaming, the same sentence is sent as an SSE `error` event.

### The idea, in plain words

A network call can hang. The other side accepts the connection and then says nothing. Without a timeout, Express waits forever, the customer stares at "Checking…", and the server holds that request open.

`AbortController` is the cancel button. `AbortSignal` is what you hand to `fetch` or to the OpenAI client. Aborting the controller tells the client to drop the in-flight request. Ignoring the promise is not the same thing: the request would keep running in the background.

`clearTimeout` in `finally` matters because a leftover timer keeps the event loop alive and can fire after the answer has already been sent. Every path out of `withTimeout` clears it.

A small example from the test: the fake model never answers. After 25 ms the signal is aborted, the agent throws `MODEL_TIMEOUT`, and the chat route returns 504. A model that answers at once still returns its sentence, and the timer is cleared.

### Why this matters to an employer

An LLM API is a network dependency. Production code puts a deadline on it, cancels the real request, and tells the caller what happened. You can say: "Each Groq call has a 15 second timeout. AbortController cancels the request. The chat returns 504, and a timeout is not retried like a 429."

### Try this yourself

A timeout must not be treated like a rate limit.

1. In `withRateLimitRetry`, also retry when `error.code` is `"MODEL_TIMEOUT"`.
2. Run `npm test`. The test "does not retry a model timeout" should fail, because the fake task would run more than once.
3. Put the retry rule back: only a 429 is retried.
4. Run `npm test` again. It should pass. A hung model should fail once, not three times.

## 2026-12-27 (AM) — Search the tin sizes, do not guess the mix

27 December 2026, morning.

### What was built

Cheapest tin-size mix. This is the seventh Phase 2 feature.

`recommendTinMix` in `src/tinMix.js` takes a `product_id` and a litre count. It finds every catalog row on the same paint line, then tries each count of the larger tin and fills the rest with the smaller tin. It keeps the mix that covers the litres at the lowest sample price. A tie goes to fewer tins, then to less leftover paint.

For 9.8 L of Standard Matt, three 4 L tins cost ₦25,200. One 20 L tin costs ₦36,500. The tool returns the cheaper mix and a saving of ₦11,300. Exterior Acrylic has only a 20 L tin, so the mix is that one size and the saving is 0.

`src/tools.js` offers `recommend_tin_mix`. The prompt tells the model to call it when the customer asks for the cheapest combination, or how to mix 20 L and 4 L tins.

### The idea, in plain words

A greedy rule says: buy the big tin first. For 9.8 L that buys one 20 L tin and stops. The cheaper answer is three small tins. Greedy is fast and sometimes wrong. With only two tin sizes, trying every sensible count of the big tin is a tiny search, and it finds the real cheapest mix.

That search belongs in Node.js. The model is good at deciding that the customer wants a mix. It is a poor cashier. Prices, tin counts, and the comparison with buying only the requested size stay in a function a test can check.

A small example from the test: 24 L of Standard Matt becomes 1 × 20 L plus 1 × 4 L, ₦44,900, instead of 2 × 20 L at ₦73,000.

### Why this matters to an employer

Pricing rules that look obvious can overcharge. A bounded search is easy to test, and it keeps the model from inventing a tin count. You can say: "The tin mix tries each count of the large tin and fills the rest with the small tin. The test checks that 9.8 L of matt is three 4 L tins, not one 20 L tin."

### Try this yourself

Buying the large tin first is the greedy mistake.

1. In `mixFor`, when the paint has two sizes, return only the mix that uses `tinsNeeded(litres, large.tin_litres)` large tins and no small tins.
2. Run `npm test`. The test "recommends three 4 L matt tins for 9.8 litres" should fail, because the greedy mix is one 20 L tin.
3. Put the search back: try each large-tin count and fill the rest with the small tin.
4. Run `npm test` again. It should pass. 9.8 L of matt should stay three 4 L tins.

## 2026-12-27 (PM) — One quote for the whole flat

27 December 2026, evening.

### What was built

Multi-room copyable quote. This is the eighth Phase 2 feature.

`draftMultiRoomQuote` in `src/quote.js` does not redo the paint maths. It calls `calculateMultiRoom` for the room lines, the combined litres, the tin count, and the sample cost. It calls `checkStock` for the warehouse line. It reuses `readCustomerName` and the same `SAMPLE_QUOTE_WARNING` that `draftQuote` already uses.

The copyable text starts with `For: Ada Obi`, then one line per room, such as `Parlour: 49 m², 9.8 L`. After that come the combined area, 19.6 litres, 1 tin of 20 L, ₦36,500, the warehouse line, and the warning. The warning is appended in code. A caller cannot pass a different one.

The chat page shows this quote in the same Copy box as a single-room quote.

### The idea, in plain words

A new document should be a new layout, not a second calculator. If the multi-room quote copied the wall formula, a later fix to door area would update one quote and miss the other. Composing the functions that already exist keeps one source of truth.

The warning is the same idea. It lives in one constant. Both quote tools append that constant. The model is told to repeat the tool text, and it still cannot drop the warning, because the warning is already in the string the tool returns.

A small example from the test: two rooms of the sample size need 19.6 L together, so the quote buys 1 tin of 20 L for ₦36,500, not two separate tins. The warehouse has 18 of those tins, so the quote can be filled.

### Why this matters to an employer

Copy-paste business logic drifts. Shared functions and one warning constant are how a second document stays honest. You can say: "The multi-room quote calls the multi-room calculator and the stock check. The sample-price warning is the same constant as the single-room quote, and the test checks that a caller cannot replace it."

### Try this yourself

The warning has to stay on the quote even when someone tries to swap it.

1. In `draftMultiRoomQuote`, if `input.warning` is a string, append that string instead of `SAMPLE_QUOTE_WARNING`.
2. Run `npm test`. The test "keeps the sample-price warning even if the caller tries to replace it" should fail.
3. Put `SAMPLE_QUOTE_WARNING` back as the only ending.
4. Run `npm test` again. It should pass. Every multi-room quote should still end with the sample-price warning.

## 2026-12-28 (AM) — Give every request a name you can find again

28 December 2026, morning.

### Start from the basics

An HTTP request is a message from the browser to the server. Besides the path and the body, it can carry **headers**: short labels such as `Content-Type: application/json`. A header is just a name and a value. The response can carry headers too. `X-Request-Id` is one of those labels. It is the name of this one request.

Express **middleware** is a function that runs before the route. It receives `req`, `res`, and `next`. If it sets `req.requestId = "counter-42"`, every later function in that same request can read `req.requestId`. Calling `next()` means "I am done, continue." If middleware never calls `next()`, the route never runs.

This build uses that pattern. Middleware chooses an id, stores it on `req`, and puts the same id on the response header. The logger, which runs when the response finishes, writes that id on the log line. A customer, or you, can then match the header to the log.

A caller may send its own `X-Request-Id`. The server reuses it only when it is safe: 1 to 64 characters, and only letters, digits, dots, hyphens, and underscores. A space, a newline, or a longer value is ignored, and the server makes a fresh UUID. A newline in a log line could fake a second log entry. That is log injection. The check stops it.

### What to read

Read these in this order:

1. `src/log.js`: `resolveRequestId`, then `attachRequestId`, then `formatRequestLog`, then `requestLogger`.
2. `src/server.js`: the two lines in `createApp` that call `app.use(attachRequestId())` and then `app.use(requestLogger(...))`. The id middleware must run first, so the logger can read `req.requestId`.
3. `test/log.test.js`: the `request ids` tests. They show a missing header, a safe header, and an unsafe header.

### What was built

Request ID. This is the ninth Phase 2 feature.

Every response, including health, products, chat, sessions, and errors, now has an `X-Request-Id` header. The request log line ends with `req=<id>`. Chat bodies and secrets are still left out.

### What to code yourself

The safe-id check is the part to practise.

1. In `src/log.js`, change `SAFE_REQUEST_ID` so that a space is allowed. For example, use `/^[A-Za-z0-9._ -]{1,64}$/`.
2. Run `npm test`. The test "ignores an unsafe X-Request-Id and generates a fresh one" should fail, because `bad id` would now be reused.
3. Put the original pattern back: `/^[A-Za-z0-9._-]{1,64}$/`.
4. Run `npm test` again. It should pass. A header with a space should still be replaced by a new UUID.

## 2026-12-28 (PM) — Let the current chat finish before the server stops

28 December 2026, evening.

### Start from the basics

A Node process can be asked to stop. When you press `Ctrl+C` in the terminal, the operating system sends the process a signal named **SIGINT**. When a cloud host restarts an app, it usually sends **SIGTERM**. Both mean "please stop."

Stopping can be abrupt. If Node is killed at once, a chat that was halfway through is dropped. `server.close()` is the polite version. The server stops accepting new connections, and it waits for the requests that are already running to finish. Then the callback runs.

A second `Ctrl+C` should not start a second close. `server.close()` is already in progress. The shutdown function remembers that with a flag and returns if it is called again.

A close that never finishes would leave the process hanging. A timer of 10 seconds is the deadline. The timer is cleared when close finishes, and `.unref()` means the timer itself does not keep Node alive after the work is done. If the timer wins, the process exits with code 1. If close reports an error, it also exits with code 1. A clean close exits with code 0.

### What to read

Read these in this order:

1. `src/shutdown.js`: `createGracefulShutdown`, then `attachGracefulShutdown`.
2. `src/server.js`: the bottom of the file, inside `if (isMain)`, where `attachGracefulShutdown({ server, log: console.log })` runs after `app.listen`. Tests import `createApp` and do not start that block.
3. `test/shutdown.test.js`: the four cases. They pass a fake `exit` so the test process does not actually quit.

### What was built

Graceful shutdown. This is the tenth Phase 2 feature.

`SIGINT` and `SIGTERM` now log the signal and call `server.close`. A second signal does not call close again. The tests check a clean exit, a duplicate signal, a timeout, and a close error.

### What to code yourself

The duplicate-signal guard is the part to practise.

1. In `createGracefulShutdown`, remove the `if (closing) return;` line so a second call still reaches `server.close`.
2. Run `npm test`. The test "calls server.close only once when the signal arrives twice" should fail.
3. Put the guard back.
4. Run `npm test` again. It should pass. A second `Ctrl+C` should not start a second close.

## 2026-12-29 (AM) — Compare two paints with numbers, not guesses

29 December 2026, morning.

### Start from the basics

A **variable** is a name for a value. `price` can hold `36500`.

A **function** is a named set of steps. You give it values, and it gives a value back. `cheaper(100, 200)` can return which price is lower.

**if / else** is a choice. If the first price is smaller, say the first one is cheaper. Else if the second is smaller, say the second one is cheaper. Else they are the same price.

Southern Agent uses that same choice. `compare_products` looks up two catalog rows, divides to get the cost of covering one square metre, and then uses if / else to say which product is cheaper. A tie is its own answer. The model is not asked to do that division.

### What to read

Read these in this order:

1. `src/compare.js`: `compareProducts`, then `publicComparison`.
2. `src/tools.js`: the `compare_products` schema, and the `execute` branch that calls `compareProducts`.
3. `src/prompt.js`: the one line that tells the model when to call `compare_products`.
4. `test/compare.test.js`: the side-by-side numbers, the tie, and the rejected inputs.

### What was built

Product comparison. This is the eleventh Phase 2 feature.

`compare_products` takes exactly two different catalog ids. It returns name, finish, use, tin size, sample price, and coverage for each, plus price per litre and sample cost per square metre for one coat. It also says which product is cheaper per square metre, or `tie`. The sample-data notice stays on the result. The same id twice, an unknown id, and malformed input are rejected.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `compare.js`.
3. In `compare.js`, write a function that takes two prices. If the first price is lower, return that the first is cheaper. If the second price is lower, return that the second is cheaper. If they are equal, return `same price`.
4. Call the function with a few pairs, including two equal prices, and print each result.
5. Run it with `node compare.js`.

## 2026-12-29 (PM) — Keep the paints that fit the budget

29 December 2026, evening.

### Start from the basics

A **budget** is the most you can spend. A **cost** is what one choice costs.

If the cost is less than the budget, or equal to it, the choice fits. The money left is the budget minus the cost. If the cost is more than the budget, the choice does not fit. The extra needed is the cost minus the budget.

An exact match still fits. A budget of 25200 and a cost of 25200 leaves 0. That is not a failure.

Southern Agent does this for each paint line. It uses the room maths to get litres, then the tin-mix search to get the cheapest cost for that line. Lines that fit are listed cheapest first. If none fit, the result names the cheapest line and how much more is needed.

### What to read

Read these in this order:

1. `src/budget.js`: `findPaintsWithinBudget`, then `readBudget`.
2. `src/paint.js`: `calculatePaint`, which works out the litres for the room.
3. `src/tinMix.js`: `recommendTinMix`, which prices the cheapest tin mix for those litres.
4. `src/tools.js`: the `find_paints_within_budget` schema and its `execute` branch.
5. `test/budget.test.js`: the exact-budget case, the shortfall case, and the rejected inputs.

### What was built

Budget search. This is the twelfth Phase 2 feature.

`find_paints_within_budget` takes one room and a budget in naira. For each paint line it reuses `calculatePaint` and `recommendTinMix`. It returns the lines that fit, cheapest first, with the tin mix, the total cost, and the money left. If none fit, the list is empty and the result names the cheapest line and the shortfall. The sample-data notice stays on the result.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `budget.js`.
3. In `budget.js`, write a function that takes a cost and a budget. If the cost is less than the budget, or equal to it, return how much money is left. If the cost is more than the budget, return how much more is needed.
4. Call the function with a cost under the budget, a cost equal to the budget, and a cost over the budget. Print each result.
5. Run it with `node budget.js`.

## 2026-12-30 (AM) — Check every line of an order with a loop

30 December 2026, morning.

### Start from the basics

A **for loop** repeats the same steps once for each item. You write where to start, when to stop, and how to move forward.

```js
for (let i = 0; i < counts.length; i += 1) {
  // counts[i] is the current item
}
```

`i` starts at `0`, the first position. The loop runs while `i` is less than the length of the list. After each pass, `i += 1` moves to the next position.

Southern Agent uses that idea for an order. `check_order_stock` walks the order lines, adds duplicate product ids together, then calls the existing stock lookup for each remaining line. If any line is short, the whole order cannot be filled.

### What to read

Read these in this order:

1. `src/stock.js`: `checkStock`, then `checkOrderStock`.
2. `src/tools.js`: the `check_order_stock` schema, and the `execute` branch that calls `checkOrderStock`.
3. `src/prompt.js`: the line that tells the model when to call `check_order_stock`.
4. `test/orderStock.test.js`: the exact-stock match, the zero-stock product, the duplicate ids, and the rejected inputs.

### What was built

Order stock check. This is the thirteenth Phase 2 feature.

`check_order_stock` takes a list of order lines. Each line is a catalog product id and a whole number of tins. Duplicate ids are merged by adding their tin counts. Each merged line is checked with `checkStock`. The result lists tins requested, tins on hand, and whether that line can be filled, plus `can_fill_order` and the short lines. An empty list, an unknown id, a bad tin count, and more than 10 lines are rejected. The sample-data notice stays on the result.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `stockLoop.js`.
3. In `stockLoop.js`, make an array of three tin counts on hand. Include at least one zero.
4. Write a `for` loop that prints each count.
5. Inside the loop, if a count is zero, also print `out of stock`.
6. Run it with `node stockLoop.js`.

## 2026-12-30 (PM) — Keep only the paints that match a filter

30 December 2026, evening.

### Start from the basics

A **for loop** can walk a list and keep only some items.

```js
for (let i = 0; i < paints.length; i += 1) {
  // look at paints[i]
}
```

Inside the loop, an **if** can ask a question. If the finish is `matt`, print the name. If it is not, skip that paint and go to the next one.

`GET /api/products` already returned the sample catalog. This build adds that same idea: walk the products, keep a row when `finish` or `use` matches, and return an empty list when nothing matches. The model is not called.

### What to read

Read these in this order:

1. `src/catalog.js`: `listProducts`, then `readFilter`.
2. `src/server.js`: the thin `GET /api/products` route.
3. `test/products.test.js`: no filter, one filter, both filters, no matches, and a rejected unknown key.
4. `public/app.js`: `loadProducts`, which still reads this route for the sample tin list.

### What was built

Product list filters. This is the fourteenth Phase 2 feature.

`GET /api/products` already existed. The nearest unbuilt piece was filtering. `listProducts` returns id, name, finish, use, colour, tin size, sample price, and coverage, plus the sample-data notice and currency. Optional `finish` and `use` filters are case-insensitive exact matches. An unknown query key or an empty value returns 400. A filter with no matches returns an empty list and 200. The route still gets an `X-Request-Id` and a request log line, and it is not counted by the chat rate limit.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `filterPaints.js`.
3. In `filterPaints.js`, make an array of three paint objects. Each object has a `name` and a `finish`. Make at least one finish `matt`, and at least one finish something else.
4. Write a `for` loop that prints only the names whose finish is `matt`.
5. Run it with `node filterPaints.js`.

## 2026-12-31 (AM) — Add each line into a running total

31 December 2026, morning.

### Start from the basics

A **running total** starts at 0. A **for loop** walks the lines. On each pass, you add that line's amount to the total.

```js
let total = 0;
for (let i = 0; i < lineTotals.length; i += 1) {
  total = total + lineTotals[i];
}
```

After the last line, `total` holds the sum. The model is not asked to add the naira figures.

Southern Agent does this in `priceOrder`. It first calls `checkOrderStock`, so the lines are already merged and checked. Then a loop prices each line and adds that line total into `grandTotal`. That is the running total.

### What to read

Read these in this order:

1. `src/priceOrder.js`: `priceOrder`, and the loop that adds `lineTotal` into `grandTotal`.
2. `src/stock.js`: `checkOrderStock`, which `priceOrder` reuses for validation and stock.
3. `src/tools.js`: the `price_order` schema, and the `execute` branch that calls `priceOrder`.
4. `test/priceOrder.test.js`: duplicate ids, a short-stock order that is still priced, and rejected input.

### What was built

Order pricing. This is the fifteenth Phase 2 feature.

`price_order` takes the same order lines as `check_order_stock`. It reuses that validation and stock check. Each line returns the product name, tins, unit sample price, and line total. The result also has total tins, total litres, the sample grand total, `can_fill_order`, and any short lines. A short-stock order is still priced. The sample-data notice and a short sample-price warning stay on the result.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `orderTotal.js`.
3. In `orderTotal.js`, make an array of three line totals in naira.
4. Write a `for` loop that adds them into a running total.
5. Print the total.
6. Run it with `node orderTotal.js`.

## 2026-12-31 (PM) — Write one quote line per product in a loop

31 December 2026, evening.

### Start from the basics

A **for loop** can also build text, one line at a time.

```js
for (let i = 0; i < items.length; i += 1) {
  // print one line for items[i]
}
```

Each pass looks at one item. The loop does not stop until every item has had its turn.

This morning, `priceOrder` used a loop to add a running total. This evening, `draftOrderQuote` uses a loop to write the quote. After `priceOrder` returns the priced lines, the loop adds one quote line per product: the name, the tin count, the unit sample price, and the line total.

### What to read

Read these in this order:

1. `src/quote.js`: `draftOrderQuote`, then `renderOrderQuote`, and the loop that writes each product line.
2. `src/priceOrder.js`: `priceOrder`, which `draftOrderQuote` reuses for validation and pricing.
3. `src/tools.js`: the `draft_order_quote` schema, and the `execute` branch that calls `draftOrderQuote`.
4. `test/orderQuote.test.js`: duplicate ids, naira formatting, a short-stock order, and rejected input.

### What was built

Order copyable quote. This is the sixteenth Phase 2 feature.

`draft_order_quote` takes the same order lines as `price_order`. It reuses that pricing, so the maths is not written twice. The result is one plain-text sample quote: a heading, one line per product, total tins, total litres, the grand total, a warehouse line, and the same fixed sample-price warning the other quotes use. A short-stock order still gets a quote.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `quoteLines.js`.
3. In `quoteLines.js`, make an array of three objects. Each object has a `name` and a `tins` count.
4. Write a `for` loop that prints one line per item, like `Silk: 2 tins`.
5. Run it with `node quoteLines.js`.

## 2027-01-01 (AM) — Keep the low-stock paints with filter

1 January 2027, morning.

### Start from the basics

**filter** is an array method. It walks the list and keeps an item only when a test function returns true.

```js
const low = paints.filter((paint) => paint.tins < 5);
```

The test function receives one paint. If `paint.tins < 5` is true, that paint stays in the new array. If it is false, that paint is left out. The original array does not change.

Southern Agent uses filter in `listLowStock`. After each catalog product is given a tin count, filter keeps the products whose `tins_on_hand` is at or below the threshold. The test is `product.tins_on_hand <= threshold`. Then sort puts the lowest stock first.

### What to read

Read these in this order:

1. `src/stock.js`: `listLowStock`, and the `filter` call whose test is `product.tins_on_hand <= threshold`.
2. `src/tools.js`: the `list_low_stock` schema, and the `execute` branch that calls `listLowStock`.
3. `src/prompt.js`: the line that tells the model when to call `list_low_stock`.
4. `test/lowStock.test.js`: the default threshold, the exact-threshold boundary, threshold 0, a missing stock row, and rejected input.

### What was built

Low-stock list. This is the seventeenth Phase 2 feature.

`list_low_stock` takes an optional whole-number threshold from 0 to 100. The default is 5. It returns the sample catalog products whose tins on hand are at or below that threshold, lowest stock first, each with product id, name, tin size, and tins on hand, plus a count and the sample-data notice. A product with no stock row counts as 0. A bad threshold is rejected.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `lowStock.js`.
3. In `lowStock.js`, make an array of three objects. Each object has a `name` and a `tins` count. Make at least one count fewer than 5.
4. Use `filter` to keep the objects with fewer than 5 tins.
5. Print the names of those objects.
6. Run it with `node lowStock.js`.

## 2027-01-01 (PM) — Make a restock line for each low product with map

1 January 2027, evening.

### Start from the basics

This morning you used **filter**. Filter keeps some items and drops the rest. The items that stay are unchanged.

**map** is different. Map makes a new array by changing each item. Every item gets a turn. The new array has the same length as the old one.

```js
const needed = counts.map((tins) => 20 - tins);
```

If `counts` is `[0, 6, 18]`, `needed` is `[20, 14, 2]`. Filter would have kept or dropped those numbers. Map turns each number into a new number.

Southern Agent uses map in `suggestRestock`. First `listLowStock` filters the catalog down to the low products. Then map turns each low product into a restock line: tins to order, and the sample cost of that restock.

### What to read

Read these in this order:

1. `src/stock.js`: `suggestRestock`, and the `map` call that builds each restock line.
2. `src/stock.js`: `listLowStock`, which `suggestRestock` reuses.
3. `src/tools.js`: the `suggest_restock` schema, and the `execute` branch that calls `suggestRestock`.
4. `test/restock.test.js`: defaults, a custom target, a rejected target, a zero-stock product, and an empty result.

### What was built

Restock suggestion. This is the eighteenth Phase 2 feature.

`suggest_restock` takes an optional threshold, with the same rules as `list_low_stock`, and an optional `target_tins` from 1 to 200. The default target is 20, and it must be greater than the threshold. Each low product becomes a line with tins on hand, tins to order, and the sample cost in integer naira. The result also has total tins to order, the sample total cost, the sample-data notice, and a note that this is a suggestion, not a purchase order.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `restock.js`.
3. In `restock.js`, make an array of three tin counts on hand.
4. Use `map` to make a new array of how many tins each count needs to reach 20.
5. Print the new array.
6. Run it with `node restock.js`.

## 2027-01-02 (AM) — Turn each paint into a value line with map

2 January 2027, morning.

### Start from the basics

**map** makes a new array by changing each item. It does not change the original array.

```js
const perLitre = paints.map((paint) => paint.price / paint.litres);
```

Each paint gets a turn. The new array has one price-per-litre number for each paint. The original `paints` array stays as it was.

Yesterday, map turned each low-stock product into a restock line. Today, `rankPaintsByValue` uses map to turn each filtered product into a value line: price per litre, and sample cost per square metre. After map, sort puts the cheapest per square metre first.

### What to read

Read these in this order:

1. `src/rank.js`: `rankPaintsByValue`, and the `map` call that builds each value line.
2. `src/catalog.js`: `listProducts`, which `rankPaintsByValue` reuses for the finish and use filters.
3. `src/compare.js`: `publicComparison`, the helper that computes price per litre and cost per square metre.
4. `src/tools.js`: the `rank_paints_by_value` schema, and the `execute` branch that calls `rankPaintsByValue`.
5. `test/rank.test.js`: no filter, one filter, sort order, a stable tie, no matches, and a rejected filter.

### What was built

Value ranking. This is the nineteenth Phase 2 feature.

`rank_paints_by_value` takes optional `finish` and `use` filters, with the same matching rules as `listProducts`. Each matching product becomes a line with product id, name, finish, tin size, sample price, price per litre, and sample cost per square metre for one coat. The lines are sorted cheapest per square metre first. At most 10 lines are returned, with a count and the sample-data notice. No matches returns an empty list. A bad filter is rejected.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `pricePerLitre.js`.
3. In `pricePerLitre.js`, make an array of three objects. Each object has a `name`, a `price`, and `litres`.
4. Use `map` to make a new array of price per litre for each object.
5. Print the new array.
6. Run it with `node pricePerLitre.js`.

## 2027-01-02 (PM) — Add up the warehouse with reduce

2 January 2027, evening.

### Start from the basics

**reduce** walks through an array and builds up one result.

On 31 December you used a `for` loop and a running total. You started `total` at 0, then added each line. `reduce` does that same job. The starting value is the second argument. Here it is `0`.

```js
const total = counts.reduce((sum, tins) => sum + tins, 0);
```

`sum` is the running total so far. `tins` is the current item. After the last item, `reduce` returns the finished total.

Southern Agent uses reduce in `inventorySummary`. After `listProducts` filters the catalog, reduce starts from zeros and adds each product's tins, litres, and sample value. A second reduce builds the per-finish breakdown, starting from an empty object `{}`.

### What to read

Read these in this order:

1. `src/stock.js`: `inventorySummary`, and the `reduce` call whose starting value is the object of zeros.
2. `src/catalog.js`: `listProducts`, which `inventorySummary` reuses for the finish and use filters.
3. `src/tools.js`: the `inventory_summary` schema, and the `execute` branch that calls `inventorySummary`.
4. `test/inventory.test.js`: no filter, a filter, no matches, a missing stock row, the per-finish breakdown, and a rejected filter.

### What was built

Inventory summary. This is the twentieth Phase 2 feature.

`inventory_summary` takes optional `finish` and `use` filters, with the same matching rules as `listProducts`. It returns product count, total tins on hand, total litres on hand, sample stock value in integer naira, the count of out-of-stock products, and a per-finish breakdown of tins and value. A product with no stock row counts as 0. The sample-data notice stays on the result. A bad filter is rejected.

### What to code yourself

Write this in your own practice folder. Do not change the Southern Agent files for this exercise.

1. Create the folder `~/dev/js-basics` if it is not already there.
2. In that folder, create a new file named `totalTins.js`.
3. In `totalTins.js`, make an array of three tin counts.
4. Use `reduce` with a starting value of `0` to add them up.
5. Print the total.
6. Run it with `node totalTins.js`.

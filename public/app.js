const transcript = document.querySelector("#transcript");
const form = document.querySelector("#composer");
const input = document.querySelector("#message");
const sendButton = form.querySelector(".send");
const charCount = document.querySelector("#char-count");
const MAX_CHARS = 500;
const suggestions = document.querySelector("#suggestions");
const productList = document.querySelector("#products");
const notice = document.querySelector("#notice");
const setup = document.querySelector("#setup");
const modelLine = document.querySelector("#model-line");

const SESSION_KEY = "southern-agent-session";
let busy = false;

const prompts = [
  {
    label: "Estimate a room",
    text: "How much Southern Standard Matt Emulsion for a room 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows?",
  },
  {
    label: "Matt or silk?",
    text: "What is the difference between your matt emulsion and your silk sheen?",
  },
  {
    label: "Find exterior paint",
    text: "What exterior paint do you have, and what does a 20 litre tin cost on the sample list?",
  },
  {
    label: "Price it in silk",
    text: "How many tins of Southern Silk Sheen Emulsion for a 5m by 4m room, 3m high, two coats, one door and two windows, and what is the sample cost?",
  },
  {
    label: "Check silk stock",
    text: "Do you have Southern Silk Sheen Emulsion in the 4 litre tin, and do you have 8 tins of the 20 litre silk?",
  },
  {
    label: "Draft a quote",
    text: "Draft a sample quote for Ada Obi. The room is 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows, two coats of Southern Standard Matt Emulsion in the 20 litre tin.",
  },
];

function formatNaira(amount) {
  const whole = Math.round(Number(amount) || 0);
  const digits = Math.abs(whole).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${whole < 0 ? "-" : ""}₦${digits}`;
}

function scrollToEnd() {
  transcript.scrollTop = transcript.scrollHeight;
}

function clearEmpty() {
  document.querySelector("#empty")?.remove();
}

function showEmpty() {
  if (document.querySelector("#empty")) return;
  const item = document.createElement("li");
  item.className = "empty";
  item.id = "empty";
  item.textContent = "Ask for a room estimate, a finish, a sample price, a stock check, or a quote. Measurements in metres work best.";
  transcript.prepend(item);
}

function appendUser(text) {
  const item = document.createElement("li");
  item.className = "bubble user";
  item.textContent = text;
  transcript.append(item);
  scrollToEnd();
  return item;
}

function appendPending() {
  const item = document.createElement("li");
  item.className = "bubble pending";
  item.textContent = "Checking with the tools…";
  transcript.append(item);
  scrollToEnd();
  return item;
}

function appendError(text) {
  const item = document.createElement("li");
  item.className = "bubble error";
  item.textContent = text;
  transcript.append(item);
  scrollToEnd();
}

function stockLabel(tins) {
  if (tins == null) return "Stock unknown";
  if (tins === 0) return "Out of stock in the sample warehouse";
  if (tins === 1) return "1 tin in the sample warehouse";
  return `${tins} tins in the sample warehouse`;
}

function quoteCard(tool) {
  const card = document.createElement("div");
  card.className = "tool-card quote-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  kicker.textContent = tool.ok ? "Sample quote" : "Sample quote";
  card.append(kicker);

  if (!tool.ok) {
    const line = document.createElement("p");
    line.textContent = tool.error || "The quote could not be drafted.";
    card.append(line);
    return card;
  }

  const pre = document.createElement("pre");
  pre.className = "quote-text";
  pre.textContent = tool.result?.text || "";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-quote";
  button.textContent = "Copy quote";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select the quote and copy it";
    }
  });
  card.append(pre, button);
  return card;
}

function searchCard(tool) {
  const card = document.createElement("div");
  card.className = "tool-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  kicker.textContent = "Product search · sample catalog";
  const line = document.createElement("p");
  if (!tool.ok) {
    line.textContent = tool.error || "The product search could not finish.";
  } else if (tool.result) {
    const result = tool.result;
    const names = (result.products || []).map((product) => `${product.name} ${product.tin_litres} L`);
    line.textContent = result.count
      ? `${result.count} matches for "${result.query}": ${names.join(", ")}`
      : `No matches for "${result.query}"`;
  } else {
    line.textContent = "Searched the catalog.";
  }
  card.append(kicker, line);
  return card;
}

function toolCard(tool) {
  if (tool.name === "draft_quote" || tool.name === "draft_multi_room_quote" || tool.name === "draft_order_quote") return quoteCard(tool);
  if (tool.name === "search_products") return searchCard(tool);

  const card = document.createElement("div");
  card.className = "tool-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  const line = document.createElement("p");
  const stockCheck = tool.name === "check_stock";
  const orderStock = tool.name === "check_order_stock";
  const priceOrder = tool.name === "price_order";
  const lowStock = tool.name === "list_low_stock";
  const restock = tool.name === "suggest_restock";
  const rankValue = tool.name === "rank_paints_by_value";
  const inventory = tool.name === "inventory_summary";

  kicker.textContent = stockCheck
    ? tool.ok
      ? "Stock check · sample warehouse"
      : "Stock check"
    : orderStock
      ? tool.ok
        ? "Order stock · sample warehouse"
        : "Order stock"
    : priceOrder
      ? tool.ok
        ? "Order price · sample price"
        : "Order price"
    : lowStock
      ? tool.ok
        ? "Low stock · sample warehouse"
        : "Low stock"
    : restock
      ? tool.ok
        ? "Restock suggestion · sample price"
        : "Restock suggestion"
    : rankValue
      ? tool.ok
        ? "Value ranking · sample price"
        : "Value ranking"
    : inventory
      ? tool.ok
        ? "Inventory summary · sample warehouse"
        : "Inventory summary"
    : tool.name === "calculate_multi_room"
      ? tool.ok
        ? "Multi-room estimate · sample price"
        : "Multi-room estimate"
      : tool.name === "recommend_tin_mix"
        ? tool.ok
          ? "Tin mix · sample price"
          : "Tin mix"
        : tool.name === "compare_products"
          ? tool.ok
            ? "Product comparison · sample price"
            : "Product comparison"
          : tool.name === "find_paints_within_budget"
            ? tool.ok
              ? "Budget search · sample price"
              : "Budget search"
            : tool.ok
          ? "Paint calculator · sample price"
          : "Paint calculator";

  if (!tool.ok) {
    line.textContent = tool.error || (stockCheck || orderStock || lowStock || restock ? "The stock check could not finish." : priceOrder ? "The order price could not finish." : "The calculator could not finish.");
  } else if (stockCheck && tool.result) {
    const result = tool.result;
    line.textContent = `${result.tins_on_hand} on hand · asked for ${result.tins_requested} · ${result.status.split("_").join(" ")}`;
  } else if (orderStock && tool.result) {
    const result = tool.result;
    const lines = (result.lines || []).map((row) => `${row.name} ${row.tin_litres} L · ${row.tins_on_hand} on hand · asked for ${row.tins_requested}`);
    const short = (result.short_lines || []).map((row) => `${row.name} ${row.tin_litres} L short ${row.shortfall_tins}`);
    line.textContent = result.can_fill_order
      ? `Can fill · ${lines.join(" · ")}`
      : `Cannot fill · ${short.join(" · ")}`;
  } else if (priceOrder && tool.result) {
    const result = tool.result;
    const fill = result.can_fill_order ? "can fill" : "cannot fill";
    line.textContent = `${result.total_tins} tins · ${result.total_litres} L · ${formatNaira(result.sample_grand_total_ngn)} · ${fill}`;
  } else if (lowStock && tool.result) {
    const result = tool.result;
    const rows = (result.products || []).map((product) => `${product.name} ${product.tin_litres} L · ${product.tins_on_hand} on hand`);
    line.textContent = result.count
      ? `${result.count} at or below ${result.threshold} · ${rows.join(" · ")}`
      : `None at or below ${result.threshold}`;
  } else if (restock && tool.result) {
    const result = tool.result;
    line.textContent = result.lines?.length
      ? `${result.total_tins_to_order} tins to order · ${formatNaira(result.sample_total_ngn)} · suggestion only`
      : "Nothing to restock · suggestion only";
  } else if (rankValue && tool.result) {
    const result = tool.result;
    const rows = (result.lines || []).map((line) => `${line.name} ${line.tin_litres} L · ₦${line.cost_per_m2_ngn} per m²`);
    line.textContent = result.count ? rows.join(" · ") : "No matching paints";
  } else if (inventory && tool.result) {
    const result = tool.result;
    line.textContent = `${result.product_count} products · ${result.total_tins_on_hand} tins · ${result.total_litres_on_hand} L · ${formatNaira(result.sample_stock_value_ngn)} · ${result.out_of_stock_count} out of stock`;
  } else if (tool.name === "calculate_multi_room" && tool.result) {
    const result = tool.result;
    line.textContent = `${result.rooms?.length || 0} rooms · ${result.total_paintable_area_m2} m² of wall · ${result.total_litres} L · ${result.tins_needed} × ${result.product?.tin_litres} L · ${formatNaira(result.sample_cost_ngn)}`;
  } else if (tool.name === "recommend_tin_mix" && tool.result) {
    const result = tool.result;
    const mix = (result.mix || []).map((row) => `${row.tins} × ${row.tin_litres} L`).join(" + ");
    line.textContent = `${mix} · ${formatNaira(result.total_cost_ngn)} · saves ${formatNaira(result.savings_ngn)}`;
  } else if (tool.name === "find_paints_within_budget" && tool.result) {
    const result = tool.result;
    if (!result.matches?.length) {
      const cheapest = result.cheapest_if_none_fit;
      line.textContent = cheapest
        ? `None fit · cheapest ${cheapest.name} · ${formatNaira(cheapest.shortfall_ngn)} more needed`
        : "None fit";
    } else {
      line.textContent = result.matches
        .map((item) => `${item.name} · ${formatNaira(item.total_cost_ngn)} · ${formatNaira(item.leftover_ngn)} left`)
        .join(" · ");
    }
  } else if (tool.name === "compare_products" && tool.result) {
    const result = tool.result;
    const rows = (result.products || []).map((product) => `${product.name} ${product.tin_litres} L · ₦${product.cost_per_m2_ngn} per m²`);
    const cheaperProduct = (result.products || []).find((product) => product.id === result.cheaper_per_m2);
    const cheaper = result.cheaper_per_m2 === "tie"
      ? "same cost per m²"
      : `cheaper: ${cheaperProduct?.name || result.cheaper_per_m2}`;
    line.textContent = `${rows.join(" · ")} · ${cheaper}`;
  } else if (tool.result) {
    const result = tool.result;
    line.textContent = `${result.wall_area_m2} m² of wall · ${result.litres_needed} L · ${result.tins_needed} × ${result.tin_litres} L · ${formatNaira(result.total_cost_ngn)}`;
  } else {
    line.textContent = stockCheck ? "Checked stock." : "Used the calculator.";
  }

  card.append(kicker, line);
  return card;
}

function appendAssistant(data) {
  const item = document.createElement("li");
  item.className = "bubble assistant";
  for (const tool of data.tools || []) {
    if (tool.name === "calculate_paint" || tool.name === "calculate_multi_room" || tool.name === "recommend_tin_mix" || tool.name === "compare_products" || tool.name === "find_paints_within_budget" || tool.name === "check_stock" || tool.name === "check_order_stock" || tool.name === "price_order" || tool.name === "list_low_stock" || tool.name === "suggest_restock" || tool.name === "rank_paints_by_value" || tool.name === "inventory_summary" || tool.name === "draft_quote" || tool.name === "draft_multi_room_quote" || tool.name === "draft_order_quote" || tool.name === "search_products") {
      item.append(toolCard(tool));
    }
  }
  const reply = document.createElement("p");
  reply.textContent = data.reply || "";
  item.append(reply);
  transcript.append(item);
  scrollToEnd();
}

function readEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  function take(part) {
    let event = "message";
    let data = "";
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) return;
    onEvent(event, JSON.parse(data));
  }

  return reader.read().then(function pump({ value, done }) {
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) take(buffer);
      return;
    }
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop();
    for (const part of parts) take(part);
    return reader.read().then(pump);
  });
}

async function send(text) {
  if (busy) return;
  busy = true;
  sendButton.disabled = true;
  input.value = "";
  updateCount();
  clearEmpty();
  const userItem = appendUser(text);
  const pending = appendPending();
  let streamBubble = null;

  try {
    const sessionId = sessionStorage.getItem(SESSION_KEY);
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        stream: true,
        ...(sessionId ? { session_id: sessionId } : {}),
      }),
    });
    const type = response.headers.get("content-type") || "";
    if (!type.includes("text/event-stream")) {
      const data = await response.json().catch(() => ({}));
      pending.remove();
      if (!response.ok) throw new Error(data.error || "The assistant could not answer.");
      if (data.session_id) sessionStorage.setItem(SESSION_KEY, data.session_id);
      appendAssistant(data);
      return;
    }

    let replyNode = null;
    let full = "";
    let streamError = null;

    function ensureBubble() {
      if (streamBubble) return;
      pending.remove();
      streamBubble = document.createElement("li");
      streamBubble.className = "bubble assistant";
      replyNode = document.createElement("p");
      streamBubble.append(replyNode);
      transcript.append(streamBubble);
    }

    await readEvents(response, (event, data) => {
      if (event === "text") {
        ensureBubble();
        full += data.text || "";
        replyNode.textContent = full;
        scrollToEnd();
      } else if (event === "clear") {
        full = "";
        if (replyNode) replyNode.textContent = "";
      } else if (event === "tool" && data.tool) {
        ensureBubble();
        streamBubble.insertBefore(toolCard(data.tool), replyNode);
        scrollToEnd();
      } else if (event === "done") {
        if (data.session_id) sessionStorage.setItem(SESSION_KEY, data.session_id);
        if (!full && data.reply) {
          ensureBubble();
          replyNode.textContent = data.reply;
        }
      } else if (event === "error") {
        streamError = new Error(data.error || "The assistant could not answer.");
      }
    });
    pending.remove();
    if (streamError) throw streamError;
  } catch (error) {
    pending.remove();
    streamBubble?.remove();
    userItem.remove();
    input.value = text;
    updateCount();
    appendError(error.message || "The assistant could not answer.");
  } finally {
    busy = false;
    sendButton.disabled = false;
    input.focus();
  }
}

for (const prompt of prompts) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = prompt.label;
  button.addEventListener("click", () => {
    send(prompt.text);
  });
  suggestions.append(button);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  send(text);
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

function updateCount() {
  charCount.textContent = `${input.value.length} / ${MAX_CHARS}`;
}

input.addEventListener("input", updateCount);
updateCount();

async function loadProducts() {
  try {
    const response = await fetch("/api/products");
    const data = await response.json();
    notice.textContent = data.notice || "";
    productList.replaceChildren();
    for (const product of data.products || []) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = `${product.name} · ${product.tin_litres} L`;
      const meta = document.createElement("span");
      meta.textContent = `${formatNaira(product.price_ngn)} · ${product.coverage_m2_per_litre} m² per litre · ${stockLabel(product.tins_on_hand)}`;
      item.append(name, meta);
      productList.append(item);
    }
  } catch {
    notice.textContent = "The sample catalog could not be loaded.";
  }
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    modelLine.textContent = data.model ? `Model · ${data.model}` : "";
    if (!data.configured) {
      setup.hidden = false;
      setup.textContent =
        "The model is not connected yet. Copy .env.example to .env, add GROQ_API_KEY, and restart. The sample catalog on this page still loads.";
    }
  } catch {
    modelLine.textContent = "";
  }
}

document.querySelector("#new-chat").addEventListener("click", async () => {
  if (busy) return;
  const sessionId = sessionStorage.getItem(SESSION_KEY);
  if (sessionId) {
    try {
      await fetch(`/api/sessions/${sessionId}`, { method: "DELETE" });
    } catch {
      // The page still starts over. The next message will use a new session id.
    }
  }
  sessionStorage.removeItem(SESSION_KEY);
  transcript.replaceChildren();
  showEmpty();
  input.value = "";
  updateCount();
  input.focus();
});

async function loadSession() {
  const sessionId = sessionStorage.getItem(SESSION_KEY);
  if (!sessionId) return;
  try {
    const response = await fetch(`/api/sessions/${sessionId}`);
    if (!response.ok) {
      sessionStorage.removeItem(SESSION_KEY);
      return;
    }
    const data = await response.json();
    if (!Array.isArray(data.messages) || data.messages.length === 0) return;
    clearEmpty();
    for (const message of data.messages) {
      if (message.role === "user") appendUser(message.content);
      if (message.role === "assistant") appendAssistant({ reply: message.content, tools: [] });
    }
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
  }
}

loadProducts();
loadHealth();
loadSession();
input.focus();

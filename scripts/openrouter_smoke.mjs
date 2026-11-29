#!/usr/bin/env node
/**
 * Optional OpenRouter smoke via fetch (no @openrouter/sdk required).
 * Reads OPENROUTER_API_KEY from ../.env. Never prints the key.
 *
 * Usage: node scripts/openrouter_smoke.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");

function loadDotenv() {
  if (!existsSync(envPath)) return;
  for (const raw of readFileSync(envPath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
    if (k && process.env[k] === undefined) process.env[k] = v;
  }
}

loadDotenv();
const key = (process.env.OPENROUTER_API_KEY || "").trim();
if (!key) {
  console.log("FAIL: OPENROUTER_API_KEY missing");
  process.exit(1);
}
if (!key.startsWith("sk-or-")) {
  console.log("FAIL: unexpected key prefix (expected sk-or-)");
  process.exit(1);
}

const model =
  process.env.OPENROUTER_MODEL || "baidu/ernie-5.5-flash-preview:free";

const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "HTTP-Referer": "https://longivity.app",
    "X-Title": "Longivity OpenRouter Smoke",
  },
  body: JSON.stringify({
    model,
    // Reasoning free models spend budget on reasoning_tokens — keep headroom.
    messages: [
      {
        role: "user",
        content:
          "How many r's are in the word 'strawberry'? Reply with the number and the word OK.",
      },
    ],
    max_tokens: 256,
    temperature: 0,
    stream: false,
  }),
});

if (!res.ok) {
  const body = await res.text();
  console.log(`FAIL: HTTP ${res.status} (${body.length} chars body)`);
  process.exit(1);
}

const data = await res.json();
const text = (data?.choices?.[0]?.message?.content || "").trim();
const upper = text.toUpperCase();
if (upper.includes("OK") || text.includes("3")) {
  console.log(
    `OK: openrouter mjs smoke pass model=${model} chars=${text.length}`,
  );
  process.exit(0);
}
console.log(`FAIL: unexpected reply (${text.length} chars)`);
process.exit(1);

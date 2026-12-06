/**
 * Descuento de hospedaje: 10% si abonan el 50%, 20% si pagan el 100%.
 * No hay 25% y no se ofrece si no preguntan. No cubre extras.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildMartinaSystemPrompt } = require("../config/martinaSystemPrompt");
const {
  formatQuoteWithPaymentOptions,
  buildPrereservaConfirmMessage,
} = require("../reservationService");
const { ensurePromoBlockOnExactQuote } = require("../services/suiteChatEnrichment");

const context = {
  roomName: "Amarte Suite",
  pageUrl: "https://amartesuite.com/",
  referenceDate: "2026-10-21",
  referenceTime: "10:30",
  referenceWeekday: "miércoles",
  referenceIso: "2026-10-21T15:30:00.000Z",
  detectedSuiteLabel: null,
  detectedSuiteUrl: null,
};

function assertNo25(label, text) {
  assert.ok(!/25\s*%/.test(text), `${label} no debe contener «25 %» ni «25%»`);
  assert.ok(!text.includes("25%"), `${label} no debe contener 25%`);
}

const prompt = buildMartinaSystemPrompt(context);
const memoria = fs.readFileSync(
  path.join(__dirname, "../config/memoria.md"),
  "utf8"
);
const promptV2 = fs.readFileSync(
  path.join(__dirname, "../docs/MARTINA _prompt_V2_anfitriona_digital.md"),
  "utf8"
);

assertNo25("system prompt", prompt);
assertNo25("memoria", memoria);
assertNo25("prompt V2", promptV2);
assert.ok(prompt.includes("10%"));
assert.ok(prompt.includes("20%"));
assert.match(prompt, /solo al hospedaje/i);
assert.match(prompt, /no (las )?menciones|no lo menciones|no ofrezcas un descuento/i);

const quote = formatQuoteWithPaymentOptions(240000);
assertNo25("cotización", quote);
assert.ok(quote.includes("$120.000"), "abono del 50% sobre 240000");
assert.ok(quote.includes("$216.000"), "10% sobre el hospedaje de 240000");
assert.ok(quote.includes("$96.000"), "saldo en el hotel: 216000 − 120000");
assert.ok(quote.includes("$192.000"), "20% sobre el hospedaje de 240000");
assert.match(quote, /solo al hospedaje/i);
assert.ok(!quote.includes("$180.000"));
assert.ok(!quote.includes("$108.000"));

const silent = ensurePromoBlockOnExactQuote(
  "**Suite Zafiro** · 8 h · domingo–jueves: **$280.000**",
  new Set([280000]),
  null,
  "quiero esa suite para hoy"
);
assertNo25("cotización sin pregunta", silent);
assert.ok(!silent.includes("10%"));
assert.ok(!silent.includes("20%"));
assert.ok(silent.includes("$280.000"));

const asked = ensurePromoBlockOnExactQuote(
  "Decoración $120.000.\n4 h: $240.000",
  new Set([240000, 120000]),
  null,
  "¿tienen descuentos?"
);
assertNo25("descuento pedido", asked);
assert.ok(asked.includes("$216.000"));
assert.ok(asked.includes("$192.000"));
assert.ok(asked.includes("$120.000"));
assert.match(asked, /solo al hospedaje/i);
assert.ok(!asked.includes("$288.000"), "el 20% no sale de hospedaje + decoración");
assert.ok(!asked.includes("$180.000"));
assert.ok(!asked.includes("$324.000"), "el 10% no sale de hospedaje + decoración");

const reject25 = ensurePromoBlockOnExactQuote(
  "**Suite Zafiro** · 8 h: **$280.000**\nTe aplico el 25% OFF y pagas $210.000.",
  new Set([280000]),
  null,
  "¿me hacen el 25%?"
);
assertNo25("rechazo del 25", reject25);
assert.ok(reject25.includes("$252.000"), "10% de 280000");
assert.ok(reject25.includes("$224.000"), "20% de 280000");
assert.ok(!reject25.includes("$210.000"));

const extraOnly = ensurePromoBlockOnExactQuote(
  "La decoración vale $120.000.",
  new Set([120000]),
  null,
  "¿tienen descuentos?"
);
assert.ok(!extraOnly.includes("10%"));
assert.ok(!extraOnly.includes("20%"));

const jacuzzi = ensurePromoBlockOnExactQuote(
  "**Promo Jacuzzi** — 4 horas: **$150.000**.",
  new Set([150000]),
  null,
  "¿tienen descuentos?"
);
assertNo25("promo jacuzzi", jacuzzi);
assert.ok(!jacuzzi.includes("10%"));
assert.ok(!jacuzzi.includes("20%"));

const confirm = buildPrereservaConfirmMessage({
  nombre: "Ana",
  precio: "200000",
  abono: "100000",
});
assertNo25("confirmación", confirm);
assert.ok(confirm.includes("$180.000"));
assert.ok(confirm.includes("$160.000"));
assert.ok(confirm.includes("$80.000"));
assert.match(confirm, /solo al hospedaje/i);

console.log("lodgingDiscount tests passed");

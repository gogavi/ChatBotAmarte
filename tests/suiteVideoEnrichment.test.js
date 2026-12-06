const assert = require("assert");
const {
  getSuiteVideoByLabel,
  getSuiteVideoByProductUrl,
  getSuiteVideosForWidget,
} = require("../config/amarteCatalog");
const {
  enrichChatReply,
  sanitizeProductLinksInReply,
  ensurePromoBlockOnExactQuote,
} = require("../services/suiteChatEnrichment");
const { formatQuoteWithPaymentOptions } = require("../reservationService");
const { resolveLanding, promoAmarteAmounts } = require("../config/landings");

const jacuzzi = getSuiteVideoByLabel("suite_vip_jacuzzi");
assert.ok(jacuzzi);
assert.strictEqual(jacuzzi.title, "Suite VIP Jacuzzi");
assert.ok(jacuzzi.videoUrl.includes("SUITE%20VIP%20JACUZZI.mp4"));

const byUrl = getSuiteVideoByProductUrl(
  "https://amartesuite.com/producto/suite-vip-jacuzzi/"
);
assert.ok(byUrl);
assert.strictEqual(byUrl.id, "suite_vip_jacuzzi");

const widgetList = getSuiteVideosForWidget();
assert.ok(widgetList.length >= 10);
assert.ok(widgetList.every((s) => s.videoUrl && s.productUrl && s.title));

const sanitized = sanitizeProductLinksInReply(
  "Mira [Ver ficha](https://amartesuite.com/producto/suite-vip-jacuzzi/) por favor"
);
assert.ok(sanitized.text.includes("Ver video de la Suite VIP Jacuzzi"));
assert.ok(!sanitized.text.includes("amartesuite.com/producto"));
assert.ok(sanitized.suiteVideo);
assert.strictEqual(sanitized.suiteVideo.id, "suite_vip_jacuzzi");

const promo = formatQuoteWithPaymentOptions(240000);
assert.ok(promo.includes("Abono del 50%"));
assert.ok(promo.includes("Pago del 100%"));
assert.ok(promo.includes("$120.000"));
assert.ok(promo.includes("$216.000"));
assert.ok(promo.includes("$96.000"));
assert.ok(promo.includes("$192.000"));
assert.ok(!promo.includes("$180.000"));
assert.ok(!promo.includes("$108.000"));
assert.ok(!/25\s*%/.test(promo));

const withPromo = ensurePromoBlockOnExactQuote(
  "**Suite VIP Jacuzzi** · 8 h · domingo–jueves: **$240.000**",
  undefined,
  null,
  "¿tienen descuentos?"
);
assert.ok(withPromo.includes("Abono del 50%"));
assert.ok(withPromo.includes("Pago del 100%"));
assert.ok(withPromo.includes("solo al hospedaje"));
assert.ok(withPromo.includes("$192.000"));

const plainAiDiscount = ensurePromoBlockOnExactQuote(
  [
    "Suite Amarte · 4 h · viernes–sábado: $120.000",
    "DESCUENTO ESPECIAL!",
    "Separa tu reserva abonando el 50% ($60.000)",
    "y recibe un 10% de descuento adicional en el hotel.",
    "────────",
    "¿QUIERES AHORRAR AÚN MÁS?",
    "Pago total con 25% de descuento.",
    "Valor a pagar: $90.000",
  ].join("\n"),
  undefined,
  null,
  "¿tienen descuentos?"
);
assert.ok(plainAiDiscount.includes("Abono del 50%"));
assert.ok(plainAiDiscount.includes("En el hotel pagas"));
assert.ok(plainAiDiscount.includes("$108.000"));
assert.ok(plainAiDiscount.includes("$48.000"));
assert.ok(plainAiDiscount.includes("$96.000"));
assert.ok(!plainAiDiscount.includes("$54.000"));
assert.ok(!plainAiDiscount.includes("────────"));
assert.ok(!/25\s*%/.test(plainAiDiscount));

const packList = ensurePromoBlockOnExactQuote(
  [
    "**Suite Diamante** — máximo lujo",
    "Domingo–jueves:",
    "- 4 h: **$200.000**",
    "- 8 h: **$230.000**",
    "- 12 h: **$280.000**",
    "- Día hotelero: **$350.000**",
  ].join("\n")
);
assert.ok(!packList.includes("DESCUENTO ESPECIAL"));
assert.ok(!packList.includes("Abono del 50%"));

const jacuzziPromoQuote = ensurePromoBlockOnExactQuote(
  "**Promo Jacuzzi** — 4 horas: **$150.000**. Incluye jacuzzi ilimitado + 2 Mimosas."
);
assert.ok(!jacuzziPromoQuote.includes("DESCUENTO ESPECIAL"));
assert.ok(!jacuzziPromoQuote.includes("25% OFF"));
assert.ok(!jacuzziPromoQuote.includes("Abono del 50%"));

const promoAmarteLanding = resolveLanding("promo-suite-amarte");
const promoAmarteMath = promoAmarteAmounts(promoAmarteLanding.promoAmarte);
const promoAllow = new Set([
  promoAmarteLanding.promoAmarte.hourPrice,
  promoAmarteMath.twoHours,
  promoAmarteMath.base,
  promoAmarteMath.depositPayNow,
  promoAmarteMath.depositPayAtHotel,
  promoAmarteMath.depositTotal,
  promoAmarteMath.fullTotal,
  95000,
]);
const amarteThreeHours = ensurePromoBlockOnExactQuote(
  "**Suite Amarte** · 3 h: **$90.000**",
  promoAllow,
  promoAmarteLanding
);
assert.ok(amarteThreeHours.includes("$90.000"));
assert.ok(!amarteThreeHours.includes("25% OFF"));
assert.ok(!amarteThreeHours.includes("$67.500"));
assert.ok(!amarteThreeHours.includes("$40.500"));
const amarteTwoHours = ensurePromoBlockOnExactQuote(
  "**Suite Amarte** · 2 h: **$60.000**",
  promoAllow,
  promoAmarteLanding
);
assert.ok(amarteTwoHours.includes("$60.000"));
assert.ok(!amarteTwoHours.includes("25% OFF"));
assert.ok(!amarteTwoHours.includes("$45.000"));
const amarteDepositTotal = ensurePromoBlockOnExactQuote(
  "**Suite Amarte** · 3 h: **$81.000**",
  promoAllow,
  promoAmarteLanding
);
assert.ok(amarteDepositTotal.includes("$81.000"));
assert.ok(!amarteDepositTotal.includes("25% OFF"));
const amarteListFour = ensurePromoBlockOnExactQuote(
  "**Suite Amarte** · 4 h · domingo–jueves: **$95.000**",
  promoAllow,
  promoAmarteLanding
);
assert.ok(!amarteListFour.includes("25% OFF"));
assert.ok(!amarteListFour.includes("Abono del 50%"));
assert.ok(!amarteListFour.includes("$71.250"));
const amarteListFourAsked = ensurePromoBlockOnExactQuote(
  "**Suite Amarte** · 4 h · domingo–jueves: **$95.000**",
  promoAllow,
  promoAmarteLanding,
  "¿tienen descuentos?"
);
assert.ok(amarteListFourAsked.includes("20%"));
assert.ok(amarteListFourAsked.includes("$76.000"));
assert.ok(!amarteListFourAsked.includes("$71.250"));

const enriched = enrichChatReply(
  "Te recomiendo [Suite VIP Jacuzzi](https://amartesuite.com/producto/suite-vip-jacuzzi/).\n**Suite VIP Jacuzzi** · 8 h · domingo–jueves: **$240.000**",
  "suite_vip_jacuzzi",
  undefined,
  null,
  "¿tienen descuentos?"
);
assert.ok(enriched.suiteVideo);
assert.ok(enriched.reply.includes("Abono del 50%"));
assert.ok(!enriched.reply.includes("amartesuite.com/producto"));

console.log("suiteVideo enrichment tests passed");

const {
  getSuiteVideoByLabel,
  getSuiteVideoByProductUrl,
} = require("../config/amarteCatalog");
const { promoAmarteAmounts } = require("../config/landings");
const { formatQuoteWithPaymentOptions, isPromoJacuzziQuoteText } = require("../reservationService");

const PRODUCT_MD_LINK_RE =
  /\[([^\]]+)\]\((https?:\/\/(?:www\.)?amartesuite\.com\/producto\/[^)\s]+)\)/gi;
const PRODUCT_BARE_URL_RE =
  /https?:\/\/(?:www\.)?amartesuite\.com\/producto\/[^\s)<>"']+/gi;

/**
 * @param {string} text
 * @returns {{ text: string; suiteVideo: { id: string; title: string; videoUrl: string } | null }}
 */
function sanitizeProductLinksInReply(text) {
  let suiteVideo = null;
  let out = String(text || "");

  out = out.replace(PRODUCT_MD_LINK_RE, (full, label, url) => {
    const resolved = getSuiteVideoByProductUrl(url);
    if (resolved && !suiteVideo) {
      suiteVideo = {
        id: resolved.id,
        title: resolved.title,
        videoUrl: resolved.videoUrl,
      };
    }
    const title = resolved ? resolved.title : String(label || "suite").trim();
    return `Ver video de la ${title}`;
  });

  out = out.replace(PRODUCT_BARE_URL_RE, (url) => {
    const resolved = getSuiteVideoByProductUrl(url);
    if (resolved && !suiteVideo) {
      suiteVideo = {
        id: resolved.id,
        title: resolved.title,
        videoUrl: resolved.videoUrl,
      };
    }
    if (resolved) {
      return `Ver video de la ${resolved.title}`;
    }
    return "";
  });

  return { text: out.replace(/\n{3,}/g, "\n\n").trim(), suiteVideo };
}

/**
 * @param {unknown} showcase
 * @returns {{ id: string; title: string; videoUrl: string } | null}
 */
function resolveSuiteVideoFromShowcase(showcase) {
  if (showcase == null) return null;
  const raw = String(showcase).trim();
  if (!raw) return null;
  const resolved = getSuiteVideoByLabel(raw);
  if (!resolved) return null;
  return {
    id: resolved.id,
    title: resolved.title,
    videoUrl: resolved.videoUrl,
  };
}

/**
 * Quita bloques de descuento (IA o canónicos) para reinsertar el formato oficial.
 * @param {string} text
 * @returns {string}
 */
function stripPaymentPromoBlocks(text) {
  let t = String(text || "");
  const markers = [
    /\n*##\s*[^\n]*DESCUENTO ESPECIAL[^\n]*/i,
    /\n*(?:🔥\s*)?¡?DESCUENTO ESPECIAL!?/i,
    /\n*##\s*[^\n]*[Qq]uieres ahorrar[^\n]*/i,
    /\n*¿?QUIERES AHORRAR AÚN MÁS\??/i,
    /\n*##\s*[^\n]*Abono del 50%[^\n]*/i,
    /\n*##\s*[^\n]*Pago del 100%[^\n]*/i,
    /\n*─{3,}/,
  ];
  let cut = -1;
  for (let i = 0; i < markers.length; i++) {
    const m = t.match(markers[i]);
    if (m && typeof m.index === "number") {
      cut = cut === -1 ? m.index : Math.min(cut, m.index);
    }
  }
  if (cut >= 0) {
    t = t.slice(0, cut);
  }
  return t.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Quita porcentajes que ya no existen (y el 10% “adicional” solo sobre el saldo).
 * @param {string} text
 * @returns {string}
 */
function stripInventedDiscountPercents(text) {
  return String(text || "")
    .split("\n")
    .filter(
      (line) =>
        !/25\s*%/.test(line) &&
        !/15\s*%/.test(line) &&
        !/10%\s*adicional/i.test(line)
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * El cliente preguntó por descuento, abono o forma de pago.
 * @param {unknown} message
 * @returns {boolean}
 */
function messageAsksForDiscount(message) {
  const t = String(message || "");
  if (!t.trim()) return false;
  if (/descuento/i.test(t)) return true;
  if (/\babono\b/i.test(t)) return true;
  if (/25\s*%/.test(t)) return true;
  if (/forma de pago/i.test(t)) return true;
  if (/pag(?:ar|o|ue)\s+(?:el\s+)?(?:100|total)/i.test(t)) return true;
  if (/\bpromoci[oó]n(?:es)?\b/i.test(t)) return true;
  return false;
}

/**
 * Montos que promo-amarte calcula de la hora. El abono del hospedaje no se les pega.
 * @param {import("../config/landings").Landing | null | undefined} landing
 * @param {number} total
 * @returns {boolean}
 */
function isPromoAmarteComputedAmount(landing, total) {
  if (!landing || landing.offer !== "promo-amarte" || !landing.promoAmarte) {
    return false;
  }
  const amounts = promoAmarteAmounts(landing.promoAmarte);
  const figures = [
    landing.promoAmarte.hourPrice,
    amounts.twoHours,
    amounts.base,
    amounts.depositPayNow,
    amounts.depositPayAtHotel,
    amounts.depositTotal,
    amounts.fullTotal,
  ];
  return figures.includes(total);
}

/**
 * Si preguntaron por descuento y hay una cotización de hospedaje, anexa el 10% o el 20%.
 * Si no preguntaron, no lo ofrece. No aplica a Promo Jacuzzi, a extras solos,
 * a las cifras de promo-amarte (1 h, 2 h y 3 h) ni a listas de packs.
 * @param {string} reply
 * @param {Set<number> | undefined} allowAmounts
 * @param {import("../config/landings").Landing | null} [landing]
 * @param {unknown} [userMessage]
 * @returns {string}
 */
function ensurePromoBlockOnExactQuote(reply, allowAmounts, landing, userMessage) {
  let text = String(reply || "");
  if (!text.trim()) return text;

  const asked = messageAsksForDiscount(userMessage);

  // Promo Jacuzzi: no acumular; además limpia si la IA inventó descuentos
  if (isPromoJacuzziQuoteText(text)) {
    return stripInventedDiscountPercents(stripPaymentPromoBlocks(text));
  }

  text = stripInventedDiscountPercents(stripPaymentPromoBlocks(text));
  if (!asked) return text;

  const packPriceLines =
    (text.match(/(4|6|8|12)\s*h[^\n]*\$[\d.]+/gi) || []).length +
    (text.match(/D[ií]a hotelero[^\n]*\$[\d.]+/gi) || []).length;
  // Lista de packs (varios precios): no anexar el descuento de un solo hospedaje.
  if (packPriceLines >= 2) return text;

  // Cotización exacta típica: una sola línea pack + monto
  const exactQuote =
    /(\*\*[^*]+\*\*[^\n]*·[^\n]*\$[\d.]+)|((4|6|8|12)\s*h[^\n]*\$[\d.]+)|(D[ií]a hotelero[^\n]*\$[\d.]+)/i.test(
      text
    );
  if (!exactQuote) return text;

  text = stripPaymentPromoBlocks(text);

  const packLine = text.match(
    /(?:(?:4|6|8|12)\s*h|d[ií]a hotelero)[^\n]*\$\s*([\d.]+)/i
  );
  const quotedLine = text.match(/\*\*[^*]+\*\*[^\n]*·[^\n]*\$\s*([\d.]+)/i);
  const rawAmount = (packLine && packLine[1]) || (quotedLine && quotedLine[1]);
  const total = rawAmount
    ? parseInt(String(rawAmount).replace(/\./g, ""), 10)
    : NaN;
  if (!Number.isFinite(total) || total < 50000) return text;
  if (allowAmounts instanceof Set && !allowAmounts.has(total)) return text;
  // 3 h × hora, abono y pago total de promo-amarte ya traen su propio descuento.
  // Una línea de 4 h o más sigue siendo tarifa de lista.
  if (!packLine && isPromoAmarteComputedAmount(landing, total)) return text;

  const promo = formatQuoteWithPaymentOptions(total);
  if (!promo) return text;
  return `${text.trim()}\n\n${promo}`;
}

/**
 * @param {string} reply
 * @param {unknown} suiteShowcase
 * @returns {{ reply: string; suiteVideo: { id: string; title: string; videoUrl: string } | null }}
 */
function enrichChatReply(reply, suiteShowcase, allowAmounts, landing, userMessage) {
  const sanitized = sanitizeProductLinksInReply(reply);
  let suiteVideo =
    resolveSuiteVideoFromShowcase(suiteShowcase) || sanitized.suiteVideo;
  const withPromo = ensurePromoBlockOnExactQuote(
    sanitized.text,
    allowAmounts,
    landing,
    userMessage
  );
  return { reply: withPromo, suiteVideo };
}

  module.exports = {
  sanitizeProductLinksInReply,
  resolveSuiteVideoFromShowcase,
  stripPaymentPromoBlocks,
  stripInventedDiscountPercents,
  messageAsksForDiscount,
  ensurePromoBlockOnExactQuote,
  enrichChatReply,
};

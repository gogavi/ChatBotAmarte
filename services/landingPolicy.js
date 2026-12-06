/**
 * Política de una landing ya resuelta: texto del prompt, tarifas de room_rates,
 * enlace oficial si piden otra suite, y cierre del formulario de prerreserva.
 * Sin `landing`, las tres funciones de servidor no cambian el turno.
 */

const { formatCop, promoJacuzzi } = require("../config/amarteCatalog");
const {
  LANDINGS,
  resolveLanding,
  landingsAskedInMessage,
  promoAmarteAmounts,
} = require("../config/landings");
const { VALID_TIPOS } = require("../reservationService");
const {
  getRoomRatesCatalog,
  getRoomExtrasCatalog,
  extrasApplicableToNames,
  isDecorationExtra,
} = require("./roomRatesCatalog");
const { stripPaymentPromoBlocks } = require("./suiteChatEnrichment");

const DURATION_ROWS = Object.freeze([
  ["h4", "4 h"],
  ["h6", "6 h"],
  ["h8", "8 h"],
  ["h12", "12 h"],
  ["diaHotelero", "Día hotelero"],
]);

/**
 * @param {LandingOffer | null} offer
 * @returns {void}
 */
function assertKnownOffer(offer) {
  if (offer === null || offer === "promo-jacuzzi" || offer === "promo-amarte") return;
  const unknown = offer;
  throw new Error(`oferta de landing no reconocida: ${unknown}`);
}

/**
 * @param {"product"|"form"} kind
 * @returns {void}
 */
function assertKnownKind(kind) {
  if (kind === "product" || kind === "form") return;
  const unknown = kind;
  throw new Error(`tipo de landing no reconocido: ${unknown}`);
}

/**
 * Montos que el prompt ya fija aunque room_rates no responda.
 * @returns {Set<number>}
 */
function canonicalAmounts() {
  return new Set();
}

/**
 * @returns {Promise<Map<string, { code: string; nombre: string; precio: number; appliesTo: string }> | null>}
 */
async function loadExtras() {
  try {
    const extras = await getRoomExtrasCatalog();
    return extras instanceof Map ? extras : null;
  } catch (err) {
    console.warn(
      "[landingPolicy] room_extras:",
      err && err.message ? err.message : err
    );
    return null;
  }
}

/**
 * @param {Array<{ nombre: string; precio: number; code: string; appliesTo: string }> | null} rows
 * @returns {string}
 */
function formatExtrasBlock(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [
      "## Extras (room_extras)",
      "No hay extras con tarifa para esta consulta.",
      "No inventes persona adicional, decoración ni hora suelta.",
    "Los planes ya incluyen la decoración. No sumes ese extra encima de un plan ni inventes su monto.",
    "Si no quiere plan y no hay fila de decoración, no inventes el monto.",
    "Formulario o WhatsApp.",
    ].join("\n");
  }
  const lines = [
    "## Extras (room_extras)",
    "Cotiza solo estas filas. Si el extra no está, no inventes el monto.",
    "Los planes ya incluyen la decoración. No sumes ese extra encima de un plan.",
    "Si no quiere plan, cotiza la fila de decoración que aplique a su suite. Si no está, no inventes el monto.",
  ];
  for (const row of rows) {
    const scope = row.appliesTo === "*" ? "cualquier suite" : row.appliesTo;
    lines.push(
      `- ${row.nombre}: ${formatCop(row.precio)} (${row.code}; aplica a ${scope}).`
    );
  }
  return lines.join("\n");
}

/**
 * @param {import("../config/landings").Landing} landing
 * @returns {string[]}
 */
function landingRoomNames(landing) {
  assertKnownKind(landing.kind);
  if (landing.kind === "form") return [...VALID_TIPOS];
  return landing.suites.map((suite) => suite.roomTypeName);
}

/**
 * @param {Array<{ code?: string; precio: number }> | null} rows
 * @returns {Set<number>}
 */
function decorationAmountsFrom(rows) {
  const amounts = new Set();
  if (!Array.isArray(rows)) return amounts;
  for (const row of rows) {
    if (isDecorationExtra(row) && Number.isFinite(row.precio) && row.precio > 0) {
      amounts.add(row.precio);
    }
  }
  return amounts;
}

/**
 * @param {string} [userMessage]
 * @returns {string}
 */
function normalizeMessage(userMessage) {
  return String(userMessage || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * @param {string} [userMessage]
 * @returns {boolean}
 */
function asksPlan(userMessage) {
  const norm = normalizeMessage(userMessage);
  return /(?:^|[^a-z0-9])plan(?:es)?(?:[^a-z0-9]|$)/.test(norm);
}

/**
 * Rechazó el plan y pide la decoración suelta. En ese caso el monto de
 * room_extras sí se puede decir.
 * @param {string} [userMessage]
 * @returns {boolean}
 */
function wantsLooseDecoration(userMessage) {
  const norm = normalizeMessage(userMessage);
  if (!/decor/.test(norm)) return false;
  const refusesPlan =
    /\bno\b(?:\s+(?!plan(?:es)?\b)\w+){0,4}\s+\bplan(?:es)?\b/.test(norm) ||
    /\bsin\b(?:\s+(?:el|un|ese|ningun))?\s+\bplan(?:es)?\b/.test(norm) ||
    (/\b(aparte|suelta)\b/.test(norm) && /\bplan(?:es)?\b/.test(norm));
  if (!refusesPlan) return false;
  const switchesPlan = /\bquiero\s+el\s+plan\b/.test(norm);
  if (switchesPlan && !/\b(aparte|suelta)\b/.test(norm)) return false;
  return true;
}

function amountsFromExtras(rows) {
  const allow = new Set();
  if (!Array.isArray(rows)) return allow;
  for (const row of rows) {
    if (row && Number.isFinite(row.precio) && row.precio > 0) {
      allow.add(row.precio);
    }
  }
  return allow;
}

const MONEY_RE =
  /(?:\bCOP\s?\$?\s?|\$\s?)?\d{1,3}(?:[.\u00a0]\d{3})+(?:,\d+)?(?:\s*(?:COP|pesos))?|(?:\bCOP\s?\$?\s?|\$\s?)?\d{1,3}(?:,\d{3})+(?:\s*(?:COP|pesos))?|(?:\$\s?|\bCOP\s?\$?\s?)\d{5,7}\b(?:\s*(?:COP|pesos))?|\b\d{5,7}\b(?:\s*(?:pesos|COP))?|\b\d{2,3}\s*mil\b/gi;

/**
 * @param {string} text
 * @param {Set<number>} [allow]
 * @returns {string}
 */
function amountInToken(token) {
  const digits = String(token).replace(/mil/i, "000").replace(/\D/g, "");
  return Number(digits);
}

function stripUntrustedCopAmounts(text, allow) {
  const allowed = allow instanceof Set ? allow : canonicalAmounts();
  MONEY_RE.lastIndex = 0;
  return String(text || "").replace(MONEY_RE, (token) => {
    const amount = amountInToken(token);
    if (allowed.has(amount)) return token;
    return "tarifa no disponible";
  });
}

/**
 * En una pregunta de plan, un monto de decoración se cae aunque ese mismo
 * número también sea una celda de room_rates. La celda de la suite, en otra
 * línea, se queda.
 * @param {string} text
 * @param {Set<number>} decorationAmounts
 * @returns {string}
 */
function stripPlanDecorationSentences(text, decorationAmounts) {
  return String(text || "")
    .split("\n")
    .map((line) => {
      if (!/decor/i.test(line)) return line;
      MONEY_RE.lastIndex = 0;
      return line.replace(MONEY_RE, (token) => {
        if (decorationAmounts.has(amountInToken(token))) return "tarifa no disponible";
        return token;
      });
    })
    .join("\n");
}

/**
 * @param {import("../config/landings").Landing} landing
 * @returns {string}
 */
function unavailablePriceSentence(landing) {
  assertKnownOffer(landing.offer);
  return (
    "Las tarifas de lista no están disponibles en este momento. " +
    "No inventes montos de suites ni de packs. " +
    "Invita al formulario de esta página o al botón de WhatsApp del pie del chat."
  );
}

/**
 * @param {{ weekday?: Record<string, number>; weekend?: Record<string, number>; name: string }} entry
 * @returns {string}
 */
/**
 * @param {import("../config/landings").Landing} landing
 * @returns {number | null}
 */
function offerAmount(landing) {
  switch (landing.offer) {
    case null:
      return null;
    case "promo-jacuzzi":
      return promoJacuzzi.price;
    case "promo-amarte":
      return landing.promoAmarte.hourPrice;
    default: {
      const unknown = landing.offer;
      throw new Error(`oferta de landing no reconocida: ${unknown}`);
    }
  }
}

/**
 * Packs de room_rates que esta oferta reemplaza. El resto de la matriz sigue.
 * @param {import("../config/landings").Landing} landing
 * @returns {Set<string>}
 */
function durationsReplacedByOffer(landing) {
  switch (landing.offer) {
    case null:
      return new Set();
    case "promo-jacuzzi": {
      const key =
        promoJacuzzi.hours === 24 ? "diaHotelero" : `h${promoJacuzzi.hours}`;
      return new Set([key]);
    }
    case "promo-amarte":
      return new Set();
    default: {
      const unknown = landing.offer;
      throw new Error(`oferta de landing no reconocida: ${unknown}`);
    }
  }
}

/**
 * @param {import("../config/landings").Landing} landing
 * @returns {string[]}
 */
function promoQuoteLines(landing) {
  switch (landing.offer) {
    case null:
      return [];
    case "promo-jacuzzi":
      return [
        `Oferta de esta landing (${landing.offer}): **${promoJacuzzi.name}**, ${promoJacuzzi.hours} h: ${formatCop(promoJacuzzi.price)}. Incluye: ${promoJacuzzi.includes}.`,
        `Cotiza esas ${promoJacuzzi.hours} h con este monto. No uses la tarifa de lista de ${promoJacuzzi.hours} h.`,
        "Si piden más tiempo, usa las tarifas de lista de abajo.",
      ];
    case "promo-amarte": {
      const terms = landing.promoAmarte;
      const amounts = promoAmarteAmounts(terms);
      const discount = terms.threeHourDiscount;
      return [
        `Oferta de esta landing (promo-amarte): la hora suelta se paga a ${formatCop(terms.hourPrice)}. Es un extra: no tiene descuento.`,
        `1 hora y 2 horas se pagan completas. 2 horas: ${formatCop(amounts.twoHours)}.`,
        `Si reservan ${amounts.hours} horas, el hospedaje base es ${amounts.hours} × ${formatCop(terms.hourPrice)} = ${formatCop(amounts.base)}.`,
        `Si abonan el ${discount.depositSharePercent}% de ese hospedaje (${formatCop(amounts.depositPayNow)} ahora), el descuento es del ${discount.depositDiscountPercent}% sobre el hospedaje y el total queda en ${formatCop(amounts.depositTotal)}. El resto (${formatCop(amounts.depositPayAtHotel)}) se paga en el hotel.`,
        `Si pagan el 100%, el descuento es del ${discount.fullDiscountPercent}% sobre el hospedaje y pagan ${formatCop(amounts.fullTotal)}.`,
        "Esos descuentos aplican solo a ese hospedaje. No aplican a la hora suelta ni a otros extras.",
        "No los menciones si no preguntan por descuento, abono o forma de pago.",
        "Esos montos salen solo de la hora y de esos porcentajes. No uses otra base de 3 horas ni otro descuento.",
        "Los packs de 4 h en adelante salen de room_rates. Si no hay fila, no inventes el monto.",
      ];
    }
    default: {
      const unknown = landing.offer;
      throw new Error(`oferta de landing no reconocida: ${unknown}`);
    }
  }
}

/**
 * @param {{ weekday?: Record<string, number>; weekend?: Record<string, number>; name: string }} entry
 * @param {Set<string>} [skipDurations]
 * @returns {string}
 */
function formatRateEntry(entry, skipDurations) {
  const skip = skipDurations instanceof Set ? skipDurations : new Set();
  const lines = [`**${entry.name}**`];
  const bands = [
    ["weekday", "Domingo–jueves"],
    ["weekend", "Viernes–sábado"],
  ];
  for (const [key, title] of bands) {
    const table = entry[key] || {};
    const rows = DURATION_ROWS.filter(([duration]) => {
      if (skip.has(duration)) return false;
      const price = table[duration];
      return Number.isFinite(price) && price > 0;
    });
    if (!rows.length) continue;
    lines.push(`${title}:`);
    for (const [duration, label] of rows) {
      lines.push(`- ${label}: ${formatCop(table[duration])}`);
    }
  }
  if (lines.length === 1) return "";
  return lines.join("\n");
}

/**
 * @param {import("../config/landings").Landing} landing
 * @param {ReadonlyMap<string, any> | null} rates
 * @returns {string}
 */
function formatLandingPriceBlock(landing, rates) {
  assertKnownKind(landing.kind);
  const quote = promoQuoteLines(landing);
  const skip = durationsReplacedByOffer(landing);
  if (!(rates instanceof Map)) {
    if (!quote.length) return unavailablePriceSentence(landing);
    return [
      ...quote,
      "Las otras tarifas de lista no están disponibles en este momento. No inventes montos de otros packs.",
    ].join("\n");
  }

  if (landing.kind === "form") {
    const lines = [
      "Catálogo room_rates cargado. Cotiza solo el tipo que el cliente nombre. No abras con la matriz completa y no uses tarifas escritas a mano.",
    ];
    for (const name of VALID_TIPOS) {
      const entry = rates.get(name);
      if (!entry) continue;
      const text = formatRateEntry(entry);
      if (text) lines.push(text);
    }
    return lines.join("\n");
  }

  const listTitle = skip.size
    ? "Tarifas de lista para más tiempo (sin el pack de la oferta):"
    : "Tarifas de lista para 4 h en adelante:";
  const lines = quote.length
    ? [...quote, listTitle]
    : ["Tarifas de lista de esta landing (room_rates):"];
  for (const suite of landing.suites) {
    const entry = rates.get(suite.roomTypeName);
    if (!entry) {
      lines.push(
        `${suite.label}: sin fila en room_rates. No inventes el monto; invita al formulario de esta landing.`
      );
      continue;
    }
    const text = formatRateEntry(entry, skip);
    if (text) lines.push(text);
  }
  return lines.join("\n");
}

/**
 * @param {import("../config/landings").Landing} landing
 * @param {ReadonlyMap<string, any> | null} rates
 * @returns {string}
 */
function buildLandingAddendum(landing, rates) {
  assertKnownKind(landing.kind);
  const focus =
    landing.kind === "form"
      ? "Esta página es el formulario general de pre-reserva, no una sola suite."
      : `Enfócate en ${landing.suites.map((suite) => suite.label).join(", ")}.`;
  const wompiFoot =
    landing.kind === "form"
      ? "En esta landing el pie del chat no muestra el botón Wompi. Ese enlace fijo es un checkout genérico y no es el link de pago de cada reserva. Ese link lo crea la página y no está en este catálogo: no inventes una URL de pago. Invita a los botones del formulario."
      : "";
  const others = LANDINGS.filter((item) => item.id !== landing.id)
    .map((item) => `- ${item.nombre} (${item.id})`)
    .join("\n");
  return [
    "## Landing activa",
    `id: ${landing.id}`,
    `nombre: ${landing.nombre}`,
    focus,
    "No abras el formulario del chat: showReservationForm false, showDateTimePicker false, pendingReservation null. Invita al formulario de esta página o a WhatsApp del pie.",
    wompiFoot,
    "Si preguntan por otra suite, nómbrala. El servidor añade el enlace oficial. No inventes URLs ni enlaces a amartesuite.com/producto.",
    "Otras landings:",
    others,
    formatLandingPriceBlock(landing, rates),
  ]
    .filter(function (line) {
      return line !== "";
    })
    .join("\n");
}

/**
 * @param {unknown} raw
 * @returns {Promise<{ landing: import("../config/landings").Landing; pricesAvailable: boolean; addendum: string } | null>}
 */
async function beginLandingTurn(raw) {
  const landing = resolveLanding(raw);
  if (!landing) return null;
  let rates = null;
  try {
    rates = await getRoomRatesCatalog();
  } catch (err) {
    console.warn(
      "[landingPolicy] room_rates:",
      err && err.message ? err.message : err
    );
    rates = null;
  }
  const extras = await loadExtras();
  const rateMap = rates instanceof Map ? rates : null;
  const rateAmounts = collectLandingAmounts(landing, rateMap);
  const applicable = extrasApplicableToNames(landingRoomNames(landing), extras);
  const allowedAmounts = new Set([
    ...rateAmounts,
    ...amountsFromExtras(applicable),
  ]);
  const pricesAvailable = rateAmounts.size > 0;
  return Object.freeze({
    landing,
    pricesAvailable,
    rateAmounts,
    decorationAmounts: decorationAmountsFrom(applicable),
    allowedAmounts,
    addendum: [
      buildLandingAddendum(landing, rateAmounts.size ? rateMap : null),
      formatExtrasBlock(applicable),
    ].join("\n\n"),
  });
}

/**
 * Montos de room_rates que esta landing puede repetir.
 * @param {import("../config/landings").Landing} landing
 * @param {ReadonlyMap<string, any> | null} rates
 * @returns {Set<number>}
 */
function collectLandingAmounts(landing, rates) {
  const allow = new Set();
  const quoted = offerAmount(landing);
  if (Number.isFinite(quoted) && quoted > 0) allow.add(quoted);
  if (landing.offer === "promo-amarte") {
    const amounts = promoAmarteAmounts(landing.promoAmarte);
    for (const amount of [
      amounts.twoHours,
      amounts.base,
      amounts.depositPayNow,
      amounts.depositPayAtHotel,
      amounts.depositTotal,
      amounts.fullTotal,
    ]) {
      if (Number.isFinite(amount) && amount > 0) allow.add(amount);
    }
  }
  if (!(rates instanceof Map)) return allow;
  assertKnownKind(landing.kind);
  const skip = durationsReplacedByOffer(landing);
  const names =
    landing.kind === "form"
      ? VALID_TIPOS
      : landing.suites.map((suite) => suite.roomTypeName);
  for (const name of names) {
    const entry = rates.get(name);
    if (!entry) continue;
    for (const band of ["weekday", "weekend"]) {
      const table = entry[band] || {};
      for (const [duration] of DURATION_ROWS) {
        if (skip.has(duration)) continue;
        const price = table[duration];
        if (Number.isFinite(price) && price > 0) allow.add(price);
      }
    }
  }
  return allow;
}

/**
 * @param {{ landing: import("../config/landings").Landing } | null} turn
 * @param {{
 *   showReservationForm: boolean;
 *   showDateTimePicker: boolean;
 *   pendingReservation: unknown;
 *   formPrefill: Record<string, string> | null;
 * }} flags
 */
function clampLandingReservation(turn, flags) {
  if (!turn || !turn.landing) return flags;
  return {
    showReservationForm: false,
    showDateTimePicker: false,
    pendingReservation: null,
    formPrefill: null,
  };
}

/**
 * @param {string} url
 * @param {Set<string>} allowedOrigins
 * @returns {boolean}
 */
/**
 * @param {string} raw
 * @returns {{ host: string; key: string; search: string; hash: string; username: string; pathname: string }}
 */
function parsePolicyUrl(raw) {
  const trimmed = String(raw).replace(/[.,;:!?]+$/g, "");
  const parsed = new URL(trimmed);
  const host = parsed.hostname.replace(/\.+$/g, "").toLowerCase();
  const path = parsed.pathname.replace(/\/+$/g, "");
  return {
    host,
    key: `${parsed.protocol}//${host}${path}`,
    search: parsed.search,
    hash: parsed.hash,
    username: parsed.username,
    pathname: parsed.pathname,
  };
}

/**
 * @returns {Set<string>}
 */
function catalogUrlKeys() {
  const keys = new Set();
  for (const landing of LANDINGS) {
    for (const url of [landing.url, ...landing.aliasUrls]) {
      keys.add(parsePolicyUrl(url).key);
    }
  }
  return keys;
}

/**
 * Hosts del catálogo (vercel.app y alias de producción).
 * @returns {Set<string>}
 */
function catalogHosts() {
  const hosts = new Set();
  for (const landing of LANDINGS) {
    for (const url of [landing.url, ...landing.aliasUrls]) {
      hosts.add(parsePolicyUrl(url).host);
    }
  }
  return hosts;
}

/**
 * @param {string} url
 * @param {Set<string>} allowedKeys
 * @returns {boolean}
 */
function isForeignUrl(url, allowedKeys) {
  let parsed;
  try {
    parsed = parsePolicyUrl(url);
  } catch {
    return false;
  }
  const exact =
    allowedKeys.has(parsed.key) && !parsed.search && !parsed.hash && !parsed.username;
  if (exact) return false;
  const host = parsed.host;
  if (
    host === "vercel.app" ||
    host.endsWith(".vercel.app") ||
    host.includes(".vercel.app.")
  ) {
    return true;
  }
  if (
    (host === "amartesuite.com" || host === "www.amartesuite.com") &&
    /\/producto\//i.test(parsed.pathname)
  ) {
    return true;
  }
  if (catalogHosts().has(host)) return true;
  return false;
}

/**
 * @param {string} text
 * @returns {string}
 */
function stripForeignUrls(text) {
  const allowed = catalogUrlKeys();
  let out = String(text || "").replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    (full, label, url) => (isForeignUrl(url, allowed) ? label : full)
  );
  out = out.replace(/https?:\/\/[^\s)]+/gi, (url) =>
    isForeignUrl(url, allowed) ? "" : url
  );
  return out.replace(/[ \t]{2,}/g, " ").replace(/ +\n/g, "\n");
}

/**
 * @param {string} reply
 * @param {import("../config/landings").Landing} active
 * @param {string} userMessage
 * @returns {string}
 */
function appendLandingRedirects(reply, active, userMessage) {
  let text = String(reply || "");
  const asked = landingsAskedInMessage(userMessage, active);
  for (const landing of asked) {
    if (text.includes(landing.url)) continue;
    text += `\n\n[${landing.nombre}](${landing.url})`;
  }
  return text;
}

/**
 * @param {{ landing: import("../config/landings").Landing; pricesAvailable: boolean } | null} turn
 * @param {string} reply
 * @param {string} [userMessage]
 * @returns {string}
 */
/**
 * @param {string} text
 * @param {import("../config/landings").Landing} landing
 * @returns {string}
 */
function appendUnavailablePriceLine(text, landing) {
  if (landing) assertKnownOffer(landing.offer);
  const line =
    "Las tarifas de lista no están disponibles. Usa el formulario o WhatsApp.";
  return `${String(text || "").trim()}\n\n${line}`.trim();
}

/**
 * Montos positivos de todo el catálogo room_rates.
 * @param {ReadonlyMap<string, any> | null} rates
 * @returns {Set<number>}
 */
function collectAllAmounts(rates) {
  const allow = new Set();
  if (!(rates instanceof Map)) return allow;
  for (const entry of rates.values()) {
    for (const band of ["weekday", "weekend"]) {
      const table = entry && entry[band] ? entry[band] : {};
      for (const price of Object.values(table)) {
        if (Number.isFinite(price) && price > 0) allow.add(price);
      }
    }
  }
  return allow;
}

/**
 * Bloque de tarifas para amartesuite.com, sin landing.
 * @param {ReadonlyMap<string, any> | null} rates
 * @returns {string}
 */
function buildSitePriceAddendum(rates) {
  const allow = collectAllAmounts(rates);
  if (!allow.size) {
    return [
      "## Tarifas de lista",
      "Las tarifas de lista no están disponibles en este momento.",
      "No inventes montos.",
      "Invita al formulario o al botón de WhatsApp del pie del chat.",
    ].join("\n");
  }
  const lines = [
    "## Tarifas de lista (room_rates)",
    "Cotiza solo estos montos. Si una suite no aparece, no inventes el precio. Formulario o WhatsApp.",
  ];
  for (const entry of rates.values()) {
    lines.push(formatRateEntry(entry));
  }
  return lines.join("\n");
}

/**
 * Landing resuelta, o el catálogo general de amartesuite.com.
 * @param {unknown} raw
 */
async function beginPriceTurn(raw) {
  const landingTurn = await beginLandingTurn(raw);
  if (landingTurn) return landingTurn;
  let rates = null;
  try {
    rates = await getRoomRatesCatalog();
  } catch (err) {
    console.warn(
      "[landingPolicy] room_rates:",
      err && err.message ? err.message : err
    );
    rates = null;
  }
  const map = rates instanceof Map ? rates : null;
  const extras = await loadExtras();
  const applicable = extras instanceof Map ? [...extras.values()] : null;
  const rateAmounts = collectAllAmounts(map);
  const allowedAmounts = new Set([
    ...rateAmounts,
    ...amountsFromExtras(applicable),
  ]);
  return Object.freeze({
    landing: null,
    pricesAvailable: rateAmounts.size > 0,
    rateAmounts,
    decorationAmounts: decorationAmountsFrom(applicable),
    allowedAmounts,
    addendum: [buildSitePriceAddendum(map), formatExtrasBlock(applicable)].join(
      "\n\n"
    ),
  });
}

/**
 * @param {{ landing: import("../config/landings").Landing; pricesAvailable: boolean; allowedAmounts?: Set<number> } | null} turn
 * @returns {Set<number> | null}
 */
function replyAmountAllowlist(turn, userMessage) {
  /** @type {Set<number> | null} */
  let allow = null;
  if (turn.allowedAmounts instanceof Set) allow = new Set(turn.allowedAmounts);
  else if (!turn.pricesAvailable) allow = new Set();
  if (!(allow instanceof Set)) return null;
  if (
    asksPlan(userMessage) &&
    !wantsLooseDecoration(userMessage) &&
    turn.decorationAmounts instanceof Set
  ) {
    const rates = turn.rateAmounts instanceof Set ? turn.rateAmounts : new Set();
    for (const amount of turn.decorationAmounts) {
      if (!rates.has(amount)) allow.delete(amount);
    }
  }
  return allow;
}

function finishLandingReply(turn, reply, userMessage) {
  if (!turn) return reply;
  let text = String(reply || "");
  if (
    asksPlan(userMessage) &&
    !wantsLooseDecoration(userMessage) &&
    turn.decorationAmounts instanceof Set
  ) {
    text = stripPlanDecorationSentences(text, turn.decorationAmounts);
  }
  const allow = replyAmountAllowlist(turn, userMessage);
  if (allow) {
    text = stripPaymentPromoBlocks(stripUntrustedCopAmounts(text, allow));
    if (!turn.pricesAvailable) text = appendUnavailablePriceLine(text, turn.landing);
  }
  if (!turn.landing) return text;
  text = stripForeignUrls(text);
  return appendLandingRedirects(text, turn.landing, userMessage || "");
}

module.exports = {
  beginLandingTurn,
  beginPriceTurn,
  clampLandingReservation,
  finishLandingReply,
  formatLandingPriceBlock,
  stripUntrustedCopAmounts,
};

const { getSupabase, isSupabaseConfigured } = require("./supabaseClient");
const { payment, formatCop, promoJacuzzi } = require("./config/amarteCatalog");
const { resolveLanding } = require("./config/landings");

/** Canal de las prerreservas que crea el widget. No es un medio de pago. */
const WIDGET_CANAL = "widget-martina";

/** Packs válidos en el SaaS (`rate_types`). */
const VALID_PACKS = Object.freeze([
  "Pack 4 horas",
  "Pack 6 horas",
  "Pack 8 horas",
  "Pack 12 horas",
  "Día Hotelero",
]);

/** Suites/planes canónicos en `room_types`. */
const VALID_TIPOS = Object.freeze([
  "Suite Amarte",
  "Suite Árabe",
  "Suite Cabaña",
  "Suite Diamante",
  "Suite Gamer",
  "Suite Gold",
  "Suite Gótica",
  "Suite Jacuzzi",
  "Suite Movimiento",
  "Suite Queen",
  "Suite Rubí",
  "Suite Sencilla",
  "Suite Zafiro",
  "Plan Amarte",
  "Plan Cabaña",
  "Plan Cumpleaños",
  "Plan Erótico",
  "Plan Húmedo",
  "Plan Movimiento",
  "Plan Romántico",
]);

/** Alias marketing / chatbot → nombre SaaS. */
const TIPO_ALIASES = Object.freeze({
  "suite vip jacuzzi": "Suite Jacuzzi",
  "suite jacuzzi": "Suite Jacuzzi",
  "vip jacuzzi": "Suite Jacuzzi",
  "suite deluxe diamante": "Suite Diamante",
  "suite deluxe gold": "Suite Gold",
  "suite deluxe rubi": "Suite Rubí",
  "suite deluxe rubí": "Suite Rubí",
  "suite deluxe zafiro": "Suite Zafiro",
  "suite deluxe arabe": "Suite Árabe",
  "suite deluxe árabe": "Suite Árabe",
  "suite deluxe gotica": "Suite Gótica",
  "suite deluxe gótica": "Suite Gótica",
  "suite deluxe queen": "Suite Queen",
  "suite cama en movimiento": "Suite Movimiento",
  "suite cama movimiento": "Suite Movimiento",
  "plan cama movimiento": "Plan Movimiento",
  "plan cama con movimiento": "Plan Movimiento",
  "plan romantico": "Plan Romántico",
  "plan romántico": "Plan Romántico",
  "plan romantico / cumpleaños / erótico": "Plan Romántico",
  "plan húmedo": "Plan Húmedo",
  "plan humedo": "Plan Húmedo",
});

const PACK_ALIASES = Object.freeze({
  "4h": "Pack 4 horas",
  "4 h": "Pack 4 horas",
  "4 horas": "Pack 4 horas",
  "pack 4": "Pack 4 horas",
  "pack 4 horas": "Pack 4 horas",
  "6h": "Pack 6 horas",
  "6 h": "Pack 6 horas",
  "6 horas": "Pack 6 horas",
  "pack 6": "Pack 6 horas",
  "pack 6 horas": "Pack 6 horas",
  "8h": "Pack 8 horas",
  "8 h": "Pack 8 horas",
  "8 horas": "Pack 8 horas",
  "pack 8": "Pack 8 horas",
  "pack 8 horas": "Pack 8 horas",
  "12h": "Pack 12 horas",
  "12 h": "Pack 12 horas",
  "12 horas": "Pack 12 horas",
  "pack 12": "Pack 12 horas",
  "pack 12 horas": "Pack 12 horas",
  "dia hotelero": "Día Hotelero",
  "día hotelero": "Día Hotelero",
  "dia hotelero (2pm - 12md)": "Día Hotelero",
});

/**
 * @param {string} raw
 */
function normalizeKey(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * @param {string} raw
 * @returns {string | null}
 */
function resolveTipo(raw) {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  const exact = VALID_TIPOS.find((t) => t.toLowerCase() === trimmed.toLowerCase());
  if (exact) {
    return exact;
  }
  const alias = TIPO_ALIASES[normalizeKey(trimmed)];
  if (alias) {
    return alias;
  }
  // Match sin acentos
  const key = normalizeKey(trimmed);
  for (const t of VALID_TIPOS) {
    if (normalizeKey(t) === key) {
      return t;
    }
  }
  return null;
}

/**
 * @param {string} raw
 * @returns {string | null}
 */
function resolvePack(raw) {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  const exact = VALID_PACKS.find((p) => p.toLowerCase() === trimmed.toLowerCase());
  if (exact) {
    return exact;
  }
  return PACK_ALIASES[normalizeKey(trimmed)] || null;
}

/**
 * @param {string} raw
 * @returns {string | null} YYYY-MM-DD
 */
function resolveFecha(raw) {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const t = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const d = new Date(`${t}T12:00:00-05:00`);
    if (Number.isNaN(d.getTime())) {
      return null;
    }
    return t;
  }
  return null;
}

/**
 * Normaliza hora a texto legible (p.ej. "2:00 PM" o "14:00").
 * @param {string} raw
 */
/**
 * Normaliza hora de ingreso a HH:MM (24h) para no romper el SaaS/BD.
 * Acepta "14:00", "2:00 PM", "2 PM", "6 pm", etc.
 * @param {unknown} raw
 * @returns {string | null}
 */
function resolveHora(raw) {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const t = raw.trim().slice(0, 32);
  if (!t) {
    return null;
  }

  const pad = (n) => String(n).padStart(2, "0");

  const as24 = (hour, minute) => {
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }
    return `${pad(hour)}:${pad(minute)}`;
  };

  const m24 = t.match(/^(\d{1,2}):(\d{2})\s*$/);
  if (m24) {
    return as24(parseInt(m24[1], 10), parseInt(m24[2], 10));
  }

  const m12 = t.match(
    /^(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm)\s*$/i
  );
  if (m12) {
    let hour = parseInt(m12[1], 10);
    const minute = m12[2] ? parseInt(m12[2], 10) : 0;
    if (hour < 1 || hour > 12) {
      return null;
    }
    const period = m12[3].replace(/\./g, "").replace(/\s/g, "").toLowerCase();
    if (period === "am") {
      if (hour === 12) hour = 0;
    } else if (hour !== 12) {
      hour += 12;
    }
    return as24(hour, minute);
  }

  return null;
}

/**
 * Precio como string numérico sin símbolos (como en el SaaS).
 * @param {unknown} raw
 */
function resolvePrecio(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return String(Math.round(raw));
  }
  if (typeof raw !== "string") {
    return null;
  }
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) {
    return null;
  }
  return digits;
}

/**
 * @param {string} raw
 */
function resolveWhatsapp(raw) {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const digits = raw.replace(/[^\d+]/g, "").trim();
  if (digits.replace(/\D/g, "").length < 7) {
    return null;
  }
  return raw.trim().slice(0, 40);
}

/**
 * @param {unknown} payload
 * @returns {{ ok: true; data: Record<string, string> } | { ok: false; error: string }}
 */
function validatePendingPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "payload inválido" };
  }
  const p = /** @type {Record<string, unknown>} */ (payload);

  const nombre =
    typeof p.nombre === "string" && p.nombre.trim()
      ? p.nombre.trim().slice(0, 200)
      : null;
  const whatsapp = resolveWhatsapp(
    typeof p.whatsapp === "string" ? p.whatsapp : ""
  );
  const tipo = resolveTipo(typeof p.tipo === "string" ? p.tipo : "");
  const pack = resolvePack(typeof p.pack_tiempo === "string" ? p.pack_tiempo : "");
  const fecha = resolveFecha(
    typeof p.fecha_reserva === "string" ? p.fecha_reserva : ""
  );
  const hora = resolveHora(
    typeof p.hora_reserva === "string" ? p.hora_reserva : ""
  );
  const precio = resolvePrecio(p.precio);

  if (!nombre) {
    return { ok: false, error: "Falta el nombre del huésped" };
  }
  if (!whatsapp) {
    return { ok: false, error: "Falta un WhatsApp válido" };
  }
  if (!tipo) {
    return { ok: false, error: "Tipo de suite/plan no reconocido" };
  }
  if (!pack) {
    return { ok: false, error: "Pack de tiempo no reconocido" };
  }
  if (!fecha) {
    return { ok: false, error: "Fecha inválida (usa YYYY-MM-DD)" };
  }
  if (!hora) {
    return { ok: false, error: "Falta la hora de ingreso" };
  }
  if (!precio) {
    return { ok: false, error: "Falta el precio cotizado" };
  }

  const correo =
    typeof p.correo === "string" ? p.correo.trim().slice(0, 200) : "";
  const documento =
    typeof p.documento === "string" ? p.documento.trim().slice(0, 40) : "";
  if (!documento) {
    return { ok: false, error: "Falta el documento de identidad" };
  }

  const precioNum = parseInt(precio, 10);
  const abonoRaw =
    p.abono === undefined || p.abono === null || p.abono === ""
      ? String(Math.round(precioNum * 0.5))
      : resolvePrecio(p.abono) || "";

  return {
    ok: true,
    data: {
      nombre,
      whatsapp,
      correo,
      documento,
      tipo,
      pack_tiempo: pack,
      fecha_reserva: fecha,
      hora_reserva: hora,
      precio,
      abono: abonoRaw,
    },
  };
}

/**
 * Canal del insert. La landing de origen entra solo si es un id del catálogo.
 * @param {unknown} landingId
 * @returns {string}
 */
function widgetReservationCanal(landingId) {
  const landing = resolveLanding(typeof landingId === "string" ? landingId : "");
  if (!landing) return WIDGET_CANAL;
  return `${WIDGET_CANAL}/${landing.id}`;
}

/**
 * Fila que va a `reservations`. No copia canal, forma_pago ni beneficio_ruleta
 * del cliente. forma_pago sigue en "Wompi" porque este formulario no pregunta
 * el medio. beneficio_ruleta no se escribe: no hay premio y la columna puede
 * no existir.
 * @param {Record<string, string>} data
 * @param {{ conversationId?: string | null; landingId?: string | null }} [opts]
 * @returns {Record<string, unknown>}
 */
function buildPendingReservationInsert(data, opts = {}) {
  const conversationId =
    typeof opts.conversationId === "string" ? opts.conversationId : "";
  const trace = conversationId
    ? `conversation_id=${conversationId}`
    : "sin conversation_id";
  const landingId = typeof opts.landingId === "string" ? opts.landingId : "";

  return {
    documento: data.documento,
    nombre: data.nombre,
    correo: data.correo,
    whatsapp: data.whatsapp,
    tipo: data.tipo,
    suite: "—",
    fecha_reserva: data.fecha_reserva,
    hora_reserva: data.hora_reserva,
    pack_tiempo: data.pack_tiempo,
    decoracion: "",
    tipo_plan: "Sin Decoración",
    mensaje: `Prerreserva creada por Martina (chat). ${trace}`,
    precio: data.precio,
    abono: data.abono,
    asesora: "Martina",
    canal: widgetReservationCanal(landingId),
    modificado_por: "Chatbot",
    hotel_observations: `Pendiente de pago / asignación. ${trace}`,
    forma_pago: "Wompi",
    is_taken: false,
    estado_pago: "no_aplica",
    guest_client_type: "referido",
  };
}

/**
 * Crea una prerreserva pendiente de pago en el SaaS.
 * @param {unknown} payload
 * @param {{ conversationId?: string | null; landingId?: string | null }} [opts]
 * @returns {Promise<{ ok: true; id: string; row: Record<string, unknown> } | { ok: false; error: string }>}
 */
async function createPendingReservation(payload, opts = {}) {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase no configurado" };
  }
  const sb = getSupabase();
  if (!sb) {
    return { ok: false, error: "Cliente Supabase no disponible" };
  }

  const validated = validatePendingPayload(payload);
  if (!validated.ok) {
    return validated;
  }

  const row = buildPendingReservationInsert(validated.data, opts);

  const { data, error } = await sb
    .from("reservations")
    .insert(row)
    .select("id, nombre, tipo, fecha_reserva, hora_reserva, pack_tiempo, precio, abono, canal, is_taken")
    .single();

  if (error) {
    console.error("createPendingReservation:", error.message);
    return { ok: false, error: error.message };
  }

  return { ok: true, id: data.id, row: data };
}

/**
 * Primer nombre en mayúsculas para el saludo (ej. "John Doe" → "JOHN").
 * @param {unknown} nombre
 */
function firstNameUpper(nombre) {
  const raw = typeof nombre === "string" ? nombre.trim() : "";
  if (!raw) {
    return "HUÉSPED";
  }
  const first = raw.split(/\s+/)[0] || raw;
  return first.toLocaleUpperCase("es-CO");
}

/**
 * Detecta si un texto de cotización habla de la Promo Jacuzzi (no acumulable).
 * @param {string} text
 * @returns {boolean}
 */
function isPromoJacuzziQuoteText(text) {
  const t = String(text || "");
  if (!t.trim()) return false;
  if (/promo\s*jacuzzi/i.test(t)) return true;
  const amount150 = /\$\s*150\.?000\b/.test(t);
  if (
    amount150 &&
    /jacuzzi/i.test(t) &&
    (/promo/i.test(t) || /\b4\s*h(oras)?\b/i.test(t))
  ) {
    return true;
  }
  return false;
}

/**
 * Promo Jacuzzi en prerreserva: Suite Jacuzzi + Pack 4 horas + precio promo.
 * @param {{ tipo?: unknown; pack_tiempo?: unknown; precio?: unknown }} row
 * @returns {boolean}
 */
function isPromoJacuzziBooking(row) {
  const precioNum = parseInt(String(row?.precio ?? "").replace(/\D/g, ""), 10);
  if (precioNum !== promoJacuzzi.price) return false;
  const tipoRaw = typeof row?.tipo === "string" ? row.tipo : "";
  if (/promo\s*jacuzzi/i.test(tipoRaw)) return true;
  const tipo = resolveTipo(tipoRaw);
  const pack = resolvePack(
    typeof row?.pack_tiempo === "string" ? row.pack_tiempo : ""
  );
  return tipo === "Suite Jacuzzi" && pack === "Pack 4 horas";
}

/**
 * Abono del 50% → 10% sobre el hospedaje. Pago del 100% → 20% sobre el hospedaje.
 * El abono es la mitad del valor de lista. El 10% sale de ese hospedaje, no del saldo.
 * @param {number} lodgingCop
 * @param {number} [abonoOpt]
 * @returns {{ lodging: number; depositPayNow: number; depositTotal: number; depositPayAtHotel: number; fullTotal: number } | null}
 */
function lodgingPaymentQuote(lodgingCop, abonoOpt) {
  const lodging =
    Number.isFinite(lodgingCop) && lodgingCop > 0 ? Math.round(lodgingCop) : 0;
  if (!lodging) return null;
  const depositPayNow =
    Number.isFinite(abonoOpt) && abonoOpt > 0
      ? Math.round(abonoOpt)
      : Math.round(lodging * 0.5);
  const depositTotal = Math.round(lodging * 0.9);
  const fullTotal = Math.round(lodging * 0.8);
  return {
    lodging,
    depositPayNow,
    depositTotal,
    depositPayAtHotel: Math.max(depositTotal - depositPayNow, 0),
    fullTotal,
  };
}

/**
 * Formas de pago del hospedaje. Títulos con ## para que el widget los pinte.
 * No aplica a extras (persona adicional, decoración, hora suelta).
 * @param {number} totalCop precio de lista del hospedaje
 * @param {{ abono?: number; includeCheckoutLine?: boolean }} [opts]
 * @returns {string}
 */
function formatQuoteWithPaymentOptions(totalCop, opts = {}) {
  const quote = lodgingPaymentQuote(totalCop, opts.abono);
  if (!quote) {
    return "";
  }
  const lines = [
    `## Abono del 50%`,
    `Si abonas el **50%** ahora (**${formatCop(quote.depositPayNow)}**), el hospedaje queda con **10%** de descuento: **${formatCop(quote.depositTotal)}**.`,
    `En el hotel pagas **${formatCop(quote.depositPayAtHotel)}**.`,
    `Este descuento aplica **solo al hospedaje**. No aplica a extras (persona adicional, decoración, hora suelta).`,
    ``,
    `## Pago del 100%`,
    `Si pagas el **100%** ahora, el descuento es del **20%** sobre el hospedaje: **${formatCop(quote.fullTotal)}**.`,
    `Tampoco aplica a los extras.`,
  ];
  if (opts.includeCheckoutLine) {
    lines.push(
      ``,
      `## 💳 Paga seguro aquí`,
      `Realiza el abono o el pago total:`,
      payment.checkoutUrl
    );
  }
  return lines.join("\n");
}

/**
 * Mensaje post-prerreserva de Promo Jacuzzi (sin el 10% ni el 20% de hospedaje).
 * @param {{ nombre?: unknown; precio?: unknown }} row
 * @returns {string}
 */
function buildPromoJacuzziConfirmMessage(row) {
  const name = firstNameUpper(row?.nombre);
  const precioNum = parseInt(String(row?.precio ?? "").replace(/\D/g, ""), 10);
  const total = Number.isFinite(precioNum) && precioNum > 0 ? precioNum : 0;
  const priceBit = total > 0 ? ` por **${formatCop(total)}**` : "";
  return [
    `Hola ${name},`,
    ``,
    `Tienes una pre-reserva con la **${promoJacuzzi.name}**${priceBit} (${promoJacuzzi.hours} horas).`,
    `Incluye: ${promoJacuzzi.includes}.`,
    ``,
    `## 🔥 Promo ya aplicada`,
    `Este valor ya es la promo y **no es acumulable** con otros descuentos.`,
    ``,
    `## 💳 Paga seguro aquí`,
    `Realiza el pago de la promo:`,
    payment.checkoutUrl,
    ``,
    `Compártenos el comprobante al finalizar el pago`,
  ].join("\n");
}

/**
 * Mensaje post-prerreserva: 10% si abonan el 50%, 20% si pagan el 100%, solo hospedaje.
 * Si es Promo Jacuzzi, no apila beneficios adicionales.
 * @param {{ nombre?: unknown; precio?: unknown; abono?: unknown; tipo?: unknown; pack_tiempo?: unknown }} row
 * @returns {string}
 */
function buildPrereservaConfirmMessage(row) {
  if (isPromoJacuzziBooking(row)) {
    return buildPromoJacuzziConfirmMessage(row);
  }
  const precioNum = parseInt(String(row?.precio ?? "").replace(/\D/g, ""), 10);
  const abonoNum = parseInt(String(row?.abono ?? "").replace(/\D/g, ""), 10);
  const total =
    Number.isFinite(precioNum) && precioNum > 0 ? precioNum : 0;
  const abono =
    Number.isFinite(abonoNum) && abonoNum > 0
      ? abonoNum
      : total > 0
        ? Math.round(total * 0.5)
        : 0;
  const name = firstNameUpper(row?.nombre);
  const promo = formatQuoteWithPaymentOptions(total, {
    abono,
    includeCheckoutLine: true,
  });

  return [
    `Hola ${name},`,
    ``,
    `Tienes una pre-reserva con nosotros.`,
    `¿Quieres confirmarla?`,
    ``,
    promo,
    ``,
    `Compártenos el comprobante al finalizar el abono/pago`,
  ].join("\n");
}

module.exports = {
  VALID_PACKS,
  VALID_TIPOS,
  resolveTipo,
  resolvePack,
  resolveFecha,
  resolveHora,
  resolvePrecio,
  validatePendingPayload,
  widgetReservationCanal,
  buildPendingReservationInsert,
  createPendingReservation,
  buildPrereservaConfirmMessage,
  formatQuoteWithPaymentOptions,
  lodgingPaymentQuote,
  isPromoJacuzziQuoteText,
  isPromoJacuzziBooking,
  firstNameUpper,
};

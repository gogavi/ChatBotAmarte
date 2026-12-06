const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  resolveTipo,
  resolvePack,
  resolveFecha,
  resolveHora,
  resolvePrecio,
  validatePendingPayload,
  buildPrereservaConfirmMessage,
  isPromoJacuzziBooking,
  isPromoJacuzziQuoteText,
  firstNameUpper,
  VALID_TIPOS,
} = require("../reservationService");
const { payment } = require("../config/amarteCatalog");

assert.strictEqual(resolveTipo("Suite VIP Jacuzzi"), "Suite Jacuzzi");
assert.strictEqual(resolveTipo("suite diamante"), "Suite Diamante");
assert.strictEqual(resolveTipo("Plan Húmedo"), "Plan Húmedo");
assert.strictEqual(resolveTipo("Plan Movimiento"), "Plan Movimiento");
assert.strictEqual(resolveTipo("Plan Cama Movimiento"), "Plan Movimiento");
assert.strictEqual(resolveTipo("plan cama con movimiento"), "Plan Movimiento");
assert.ok(!VALID_TIPOS.includes("Plan Cama Movimiento"));
assert.ok(VALID_TIPOS.includes("Plan Movimiento"));
const widgetSource = fs.readFileSync(
  path.join(__dirname, "../public/amarte-widget.js"),
  "utf8"
);
assert.ok(!widgetSource.includes('"Plan Cama Movimiento"'));
assert.ok(widgetSource.includes('"Plan Movimiento"'));
assert.strictEqual(resolveTipo("No existe"), null);

assert.strictEqual(resolvePack("4 h"), "Pack 4 horas");
assert.strictEqual(resolvePack("Pack 8 horas"), "Pack 8 horas");
assert.strictEqual(resolvePack("día hotelero"), "Día Hotelero");
assert.strictEqual(resolvePack("xyz"), null);

assert.strictEqual(resolveFecha("2026-07-20"), "2026-07-20");
assert.strictEqual(resolveFecha("20/07/2026"), null);

assert.strictEqual(resolveHora("14:00"), "14:00");
assert.strictEqual(resolveHora("2:00 PM"), "14:00");
assert.strictEqual(resolveHora("2 PM"), "14:00");
assert.strictEqual(resolveHora("6 pm"), "18:00");
assert.strictEqual(resolveHora("12:00 AM"), "00:00");
assert.strictEqual(resolveHora("12:30 PM"), "12:30");
assert.strictEqual(resolveHora("14:00 "), "14:00");
assert.strictEqual(resolveHora("dos de la tarde"), null);

assert.strictEqual(resolvePrecio("$160.000"), "160000");
assert.strictEqual(resolvePrecio(160000), "160000");

const ok = validatePendingPayload({
  nombre: "Ana Pérez",
  whatsapp: "3001234567",
  correo: "ana@example.com",
  documento: "1234567890",
  tipo: "Suite VIP Jacuzzi",
  fecha_reserva: "2026-07-20",
  hora_reserva: "2:00 PM",
  pack_tiempo: "Pack 4 horas",
  precio: "240000",
  abono: "",
});
assert.strictEqual(ok.ok, true);
if (ok.ok) {
  assert.strictEqual(ok.data.tipo, "Suite Jacuzzi");
  assert.strictEqual(ok.data.hora_reserva, "14:00");
  assert.strictEqual(ok.data.abono, "120000");
  assert.strictEqual(ok.data.documento, "1234567890");
}

const cama = validatePendingPayload({
  nombre: "Ana Pérez",
  whatsapp: "3001234567",
  correo: "ana@example.com",
  documento: "1234567890",
  tipo: "Plan Cama Movimiento",
  fecha_reserva: "2026-07-20",
  hora_reserva: "14:00",
  pack_tiempo: "Pack 6 horas",
  precio: "200000",
});
assert.strictEqual(cama.ok, true);
if (cama.ok) {
  assert.strictEqual(cama.data.tipo, "Plan Movimiento");
}

const noDoc = validatePendingPayload({
  nombre: "Ana Pérez",
  whatsapp: "3001234567",
  correo: "",
  documento: "",
  tipo: "Suite Amarte",
  fecha_reserva: "2026-07-20",
  hora_reserva: "14:00",
  pack_tiempo: "Pack 4 horas",
  precio: "90000",
});
assert.strictEqual(noDoc.ok, false);

const bad = validatePendingPayload({
  nombre: "Ana",
  whatsapp: "1",
  documento: "123",
  tipo: "Suite Amarte",
  fecha_reserva: "2026-07-20",
  hora_reserva: "14:00",
  pack_tiempo: "Pack 4 horas",
  precio: "90000",
});
assert.strictEqual(bad.ok, false);

assert.strictEqual(firstNameUpper("John Doe"), "JOHN");
const confirm = buildPrereservaConfirmMessage({
  nombre: "John Doe",
  precio: "420000",
  abono: "210000",
});
assert.ok(confirm.includes("Hola JOHN,"));
assert.ok(confirm.includes("pre-reserva"));
assert.ok(confirm.includes("$210.000"));
assert.ok(confirm.includes("$378.000"));
assert.ok(confirm.includes("$168.000"));
assert.ok(confirm.includes("$336.000"));
assert.ok(!confirm.includes("$315.000"));
assert.match(confirm, /solo al hospedaje/i);
assert.ok(confirm.includes(payment.checkoutUrl));
assert.ok(confirm.includes("Compártenos el comprobante"));

assert.strictEqual(
  isPromoJacuzziBooking({
    tipo: "Suite Jacuzzi",
    pack_tiempo: "Pack 4 horas",
    precio: "150000",
  }),
  true
);
assert.strictEqual(
  isPromoJacuzziBooking({
    tipo: "Suite Cabaña",
    pack_tiempo: "Pack 8 horas",
    precio: "150000",
  }),
  false
);
assert.ok(isPromoJacuzziQuoteText("**Promo Jacuzzi** por **$150.000** (4 horas)"));
assert.ok(!isPromoJacuzziQuoteText("**Suite Diamante** · 8 h: **$230.000**"));

const promoConfirm = buildPrereservaConfirmMessage({
  nombre: "Ana Pérez",
  tipo: "Suite Jacuzzi",
  pack_tiempo: "Pack 4 horas",
  precio: "150000",
  abono: "75000",
});
assert.ok(promoConfirm.includes("Promo Jacuzzi"));
assert.ok(promoConfirm.includes("no es acumulable"));
assert.ok(promoConfirm.includes("Promo ya aplicada"));
assert.ok(!promoConfirm.includes("DESCUENTO ESPECIAL"));
assert.ok(!promoConfirm.includes("25%"));
assert.ok(!/25\s*%/.test(promoConfirm));
assert.ok(!promoConfirm.includes("10% adicional"));
assert.ok(!promoConfirm.includes("Abono del 50%"));

console.log("reservationService tests passed");

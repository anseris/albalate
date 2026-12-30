import { styledEmail } from "./email-template.js";
import nodemailer from "nodemailer";
const env = process.env,
  origin = env.PUBLIC_URL?.replace(/\/$/, "");
export const gatewayReady = !!(
  env.MOLLIE_API_KEY && origin?.startsWith("https://")
);
const password = env.SMTP_PASS || env.SMTP_PASSWORD;
export const mailReady = !!(
  env.SMTP_HOST &&
  env.SMTP_FROM &&
  (!env.SMTP_USER || password) &&
  (env.BOOKING_EMAIL || env.ADMIN_EMAIL)
);
const port = Number(env.SMTP_PORT || 587);
const transport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port,
  secure: port === 465,
  requireTLS: port !== 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: password } : undefined,
  connectionTimeout: 10000,
  socketTimeout: 20000,
});
export async function verifyMail() {
  if (!mailReady) throw new Error("SMTP_INCOMPLETE");
  await transport.verify();
}
export async function notifyAdmin(b: {
  house: string;
  location: string;
  reference: string;
  guestName: string;
  phone: string;
  email: string;
  day: string;
  end: string;
  hour: number;
  mode: string;
  duration: number;
  guests: number;
  total: number;
  method: string;
}) {
  if (!mailReady) return false;
  const date = (d: string) => d.split("-").reverse().join("/");
  const when =
    b.mode === "hour"
      ? date(b.day) + " de " + b.hour + ":00 a " + (b.hour + b.duration) + ":00"
      : date(b.day) + " – " + date(b.end);
  const text = [
    "Nueva solicitud de reserva",
    when,
    b.guests + " huéspedes · " + b.total.toFixed(2) + " €",
    b.guestName,
    b.email,
    b.phone,
    b.method === "request"
      ? "Sin pago en línea"
      : "Método elegido: " +
        (b.method === "card" ? "Tarjeta" : "Bizum") +
        ". Comprueba el estado en el panel.",
    (origin || "http://localhost:4200") + "/admin",
  ].join("\n");
  await transport.sendMail({
    from: env.SMTP_FROM,
    to: env.BOOKING_EMAIL || env.ADMIN_EMAIL,
    ...styledEmail({
      ...b,
      kind: "admin",
      heading: "Nueva solicitud de reserva",
      intro:
        b.method === "request"
          ? "Se han apartado las fechas. Comprueba el ingreso antes de confirmar la reserva."
          : "El huésped ha elegido " +
            (b.method === "card" ? "tarjeta" : "Bizum") +
            ". Revisa el estado del pago en el panel.",
      when,
      contact: b,
      action: "Abrir el panel de reservas",
      url: (origin || "http://localhost:4200") + "/admin",
      footer:
        "Aviso para administración. Este mensaje contiene datos de contacto del huésped.",
    }),
    subject: "Nueva reserva · " + date(b.day),
    text,
  });
  return true;
}

export async function notifyGuest(b: {
  house: string;
  location: string;
  email: string;
  token: string;
  reference: string;
  expiresAt: Date;
  holdDays: number;
  guests: number;
  total: number;
  day: string;
  end: string;
  mode: string;
  hour: number;
  duration: number;
}) {
  if (!mailReady || (!origin && env.NODE_ENV === "production"))
    return "unconfigured";
  const date = (d: string) => d.split("-").reverse().join("/");
  const when =
    b.mode === "hour"
      ? date(b.day) + " · " + b.hour + ":00 – " + (b.hour + b.duration) + ":00"
      : date(b.day) + " – " + date(b.end);
  const deadline = b.expiresAt.toLocaleString("es-ES", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Madrid",
  });
  const text = [
    "Hemos recibido tu prerreserva " + b.reference + ".",
    when + " · " + b.total.toFixed(2) + " €",
    "La reserva solo se confirmará cuando hayamos recibido el pago.",
    "Dispones de " +
      b.holdDays +
      (b.holdDays === 1 ? " día" : " días") +
      " para pagar. Si no recibimos el pago antes del " +
      deadline +
      " (hora de Madrid), las fechas se liberarán automáticamente.",
    "Abre este enlace privado para consultar las instrucciones de Bizum o transferencia:",
    (origin || "http://localhost:4200") + "/instrucciones#" + b.token,
    "No compartas este enlace. Dejará de funcionar al confirmar, cancelar o caducar la prerreserva.",
  ].join("\n\n");
  try {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: { name: "", address: b.email },
      ...styledEmail({
        ...b,
        kind: "hold",
        heading: "Hemos recibido tu prerreserva",
        intro:
          "Te hemos guardado las fechas. Confirmaremos tu reserva cuando recibamos el pago.",
        when,
        note:
          "Dispones de " +
          b.holdDays +
          (b.holdDays === 1 ? " día" : " días") +
          " para pagar. Si no recibimos el pago antes del " +
          deadline +
          " (hora de Madrid), las fechas quedarán libres.",
        action: "Ver instrucciones de pago",
        url: (origin || "http://localhost:4200") + "/instrucciones#" + b.token,
        footer:
          "Paga por Bizum o transferencia. El enlace es privado y dejará de funcionar al confirmar, cancelar o caducar la prerreserva.",
      }),
      subject: "Prerreserva pendiente de pago · " + b.reference,
      text,
    });
    return "sent";
  } catch {
    return "failed";
  }
}
async function mollie(path: string, body?: object) {
  const response = await fetch("https://api.mollie.com/v2/payments" + path, {
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: "Bearer " + env.MOLLIE_API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error("Mollie " + response.status);
  return response.json();
}
export async function checkout(token: string, total: number, method: string) {
  const payment = await mollie("", {
    method: method === "card" ? "creditcard" : "bizum",
    description: "Estancia " + token.slice(0, 12),
    amount: { currency: "EUR", value: total.toFixed(2) },
    redirectUrl: origin + "/?pago=" + token,
    webhookUrl: origin + "/api/payments/" + token,
    metadata: { token },
  });
  const url = payment._links?.checkout?.href;
  if (!payment.id || !url?.startsWith("https://"))
    throw Error("Pasarela no disponible");
  return { id: payment.id as string, url: url as string };
}
export async function paymentStatus(id: string, token: string, total: number) {
  const payment = await mollie("/" + encodeURIComponent(id));
  if (
    payment.id !== id ||
    payment.metadata?.token !== token ||
    payment.amount?.currency !== "EUR" ||
    payment.amount.value !== total.toFixed(2)
  )
    throw Error("Pago no válido");
  return payment.status as string;
}

export async function notifyConfirmation(b: {
  house: string;
  location: string;
  email: string;
  token: string;
  reference: string;
  total: number;
  day: string;
  end: string;
  mode: string;
  hour: number;
  duration: number;
  guests: number;
}) {
  if (!mailReady || (!origin && env.NODE_ENV === "production"))
    return "unconfigured";
  const date = (v: string) => v.split("-").reverse().join("/");
  const when =
    b.mode === "hour"
      ? date(b.day) + " · " + b.hour + ":00 – " + (b.hour + b.duration) + ":00"
      : date(b.day) + " – " + date(b.end);
  const text = [
    "Hemos recibido el pago. Tu reserva está confirmada.",
    "Referencia " + b.reference,
    when + " · " + b.guests + " huéspedes",
    "Importe abonado: " + b.total.toFixed(2) + " €",
    "Consulta los detalles de tu reserva en este enlace privado:",
    (origin || "http://localhost:4200") + "/reserva#" + b.token,
    "Guarda este correo y no compartas el enlace.",
  ].join("\n\n");
  try {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: { name: "", address: b.email },
      ...styledEmail({
        ...b,
        kind: "paid",
        heading: "Tu reserva está confirmada",
        intro: "Hemos recibido tu pago. ¡Te esperamos en " + b.house + "!",
        when,
        action: "Ver mi reserva",
        url: (origin || "http://localhost:4200") + "/reserva#" + b.token,
        footer:
          "Guarda este correo para consultar los detalles de tu estancia. No compartas el enlace privado.",
      }),
      subject: "Reserva confirmada · " + b.reference,
      text,
    });
    return "sent";
  } catch {
    return "failed";
  }
}

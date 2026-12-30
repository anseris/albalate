import { styledEmail } from "./email-template.js";
import { validRich, richPrefix } from "../models/rich.js";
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
function stayDates(b: {day: string; end: string; hour: number}) {
  const date = (d: string) => d.split("-").reverse().join("/");
  return b.hour === 17
    ? "Entrada el " + date(b.day) + " a partir de las 17:00 · Salida el " + date(b.end) + " hasta las 12:00"
    : date(b.day) + " – " + date(b.end);
}
const testLabel = (simulation?: boolean) => simulation ? "[SIMULACIÓN SIN CARGO] " : "";
export async function notifyAdmin(b: {
  simulation?: boolean;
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
      : stayDates(b);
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
    subject: testLabel(b.simulation) + "Nueva reserva · " + date(b.day),
    text: testLabel(b.simulation) + text,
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
      : stayDates(b);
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
  simulation?: boolean;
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
      : stayDates(b);
  const cancelUrl = (origin || "http://localhost:4200") + "/reserva?cancelar=1#" + b.token;
  const text = [
    "Hemos recibido el pago. Tu reserva está confirmada.",
    "Referencia " + b.reference,
    when + " · " + b.guests + " huéspedes",
    "Importe abonado: " + b.total.toFixed(2) + " €",
    "Consulta los detalles de tu reserva en este enlace privado:",
    (origin || "http://localhost:4200") + "/reserva#" + b.token,
    "Cancelar reserva: " + cancelUrl,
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
        cancelUrl,
        url: (origin || "http://localhost:4200") + "/reserva#" + b.token,
        footer:
          "Guarda este correo para consultar los detalles de tu estancia. No compartas el enlace privado.",
      }),
      subject: testLabel(b.simulation) + "Reserva confirmada · " + b.reference,
      text: testLabel(b.simulation) + text,
    });
    return "sent";
  } catch {
    return "failed";
  }
}

type Notice = "prepaid" | "cancelAdmin" | "cancelGuest" | "personal";
export async function bookingNotice(
  b: Omit<Parameters<typeof notifyAdmin>[0], "phone" | "guestName"> & {
    phone: string; guestName: string; manualMethod?: string;
  },
  event: Notice,
  custom?: { subject: string; message: string },
) {
  if (!mailReady || (!origin && env.NODE_ENV === "production")) return "unconfigured";
  const admin = event === "cancelAdmin";
  const method = b.method === "card" ? "Tarjeta" : b.method === "bizum" ? "Bizum" :
    "Formulario · " + (b.manualMethod || "pago manual");
  const date = (d: string) => d.split("-").reverse().join("/");
  const when = b.mode === "hour" ?
    date(b.day) + " · " + b.hour + ":00 – " + (b.hour + b.duration) + ":00" :
    stayDates(b);
  const [heading, content] = {
    prepaid: ["Prerreserva realizada", "Hemos recibido tu pago por " + method + " y hemos apartado las fechas. Tu reserva estará confirmada en un plazo máximo de 12 horas. Te enviaremos la confirmación por correo."],
    cancelAdmin: ["Reserva cancelada por el huésped", "Las fechas ya están libres. Forma de pago: " + method + ". Gestiona el reembolso y confirma la cancelación en el panel."],
    cancelGuest: ["Cancelación confirmada", "Tu reserva está cancelada. Dispondrás del importe de la devolución en un plazo de 48 a 72 horas."],
    personal: [custom?.subject || "", custom?.message || ""],
  }[event];
  if (event === "personal" && (!validRich(content, 4000) || !content.startsWith(richPrefix))) return "failed";
  const bodyHtml = event === "personal" ? content.slice(richPrefix.length) : undefined;
  const intro = bodyHtml ? bodyHtml.replace(/<\/(p|li)>/g, "\n").replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&") : content;
  const url = (origin || "http://localhost:4200") + (admin ? "/admin" : "/");
  try {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: admin ? env.BOOKING_EMAIL || env.ADMIN_EMAIL : { name: "", address: b.email },
      subject: testLabel(b.simulation) + heading + " · " + b.reference,
      text: [testLabel(b.simulation) + heading, intro, b.reference, when, b.total.toFixed(2) + " €",
        ...(admin ? [b.guestName, b.email, b.phone] : []), url].join("\n\n"),
      ...styledEmail({
        ...b, heading, intro, when, bodyHtml, url,
        kind: event === "prepaid" ? "hold" : "admin",
        label: admin ? "Administración" : event === "prepaid" ? "Pago recibido" : "Tu estancia",
        contact: admin ? b : undefined,
        action: admin ? "Abrir reservas" : "Visitar la casa",
        footer: "Referencia de reserva · " + b.reference,
      }),
    });
    return "sent";
  } catch {
    return "failed";
  }
}

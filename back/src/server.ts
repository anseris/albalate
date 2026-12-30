import "dotenv/config";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  notifyAdmin,
  notifyGuest,
  notifyConfirmation,
  bookingNotice,
  checkout,
  paymentStatus,
  gatewayReady,
  mailReady,
} from "./services/reservations.js";
import { playVideo, uploadVideo, videoTypes } from "./videos.js";
import express from "express";
import mongoose, { Schema } from "mongoose";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { initial, normalize, valid, quote } from "./models/site.js";

// Reserve the API port before opening the persistent MongoDB directory.
export const server = createServer((_req, res) => {
  res.writeHead(503).end("Iniciando Albalate");
});
try {
  server.listen(
    process.env.NODE_ENV === "test" ? 0 : Number(process.env.PORT || 3100),
    "0.0.0.0",
  );
  await once(server, "listening");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  console.error(
    "Puerto 3100 ocupado. Comprueba http://127.0.0.1:3100/api/state y cierra la instancia anterior con Ctrl+C antes de reiniciar.",
  );
  process.exit(1);
}
let mongo: import("mongodb-memory-server").MongoMemoryServer | undefined;
let uri = process.env.MONGODB_URI;
if (!uri) {
  if (process.env.NODE_ENV === "production") throw Error("Falta MONGODB_URI");
  mkdirSync("data", { recursive: true });
  const { MongoMemoryServer } = await import("mongodb-memory-server");
  mongo = await MongoMemoryServer.create({
    binary: {
      downloadDir: process.cwd() + "/node_modules/.cache/mongodb-memory-server",
      version: "8.2.6",
    },
    instance: { dbPath: process.cwd() + "/data", storageEngine: "wiredTiger" },
  });
  uri = mongo.getUri("albalate");
}
await mongoose.connect(uri);
const User = mongoose.model(
  "User",
  new Schema({
    email: { type: String, unique: true, required: true },
    username: String,
    hash: String,
    admin: Boolean,
  }),
);
const Booking = mongoose.model(
  "Booking",
  new Schema({
    email: String,
    guestName: String,
    phone: String,
    method: String,
    simulation: Boolean,
    status: String,
    unread: Boolean,
    mailStatus: String,
    guestMailStatus: String,
    confirmationMailStatus: String,
    cancelAdminMail: String,
    cancelGuestMail: String,
    canceledAt: Date,
    cancellationConfirmedAt: Date,
    manualMethod: String,
    returnToken: String,
    paidAt: Date,
    expiresAt: { type: Date, index: true },
    holdDays: Number,
    createdAt: Date,
    paymentId: String,
    token: { type: String, unique: true, sparse: true },
    day: String,
    end: String,
    mode: String,
    hour: Number,
    duration: Number,
    total: Number,
    guests: Number,
    slots: { type: [String], unique: true },
  }),
);
const Page = mongoose.model(
  "Page",
  new Schema({ _id: String, content: Schema.Types.Mixed }),
);
await Promise.all([User.init(), Booking.init()]);
await Page.updateOne(
  { _id: "home" },
  { $setOnInsert: { content: initial } },
  { upsert: true },
);
const site = async () =>
  normalize((await Page.findById("home").lean())!.content);
if (!(await User.exists({ admin: true }))) {
  const email =
    process.env.ADMIN_EMAIL?.trim().toLowerCase() || "admin@albalate.local";
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production")
      throw Error("Falta ADMIN_PASSWORD");
    password = randomBytes(16).toString("hex");
    writeFileSync(
      ".env",
      "ADMIN_EMAIL=" + email + "\nADMIN_PASSWORD=" + password + "\n",
      { flag: "a" },
    );
  }
  await User.create({
    email,
    hash: await bcrypt.hash(password, 12),
    admin: true,
  });
}
const api = express();
const sessions = new Map<
  string,
  { email: string; username: string; admin: boolean; expires: number }
>();
setInterval(() => {
  for (const [key, u] of sessions)
    if (u.expires < Date.now()) sessions.delete(key);
}, 60000).unref();

async function deliver(
  b: InstanceType<typeof Booking>,
  event: Parameters<typeof bookingNotice>[1],
  custom?: { subject: string; message: string },
) {
  const { name: house, location } = await site();
  const result = await bookingNotice(
    {
      simulation: !!b.simulation,
      house,
      location,
      reference: b.id.slice(-8).toUpperCase(),
      guestName: b.guestName || "",
      email: b.email!,
      phone: b.phone || "",
      day: b.day!,
      end: b.end || b.day!,
      mode: b.mode!,
      hour: b.hour!,
      duration: b.duration!,
      total: b.total!,
      guests: b.guests!,
      method: b.method!,
      manualMethod: b.manualMethod || undefined,
    },
    event,
    custom,
  );
  if (event !== "personal") {
    const field = event === "prepaid" ? "guestMailStatus" : event + "Mail";
    await Booking.updateOne({ _id: b._id }, { $set: { [field]: result } });
  }
  return result;
}

async function reconcile(token: string) {
  const b = await Booking.findOne({ $or: [{ token }, { returnToken: token }] });
  if (!b) return "missing";
  if (b.status !== "pending" || !b.paymentId) return b.status;
  const status = await paymentStatus(b.paymentId, token, b.total!);
  const filter = { _id: b._id, status: "pending" };
  if (status === "paid") {
    const changed = await Booking.updateOne(filter, {
      $set: {
        status: "prepaid",
        unread: true,
        paidAt: new Date(),
        guestMailStatus: "pending",
      },
    });
    if (changed.modifiedCount) await deliver(b, "prepaid");
    return "prepaid";
  }
  if (["failed", "canceled", "expired"].includes(status)) {
    await Booking.deleteOne(filter);
    return "failed";
  }
  return "pending";
}
api.post(
  "/api/payments/:token",
  express.urlencoded({ extended: false }),
  async (req, res) => {
    if (!/^[a-f0-9]{48}$/.test(req.params.token)) return res.sendStatus(400);
    const b = await Booking.findOne({ token: req.params.token });
    if (!b) return res.sendStatus(200);
    if (!b.paymentId) return res.sendStatus(503);
    if (req.body?.id !== b.paymentId) return res.sendStatus(400);
    await reconcile(req.params.token);
    res.sendStatus(200);
  },
);
api.get("/api/payments/:token", async (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.token)) return res.sendStatus(400);
  res
    .set("Cache-Control", "no-store")
    .json({ status: await reconcile(req.params.token) });
});

async function expireHolds() {
  // Retain the history while releasing all keys in the unique slots index.
  await Booking.collection.updateMany(
    { status: "requested", expiresAt: { $lte: new Date() } },
    [
      {
        $set: {
          status: "expired",
          unread: false,
          slots: [{ $concat: ["expired:", { $toString: "$_id" }] }],
        },
      },
      { $unset: "token" },
    ],
  );
}
setInterval(
  () =>
    void expireHolds().catch(() =>
      console.error("Error al liberar prerreservas"),
    ),
  60000,
).unref();
async function emailInstructions(id: mongoose.Types.ObjectId) {
  const b = await Booking.findOne({
    _id: id,
    status: "requested",
    expiresAt: { $gt: new Date() },
  });
  if (!b?.token || !b.expiresAt) return "expired";
  const { name: house, location } = await site();
  const status = await notifyGuest({
    house,
    location,
    reference: b.id.slice(-8).toUpperCase(),
    token: b.token,
    email: b.email!,
    expiresAt: b.expiresAt,
    holdDays: b.holdDays!,
    guests: b.guests!,
    total: b.total!,
    day: b.day!,
    end: b.end!,
    mode: b.mode!,
    hour: b.hour!,
    duration: b.duration!,
  });
  await Booking.updateOne({ _id: id }, { $set: { guestMailStatus: status } });
  return status;
}

async function sendConfirmation(id: mongoose.Types.ObjectId) {
  const b = await Booking.findOne({ _id: id, status: "confirmed" });
  if (!b?.token || !b.email) return "missing";
  const { name: house, location } = await site();
  const status = await notifyConfirmation({
    simulation: !!b.simulation,
    house,
    location,
    email: b.email,
    token: b.token,
    reference: b.id.slice(-8).toUpperCase(),
    total: b.total!,
    day: b.day!,
    end: b.end || b.day!,
    mode: b.mode!,
    hour: b.hour!,
    duration: b.duration!,
    guests: b.guests!,
  });
  await Booking.updateOne(
    { _id: id, status: "confirmed" },
    { $set: { confirmationMailStatus: status } },
  );
  return status;
}
const adminBookings = () =>
  Booking.find({}, { slots: 0, token: 0, returnToken: 0, paymentId: 0 }).sort({
    unread: -1,
    createdAt: -1,
    day: 1,
  });
api.use(express.json({ limit: "150kb" }));
api.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    !(req.path === "/api/videos" && req.is(videoTypes)) &&
    !req.is("application/json") &&
    !(req.path === "/api/images" && req.is("image/webp"))
  )
    return res.sendStatus(415);
  const key =
    req.headers.cookie?.match(/(?:^|; )albalate_session=([a-f0-9]+)/)?.[1] ||
    "";
  const u = sessions.get(key);
  res.locals.key = key;
  if (u && u.expires > Date.now()) res.locals.user = u;
  next();
});
api.get("/api/videos/:id", playVideo);
const Photo = mongoose.model("Photo", new Schema({ data: Buffer }));
api.get("/api/images/:id", async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id))
    return res.sendStatus(404);
  const photo = await Photo.findById(req.params.id);
  if (!photo?.data) return res.sendStatus(404);
  res
    .set({
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public,max-age=31536000,immutable",
    })
    .send(photo.data);
});
api.get("/api/state", async (req, res) => {
  const user = res.locals.user;
  await expireHolds();
  const { instructions, ...publicSite } = await site();
  const admin = user?.admin && req.query.view === "admin";
  const calendar = await Booking.find(
    {
      status: { $nin: ["simulated", "expired", "cancelRequested", "canceled"] },
    },
    { slots: 1, status: 1, expiresAt: 1 },
  ).lean();
  const holds = calendar.filter(
    (b) => b.status === "requested" || b.status === "prepaid",
  );
  res.json({
    site: admin ? { ...publicSite, instructions } : publicSite,
    held: holds.flatMap((b) => b.slots),
    nextExpiry: holds
      .flatMap((b) => (b.expiresAt ? [b.expiresAt.toISOString()] : []))
      .sort()[0],
    user,
    busy: calendar.flatMap((b) => b.slots),
    gatewayReady,
    mailReady: user?.admin ? mailReady : undefined,
    bookings:
      user?.admin && req.query.view === "admin" ? await adminBookings() : [],
  });
});

api.post("/api/reservation", async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token))
    return res.sendStatus(404);
  const b = await Booking.findOne({
    token,
    status: { $in: ["confirmed", "cancelRequested", "canceled"] },
    paidAt: { $exists: true },
  });
  if (!b) return res.sendStatus(404);
  const config = await site();
  res.json({
    reference: b.id.slice(-8).toUpperCase(),
    house: config.name,
    status: b.status,
    cancellationPolicy: config.cancellationPolicy,
    location: config.location,
    stay: config.stays.find((s) => s.mode === b.mode)?.name,
    mode: b.mode,
    day: b.day,
    end: b.end,
    hour: b.hour,
    duration: b.duration,
    guests: b.guests,
    total: b.total,
    paidAt: b.paidAt,
    simulation: !!b.simulation,
    phone: config.phone,
    email: config.email,
  });
});
api.post("/api/cancel-reservation", async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token))
    return res.sendStatus(404);
  const b = await Booking.findOneAndUpdate(
    { token, status: "confirmed", paidAt: { $exists: true } },
    {
      $set: {
        status: "cancelRequested",
        unread: true,
        canceledAt: new Date(),
        slots: ["canceled:" + randomBytes(24).toString("hex")],
        cancelAdminMail: "pending",
      },
    },
  );
  if (!b)
    return res
      .status(409)
      .send("La reserva ya no está disponible para cancelar.");
  await deliver(b, "cancelAdmin");
  res.json({ status: "cancelRequested" });
});
api.post("/api/instructions", async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token))
    return res.sendStatus(404);
  const b = await Booking.findOne({
    token,
    status: "requested",
    expiresAt: { $gt: new Date() },
  });
  if (!b) return res.sendStatus(404);
  const { instructions } = await site();
  res.json({
    bizum: instructions.bizum,
    iban: instructions.iban,
    notes: instructions.notes,
    reference: b.id.slice(-8).toUpperCase(),
    expiresAt: b.expiresAt,
    total: b.total,
  });
});
api.post("/api/auth", async (req, res) => {
  if (req.body.register) return res.status(403).send("Registro desactivado.");
  const { password } = req.body,
    email = String(req.body.email).trim().toLowerCase();
  if (
    !/^[^\s@]+@[^\s@]+\.\w+$/.test(email) ||
    email.length > 254 ||
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password) > 72
  )
    return res
      .status(400)
      .send("Revisa el correo y la contraseña (8 a 72 bytes).");
  const u = await User.findOne({ email, admin: true });
  if (!u || !(await bcrypt.compare(password, u.hash!)))
    return res.status(401).send("Correo o contraseña incorrectos.");
  const token = randomBytes(32).toString("hex"),
    maxAge = 86400000;
  sessions.delete(res.locals.key);
  sessions.set(token, {
    email,
    username: u.username || email.split("@")[0],
    admin: !!u.admin,
    expires: Date.now() + maxAge,
  });
  res
    .cookie("albalate_session", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      maxAge,
    })
    .sendStatus(200);
});
api.post("/api/logout", (req, res) => {
  sessions.delete(res.locals.key);
  res.clearCookie("albalate_session").sendStatus(200);
});
api.post("/api/bookings", async (req, res) => {
  const guestName =
    typeof req.body.guestName === "string" ? req.body.guestName.trim() : "";
  const email =
    typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  if (
    !guestName ||
    guestName.length > 100 ||
    email.length > 254 ||
    !/^\S+@[^\s@]+\.\w+$/.test(email) ||
    email.split("@").length !== 2
  )
    return res
      .status(400)
      .send("Indica tu nombre y un correo electrónico válido.");

  const phone =
    typeof req.body.phone === "string"
      ? req.body.phone.trim().replace(/[ ()-]/g, "")
      : "";
  if (!/^\+?\d{7,15}$/.test(phone) || /[\r\n]/.test(guestName))
    return res.status(400).send("Revisa el nombre y el teléfono.");
  const config = await site();
  const method = req.body.method;
  const q = quote(config, req.body);
  if (!q || q.total !== req.body.total)
    return res
      .status(400)
      .send("Revisa la fecha, la hora, el aforo y la tarifa vigente.");

  if (
    method !== "request" &&
    ((method !== "card" && method !== "bizum") ||
      !config.payments.enabled ||
      !config.payments[method as "card" | "bizum"] ||
      (req.body.simulate === true) !== !gatewayReady ||
      q.total <= 0)
  )
    return res
      .status(400)
      .send("Método no disponible. Puedes enviar una solicitud sin pago.");
  const token = randomBytes(24).toString("hex");
  await expireHolds();
  const simulation = method !== "request" && !gatewayReady;
  const details = { ...q, guestName, email, phone, method, simulation };
  const b = await Booking.create({
    ...details,
    token,
    createdAt: new Date(),
    unread: true,
    status:
      method === "request" ? "requested" : simulation ? "prepaid" : "pending",
    ...(simulation ? { paidAt: new Date(), guestMailStatus: "pending" } : {}),
    mailStatus: "pending",
    ...(method === "request"
      ? {
          holdDays: config.instructions.days,
          expiresAt: new Date(Date.now() + config.instructions.days * 86400000),
          guestMailStatus: "pending",
        }
      : {}),
  });
  let redirect;
  if (method !== "request" && !simulation) {
    try {
      const payment = await checkout(token, q.total, method);
      await Booking.updateOne(
        { _id: b._id },
        { $set: { paymentId: payment.id } },
      );
      redirect = payment.url;
    } catch {
      await Booking.deleteOne({ _id: b._id, status: "pending" });
      return res
        .status(502)
        .send(
          "No se pudo iniciar el pago. No se ha reservado la fecha. Puedes solicitar la reserva sin pago.",
        );
    }
  }
  void notifyAdmin({
    ...details,
    house: config.name,
    location: config.location,
    reference: b.id.slice(-8).toUpperCase(),
  })
    .then(
      (sent) => (sent ? "sent" : "unconfigured"),
      () => "failed",
    )
    .then((mailStatus) =>
      Booking.updateOne({ _id: b._id }, { $set: { mailStatus } }),
    )
    .catch(() => console.error("No se pudo actualizar el aviso de correo"));
  const guestMailStatus =
    method === "request"
      ? await emailInstructions(b._id)
      : simulation
        ? await deliver(b, "prepaid")
        : undefined;
  res.status(201).json({
    redirect,
    status: b.status,
    holdDays: b.holdDays,
    expiresAt: b.expiresAt,
    guestMailStatus,
    total: q.total,
  });
});
api.use((req, res, next) =>
  !res.locals.user
    ? res.sendStatus(401)
    : res.locals.user.admin
      ? next()
      : res.status(403).send("Tu sesión no tiene permisos de administración."),
);
api.use(uploadVideo);
api.post(
  "/api/images",
  express.raw({ type: "image/webp", limit: "8mb" }),
  async (req, res) => {
    const data = req.body;
    if (
      !Buffer.isBuffer(data) ||
      data.toString("ascii", 0, 4) !== "RIFF" ||
      data.toString("ascii", 8, 12) !== "WEBP"
    )
      return res.sendStatus(400);
    const photo = await Photo.create({ data });
    res.json({ url: "/api/images/" + photo.id });
  },
);
api.post("/api/gallery", async (req, res) => {
  const { group, index, name, previous, images } = req.body;
  const page = await Page.findById("home").lean();
  if (!page) return res.sendStatus(404);
  const current = normalize(page.content);
  let path = "content.covers";
  let gallery = current.covers;
  if (group !== "covers") {
    if (
      (group !== "rooms" && group !== "places" && group !== "stays") ||
      !Number.isInteger(index)
    )
      return res.sendStatus(400);
    const entry = (
      group === "stays"
        ? current.stays
        : group === "rooms"
          ? current.rooms
          : current.places
    )[index];
    if (!entry || entry.name !== name)
      return res
        .status(409)
        .send("La ficha ha cambiado. Recarga antes de editar.");
    gallery = entry.images;
    path = "content." + group + "." + index + ".images";
    // Existing sites may still be using the default cards, without a stored array.
    if (group === "stays" && !page.content.stays) path = "content.stays";
  }
  if (JSON.stringify(gallery) !== JSON.stringify(previous))
    return res
      .status(409)
      .send("La galería ha cambiado. Recarga para ver las fotos actuales.");
  if (!valid({ ...current, covers: images }))
    return res
      .status(400)
      .send("Comprueba las rutas de las imágenes antes de publicar.");
  const result = await Page.updateOne(
    { _id: "home", content: page.content },
    {
      $set: {
        [path]:
          path === "content.stays"
            ? current.stays.map((stay, i) =>
                i === index ? { ...stay, images } : stay,
              )
            : images,
      },
    },
  );
  if (!result.matchedCount)
    return res
      .status(409)
      .send("La página ha cambiado. Recarga antes de editar.");
  res.sendStatus(200);
});

api.get("/api/notifications", async (req, res) => {
  await expireHolds();
  res.json(await adminBookings());
});

api.post("/api/resend", async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.body.id)) return res.sendStatus(400);
  const id = new mongoose.Types.ObjectId(req.body.id);
  const prepaid = await Booking.findOneAndUpdate(
    {
      _id: id,
      status: "prepaid",
      guestMailStatus: { $in: ["failed", "unconfigured"] },
    },
    { $set: { guestMailStatus: "pending" } },
  );
  const status = prepaid
    ? await deliver(prepaid, "prepaid")
    : await emailInstructions(id);
  if (status !== "sent")
    return res
      .status(409)
      .send(
        status === "expired"
          ? "Prerreserva no disponible."
          : "No se pudo enviar el correo. Revisa SMTP y PUBLIC_URL.",
      );
  res.sendStatus(200);
});
api.post("/api/resend-confirmation", async (req, res) => {
  const { id } = req.body;
  if (!mongoose.isObjectIdOrHexString(id)) return res.sendStatus(400);
  const b = await Booking.findOneAndUpdate(
    {
      _id: id,
      status: "confirmed",
      paidAt: { $exists: true },
      confirmationMailStatus: { $ne: "pending" },
    },
    { $set: { confirmationMailStatus: "pending" } },
  );
  if (!b)
    return res
      .status(409)
      .send("La confirmación no está disponible o ya se está enviando.");
  res.json({ mail: await sendConfirmation(b._id) });
});
api.post("/api/booking-message", async (req, res) => {
  const { id, subject, message } = req.body;
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    typeof subject !== "string" ||
    !subject.trim() ||
    subject.length > 150 ||
    /[\r\n]/.test(subject) ||
    typeof message !== "string"
  )
    return res.status(400).send("Revisa el asunto y el mensaje.");
  const b = await Booking.findOne({ _id: id, status: { $ne: "simulated" } });
  if (!b?.email) return res.sendStatus(404);
  res.json({
    mail: await deliver(b, "personal", { subject: subject.trim(), message }),
  });
});
api.post("/api/confirm-cancellation", async (req, res) => {
  const { id } = req.body;
  if (!mongoose.isObjectIdOrHexString(id)) return res.sendStatus(400);
  const b = await Booking.findOneAndUpdate(
    {
      _id: id,
      $or: [
        { status: "cancelRequested" },
        {
          status: "canceled",
          cancelGuestMail: { $in: ["failed", "unconfigured"] },
        },
      ],
    },
    {
      $set: {
        status: "canceled",
        unread: false,
        cancellationConfirmedAt: new Date(),
        cancelGuestMail: "pending",
      },
    },
  );
  if (!b) return res.status(409).send("Esta cancelación ya se ha gestionado.");
  res.json({ mail: await deliver(b, "cancelGuest") });
});
api.post("/api/review", async (req, res) => {
  const { id, confirm } = req.body;
  if (!mongoose.isObjectIdOrHexString(id) || typeof confirm !== "boolean")
    return res.sendStatus(400);
  if (!confirm) {
    const result = await Booking.updateOne(
      { _id: id },
      { $set: { unread: false } },
    );
    return res.sendStatus(result.matchedCount ? 200 : 404);
  }
  const hold = await Booking.findById(id);
  if (!hold || !["requested", "prepaid"].includes(hold.status!))
    return res.status(409).send("La prerreserva ha cambiado.");
  const online = hold.status === "prepaid";
  if (
    !online &&
    !["Bizum", "Transferencia", "Otro"].includes(req.body.manualMethod)
  )
    return res.status(400).send("Indica la forma de pago.");
  const b = await Booking.findOneAndUpdate(
    {
      _id: id,
      status: hold.status,
      $or: [
        { expiresAt: { $gt: new Date() } },
        { expiresAt: { $exists: false } },
      ],
    },
    {
      $set: {
        unread: false,
        status: "confirmed",
        paidAt: hold.paidAt || new Date(),
        ...(online
          ? { returnToken: hold.token }
          : { manualMethod: req.body.manualMethod }),
        token: randomBytes(24).toString("hex"),
        confirmationMailStatus: "pending",
      },
    },
  );
  if (!b)
    return res.status(409).send("La prerreserva ha cambiado o ha caducado.");
  res.json({ mail: await sendConfirmation(b._id) });
});
api.post("/api/cancel", async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.body.id)) return res.sendStatus(400);
  const canceled = await Booking.findOneAndDelete({
    _id: req.body.id,
    $or: [
      { simulation: true },
      { status: "simulated" },
      { status: { $in: ["requested", "confirmed"] }, method: "request" },
    ],
  });
  if (!canceled)
    return res
      .status(409)
      .send("Revisa el pago en la pasarela antes de cancelar.");
  res.sendStatus(200);
});
api.post("/api/site", async (req, res) => {
  if (!valid(req.body))
    return res
      .status(400)
      .send(
        "Comprueba los campos, fotos, contacto y tarifas. Cada día debe pertenecer a una única temporada.",
      );
  await Page.updateOne({ _id: "home" }, { $set: { content: req.body } });
  res.sendStatus(200);
});
api.use(((err, req, res, next) => {
  if (err.code === 11000)
    return res
      .status(409)
      .send(
        req.path.endsWith("auth")
          ? "Este correo ya está registrado."
          : "Horario ocupado. Elige otro.",
      );
  console.error(err.message);
  res.status(500).send("No se pudo completar la operación.");
}) as express.ErrorRequestHandler);
server.removeAllListeners("request").on("request", api);
if (process.env.NODE_ENV !== "test") console.log("API http://127.0.0.1:3100");
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  await once(server, "close");
  await mongoose.disconnect();
  await mongo?.stop({ doCleanup: false });
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

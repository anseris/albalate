import nodemailer from "nodemailer";
import fs from "node:fs";
import assert from "node:assert/strict";

Object.assign(process.env, {
  SMTP_HOST: "mock.invalid",
  SMTP_USER: "",
  SMTP_FROM: "host@example.org",
  BOOKING_EMAIL: "test@example.org",
  PUBLIC_URL: "https://example.org",
});
const mails = [];
const stream = nodemailer.createTransport({
  streamTransport: true,
  buffer: true,
});
nodemailer.createTransport = () => ({
  sendMail: async (m) => {
    mails.push(m);
  },
});
const { notifyGuest, notifyConfirmation, notifyAdmin } =
  await import("./dist/services/reservations.js");
const fixture = {
  house: "Casa Sierra",
  location: "Nueva Sierra, Albalate de Zorita",
  day: "2027-06-18",
  end: "2027-06-20",
  guestName: "Lucía Martín",
  email: "huesped@example.org",
  phone: "000 000 000",
  method: "request",
  guests: 4,
  reference: "CS82A41B",
  mode: "day",
  total: 590,
  token: "ejemplo",
  expiresAt: new Date("2027-05-22T16:00:00Z"),
  holdDays: 3,
};
await notifyGuest(fixture);
await notifyConfirmation(fixture);
await notifyAdmin(fixture);
assert.equal(mails.length, 3);
fs.mkdirSync("dist/preview", { recursive: true });
for (const [i, m] of mails.entries()) {
  const mime = (await stream.sendMail(m)).message.toString();
  assert.ok(mime.includes("multipart/alternative"));
  let html = m.html;
  for (const img of m.attachments) {
    assert.ok(mime.includes("Content-ID: <" + img.cid + ">"));
    html = html.replace(
      "cid:" + img.cid,
      "data:image/png;base64," + img.content.toString("base64"),
    );
  }
  fs.writeFileSync(
    "dist/preview/" +
      ["prerreserva", "confirmacion", "administrador"][i] +
      ".html",
    html,
  );
}

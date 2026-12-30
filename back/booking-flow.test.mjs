// Run with node --test booking-flow.test.mjs after npm run build.
import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import mailer from "nodemailer";

const offline = process.argv.includes("--simulation");
test("Prerreserva, confirmación y cancelación " + (offline ? "sin pasarela" : "con pasarela"), async t => {
  const mongo = await MongoMemoryServer.create({
    binary: {version: "8.2.6", downloadDir: process.cwd() + "/node_modules/.cache/mongodb-memory-server"},
  });
  let server;
  t.after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo.stop();
  });
  Object.assign(process.env, {
    NODE_ENV: "test", MONGODB_URI: mongo.getUri("test"), PUBLIC_URL: "https://example.test",
    ADMIN_EMAIL: "admin@example.test", ADMIN_PASSWORD: "test-only-password",
    SMTP_HOST: "example.test", SMTP_FROM: "test@example.test", BOOKING_EMAIL: "admin@example.test",
    MOLLIE_API_KEY: offline ? "" : "mock", DOTENV_CONFIG_PATH: "no-test-env",
  });
  const mails = [];
  t.mock.method(mailer, "createTransport", () => ({sendMail: async mail => mails.push(mail)}));
  const request = fetch;
  let payment;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(url.startsWith("https://api.mollie.com/"));
    if (opts.body) payment = JSON.parse(opts.body);
    return Response.json({...payment, id:"mock", status:"paid", _links:{checkout:{href:"https://example.test/pay"}}});
  });
  ({ server } = await import("./dist/server.js"));
  let cookie = "";
  async function api(path, body, expected = 200, admin = false) {
    const r = await request("http://127.0.0.1:" + server.address().port + "/api/" + path, {
      headers: {"Content-Type":"application/json", cookie:admin ? cookie : ""},
      method: body ? "POST" : "GET", body: JSON.stringify(body),
    });
    if (path === "auth") cookie = r.headers.get("set-cookie").split(";")[0];
    const result = await r.text();
    assert.equal(r.status, expected, path + " " + result.slice(0,120));
    if (r.headers.get("content-type")?.includes("json")) return JSON.parse(result);
  }
  await api("auth",{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD});
  const {site} = await api("state?view=admin",undefined,200,true);
  site.payments = {enabled:true,card:true,bizum:true};
  await api("site",site,200,true);
  for (const method of ["card","bizum","request"]) {
    mails.length = 0;
    const simulate = offline && method !== "request";
    const booking = {method,simulate,day:"2030-01-04",end:"2030-01-06",mode:"day",hour:16,
      duration:1,guests:2,total:390,guestName:"Test",phone:"600000000",email:"guest@example.test"};
    const result = await api("bookings",booking,201);
    if (method !== "request") {
      if (simulate) {
        assert.equal(result.status, "prepaid");
        assert.equal(result.guestMailStatus, "sent");
        assert.ok(mails.every(m => m.subject.includes("SIMULACIÓN")));
        await api("bookings",booking,409);
      } else {
        const path = "payments/" + payment.metadata.token;
        await Promise.all([api(path), api(path)]);
      }
      assert.equal(mails.filter(m => m.html.includes("12 horas")).length,1);
    }
    assert.equal((await api("state")).held.length,43);
    const { _id:id, simulation, status } = (await api("notifications",undefined,200,true))[0];
    assert.equal(simulation, simulate);
    assert.equal(status, method === "request" ? "requested" : "prepaid");
    const review = {id,confirm:true,manualMethod:"Transferencia"};
    await api("review",review,200,true);
    await api("review",review,409,true);
    assert.equal((await api("state")).held.length,0);
    const confirmation = mails.find(m => m.subject.includes("Reserva confirmada"));
    assert.match(confirmation.html,/17:00.*12:00/);
    const token = confirmation.html.match(/reserva#([a-f0-9]{48})/)[1];
    assert.ok(confirmation.html.includes("reserva?cancelar=1#" + token));
    assert.equal((await api("reservation",{token})).status,"confirmed");
    assert.equal((await api("state")).busy.length,43);
    await api("booking-message",{id,subject:"Hola",message:"quill:v1:<p><strong>Texto</strong></p>"},200,true);
    assert.match(mails.at(-1).html,/<strong>Texto<\/strong>/);
    assert.equal(mails.at(-1).to.address,"guest@example.test");
    await api("cancel-reservation",{token});
    await api("cancel-reservation",{token},409);
    assert.equal((await api("state")).busy.length,0);
    assert.equal(mails.at(-1).to,"admin@example.test");
    assert.ok(mails.at(-1).html.includes({card:"Tarjeta",bizum:"Bizum",request:"Transferencia"}[method]));
    assert.equal((await api("notifications",undefined,200,true))[0].unread,true);
    await api("confirm-cancellation",{id},401);
    await api("confirm-cancellation",{id},200,true);
    await api("confirm-cancellation",{id},409,true);
    assert.match(mails.at(-1).html,/48 a 72 horas/);
    assert.equal((await api("reservation",{token})).status,"canceled");
  }
});

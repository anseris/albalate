import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const email = process.argv[2]?.trim().toLowerCase();

async function readPassword() {
  if (!process.stdin.isTTY) throw new Error("Abre una terminal interactiva.");
  const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    process.stdout.write("Contraseña (entrada oculta): ");
    const password = await rl.question("");
    if (password.length < 8 || Buffer.byteLength(password) > 72)
      throw new Error("Usa al menos 8 caracteres y un máximo de 72 bytes.");
    process.stdout.write("\nRepite la contraseña: ");
    if (password !== await rl.question("")) throw new Error("Las contraseñas no coinciden.");
    return password;
  } finally {
    rl.close();
    console.log();
  }
}

try {
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.\w+$/.test(email))
    throw new Error("Uso: npm run admin:create -- correo@dominio.es");
  if (!process.env.MONGODB_URI) throw new Error("Falta MONGODB_URI en back/.env.");
  const password = await readPassword();
  const hash = await bcrypt.hash(password, 12);
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const users = mongoose.connection.collection("users");
    const result = await users.updateOne({email}, {$setOnInsert: {email, hash, admin: true}}, {upsert:true});
    console.log(result.upsertedCount ? "Administrador creado: " + email : "La cuenta ya existe. No se ha modificado.");
  } catch (error) {
    throw new Error("No se pudo completar la operación en MongoDB (" + error.name + ").");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

import "dotenv/config";
import { mailReady, verifyMail } from "./services/reservations.js";

if (!mailReady) {
  console.error("Falta configurar SMTP en back/.env. Revisa el servidor, las credenciales, el remitente y el destinatario administrativo.");
  process.exitCode = 1;
} else {
  try {
    await verifyMail();
    console.log("Conexión SMTP verificada. No se ha enviado ningún correo.");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    console.error("No se pudo verificar SMTP.", code || "Comprueba la conexión.");
    process.exitCode = 1;
  }
}
if (/@resend\.dev\b/i.test(process.env.SMTP_FROM || "")) {
  console.warn("Remitente de prueba de Resend. Para enviar a huéspedes necesitas un dominio verificado.");
}
if (!process.env.PUBLIC_URL || /localhost|127\.0\.0\.1/.test(process.env.PUBLIC_URL)) {
  console.warn("Los enlaces de pago son locales. Configura PUBLIC_URL para abrirlos desde otros equipos.");
}

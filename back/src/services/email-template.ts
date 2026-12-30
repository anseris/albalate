import { readFileSync } from "node:fs";

type Message = {
  simulation?: boolean;
  kind: "hold" | "paid" | "admin";
  label?: string;
  cancelUrl?: string;
  bodyHtml?: string;
  house: string;
  location: string;
  reference: string;
  heading: string;
  intro: string;
  action: string;
  url: string;
  footer: string;
  when: string;
  total: number;
  guests: number;
  mode: string;
  note?: string;
  contact?: { guestName: string; email: string; phone: string };
};
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const icon = (key: string) => ({
  filename: key + ".png",
  cid: key + "@albalate.local",
  contentType: "image/png",
  content: readFileSync(
    new URL("../../assets/mail/" + key + ".png", import.meta.url),
  ),
});
export function styledEmail(m: Message) {
  const { kind } = m;
  const accent = kind === "hold" ? "#895313" : "#204d3c";
  const label = m.simulation ? "Simulación · Sin cargo ni devolución real" : m.label || {
    hold: "Pendiente de pago",
    paid: "Pago recibido",
    admin: "Administración",
  }[kind];
  const amount = new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(m.total);
  const row = (name: string, value: string) =>
    `<tr><td style="padding:9px 0;color:#51655b;font-size:14px;vertical-align:top">${name}</td><td align="right" style="padding:9px 0 9px 12px;color:#183e30;font-size:15px;line-height:21px;font-weight:bold;overflow-wrap:anywhere">${escape(value)}</td></tr>`;
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>@media(max-width:520px){.pad{padding:22px 18px!important}.wrap{padding:8px!important}.headline{font-size:29px!important}.cta{display:block!important;text-align:center;padding:15px 10px!important}.info{padding:8px 13px!important}}</style></head>
<body style="margin:0;background:#f5f3ed;font-family:Arial,sans-serif;color:#21392f">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(m.intro)} · ${escape(m.when)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f3ed"><tr><td align="center" class="wrap" style="padding:30px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:592px;border-radius:20px;overflow:hidden;border:1px solid #e1e4dc;font-family:Arial,sans-serif">
<tr><td bgcolor="#204d3c" class="pad" style="padding:20px 34px;border-radius:19px 19px 0 0">
<table role="presentation" cellspacing="0" cellpadding="0"><tr>
<td width="58"><img src="cid:logo@albalate.local" width="46" height="46" alt="" style="display:block"></td>
<td style="color:white;font: bold 26px Georgia,serif">${escape(m.house)}<br><span style="font:13px Arial,sans-serif;color:#dce9de">${escape(m.location)}</span></td>
</tr></table></td></tr>
<tr><td class="pad" style="padding:30px 34px 26px">
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td width="56"><img src="cid:${kind}@albalate.local" width="44" height="44" alt="" style="display:block"></td>
<td style="font:bold 12px Arial,sans-serif;color:${accent};letter-spacing:1.5px;text-transform:uppercase">${label}</td></tr></table>
<h1 class="headline" style="font:normal 35px/1.15 Georgia,serif;letter-spacing:-1px;margin:17px 0 10px;color:#163d2f">${escape(m.heading)}</h1>
<div style="font:16px/1.55 Arial,sans-serif;margin:0 0 20px;color:#46584f">${m.bodyHtml ?? escape(m.intro)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td class="info" bgcolor="#f2f6f1" style="border-radius:13px;padding:10px 20px">
<table width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;font-family:Arial,sans-serif">
<colgroup><col width="33%"><col width="67%"></colgroup>
${row("Referencia", m.reference)}
${m.contact ? row("Nombre", m.contact.guestName) + row("Correo", m.contact.email) + row("Teléfono", m.contact.phone) : ""}
${row("Estancia", m.mode === "hour" ? "Por horas" : "Casa entera")}
${row(m.mode === "hour" ? "Horario" : "Fechas", m.when)}
${row("Huéspedes", String(m.guests))}
<tr><td style="border-top:1px solid #cfddd1;font-size:15px;padding:14px 0;color:#204d3c">${kind === "paid" ? "Abonado" : "Total"}</td><td align="right" style="border-top:1px solid #cfddd1;color:#204d3c;font:bold 24px Georgia,serif;padding:14px 0">${amount}</td></tr>
</table></td></tr></table>
${m.note ? `<p style="border-left:4px solid #cc8c2e;padding:13px 15px;background:#fff5de;color:#734410;font:15px/1.5 Arial,sans-serif;margin:18px 0 0">${escape(m.note)}</p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px"><tr><td bgcolor="#204d3c" align="center" style="border-radius:10px;mso-padding-alt:16px 20px"><a class="cta" href="${escape(m.url)}" style="display:block;padding:16px 20px;font:bold 16px Arial,sans-serif;color:#ffffff;text-decoration:none">${escape(m.action)} &nbsp; →</a></td></tr></table>
${m.cancelUrl ? `<a class="cta" href="${escape(m.cancelUrl)}" style="display:block;text-align:center;margin-top:12px;padding:13px;border:1px solid #993f35;border-radius:10px;color:#993f35;font-weight:bold;text-decoration:none">Cancelar reserva</a>` : ""}
<p style="margin:18px 0 0;color:#56685e;font:13px/1.5 Arial,sans-serif">${escape(m.footer)}</p>
</td></tr></table>
</td></tr></table></body></html>`;
  return { html, attachments: [icon("logo"), icon(kind)] };
}

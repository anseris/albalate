import { RichTextPipe } from "./core/rich-text";
import { isVideo } from "./media";
import {
  calculate,
  guestCounts,
  type Mode,
} from "../../../back/src/models/pricing";
import { AdminPage } from "./features/admin";
import { Component, ChangeDetectorRef, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { DomSanitizer } from "@angular/platform-browser";
import { api, deadline } from "./core/api";
const iso = (d: Date) => d.toISOString().slice(0, 10);
@Component({
  selector: "app-root",
  imports: [FormsModule, AdminPage, RichTextPipe],
  templateUrl: "./app.html",
})
export class App {
  readonly isVideo = isVideo;
  cd = inject(ChangeDetectorRef);
  safe = inject(DomSanitizer);
  s: any;
  user: any;
  bookings: any[] = [];
  busy = new Set<string>();
  occupied = new Set<string>();

  deadline = deadline;
  instructionsPage = location.pathname.replace(/\/$/, "") === "/instrucciones";
  reservationPage = location.pathname.replace(/\/$/, "") === "/reserva";
  reservation: any;
  showCancellation = new URLSearchParams(location.search).has("cancelar");
  async cancelReservation() {
    if (this.saving || !window.confirm("¿Cancelar la reserva y liberar las fechas? Esta acción no se puede deshacer.")) return;
    this.saving = true;
    this.error = "";
    try {
      const {status} = await api("cancel-reservation", {token: location.hash.slice(1)});
      this.reservation.status = status;
    } catch (e: any) {
      this.error = e.message;
    } finally {
      this.saving = false;
      this.cd.markForCheck();
    }
  }
  async loadReservation() {
    try {
      this.reservation = await api("reservation", {
        token: location.hash.slice(1),
      });
    } catch {
      this.error =
        "No se ha podido abrir la reserva. Verifica el enlace de tu correo o contacta con la casa.";
    }
    this.cd.markForCheck();
  }
  instructions: any;
  receipt: any;
  held = new Set<string>();
  heldDays = new Set<string>();
  private expiryTimer?: number;
  async loadInstructions() {
    try {
      this.instructions = await api("instructions", {
        token: location.hash.slice(1),
      });
    } catch {
      this.error =
        "Este enlace no es válido o la prerreserva ya no está pendiente.";
    }
    this.cd.markForCheck();
  }
  guestName = "";
  guestEmail = "";
  phone = "";
  method = "request";
  gatewayReady = false;
  mailReady = false;
  paymentResult = "";
  get canPay() {
    return (
      this.s.payments.enabled &&
      this.total > 0 &&
      (this.s.payments.card || this.s.payments.bizum)
    );
  }
  get stayName() {
    return this.s.stays.find((x: any) => x.mode === this.mode)?.name;
  }
  async paymentReturn() {
    const token = new URLSearchParams(location.search).get("pago");
    if (this.adminPage || !token || !/^[a-f0-9]{48}$/.test(token)) return;
    this.open("result");
    try {
      for (let attempt = 0; attempt < 10 && this.modal === "result"; attempt++) {
        this.paymentResult = (await api("payments/" + token)).status;
        this.cd.markForCheck();
        if (this.paymentResult !== "pending" || attempt === 9) break;
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
      await this.refresh();
    } catch {
      this.paymentResult = "unknown";
    }
    this.cd.markForCheck();
  }
  adminPage = location.pathname.replace(/\/$/, "") === "/admin";
  room: any;
  modal = "";
  error = "";
  saving = false;
  slide = 0;
  email = "";
  password = "";
  today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Madrid",
  }).format(new Date());
  month = new Date(this.today.slice(0, 7) + "-01T00:00Z");
  day = "";
  mode: Mode = "day";
  end = "";
  photo = 0;
  hour = 9;
  duration = 1;
  guests = 2;
  hours = Array.from({ length: 13 }, (_, i) => 9 + i);
  get photos() {
    return this.s.covers;
  }
  get destination() {
    return encodeURIComponent(this.s.destination);
  }
  map: any;
  get people() {
    return guestCounts(this.s.capacity);
  }
  constructor() {
    if (this.reservationPage) {
      this.loadReservation();
      return;
    }
    if (this.instructionsPage) {
      this.loadInstructions();
      return;
    }
    this.refresh().then(() => this.paymentReturn());
    setInterval(() => {
      if (!this.adminPage && !this.modal && this.s && this.photos.length > 1) {
        this.slide = (this.slide + 1) % this.photos.length;
        this.cd.markForCheck();
      }
    }, 5000);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.open("");
    });
  }
  async refresh() {
    try {
      const data = await api(this.adminPage ? "state?view=admin" : "state");
      this.s = data.site;
      this.gatewayReady = data.gatewayReady;
      this.mailReady = data.mailReady;
      if (!this.s.rentals[this.mode]) {
        this.mode = this.s.rentals.day ? "day" : "hour";
        this.day = "";
        this.end = "";
      }

      this.guests = Math.min(this.guests, this.s.capacity);
      this.map = this.safe.bypassSecurityTrustResourceUrl(
        "https://maps.google.com/maps?output=embed&q=" + this.destination,
      );
      this.user = data.user;

      this.busy = new Set<string>(data.busy);
      this.held = new Set<string>(data.held);
      this.heldDays = new Set(data.held.map((v: string) => v.slice(0, 10)));
      clearTimeout(this.expiryTimer);
      if (!this.adminPage && data.nextExpiry) {
        const delay = Math.max(
          1000,
          Math.min(86400000, Date.parse(data.nextExpiry) - Date.now() + 500),
        );
        this.expiryTimer = window.setTimeout(() => {
          if (this.modal === "calendar") this.refresh();
        }, delay);
      }
      this.occupied = new Set<string>(
        data.busy.map((v: string) => v.slice(0, 10)),
      );
      this.bookings = data.bookings;
      this.slide %= this.photos.length;
      document.title = this.s.name + " · " + this.s.location;
    } catch {
      this.error = "No se ha podido conectar con el servidor.";
    }
    this.cd.markForCheck();
  }
  openAvailability() {
    if (this.room.mode && this.room.mode !== this.mode) {
      this.mode = this.room.mode;
      this.day = this.end = "";
    }
    this.open("calendar");
  }
  open(m: string) {
    this.error = "";
    if (this.saving && this.modal === "checkout" && !m) return;
    if (this.modal === "success" || this.modal === "result") {
      this.day = "";
      this.end = "";
    }
    if (this.modal === "result") history.replaceState(null, "", "/");
    if (m === "checkout") this.method = "request";
    if (m === "calendar" && this.modal === "checkout")
      this.day = this.ready ? this.day : "";
    this.modal = m;
    document.querySelector("article")?.scrollTo(0, 0);
    if (m === "room") this.photo = 0;
    if (m === "calendar" && !this.saving) this.refresh();
    this.cd.markForCheck();

    document.body.style.overflow = m ? "hidden" : "";
  }
  async send(path: string, body: any, next: string) {
    if (this.saving) return;
    this.saving = true;
    this.error = "";
    try {
      const response = await api(path, body);
      if (path === "bookings") this.receipt = response;
      if (path === "bookings" && response.redirect) {
        location.assign(response.redirect);
        return;
      }
      await this.refresh();

      if (path === "bookings" && response.status === "prepaid") {
        this.paymentResult = response.status;
        this.open("result");
      } else {
        this.open(next);
      }
      this.password = "";
      if (path === "bookings") {
        this.guestName = "";
        this.guestEmail = "";
        this.phone = "";
      }
    } catch (e: any) {
      this.error = e.message;
      if (path === "bookings" && e.status === 409) {
        this.day = this.end = "";
        this.open("calendar");
        await this.refresh();
        this.error = e.message;
      }
    } finally {
      this.password = "";
      this.saving = false;
      this.cd.markForCheck();
    }
  }
  book(approved = false) {
    if (!this.ready || !this.guestName.trim()) return;
    const simulate = this.method !== "request" && !this.gatewayReady;
    if (simulate && !approved) {
      this.open("simulate");
      return;
    }
    this.send(
      "bookings",
      {
        guestName: this.guestName,
        email: this.guestEmail,
        phone: this.phone,
        method: this.method,
        simulate,
        day: this.day,
        end: this.end,
        mode: this.mode,
        hour: this.hour,
        duration: this.duration,
        guests: this.guests,
        total: this.total,
      },
      "success",
    );
  }

  md(n: number) {
    return (
      (n % 100) +
      " de " +
      new Date(2024, Math.floor(n / 100) - 1, 1).toLocaleString("es", {
        month: "long",
      })
    );
  }
  get range() {
    if (!this.day || !this.end || this.mode !== "day") return [];
    const count = 1 + (Date.parse(this.end) - Date.parse(this.day)) / 86400000;
    return Array.from({ length: count }, (_, i) =>
      iso(new Date(Date.parse(this.day) + i * 86400000)),
    );
  }

  get ready() {
    return this.mode === "hour"
      ? this.free(this.day)
      : !!this.end && this.range.every((d) => this.available(d));
  }
  get guestIndex() {
    return this.guests - Math.min(this.s.capacity, 2);
  }
  get cost() {
    return calculate(
      this.s,
      this.mode,
      this.guests,
      this.day,
      this.hour,
      this.mode === "hour" ? this.duration : this.range.length,
    );
  }
  get total() {
    return this.cost.total;
  }
  get monthName() {
    return this.month.toLocaleString("es", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  move(n: number) {
    this.month = new Date(
      Date.UTC(this.month.getUTCFullYear(), this.month.getUTCMonth() + n, 1),
    );
  }
  get days() {
    const d = new Date(this.month),
      result: string[] = [];
    for (let i = 0; i < (d.getUTCDay() + 6) % 7; i++) result.push("");
    while (d.getUTCMonth() === this.month.getUTCMonth()) {
      result.push(iso(d));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return result;
  }

  free(day: string, h = this.hour) {
    if (
      !day ||
      day < this.today ||
      h + this.duration > (new Date(day).getUTCDay() === 0 ? 21 : 22)
    )
      return false;
    if (
      day === this.today &&
      h <=
        Number(
          new Date().toLocaleString("es", {
            hour: "2-digit",
            hourCycle: "h23",
            timeZone: "Europe/Madrid",
          }),
        )
    )
      return false;
    for (let i = 0; i < this.duration; i++)
      if (this.busy.has(day + "T" + String(h + i).padStart(2, "0")))
        return false;
    return true;
  }
  available(d: string) {
    if (!d) return false;
    return this.mode === "day"
      ? d > this.today && !this.occupied.has(d)
      : this.hours.some((h) => this.free(d, h));
  }
  choose(d: string) {
    this.error = "";
    if (this.mode === "hour") {
      this.day = d;
      this.end = "";
      if (!this.free(d))
        this.hour = this.hours.find((h) => this.free(d, h)) ?? 9;
      return;
    }
    if (!this.day || this.end || d < this.day) {
      this.day = d;
      this.end = "";
      return;
    }
    if (Date.parse(d) - Date.parse(this.day) >= 366 * 86400000) {
      this.error = "Elige un máximo de 366 días.";
      return;
    }
    this.end = d;
    if (!this.ready) {
      this.end = "";
      this.day = d;
      this.error =
        "El rango incluye fechas ocupadas. Se ha iniciado una nueva selección.";
    }
  }
  format(d: string) {
    return new Date(d + "T00:00Z").toLocaleDateString("es", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
}

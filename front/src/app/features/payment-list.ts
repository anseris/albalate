import { Component, Input, output } from "@angular/core";
import { FormsModule } from "@angular/forms";
type Reservation = {
  _id: string;
  status?: string;
  simulation?: boolean;
  guestName?: string;
  email: string;
  phone?: string;
  day: string;
  end?: string;
  mode: string;
  hour: number;
  duration: number;
  guests: number;
  method?: string;
  paidAt?: string;
  total: number;
};
const defaults = () => ({
  search: "",
  state: "",
  method: "",
  from: "",
  to: "",
});
const money = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});
const localDay = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
});
@Component({
  selector: "payment-list",
  imports: [FormsModule],
  templateUrl: "./payment-list.html",
  styleUrl: "./payment-list.scss",
})
export class PaymentList {
  @Input() bookings: Reservation[] = [];
  show = output<string>();
  filters = defaults();
  clear() {
    this.filters = defaults();
  }
  euros(cents: number) {
    return money.format(cents / 100);
  }
  date(d: string) {
    return d.split("-").reverse().join("/");
  }
  paidDate(d: string) {
    return localDay.format(new Date(d));
  }
  get report() {
    const f = this.filters,
      query = f.search.toLocaleLowerCase("es").trim();
    let paid = 0,
      pending = 0;
    const rows = [];
    for (const b of this.bookings) {
      if (b.simulation || b.status === "simulated" || b.status === "expired") continue;
      const state =
        b.status === "cancelRequested" || b.status === "canceled" ? "Cancelada" :
        b.status === "confirmed" || b.status === "paid" || b.status === "prepaid"
          ? "Pagada"
          : b.status === "requested" || b.status === "pending"
            ? "Pendiente"
            : "Sin registro";
      const method =
        b.method === "card"
          ? "Tarjeta"
          : b.method === "bizum"
            ? "Bizum"
            : b.method === "request"
              ? "Manual"
              : "Sin indicar";
      const ref = b._id.slice(-8).toUpperCase();
      if (
        (f.state && state !== f.state) ||
        (f.method && method !== f.method) ||
        (f.from && b.day < f.from) ||
        (f.to && b.day > f.to)
      )
        continue;
      if (
        query &&
        ![ref, b.email, b.guestName, b.phone]
          .join(" ")
          .toLocaleLowerCase("es")
          .includes(query)
      )
        continue;
      const cents = Math.round(b.total * 100);
      if (state === "Pagada") paid += cents;
      if (state === "Pendiente") pending += cents;
      rows.push({ b, state, method, ref, cents });
    }
    return { rows, paid, pending };
  }
}

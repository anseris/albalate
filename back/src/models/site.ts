import { validRich } from "./rich.js";
import { durationsFor } from "./hourly.js";
import { calculate, capacityFor, checkIn, guestCounts, includes, stayHours, staySlots, type Pricing } from "./pricing.js";
const legacy = {
  name: "Casa Sierra",
  location: "Nueva Sierra, Albalate de Zorita",
  title: "Tu refugio en la sierra",
  subtitle:
    "Una casa entre pinos para disfrutar por horas o todo el fin de semana.",
  cover: "/casa.jpg",
  capacity: 8,
  email: "",
  phone: "",
  destination: "Nueva Sierra, Albalate de Zorita, Guadalajara",
  rooms: [
    {
      name: "Salón",
      image: "/0.jpg",
      description: "Chimenea, Smart TV, sofás, juegos de mesa",
    },
    {
      name: "Dormitorios",
      image: "/1.jpg",
      description: "Tres habitaciones, ropa de cama, armarios",
    },
    {
      name: "Cocina",
      image: "/2.jpg",
      description: "Horno, cafetera, lavavajillas, menaje",
    },
    {
      name: "Terraza y piscina",
      image: "/3.jpg",
      description: "Piscina privada, tumbonas, comedor exterior",
    },
    {
      name: "Baños",
      image: "/6.jpg",
      description: "Dos baños, ducha, toallas, secador",
    },
  ],
  places: [
    {
      name: "El entorno",
      image: "/4.jpg",
      description:
        "Senderos entre pinos y atardeceres junto al embalse de Bolarque.",
    },
    {
      name: "El pueblo",
      image: "/5.jpg",
      description:
        "Recorre las calles de Albalate de Zorita y descubre la arquitectura de la Alcarria.",
    },
    {
      name: "La urbanización",
      image: "/3.jpg",
      description:
        "Nueva Sierra es nuestro rincón para desconectar, pasear y disfrutar del aire libre.",
    },
  ],
  rates: [
    { name: "Temporada baja", start: 1, end: 5, hour: 25, weekend: 390 },
    { name: "Temporada alta", start: 6, end: 9, hour: 40, weekend: 590 },
    { name: "Temporada media", start: 10, end: 12, hour: 30, weekend: 450 },
  ],
};

type Entry = {
  name: string;
  description: string;
  images: string[];
  equipment?: string[];
  detail?: string;
};
type Stay = Entry & {
  mode: "day" | "hour";
  detail: string;
  included: string[];
  excluded: string[];
};
function defaultStays(): Stay[] {
  return [
    {
      mode: "day",
      name: "Alojamiento entero",
      description: "Toda la casa para tu grupo, desde una noche.",
      detail:
        "Elige las fechas de entrada y salida. Entrada a partir de las 17:00 y salida hasta las 12:00.",
      included: [
        "Uso exclusivo de la casa",
        "Dormitorios y zonas comunes",
        "Cocina equipada",
      ],
      excluded: ["Comidas y bebidas"],
      images: ["/casa.jpg", "/1.jpg", "/2.jpg"],
    },
    {
      mode: "hour",
      name: "Alojamiento por horas",
      description: "Un espacio para reunirte con los tuyos durante unas horas.",
      detail:
        "Elige la hora de llegada y la duración de tu estancia en el calendario. Puedes reservar varias horas consecutivas dentro del mismo día.",
      included: ["Salón y terraza", "Cocina equipada"],
      excluded: ["Pernoctación", "Comidas y bebidas"],
      images: ["/3.jpg", "/0.jpg", "/2.jpg"],
    },
  ];
}
export type Site = Omit<
  typeof legacy,
  "cover" | "rates" | "rooms" | "places"
> & {
  hourCapacity: number;
  cancellationMessage: string;
  cancellationPolicy: string;
  instructions: { days: number; bizum: string; iban: string; notes: string };
  payments: { enabled: boolean; card: boolean; bizum: boolean };
  rentals: Pricing["rentals"];
  holidays: string[];
  covers: string[];
  rates: Pricing["rates"];
  rooms: Entry[];
  places: Entry[];
  stays: Stay[];
} & Partial<
    Record<
      "roomsTitle" | "placesTitle" | "ratesTitle" | "contactTitle" | "footer",
      string
    >
  >;
const monthEnds = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const dates = monthEnds.flatMap((n, m) =>
  Array.from({ length: n }, (_, i) => (m + 1) * 100 + i + 1),
);
export function normalize(raw: any): Site {
  const { cover, rooms, places, rates, ...rest } = raw;
  const hourCapacity = raw.hourCapacity ?? raw.capacity;
  const entry = ({ image, ...item }: any) => ({
    ...item,
    images: item.images ?? [image],
  });
  return {
    ...rest,
    hourCapacity,
    cancellationMessage: raw.cancellationMessage ?? "Con cancelación gratuita",
    cancellationPolicy:
      raw.cancellationPolicy ??
      "Antes de reservar, consulta con el alojamiento los plazos de cancelación y las condiciones de reembolso. Para solicitar una cancelación, indica el nombre de la reserva y las fechas de la estancia.",
    stays: (raw.stays ?? defaultStays()).map((stay: Stay) => {
      if (stay.mode !== "day") return stay;
      const defaults = defaultStays()[0];
      return {
        ...stay,
        description: stay.description === "Toda la casa para tu grupo, desde un día completo." ? defaults.description : stay.description,
        detail: stay.detail === "Elige los días que quieras pasar en la casa. El primer y el último día de la selección se reservan completos." ? defaults.detail : stay.detail,
      };
    }),
    instructions: {
      days: 3,
      bizum: "000 000 000",
      iban: "ES00 0000 0000 0000 0000 0000",
      notes:
        "Indica la referencia de la prerreserva en el concepto del pago. Conserva el justificante.",
      ...raw.instructions,
    },
    payments: { enabled: false, card: false, bizum: false, ...raw.payments },
    rentals: { day: true, hour: true, ...raw.rentals },
    holidays: raw.holidays ?? [],
    covers: raw.covers ?? [cover],
    rooms: rooms.map((r: any) => ({
      ...entry(r),
      equipment:
        r.equipment ??
        r.description
          .split(",")
          .map((v: string) => v.trim())
          .filter(Boolean),
    })),
    places: places.map((r: any) => ({
      ...entry(r),
      detail: r.detail ?? r.description,
    })),
    rates: rates.map((r: any) => {
      if (r.day?.weekday) return r;
      const monthly = !r.days && r.daily === undefined;
      const daily = r.days?.[0] ?? r.daily ?? r.weekend / 2;
      const prices = (weekday: number, weekend: number, capacity = raw.capacity) => ({
        weekday: guestCounts(capacity).map(() => weekday),
        weekend: guestCounts(capacity).map(() => weekend),
      });
      return {
        name: r.name,
        start: monthly ? r.start * 100 + 1 : r.start,
        end: monthly ? r.end * 100 + monthEnds[r.end - 1] : r.end,
        day: prices(
          daily,
          r.weekend ? Math.round(r.weekend * 50) / 100 : daily,
        ),
        hour: prices(r.hour, r.specialHour ?? r.hour, hourCapacity),
        discounts: [],
      };
    }),
  };
}
export const initial = normalize(legacy);
export function valid(s: Site) {
  const str = (v: unknown) =>
    typeof v === "string" && v.trim().length > 0 && v.length <= 2000;
  const imgs = (a: string[]) =>
    Array.isArray(a) &&
    a.length > 0 &&
    a.every((v) => str(v) && /^(https:\/\/|\/[\w-])/.test(v));
  const price = (v: number) =>
    Number.isFinite(v) &&
    v > 0 &&
    v <= 100000 &&
    Math.abs(v * 100 - Math.round(v * 100)) < 1e-7;
  return (
    !!s &&
    [s.name, s.location, s.title, s.destination].every(str) &&
    validRich(s.subtitle) &&
    [s.roomsTitle, s.placesTitle, s.ratesTitle, s.contactTitle, s.footer].every(
      (v) => v === undefined || (typeof v === "string" && v.length <= 2000),
    ) &&
    Array.isArray(s.holidays) &&
    s.holidays.every(goodDate) &&
    imgs(s.covers) &&
    [s.capacity, s.hourCapacity].every(n => Number.isInteger(n) && n >= 1 && n <= 100) &&
    (s.email === "" ||
      (str(s.email) && /^[^\s@?]+@[^\s@?]+\.\w+$/.test(s.email))) &&
    (s.phone === "" || (str(s.phone) && /^\+?\d{9,15}$/.test(s.phone))) &&
    [s.rooms, s.places].every(
      (a) =>
        Array.isArray(a) &&
        a.length &&
        a.every(
          (r) => r && str(r.name) && imgs(r.images) && validRich(r.description),
        ),
    ) &&
    s.rooms.every(
      (r) => Array.isArray(r.equipment) && r.equipment.every(str),
    ) &&
    s.places.every((r) => validRich(r.detail)) &&
    Array.isArray(s.stays) &&
    s.stays.length === 2 &&
    s.stays.every(
      (r, i) =>
        r &&
        r.mode === (i === 0 ? "day" : "hour") &&
        str(r.name) &&
        validRich(r.description) &&
        validRich(r.detail) &&
        imgs(r.images) &&
        [r.included, r.excluded].every(
          (list) => Array.isArray(list) && list.every(str),
        ),
    ) &&
    str(s.cancellationMessage) &&
    s.cancellationMessage.length <= 100 &&
    validRich(s.cancellationPolicy, 4000) &&
    !!s.instructions &&
    Number.isInteger(s.instructions.days) &&
    s.instructions.days >= 1 &&
    s.instructions.days <= 365 &&
    str(s.instructions.bizum) &&
    str(s.instructions.iban) &&
    validRich(s.instructions.notes, 4000, true) &&
    !!s.payments &&
    [s.payments.enabled, s.payments.card, s.payments.bizum].every(
      (v) => typeof v === "boolean",
    ) &&
    !!s.rentals &&
    typeof s.rentals.day === "boolean" &&
    typeof s.rentals.hour === "boolean" &&
    (s.rentals.day || s.rentals.hour) &&
    Array.isArray(s.rates) &&
    s.rates.every(
      (r) =>
        r &&
        str(r.name) &&
        dates.includes(r.start) &&
        dates.includes(r.end) &&
        (["hour", "day"] as const).every((mode) =>
          ["weekday", "weekend"].every((k) => {
            const values = r[mode]?.[k as "weekday" | "weekend"];
            return (
              Array.isArray(values) &&
              values.length <= 100 &&
              (!s.rentals[mode] ||
                guestCounts(capacityFor(s, mode)).every((_, i) => price(values[i])))
            );
          }),
        ) &&
        Array.isArray(r.discounts) &&
        r.discounts.every(
          (t) =>
            t &&
            Number.isInteger(t.days) &&
            t.days >= 1 &&
            t.days <= 366 &&
            price(t.percent) &&
            t.percent <= 100,
        ) &&
        new Set(r.discounts.map((t) => t.days)).size === r.discounts.length,
    ) &&
    dates.every((d) => s.rates.filter((r) => includes(r, d)).length === 1)
  );
}
function goodDate(d: string) {
  return (
    typeof d === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  );
}
export function quote(
  s: Site,
  b: {
    day: string;
    end?: string;
    mode: string;
    hour: number;
    duration: number;
    guests: number;
  },
  now = new Date(),
) {
  const { day, mode, hour, duration, guests } = b;

  if (
    !goodDate(day) ||
    !Number.isInteger(guests) ||
    (mode !== "day" && mode !== "hour") ||
    !s.rentals[mode] ||
    guests < Math.min(2, capacityFor(s, mode)) ||
    guests > capacityFor(s, mode)
  )
    return;
  let end = day,
    start = 0,
    length = 0, units = 0;
  switch (mode) {
    case "day":
      if (!b.end || !goodDate(b.end) || b.end <= day) return;
      end = b.end;
      units = (Date.parse(end) - Date.parse(day)) / 86400000;
      if (units > 366) return;
      start = checkIn;
      length = stayHours(units);
      break;
    case "hour":
      if (!durationsFor(hour).includes(duration)) return;
      start = hour;
      length = duration;
      units = duration;
      break;
    default:
      return;
  }
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Madrid",
    dateStyle: "short",
    timeStyle: "short",
  }).format(now);
  const slots = staySlots(day, start, length);
  if (slots[0].replace("T", " ") + ":00" <= local) return;

  const { total } = calculate(s, mode, guests, day, start, units);
  return {
    slots,
    total,
    day,
    end,
    mode,
    hour: start,
    duration: length,
    guests,
  };
}

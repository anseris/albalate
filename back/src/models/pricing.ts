export type Mode = "day" | "hour";
export const checkIn = 17;
export const checkOut = 12;
export function stayHours(nights: number) {
  return nights * 24 + checkOut - checkIn;
}
export function staySlots(day: string, start: number, length: number) {
  const first = Date.parse(day) + start * 3600000;
  return Array.from({ length }, (_, i) =>
    new Date(first + i * 3600000).toISOString().slice(0, 13),
  );
}
export type Prices = { weekday: number[]; weekend: number[] };
export type Rate = {
  name: string;
  start: number;
  end: number;
  day: Prices;
  hour: Prices;
  discounts: { days: number; percent: number }[];
};
export type Pricing = {
  capacity: number;
  hourCapacity: number;
  holidays: string[];
  rates: Rate[];
  rentals: Record<Mode, boolean>;
};
export function includes(r: Rate, n: number) {
  return r.start <= r.end
    ? n >= r.start && n <= r.end
    : n >= r.start || n <= r.end;
}
export function capacityFor(s: Pick<Pricing, "capacity" | "hourCapacity">, mode: Mode) {
  return mode === "hour" ? s.hourCapacity : s.capacity;
}
export function guestCounts(capacity: number) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) return [];
  const first = Math.min(2, capacity);
  return Array.from(
    { length: Math.min(capacity, 100) - first + 1 },
    (_, i) => i + first,
  );
}
export function calculate(
  s: Pricing,
  mode: Mode,
  guests: number,
  day: string,
  hour: number,
  units: number,
) {
  const lines = new Map<
    string,
    {
      name: string;
      special: boolean;
      price: number;
      units: number;
      percent: number;
    }
  >();
  const index = guests - Math.min(2, capacityFor(s, mode));
  const hourly = mode === "hour";
  for (let i = 0; i < units; i++) {
    const date = new Date(Date.parse(day) + (hourly ? 0 : i) * 86400000);
    const d = date.toISOString().slice(0, 10);
    const rate = s.rates.find((r) =>
      includes(r, (date.getUTCMonth() + 1) * 100 + date.getUTCDate()),
    )!;
    const dow = date.getUTCDay();
    const special =
      dow === 6 ||
      dow === 0 ||
      (dow === 5 && (!hourly || hour + i >= 16)) ||
      s.holidays.includes(d);
    const price = rate[mode][special ? "weekend" : "weekday"][index];
    const percent = hourly
      ? 0
      : rate.discounts.reduce(
          (best, tier) =>
            tier.days <= units ? Math.max(best, tier.percent) : best,
          0,
        );
    const key = rate.start + "-" + special;
    const line = lines.get(key) ?? {
      name: rate.name,
      special,
      price,
      percent,
      units: 0,
    };
    line.units++;
    lines.set(key, line);
  }
  let cents = 0,
    discountBasis = 0;
  for (const line of lines.values()) {
    const amount = Math.round(line.price * 100) * line.units;
    cents += amount;
    discountBasis += amount * Math.round(line.percent * 100);
  }
  const discount = Math.round(discountBasis / 10000);
  return {
    lines: [...lines.values()],
    subtotal: cents / 100,
    discount: discount / 100,
    total: (cents - discount) / 100,
  };
}

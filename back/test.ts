import test from "node:test";
import assert from "node:assert/strict";
import { initial, quote, valid, normalize } from "./src/models/site.js";
import { richPrefix } from "./src/models/rich.js";
import { durationsFor, entryHours } from "./src/models/hourly.js";
test("entradas y duraciones hasta las 21:00 todos los días", () => {
  assert.deepEqual(entryHours, [9,10,11,12,13,14,15,16,17,18]);
  assert.deepEqual(durationsFor(9), [3,4,5,6,7,8,9,10,11,12]);
  assert.deepEqual(durationsFor(15), [3,4,5,6]);
  assert.deepEqual(durationsFor(18), [3]);
  assert.deepEqual(durationsFor(15, h => h === 19), [3,4]);
  assert.deepEqual(durationsFor(15, h => h === 17), []);
  for (const day of ["2030-01-04","2030-01-06","2030-01-07"]) {
    const book = (hour: number, duration: number) =>
      quote(initial, {day, mode:"hour", hour, duration, guests:2});
    assert.equal(book(9,12)?.slots.length,12);
    assert.equal(book(15,6)?.slots.at(-1),day+"T20");
    assert.ok(book(18,3));
    for (const [hour, duration] of [[8,3],[9,2],[9,13],[15,7],[19,3],[15,3.5]]) {
      assert.equal(book(hour,duration), undefined);
    }
  }
});
test("texto enriquecido con formato limitado y longitud visible", () => {
  const check = (html: string) => valid({ ...initial, subtitle: richPrefix + html });
  assert.ok(check("<p><strong>Casa</strong></p><ul><li>Piscina</li></ul>"));
  assert.ok(check("<p>" + "a".repeat(2000) + "</p>"));
  assert.ok(!check("<p>" + "a".repeat(2001) + "</p>"));
  assert.ok(!check("<p><br></p>"));
  assert.ok(!check('<p style="display:none">Texto</p>'));
});
test("condiciones de cancelación en páginas antiguas y editadas", () => {
  const { cancellationPolicy, cancellationMessage, ...old } = initial;
  assert.equal(normalize(old).cancellationMessage, "Con cancelación gratuita");
  assert.ok(valid({ ...old, cancellationPolicy, cancellationMessage: "Consulta las condiciones" }));
  assert.ok(!valid({ ...initial, cancellationMessage: " " }));
  assert.ok(!valid({ ...initial, cancellationMessage: "a".repeat(101) }));
  assert.equal(normalize(old).cancellationPolicy, cancellationPolicy);
  const edited = normalize({ ...old, cancellationPolicy: "Plazos\nReembolsos" });
  assert.equal(edited.cancellationPolicy, "Plazos\nReembolsos");
  assert.ok(valid(edited));
  assert.ok(!valid({ ...edited, cancellationPolicy: "  " }));
  assert.ok(!valid({ ...edited, cancellationPolicy: "a".repeat(4001) }));
});
test("temporadas completas sin solapamiento", () => {
  assert.ok(valid(initial));
  assert.ok(
    !valid({
      ...structuredClone(initial),
      rates: [...initial.rates, initial.rates[0]],
    }),
  );
});
test("aforo y precios independientes por modalidad", () => {
  const {hourCapacity, ...old} = initial;
  assert.equal(normalize(old).hourCapacity, old.capacity);
  const site = structuredClone(initial);
  site.capacity = 4;
  site.hourCapacity = 8;
  const stay = {day:"2030-01-05", end:"2030-01-06", hour:16, duration:3, guests:5};
  assert.ok(valid(site));
  assert.equal(quote(site, {...stay, mode:"day"}), undefined);
  assert.ok(quote(site, {...stay, mode:"hour"}));
  site.hourCapacity = 1;
  assert.ok(quote(site, {...stay, mode:"day", guests:4}));
  assert.equal(quote(site, {...stay, mode:"hour", guests:2}), undefined);
  assert.equal(quote(site, {...stay, mode:"hour", guests:1})?.total, 3 * site.rates[0].hour.weekend[0]);
  assert.ok(!valid({...site, hourCapacity: 9}));
  assert.ok(!valid({...site, hourCapacity: 0}));
  assert.ok(!valid({...site, capacity: 101}));
});
test("fin de semana y franjas horarias", () => {
  const b = {
    day: "2030-01-04",
    mode: "day",
    end: "2030-01-06",
    hour: 16,
    duration: 1,
    guests: 2,
  };
  const q = quote(initial, b)!;
  assert.equal(q.total, 390);
  assert.equal(q.slots.length, 43);
  assert.equal(q.slots[0], "2030-01-04T17");
  assert.equal(q.slots.at(-1), "2030-01-06T11");
  assert.ok(!q.slots.includes("2030-01-06T12"));
  assert.ok(q.slots.includes("2030-01-05T14"));
  assert.ok(!quote(initial, { ...b, day: "2030-01-06" }));
  assert.ok(!quote(initial, { ...b, guests: 10 }));
  const h = { ...b, mode: "hour", day: "2030-01-05", duration: 3 };
  assert.ok(q.slots.includes(quote(initial, h)!.slots[0]));
  assert.ok(
    !q.slots.includes(
      quote(initial, { ...h, day: "2030-01-06", hour: 17 })!.slots[0],
    ),
  );
  assert.ok(!quote(initial, { ...h, hour: 22 }));
});

test("tarifas por día, límites y cambio de año", () => {
  const site = normalize({
    ...structuredClone(initial),
    rates: [
      { name: "Alta", start: 615, end: 915, daily: 150, hour: 15 },
      { name: "Baja", start: 916, end: 614, daily: 95, hour: 9 },
    ],
  });
  assert.ok(valid(site));
  const b = {
    day: "2032-06-14",
    end: "2032-06-16",
    mode: "day",
    hour: 0,
    duration: 1,
    guests: 2,
  };
  assert.equal(quote(site, b)?.total, 245);
  assert.equal(quote(site, { ...b, day: "2032-06-15" })?.total, 150);
  assert.equal(
    quote(site, { ...b, day: "2031-12-31", end: "2032-01-02" })?.total,
    190,
  );
  assert.equal(
    quote(site, { ...b, day: "2032-02-29", end: "2032-03-01" })?.total,
    95,
  );
  assert.ok(!quote(site, { ...b, end: "2032-02-30" }));
});

test("precios por huéspedes, festivos y cambio de hora del viernes", () => {
  const site = normalize({
    ...structuredClone(initial),
    holidays: ["2030-01-07"],
    rates: [
      {
        name: "Anual",
        start: 101,
        end: 1231,
        weekend: 450,
        week: 1200,
        hour: 10,
        specialHour: 18,
        days: [12, 13, 14, 15, 16, 17, 18],
      },
    ],
  });
  assert.ok(valid(site));
  const b = {
    day: "2030-01-04",
    mode: "hour",
    hour: 15,
    duration: 3,
    guests: 2,
  };
  assert.equal(quote(site, b)?.total, 46);
  assert.equal(quote(site, { ...b, day: "2030-01-07" })?.total, 54);
  assert.equal(quote(site, { ...b, day: "2030-01-08" })?.total, 30);
  assert.equal(
    quote(site, { ...b, day: "2030-01-06", hour: 18 })?.total,
    54,
  );
  assert.ok(!quote(site, { ...b, day: "2030-01-06", hour: 21, duration: 1 }));

  assert.ok(!quote(site, { ...b, mode: "weekend" }));
  assert.ok(!quote(site, { ...b, mode: "week" }));
  assert.equal(
    quote(site, { ...b, mode: "day", end: "2030-01-06" })?.total,
    450,
  );
  const r = site.rates[0];
  r.day.weekend[1] = 100;
  r.day.weekday[1] = 60;
  r.hour.weekend[1] = 35;
  r.discounts = [
    { days: 3, percent: 10 },
    { days: 4, percent: 20 },
  ];
  const three = { ...b, guests: 3 };
  assert.equal(quote(site, three)?.total, 80);
  assert.equal(quote(site, {...three, mode:"day", end:"2030-01-05"})?.total, 100);
  assert.equal(quote(site, {...three, mode:"day", day:"2030-01-03", end:"2030-01-04"})?.total, 60);
  assert.equal(
    quote(site, { ...three, mode: "day", end: "2030-01-06" })?.total,
    200,
  );
  assert.equal(
    quote(site, { ...three, mode: "day", end: "2030-01-07" })?.total,
    270,
  );
  assert.ok(!quote(site, { ...b, guests: 1 }));
  site.rentals.hour = false;
  assert.ok(!quote(site, b));
  assert.ok(valid(site));
  site.rentals.day = false;
  assert.ok(!valid(site));
});
test("descuentos al cambiar de temporada", () => {
  const s = structuredClone(initial);
  s.rates[0].discounts = [{ days: 2, percent: 10 }];
  s.rates[1].discounts = [{ days: 2, percent: 5 }];
  assert.equal(
    quote(s, {
      day: "2030-05-31",
      end: "2030-06-02",
      mode: "day",
      guests: 2,
      hour: 0,
      duration: 1,
    })?.total,
    455.75,
  );
  s.rates[0].discounts[0].percent = 101;
  assert.ok(!valid(s));
});

test("tipos de estancia en páginas anteriores y validación", () => {
  const { stays, ...old } = initial;
  const site = normalize(old);
  assert.deepEqual(
    site.stays.map((r) => r.mode),
    ["day", "hour"],
  );
  assert.ok(valid(site));
  site.stays[1].included.push("");
  assert.ok(!valid(site));
  site.stays[1].included.pop();
  site.stays[0].images = [];
  assert.ok(!valid(site));
});

export const opening = 9;
const closing = 21;
export const minimumHours = 3;
const maximumHours = 12;

export const entryHours = Array.from(
  { length: closing - opening - minimumHours + 1 },
  (_, i) => opening + i,
);

export function durationsFor(entry: number, occupied?: (hour: number) => boolean) {
  if (!entryHours.includes(entry)) return [];
  const durations: number[] = [];
  for (let h = entry; h < Math.min(closing, entry + maximumHours); h++) {
    if (occupied?.(h)) break;
    const length = h - entry + 1;
    if (length >= minimumHours) durations.push(length);
  }
  return durations;
}

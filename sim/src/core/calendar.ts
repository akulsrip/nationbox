/**
 * Game calendar: proleptic Gregorian dates, advanced in whole days.
 * Dates are plain data so they serialise with the game state.
 */
export interface GameDate {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-31 */
  day: number;
}

export type TickLength = 'day' | 'week';

export const DAYS_PER_TICK: Record<TickLength, number> = { day: 1, week: 7 };

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function addDays(date: GameDate, days: number): GameDate {
  if (days < 0 || !Number.isInteger(days)) throw new Error(`addDays: invalid days ${days}`);
  let { year, month, day } = date;
  let remaining = days;
  while (remaining > 0) {
    const left = daysInMonth(year, month) - day;
    if (remaining <= left) {
      day += remaining;
      break;
    }
    remaining -= left + 1;
    day = 1;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return { year, month, day };
}

/** Date at a given tick, from the start date. */
export function dateAtTick(start: GameDate, tickLength: TickLength, tick: number): GameDate {
  return addDays(start, tick * DAYS_PER_TICK[tickLength]);
}

export function formatDate(date: GameDate): string {
  const mm = String(date.month).padStart(2, '0');
  const dd = String(date.day).padStart(2, '0');
  return `${date.year}-${mm}-${dd}`;
}

export function parseDate(text: string): GameDate {
  const match = /^(\d{1,4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new Error(`Invalid date "${text}", expected YYYY-MM-DD`);
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (date.month < 1 || date.month > 12 || date.day < 1) throw new Error(`Invalid date "${text}"`);
  if (date.day > daysInMonth(date.year, date.month)) throw new Error(`Invalid date "${text}"`);
  return date;
}

export function sameMonth(a: GameDate, b: GameDate): boolean {
  return a.year === b.year && a.month === b.month;
}

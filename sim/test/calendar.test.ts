import { describe, expect, it } from 'vitest';
import { addDays, dateAtTick, formatDate, isLeapYear, parseDate } from '../src';

describe('calendar', () => {
  it('knows leap years', () => {
    expect(isLeapYear(1948)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it('adds days across month and year boundaries', () => {
    expect(formatDate(addDays(parseDate('1946-01-31'), 1))).toBe('1946-02-01');
    expect(formatDate(addDays(parseDate('1946-12-31'), 1))).toBe('1947-01-01');
    expect(formatDate(addDays(parseDate('1948-02-28'), 1))).toBe('1948-02-29');
    expect(formatDate(addDays(parseDate('1946-01-01'), 365))).toBe('1947-01-01');
    expect(formatDate(addDays(parseDate('1948-01-01'), 366))).toBe('1949-01-01');
  });

  it('computes the date for a tick in day and week mode', () => {
    const start = parseDate('1946-01-01');
    expect(formatDate(dateAtTick(start, 'day', 31))).toBe('1946-02-01');
    expect(formatDate(dateAtTick(start, 'week', 52))).toBe('1946-12-31');
  });

  it('rejects invalid dates', () => {
    expect(() => parseDate('1946-02-30')).toThrow();
    expect(() => parseDate('nonsense')).toThrow();
  });
});

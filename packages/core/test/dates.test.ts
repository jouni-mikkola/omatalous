import { describe, expect, it } from "vitest";
import { addDays, daysInMonth, dayNumber, fromDayNumber, weekdayOf } from "../src/dates.ts";

describe("fromDayNumber and daysInMonth", () => {
  it("match Date for every day from 1900 to 2100 and the leap years between", () => {
    for (let n = dayNumber("1900-01-01"); n <= dayNumber("2100-12-31"); n++) {
      const iso = new Date(n * 86_400_000).toISOString().slice(0, 10);
      expect(fromDayNumber(n)).toBe(iso);
      expect(dayNumber(iso)).toBe(n);
      expect(daysInMonth(iso.slice(0, 7))).toBe(new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate());
    }
  });

  it("reads a day number with a fraction as its day and refuses a number that is no day", () => {
    expect(fromDayNumber(20_000.9)).toBe(fromDayNumber(20_000));
    expect(() => fromDayNumber(Number.NaN)).toThrow(RangeError);
  });
});

describe("weekdayOf", () => {
  it("handles days before the epoch", () => {
    expect(weekdayOf("1969-12-28")).toBe(6);
    expect(weekdayOf("1969-12-29")).toBe(0);
    expect(weekdayOf("1970-01-01")).toBe(3);
  });

  it("matches Date for every day 1960-1980", () => {
    for (let day = "1960-01-01"; day <= "1980-12-31"; day = addDays(day, 1)) {
      expect(weekdayOf(day)).toBe((new Date(day).getUTCDay() + 6) % 7);
    }
  });
});

import { describe, expect, it } from "vitest";
import { formatDate, formatGrams, formatINR, formatNumberIN, formatPct, todayIST } from "../format";
import { xirr } from "../xirr";

describe("Indian number format", () => {
  it("groups in lakhs and crores", () => {
    expect(formatNumberIN(117830)).toBe("1,17,830");
    expect(formatNumberIN(12345678)).toBe("1,23,45,678");
    expect(formatNumberIN(999)).toBe("999");
    expect(formatNumberIN(-0.4)).toBe("0");
  });

  it("formats rupees with sign", () => {
    expect(formatINR(1234.5, { decimals: 2 })).toBe("₹1,234.50");
    expect(formatINR(500, { signed: true })).toBe("+₹500");
    expect(formatINR(-500)).toBe("−₹500");
    expect(formatINR(-0.2)).toBe("₹0");
  });

  it("formats percent and grams", () => {
    expect(formatPct(2.345)).toBe("+2.3%");
    expect(formatPct(0)).toBe("0.0%");
    expect(formatPct(4649.6)).toBe("+4,649.6%");
    expect(formatGrams(9.36375)).toBe("9.364 g");
  });

  it("formats dates without shifting the day", () => {
    expect(formatDate("2027-01-01")).toBe("1 Jan 2027");
  });

  it("gives today's date in India", () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in India.
    expect(todayIST(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
  });
});

describe("XIRR", () => {
  it("is 10% for one year at +10%", () => {
    const r = xirr([{ date: "2026-01-01", amount: -100000 }, { date: "2027-01-01", amount: 110000 }]);
    expect(r!).toBeCloseTo(0.1, 4);
  });

  it("handles monthly SIP payments", () => {
    // 12 payments of 10,000 on the 1st, worth 1,30,000 a year after the first payment.
    const flows = Array.from({ length: 12 }, (_, i) => ({
      date: `2026-${String(i + 1).padStart(2, "0")}-01`, amount: -10000,
    }));
    flows.push({ date: "2027-01-01", amount: 130000 });
    const r = xirr(flows)!;
    // Known result for this cash flow pattern is about 15.6% a year.
    expect(r).toBeGreaterThan(0.15);
    expect(r).toBeLessThan(0.165);
  });

  it("handles losses", () => {
    const r = xirr([{ date: "2026-01-01", amount: -140000 }, { date: "2027-01-01", amount: 117830 }]);
    expect(r!).toBeCloseTo(-0.15836, 4);
  });

  it("returns null without both inflows and outflows", () => {
    expect(xirr([{ date: "2026-01-01", amount: -1 }])).toBeNull();
    expect(xirr([{ date: "2026-01-01", amount: -1 }, { date: "2027-01-01", amount: -1 }])).toBeNull();
  });
});

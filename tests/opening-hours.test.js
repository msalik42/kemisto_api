import test from "node:test";
import assert from "node:assert/strict";
import { openingHoursSchema } from "../src/utils/openingHours.js";
const schedule = () => ({
  timezone: "Asia/Kolkata",
  days: Array.from({ length: 7 }, (_, day) => ({
    day,
    status: "closed",
    periods: [],
  })),
});
const slot = (open, close, nextDay = false) => ({ open, close, nextDay });
test("Weekly hours support split shifts, 24-hour days and closed days", () => {
  const value = schedule();
  value.days[0] = {
    day: 0,
    status: "open",
    periods: [slot("09:00", "13:00"), slot("16:00", "21:00")],
  };
  value.days[1].status = "24hours";
  assert.equal(openingHoursSchema.safeParse(value).success, true);
});
test("Weekly hours require seven unique ordered days and IST", () => {
  const value = schedule();
  value.days[1].day = 0;
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  value.days[1].day = 1;
  value.timezone = "UTC";
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  assert.equal(
    openingHoursSchema.safeParse({ ...schedule(), days: [] }).success,
    false,
  );
});
test("Invalid times and overlapping lunch-break slots are rejected", () => {
  const value = schedule();
  value.days[0] = { day: 0, status: "open", periods: [slot("25:00", "13:00")] };
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  value.days[0].periods = [slot("09:00", "14:00"), slot("13:00", "21:00")];
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  value.days[0].periods = [slot("09:00", "09:00")];
  assert.equal(openingHoursSchema.safeParse(value).success, false);
});
test("Overnight hours require next-day selection and cannot overlap the next day", () => {
  const value = schedule();
  value.days[0] = { day: 0, status: "open", periods: [slot("21:00", "02:00")] };
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  value.days[0].periods[0].nextDay = true;
  assert.equal(openingHoursSchema.safeParse(value).success, true);
  value.days[1] = { day: 1, status: "open", periods: [slot("01:00", "08:00")] };
  assert.equal(openingHoursSchema.safeParse(value).success, false);
  value.days[1].periods[0].open = "02:00";
  assert.equal(openingHoursSchema.safeParse(value).success, true);
});
test("Sunday overnight hours cannot overlap Monday, including 24-hour days", () => {
  const value = schedule();
  value.days[6] = {
    day: 6,
    status: "open",
    periods: [slot("22:00", "02:00", true)],
  };
  assert.equal(openingHoursSchema.safeParse(value).success, true);
  value.days[0].status = "24hours";
  assert.equal(openingHoursSchema.safeParse(value).success, false);
});
test("Closed/24-hour days cannot contain periods and open days need a slot", () => {
  for (const status of ["closed", "24hours"]) {
    const value = schedule();
    value.days[0] = { day: 0, status, periods: [slot("09:00", "12:00")] };
    assert.equal(openingHoursSchema.safeParse(value).success, false);
  }
  const value = schedule();
  value.days[0].status = "open";
  assert.equal(openingHoursSchema.safeParse(value).success, false);
});

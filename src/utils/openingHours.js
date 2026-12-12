import { z } from "zod";
const time = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Select a valid time.");
const period = z
  .object({ open: time, close: time, nextDay: z.boolean().default(false) })
  .strict();
const minutes = (value) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
export const openingHoursSchema = z
  .object({
    timezone: z.literal("Asia/Kolkata"),
    days: z
      .array(
        z
          .object({
            day: z.number().int().min(0).max(6),
            status: z.enum(["open", "closed", "24hours"]),
            periods: z.array(period).max(3),
          })
          .strict(),
      )
      .length(7),
  })
  .strict()
  .superRefine((schedule, context) => {
    const intervals = [];
    const issue = (index, message) =>
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["days", index],
        message,
      });
    schedule.days.forEach((day, index) => {
      if (day.day !== index)
        issue(index, "Include each day once, Monday through Sunday.");
      if (day.status !== "open" && day.periods.length)
        issue(index, "Closed and 24-hour days must not have time slots.");
      if (day.status === "open" && !day.periods.length)
        issue(index, "Add at least one opening time.");
      if (day.status === "24hours")
        intervals.push({ start: index * 1440, end: (index + 1) * 1440, index });
      if (day.status !== "open") return;
      day.periods.forEach((slot) => {
        if (
          !/^\d{2}:\d{2}$/.test(slot.open) ||
          !/^\d{2}:\d{2}$/.test(slot.close)
        )
          return;
        const start = minutes(slot.open),
          end = minutes(slot.close);
        if ((!slot.nextDay && end <= start) || (slot.nextDay && end >= start)) {
          issue(
            index,
            "Closing time must follow opening time. For overnight hours select Next day; use Open 24 hours for a full day.",
          );
          return;
        }
        intervals.push({
          start: index * 1440 + start,
          end: index * 1440 + end + (slot.nextDay ? 1440 : 0),
          index,
        });
      });
    });
    const repeated = [
      ...intervals,
      ...intervals.map((slot) => ({
        ...slot,
        start: slot.start + 10080,
        end: slot.end + 10080,
      })),
    ].sort((a, b) => a.start - b.start);
    for (let i = 1; i < repeated.length; i++)
      if (repeated[i].start < repeated[i - 1].end)
        issue(
          repeated[i].index,
          "Opening times overlap. Check this day and the previous day's overnight hours.",
        );
  });

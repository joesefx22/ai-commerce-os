const CAIRO_TIMEZONE = "Africa/Cairo";

export interface CairoDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const cairoPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CAIRO_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function getCairoDateParts(date: Date = new Date()): CairoDateParts {
  const parts = cairoPartsFormatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const val = parts.find((p) => p.type === type)?.value;
    return val ? Number.parseInt(val, 10) : 0;
  };
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
    second: read("second"),
  };
}

export function getCairoHour(date: Date = new Date()): number {
  return getCairoDateParts(date).hour;
}

function cairoWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = new Date(wallAsUtcMs);

  // Two iterations converge to the exact UTC instant across Africa/Cairo EET/EEST (DST) transitions.
  for (let i = 0; i < 2; i++) {
    const p = getCairoDateParts(guess);
    const shownAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const offsetMs = shownAsUtcMs - guess.getTime();
    guess = new Date(wallAsUtcMs - offsetMs);
  }

  return guess;
}

export interface CairoScheduleSlot {
  iso: string;
  cairoDate: string;
  cairoTimeLabel: string;
}

export function getNextCairoSchedule(
  targetHour: number,
  targetMinute = 0,
  minLeadMs = 10 * 60 * 1000,
  now: Date = new Date()
): CairoScheduleSlot {
  const nowParts = getCairoDateParts(now);
  let targetYear = nowParts.year;
  let targetMonth = nowParts.month;
  let targetDay = nowParts.day;

  let candidate = cairoWallTimeToUtc(targetYear, targetMonth, targetDay, targetHour, targetMinute);

  if (candidate.getTime() <= now.getTime() + minLeadMs) {
    const nextCalendar = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay + 1));
    targetYear = nextCalendar.getUTCFullYear();
    targetMonth = nextCalendar.getUTCMonth() + 1;
    targetDay = nextCalendar.getUTCDate();
    candidate = cairoWallTimeToUtc(targetYear, targetMonth, targetDay, targetHour, targetMinute);
  }

  const pad2 = (n: number): string => String(n).padStart(2, "0");
  return {
    iso: candidate.toISOString(),
    cairoDate: `${targetYear}-${pad2(targetMonth)}-${pad2(targetDay)}`,
    cairoTimeLabel: `${pad2(targetHour)}:${pad2(targetMinute)}`,
  };
}

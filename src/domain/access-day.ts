export type AccessDayPerson = {
  personId: number;
  name: string;
  date: string;
  firstIn: string | null;
  lastOut: string | null;
  ins: number;
  outs: number;
  missingIn: boolean;
  missingOut: boolean;
};

export type AccessPassage = {
  at: string;
  minutes: number;
  direction: "in" | "out" | "unknown";
  door: string;
};

export type AccessSort = "attention" | "name" | "in" | "out";

export type StaffMatch = {
  userId: string;
  fullName: string;
  departmentId: string;
  departmentName: string;
};

export type AccessRow = AccessDayPerson & {
  match: "unique" | "ambiguous" | "none";
  staff: StaffMatch | null;
};

const emptyTime = (value: unknown) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export function normalizePersonName(value: string) {
  return value
    .toLocaleLowerCase("ru")
    .replaceAll("ё", "е")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseAccessDay(payload: unknown): AccessDayPerson[] {
  if (!payload || typeof payload !== "object") return [];
  const people = (payload as { people?: unknown }).people;
  if (!Array.isArray(people)) return [];
  return people.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.person_id !== "number" || typeof row.name !== "string") {
      return [];
    }
    return [
      {
        personId: row.person_id,
        name: row.name,
        date: typeof row.date === "string" ? row.date : "",
        firstIn: emptyTime(row.first_in),
        lastOut: emptyTime(row.last_out),
        ins: typeof row.ins === "number" ? row.ins : 0,
        outs: typeof row.outs === "number" ? row.outs : 0,
        missingIn: row.missing_in === true,
        missingOut: row.missing_out === true,
      },
    ];
  });
}

export function parsePassages(payload: unknown): AccessPassage[] {
  if (!payload || typeof payload !== "object") return [];
  const rows = (payload as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.at !== "string") return [];
    const clock = row.at.slice(11, 16);
    const [hours, minutes] = clock.split(":").map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return [];
    const direction =
      row.direction === "in" || row.direction === "out"
        ? row.direction
        : "unknown";
    return [
      {
        at: row.at,
        minutes: hours * 60 + minutes,
        direction,
        door: typeof row.door === "string" ? row.door : "",
      },
    ];
  });
}

export function matchStaff(
  people: AccessDayPerson[],
  staff: StaffMatch[],
): AccessRow[] {
  const byName = new Map<string, StaffMatch[]>();
  for (const person of staff) {
    const key = normalizePersonName(person.fullName);
    const current = byName.get(key) ?? [];
    current.push(person);
    byName.set(key, current);
  }
  return people.map((person) => {
    const found = byName.get(normalizePersonName(person.name)) ?? [];
    if (found.length === 1) {
      return { ...person, match: "unique", staff: found[0]! };
    }
    return {
      ...person,
      match: found.length > 1 ? "ambiguous" : "none",
      staff: null,
    };
  });
}

export function filterAccessRows(
  rows: AccessRow[],
  input: { query: string; departmentId: string },
) {
  const needle = normalizePersonName(input.query);
  return rows.filter((row) => {
    if (needle && !normalizePersonName(row.name).includes(needle)) return false;
    if (!input.departmentId) return true;
    return row.staff?.departmentId === input.departmentId;
  });
}

export function sortAccessRows(rows: AccessRow[], sort: AccessSort) {
  const copy = [...rows];
  const byName = (left: AccessRow, right: AccessRow) =>
    left.name.localeCompare(right.name, "ru");
  copy.sort((left, right) => {
    if (sort === "attention") {
      const byFlag =
        Number(right.missingOut) - Number(left.missingOut) ||
        Number(right.missingIn) - Number(left.missingIn);
      if (byFlag !== 0) return byFlag;
      const byIn = (left.firstIn ?? "99:99:99").localeCompare(
        right.firstIn ?? "99:99:99",
      );
      if (byIn !== 0) return byIn;
    }
    if (sort === "in") {
      const byIn = (left.firstIn ?? "99:99:99").localeCompare(
        right.firstIn ?? "99:99:99",
      );
      if (byIn !== 0) return byIn;
    }
    if (sort === "out") {
      const byOut = (right.lastOut ?? "").localeCompare(left.lastOut ?? "");
      if (byOut !== 0) return byOut;
    }
    return byName(left, right);
  });
  return copy;
}

export function accessStats(rows: AccessRow[]) {
  return {
    total: rows.length,
    missingOut: rows.filter((row) => row.missingOut).length,
    missingIn: rows.filter((row) => row.missingIn).length,
    matched: rows.filter((row) => row.match === "unique").length,
    unmatched: rows.filter((row) => row.match !== "unique").length,
  };
}

export function passageSpans(passages: AccessPassage[]) {
  const spans: Array<{ start: number; end: number }> = [];
  let open: number | null = null;
  for (const passage of [...passages].sort(
    (left, right) => left.minutes - right.minutes,
  )) {
    if (passage.direction === "in") open = passage.minutes;
    if (
      passage.direction === "out" &&
      open !== null &&
      passage.minutes >= open
    ) {
      spans.push({ start: open, end: passage.minutes });
      open = null;
    }
  }
  return spans;
}

export const ACCESS_DAY_START = 6 * 60;
export const ACCESS_DAY_END = 22 * 60;

export function accessPosition(minutes: number) {
  const span = ACCESS_DAY_END - ACCESS_DAY_START;
  const clamped = Math.min(ACCESS_DAY_END, Math.max(ACCESS_DAY_START, minutes));
  return ((clamped - ACCESS_DAY_START) / span) * 100;
}

export const FLICKER_MIN_EVENTS = 6;
export const FLICKER_MAX_PRESENCE_MINUTES = 180;

export function clockMinutes(value: string | null) {
  if (!value) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  return hours * 60 + minutes;
}

export function presenceMinutes(row: {
  firstIn: string | null;
  lastOut: string | null;
}) {
  const start = clockMinutes(row.firstIn);
  const end = clockMinutes(row.lastOut);
  if (start === null || end === null || end < start) return null;
  return end - start;
}

export function isClosedDay(row: AccessDayPerson) {
  return (
    row.firstIn !== null &&
    row.lastOut !== null &&
    !row.missingIn &&
    !row.missingOut
  );
}

export function isFlicker(row: AccessDayPerson) {
  const presence = presenceMinutes(row);
  return (
    presence !== null &&
    row.ins + row.outs >= FLICKER_MIN_EVENTS &&
    presence <= FLICKER_MAX_PRESENCE_MINUTES
  );
}

export function medianMinutes(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? null;
  const left = sorted[middle - 1];
  const right = sorted[middle];
  if (left === undefined || right === undefined) return null;
  return Math.round((left + right) / 2);
}

export function formatClock(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function arrivalBuckets(
  rows: Array<{ firstIn: string | null }>,
  start = ACCESS_DAY_START,
  end = ACCESS_DAY_END,
  step = 30,
) {
  const buckets: Array<{ label: string; count: number }> = [];
  for (let minutes = start; minutes < end; minutes += step) {
    buckets.push({ label: formatClock(minutes), count: 0 });
  }
  for (const row of rows) {
    const minutes = clockMinutes(row.firstIn);
    if (minutes === null || minutes < start || minutes >= end) continue;
    const index = Math.floor((minutes - start) / step);
    const bucket = buckets[index];
    if (bucket) bucket.count += 1;
  }
  return buckets;
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} мин`;
  if (rest === 0) return `${hours} ч`;
  return `${hours} ч ${rest} мин`;
}

export function splitAccessRows(rows: AccessRow[]) {
  return {
    queue: rows.filter((row) => row.match === "unique"),
    unmatched: rows.filter((row) => row.match !== "unique"),
  };
}

export function staffWithoutDayRow(staff: StaffMatch[], rows: AccessRow[]) {
  const seen = new Set(rows.map((row) => normalizePersonName(row.name)));
  return staff.filter(
    (person) => !seen.has(normalizePersonName(person.fullName)),
  );
}

export type DepartmentAccessStat = {
  departmentId: string;
  departmentName: string;
  staffCount: number;
  inSummary: number;
  onSite: number;
  openDays: number;
  closed: number;
  medianIn: number | null;
  medianOut: number | null;
};

export function departmentAccessStats(rows: AccessRow[], staff: StaffMatch[]) {
  const staffByDepartment = new Map<string, { name: string; count: number }>();
  for (const person of staff) {
    const current = staffByDepartment.get(person.departmentId) ?? {
      name: person.departmentName,
      count: 0,
    };
    current.count += 1;
    staffByDepartment.set(person.departmentId, current);
  }
  const grouped = new Map<string, AccessRow[]>();
  for (const row of rows) {
    if (row.match !== "unique" || !row.staff) continue;
    const current = grouped.get(row.staff.departmentId) ?? [];
    current.push(row);
    grouped.set(row.staff.departmentId, current);
  }
  const stats: DepartmentAccessStat[] = [];
  for (const departmentId of new Set([
    ...staffByDepartment.keys(),
    ...grouped.keys(),
  ])) {
    const people = grouped.get(departmentId) ?? [];
    const known = staffByDepartment.get(departmentId);
    const ins = people.flatMap((row) => {
      const minutes = clockMinutes(row.firstIn);
      return minutes === null ? [] : [minutes];
    });
    const outs = people.flatMap((row) => {
      const minutes = clockMinutes(row.lastOut);
      return minutes === null ? [] : [minutes];
    });
    stats.push({
      departmentId,
      departmentName: known?.name ?? people[0]?.staff?.departmentName ?? "",
      staffCount: known?.count ?? 0,
      inSummary: people.length,
      onSite: people.filter((row) => row.firstIn !== null && !row.missingIn)
        .length,
      openDays: people.filter((row) => row.missingOut).length,
      closed: people.filter((row) => isClosedDay(row)).length,
      medianIn: medianMinutes(ins),
      medianOut: medianMinutes(outs),
    });
  }
  stats.sort(
    (left, right) =>
      right.openDays - left.openDays ||
      left.departmentName.localeCompare(right.departmentName, "ru"),
  );
  return stats.filter((row) => row.staffCount > 0 || row.inSummary > 0);
}

export function compareAccessDays(today: AccessRow[], yesterday: AccessRow[]) {
  const todayMedian = medianMinutes(
    today.flatMap((row) => {
      const minutes = clockMinutes(row.firstIn);
      return minutes === null ? [] : [minutes];
    }),
  );
  const yesterdayMedian = medianMinutes(
    yesterday.flatMap((row) => {
      const minutes = clockMinutes(row.firstIn);
      return minutes === null ? [] : [minutes];
    }),
  );
  return {
    missingOutDelta:
      today.filter((row) => row.missingOut).length -
      yesterday.filter((row) => row.missingOut).length,
    medianInDelta:
      todayMedian === null || yesterdayMedian === null
        ? null
        : todayMedian - yesterdayMedian,
  };
}

export type PassageReport = {
  insideMinutes: number;
  outsideMinutes: number | null;
  pairs: number;
  openTail: boolean;
  unknown: number;
  doors: Array<{ door: string; count: number }>;
  firstDoor: string | null;
  lastDoor: string | null;
};

export function analyzePassages(passages: AccessPassage[]): PassageReport {
  const ordered = [...passages].sort(
    (left, right) =>
      left.minutes - right.minutes || left.at.localeCompare(right.at),
  );
  const spans = passageSpans(ordered);
  const insideMinutes = spans.reduce(
    (sum, span) => sum + (span.end - span.start),
    0,
  );
  const firstIn = ordered.find((passage) => passage.direction === "in") ?? null;
  const last = ordered.at(-1) ?? null;
  let outsideMinutes: number | null = null;
  if (firstIn && last) {
    outsideMinutes = Math.max(
      0,
      last.minutes - firstIn.minutes - insideMinutes,
    );
  }
  const doors = new Map<string, number>();
  for (const passage of ordered) {
    const door = passage.door || "Без двери";
    doors.set(door, (doors.get(door) ?? 0) + 1);
  }
  return {
    insideMinutes,
    outsideMinutes,
    pairs: spans.length,
    openTail: last?.direction === "in",
    unknown: ordered.filter((passage) => passage.direction === "unknown")
      .length,
    doors: [...doors.entries()]
      .map(([door, count]) => ({ door, count }))
      .sort(
        (left, right) =>
          right.count - left.count || left.door.localeCompare(right.door, "ru"),
      ),
    firstDoor: ordered[0]?.door || null,
    lastDoor: last?.door || null,
  };
}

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

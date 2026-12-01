import { describe, expect, it } from "vitest";
import {
  accessStats,
  filterAccessRows,
  matchStaff,
  parseAccessDay,
  parsePassages,
  passageSpans,
  sortAccessRows,
} from "@/domain/access-day";

const dayPayload = {
  people: [
    {
      person_id: 1,
      name: "Иванов Иван Иванович",
      date: "2026-11-16",
      first_in: "09:10:00",
      last_out: "",
      ins: 1,
      outs: 0,
      missing_in: false,
      missing_out: true,
    },
    {
      person_id: 2,
      name: "Петрова Анна",
      date: "2026-11-16",
      first_in: "08:00:00",
      last_out: "17:00:00",
      ins: 1,
      outs: 1,
      missing_in: false,
      missing_out: false,
    },
  ],
};

describe("access day", () => {
  it("reads the day summary and drops empty times", () => {
    const [first] = parseAccessDay(dayPayload);
    expect(first).toMatchObject({
      personId: 1,
      firstIn: "09:10:00",
      lastOut: null,
      missingOut: true,
    });
  });

  it("matches one staff card and keeps an unknown passage visible", () => {
    const rows = matchStaff(parseAccessDay(dayPayload), [
      {
        userId: "u1",
        fullName: "Иванов Иван Иванович",
        departmentId: "it",
        departmentName: "ИТ",
      },
    ]);
    expect(rows[0]).toMatchObject({ match: "unique", staff: { userId: "u1" } });
    expect(rows[1]?.match).toBe("none");
    expect(
      filterAccessRows(rows, { query: "", departmentId: "it" }),
    ).toHaveLength(1);
  });

  it("puts a missing exit ahead of a complete day", () => {
    const rows = matchStaff(parseAccessDay(dayPayload), []);
    expect(
      sortAccessRows(rows, "attention").map((row) => row.personId),
    ).toEqual([1, 2]);
    expect(accessStats(rows)).toMatchObject({
      total: 2,
      missingOut: 1,
      matched: 0,
      unmatched: 2,
    });
  });

  it("pairs an entrance with the following exit", () => {
    const passages = parsePassages({
      rows: [
        {
          at: "2026-11-16T09:15:00",
          direction: "in",
          door: "Турникет",
        },
        {
          at: "2026-11-16T18:11:00",
          direction: "out",
          door: "Турникет",
        },
      ],
    });
    expect(passageSpans(passages)).toEqual([
      { start: 9 * 60 + 15, end: 18 * 60 + 11 },
    ]);
  });
});

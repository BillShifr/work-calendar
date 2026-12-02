import { describe, expect, it } from "vitest";
import {
  accessStats,
  analyzePassages,
  compareAccessDays,
  departmentAccessStats,
  filterAccessRows,
  arrivalBuckets,
  isFlicker,
  matchStaff,
  parseAccessDay,
  parsePassages,
  passageSpans,
  presenceMinutes,
  sortAccessRows,
  splitAccessRows,
  staffWithoutDayRow,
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

  it("measures a closed span and keeps an open tail without a duration", () => {
    const rows = matchStaff(parseAccessDay(dayPayload), [
      {
        userId: "u2",
        fullName: "Петрова Анна",
        departmentId: "hr",
        departmentName: "Кадры",
      },
    ]);
    expect(presenceMinutes(rows[1]!)).toBe(9 * 60);
    expect(presenceMinutes(rows[0]!)).toBeNull();
    expect(splitAccessRows(rows).queue.map((row) => row.personId)).toEqual([2]);
    expect(splitAccessRows(rows).unmatched).toHaveLength(1);
    const report = analyzePassages(
      parsePassages({
        rows: [
          { at: "2026-11-16T08:00:00", direction: "in", door: "Турникет" },
          { at: "2026-11-16T12:00:00", direction: "out", door: "Турникет" },
          { at: "2026-11-16T13:00:00", direction: "in", door: "КПП" },
        ],
      }),
    );
    expect(report).toMatchObject({
      insideMinutes: 4 * 60,
      outsideMinutes: 60,
      pairs: 1,
      openTail: true,
      unknown: 0,
      firstDoor: "Турникет",
      lastDoor: "КПП",
    });
  });

  it("compares departments and yesterday without inventing a missing median", () => {
    const staff = [
      {
        userId: "u2",
        fullName: "Петрова Анна",
        departmentId: "hr",
        departmentName: "Кадры",
      },
      {
        userId: "u3",
        fullName: "Сидоров",
        departmentId: "hr",
        departmentName: "Кадры",
      },
    ];
    const today = matchStaff(parseAccessDay(dayPayload), staff);
    const [department] = departmentAccessStats(today, staff);
    expect(department).toMatchObject({
      departmentName: "Кадры",
      staffCount: 2,
      inSummary: 1,
      onSite: 1,
      openDays: 0,
      closed: 1,
      medianIn: 8 * 60,
    });
    expect(
      staffWithoutDayRow(staff, today).map((person) => person.userId),
    ).toEqual(["u3"]);
    expect(
      compareAccessDays(today, [
        {
          ...today[1]!,
          missingOut: true,
          firstIn: null,
        },
      ]).missingOutDelta,
    ).toBe(0);
    expect(
      compareAccessDays(today, [{ ...today[1]!, firstIn: null }]).medianInDelta,
    ).toBeNull();
    expect(
      arrivalBuckets([
        { firstIn: "08:10:00" },
        { firstIn: "08:40:00" },
        { firstIn: null },
      ]).find((bucket) => bucket.label === "08:00")?.count,
    ).toBe(1);
    expect(
      arrivalBuckets([{ firstIn: "08:40:00" }]).find(
        (bucket) => bucket.label === "08:30",
      )?.count,
    ).toBe(1);
    expect(
      isFlicker({
        ...today[1]!,
        ins: 4,
        outs: 2,
        firstIn: "08:00:00",
        lastOut: "09:00:00",
      }),
    ).toBe(true);
  });
});

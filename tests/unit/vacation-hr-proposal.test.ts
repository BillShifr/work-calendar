import { describe, expect, it } from "vitest";
import {
  employeeBaselineFromCurrentPeriods,
  employeeBaselineFromRevisionSnapshot,
  mergeHrProposalPeriods,
} from "@/domain/vacation-hr-proposal";
import {
  employeeMayRespondToHrProposalWithoutEntryWindow,
  vacationStatusLabels,
} from "@/domain/vacation-status-labels";

describe("vacation HR proposal merge", () => {
  it("marks only changed periods as HR when proposing from submitted plan", () => {
    const baseline = [
      { id: "a", startsOn: "2027-02-24", endsOn: "2027-02-26" },
      { id: "b", startsOn: "2027-04-12", endsOn: "2027-04-16" },
    ];
    const merged = mergeHrProposalPeriods(baseline, [
      { id: "a", startsOn: "2027-02-24", endsOn: "2027-02-26" },
      { id: "c", startsOn: "2027-05-11", endsOn: "2027-05-22" },
    ]);
    expect(merged.map((period) => period.source)).toEqual(["employee", "hr"]);
  });

  it("restores employee baseline from revision snapshot on repeat HR edit", () => {
    const snapshot = {
      employeePeriods: [{ startsOn: "2027-07-05", endsOn: "2027-07-20" }],
      periods: [{ startsOn: "2027-07-05", endsOn: "2027-07-12", source: "hr" }],
    };
    expect(employeeBaselineFromRevisionSnapshot(snapshot)?.[0]?.startsOn).toBe(
      "2027-07-05",
    );
  });

  it("allows employee response to HR proposal when entry window is closed", () => {
    expect(
      employeeMayRespondToHrProposalWithoutEntryWindow("hr_proposed"),
    ).toBe(true);
    expect(employeeMayRespondToHrProposalWithoutEntryWindow("draft")).toBe(
      false,
    );
  });

  it("labels counter-proposal destination status clearly", () => {
    expect(vacationStatusLabels.submitted).toContain("кадровик");
  });

  it("reads employee periods from approved plan state", () => {
    const baseline = employeeBaselineFromCurrentPeriods(
      [
        {
          id: "1",
          startsOn: "2027-01-10",
          endsOn: "2027-01-20",
          source: "employee",
        },
      ],
      "approved",
    );
    expect(baseline).toHaveLength(1);
  });
});

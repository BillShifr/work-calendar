import type { DatePeriod } from "./vacation";

export type VacationPeriodDraft = Pick<
  DatePeriod,
  "id" | "startsOn" | "endsOn"
>;

export type StoredVacationPeriod = VacationPeriodDraft & {
  source: string;
};

export function periodSignature(period: {
  startsOn: string;
  endsOn: string;
}): string {
  return `${period.startsOn}:${period.endsOn}`;
}

function isEmployeeSource(source: string): boolean {
  return source === "employee" || source === "department_head";
}

export function employeeBaselineFromCurrentPeriods(
  before: StoredVacationPeriod[],
  planStatus: string,
): VacationPeriodDraft[] {
  if (planStatus === "hr_proposed") {
    const employeeOnly = before.filter((period) =>
      isEmployeeSource(period.source),
    );
    if (employeeOnly.length) {
      return employeeOnly.map(({ startsOn, endsOn }) => ({
        id: periodSignature({ startsOn, endsOn }),
        startsOn,
        endsOn,
      }));
    }
    return [];
  }
  return before
    .filter((period) => isEmployeeSource(period.source))
    .map(({ startsOn, endsOn }) => ({
      id: periodSignature({ startsOn, endsOn }),
      startsOn,
      endsOn,
    }));
}

export type VacationRevisionSnapshot = {
  periods?: Array<VacationPeriodDraft & { source?: string }>;
  employeePeriods?: VacationPeriodDraft[];
};

export function employeeBaselineFromRevisionSnapshot(
  snapshot: unknown,
): VacationPeriodDraft[] | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const typed = snapshot as VacationRevisionSnapshot;
  if (Array.isArray(typed.employeePeriods) && typed.employeePeriods.length) {
    return typed.employeePeriods.map((period) => ({
      id: period.id ?? periodSignature(period),
      startsOn: period.startsOn,
      endsOn: period.endsOn,
    }));
  }
  if (!Array.isArray(typed.periods) || !typed.periods.length) return null;
  return typed.periods.map((period) => ({
    id: period.id ?? periodSignature(period),
    startsOn: period.startsOn,
    endsOn: period.endsOn,
  }));
}

export function mergeHrProposalPeriods(
  employeeBaseline: VacationPeriodDraft[],
  proposed: VacationPeriodDraft[],
): DatePeriod[] {
  const unchanged = new Set(
    employeeBaseline.map((period) => periodSignature(period)),
  );
  return proposed.map((period) => ({
    ...period,
    source: unchanged.has(periodSignature(period)) ? "employee" : "hr",
  }));
}

export const hrEditableVacationStatuses = [
  "submitted",
  "reopened",
  "hr_proposed",
  "approved",
] as const;

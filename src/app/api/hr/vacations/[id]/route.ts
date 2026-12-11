import { and, desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import {
  approvalEvents,
  auditEvents,
  revisions,
  vacationPeriods,
  vacationPlans,
} from "@/db/schema";
import {
  assertVacationAllowance,
  periodsOverlap,
  totalPeriodDays,
} from "@/domain/vacation";
import {
  employeeBaselineFromCurrentPeriods,
  employeeBaselineFromRevisionSnapshot,
  hrEditableVacationStatuses,
  mergeHrProposalPeriods,
} from "@/domain/vacation-hr-proposal";
import { requireHr } from "@/lib/auth";

const periodSchema = z.object({
  id: z.string().min(1),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
  source: z.enum(["employee", "hr"]).optional(),
});
const bodySchema = z.object({
  year: z.number().int(),
  version: z.number().int().positive(),
  reason: z.string().trim().min(3).max(1000),
  periods: z.array(periodSchema).max(12),
});

type VacationPeriodRow = {
  id: string;
  startsOn: string;
  endsOn: string;
  source: string;
};

async function resolveEmployeeBaseline(
  tx: Pick<typeof db, "select">,
  planId: string,
  planStatus: (typeof hrEditableVacationStatuses)[number],
  before: VacationPeriodRow[],
) {
  const baseline = employeeBaselineFromCurrentPeriods(
    before.map((period) => ({
      id: period.id,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      source: period.source,
    })),
    planStatus,
  );
  if (baseline.length) return baseline;
  const revisionsRows = await tx
    .select({ snapshot: revisions.snapshot })
    .from(revisions)
    .where(
      and(
        eq(revisions.aggregateType, "vacation_plan"),
        eq(revisions.aggregateId, planId),
      ),
    )
    .orderBy(desc(revisions.version))
    .limit(8);
  for (const row of revisionsRows) {
    const fromRevision = employeeBaselineFromRevisionSnapshot(row.snapshot);
    if (fromRevision?.length) return fromRevision;
  }
  if (planStatus === "approved") {
    return before.map((period) => ({
      id: period.id,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
    }));
  }
  return baseline;
}

export async function PUT(
  request: Request,
  context: RouteContext<"/api/hr/vacations/[id]">,
) {
  const actor = await requireHr();
  const { id } = await context.params;
  const parsed = bodySchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: "Укажите причину и проверьте периоды" },
      { status: 400 },
    );
  const { periods, reason, version } = parsed.data;
  const overlap = periods.some(
    (period, index) =>
      period.endsOn < period.startsOn ||
      periods.some(
        (candidate, candidateIndex) =>
          index !== candidateIndex && periodsOverlap(period, candidate),
      ),
  );
  if (overlap)
    return NextResponse.json(
      { error: "Периоды не должны пересекаться" },
      { status: 400 },
    );
  try {
    const result = await db.transaction(async (tx) => {
      const rows = await tx.execute<{
        id: string;
        version: number;
        status: (typeof hrEditableVacationStatuses)[number];
        allowanceDays: number;
      }>(
        sql`SELECT id, version, status, allowance_days AS "allowanceDays" FROM vacation_plans WHERE id=${id} AND organization_id=${actor.organizationId} FOR UPDATE`,
      );
      const plan = rows[0];
      if (!plan) throw new Error("NOT_FOUND");
      if (plan.version !== version) throw new Error("VERSION_CONFLICT");
      if (!hrEditableVacationStatuses.includes(plan.status))
        throw new Error("READ_ONLY");
      assertVacationAllowance(periods, plan.allowanceDays);

      const before = await tx
        .select()
        .from(vacationPeriods)
        .where(eq(vacationPeriods.planId, id));

      const employeeBaseline = await resolveEmployeeBaseline(
        tx,
        id,
        plan.status,
        before,
      );
      const merged = mergeHrProposalPeriods(employeeBaseline, periods);
      await tx.delete(vacationPeriods).where(eq(vacationPeriods.planId, id));
      if (merged.length)
        await tx.insert(vacationPeriods).values(
          merged.map((period) => ({
            planId: id,
            startsOn: period.startsOn,
            endsOn: period.endsOn,
            source:
              period.source === "hr" ? ("hr" as const) : ("employee" as const),
          })),
        );
      const nextVersion = version + 1;
      await tx
        .update(vacationPlans)
        .set({
          status: "hr_proposed",
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(
          and(eq(vacationPlans.id, id), eq(vacationPlans.version, version)),
        );
      const snapshot = {
        periods: merged,
        employeePeriods: employeeBaseline,
        totalDays: totalPeriodDays(merged),
      };
      await tx.insert(revisions).values({
        aggregateType: "vacation_plan",
        aggregateId: id,
        version: nextVersion,
        actorId: actor.id,
        actorRole: actor.role,
        reason,
        snapshot,
      });
      await tx.insert(approvalEvents).values({
        aggregateType: "vacation_plan",
        aggregateId: id,
        fromStatus: plan.status,
        toStatus: "hr_proposed",
        actorId: actor.id,
        comment: reason,
      });
      await tx.insert(auditEvents).values({
        organizationId: actor.organizationId,
        actorId: actor.id,
        action: "vacation.hr_proposed",
        objectType: "vacation_plan",
        objectId: id,
        metadata: { version: nextVersion },
      });
      return {
        version: nextVersion,
        status: "hr_proposed",
        periods: merged,
      };
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json(
      {
        error:
          message === "VERSION_CONFLICT"
            ? "План изменился. Обновите страницу."
            : message === "ALLOWANCE_EXCEEDED"
              ? "Количество дней превышает доступный лимит"
              : message === "NOT_FOUND"
                ? "План не найден"
                : "План сейчас нельзя редактировать",
      },
      { status: message === "NOT_FOUND" ? 404 : 409 },
    );
  }
}

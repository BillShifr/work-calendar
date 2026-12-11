import { and, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PlanActivityLog } from "@/components/PlanActivityLog";
import { VacationMatrix } from "@/components/VacationMatrix";
import { db } from "@/db/client";
import {
  approvalEvents,
  revisions,
  users,
  vacationPeriods,
  vacationPlans,
} from "@/db/schema";
import { vacationStatusLabels } from "@/domain/vacation-status-labels";
import { requireHr } from "@/lib/auth";

export default async function HrVacationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireHr();
  const { id } = await params;
  const [plan] = await db
    .select({
      id: vacationPlans.id,
      organizationId: vacationPlans.organizationId,
      year: vacationPlans.year,
      version: vacationPlans.version,
      status: vacationPlans.status,
      allowanceDays: vacationPlans.allowanceDays,
      fullName: users.fullName,
    })
    .from(vacationPlans)
    .innerJoin(users, eq(users.id, vacationPlans.userId))
    .where(
      and(
        eq(vacationPlans.id, id),
        eq(vacationPlans.organizationId, actor.organizationId),
      ),
    )
    .limit(1);
  if (!plan) notFound();
  if (plan.status === "manager_review") notFound();
  const [rows, history, revisionRows] = await Promise.all([
    db.select().from(vacationPeriods).where(eq(vacationPeriods.planId, id)),
    db
      .select({
        id: approvalEvents.id,
        fromStatus: approvalEvents.fromStatus,
        toStatus: approvalEvents.toStatus,
        comment: approvalEvents.comment,
        createdAt: approvalEvents.createdAt,
        actorName: users.fullName,
      })
      .from(approvalEvents)
      .innerJoin(users, eq(users.id, approvalEvents.actorId))
      .where(
        and(
          eq(approvalEvents.aggregateType, "vacation_plan"),
          eq(approvalEvents.aggregateId, id),
        ),
      )
      .orderBy(desc(approvalEvents.createdAt))
      .limit(30),
    db
      .select({
        id: revisions.id,
        version: revisions.version,
        actorRole: revisions.actorRole,
        reason: revisions.reason,
        snapshot: revisions.snapshot,
        createdAt: revisions.createdAt,
        actorName: users.fullName,
      })
      .from(revisions)
      .innerJoin(users, eq(users.id, revisions.actorId))
      .where(
        and(
          eq(revisions.aggregateType, "vacation_plan"),
          eq(revisions.aggregateId, id),
        ),
      )
      .orderBy(desc(revisions.version))
      .limit(30),
  ]);
  const periods = rows.map((period) => ({
    id: period.id,
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    source: (period.source === "hr" || period.source === "hr_lead"
      ? "hr"
      : "employee") as "hr" | "employee",
  }));
  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <p className="eyebrow">Проверка отпуска · {plan.year}</p>
          <h1>{plan.fullName}</h1>
        </div>
        <span className="statusPill">
          {vacationStatusLabels[plan.status] ?? plan.status}
        </span>
      </header>
      <VacationMatrix initial={{ ...plan, periods }} mode="hr" />
      <PlanActivityLog
        events={history}
        revisions={revisionRows}
        statusLabels={vacationStatusLabels}
        emptyLabel="По плану ещё не было смен статуса."
      />
    </AppShell>
  );
}

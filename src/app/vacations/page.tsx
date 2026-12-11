import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { VacationMatrix } from "@/components/VacationMatrix";
import { getVacationPlan } from "@/domain/vacation-service";
import {
  employeeVacationStatusHint,
  vacationStatusLabels,
} from "@/domain/vacation-status-labels";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Планирование отпусков" };
export default async function VacationsPage() {
  const user = await requireUser();
  const nextYear = new Date().getFullYear() + 1;
  const plan = await getVacationPlan(user, nextYear);
  return (
    <AppShell>
      <header className="pageHeader">
        <h1>Отпуска</h1>
        <span className="statusPill">
          {vacationStatusLabels[plan.status] ?? plan.status} ·{" "}
          {plan.allowanceDays} дней
        </span>
      </header>
      {employeeVacationStatusHint(plan.status) ? (
        <p className="lead">{employeeVacationStatusHint(plan.status)}</p>
      ) : null}
      <VacationMatrix
        initial={plan}
        directApprove={["hr", "hr_lead"].includes(user.role)}
      />
    </AppShell>
  );
}

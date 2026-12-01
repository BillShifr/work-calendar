import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { departmentAssignments, departments, users } from "@/db/schema";
import {
  parseAccessDay,
  parsePassages,
  type AccessPassage,
  type AccessSort,
  type StaffMatch,
} from "./access-day";
import { orionGet } from "./orion-client";

export async function loadAccessStaff(organizationId: string) {
  const rows = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      departmentId: departments.id,
      departmentName: departments.name,
    })
    .from(users)
    .innerJoin(
      departmentAssignments,
      and(
        eq(departmentAssignments.userId, users.id),
        isNull(departmentAssignments.validTo),
      ),
    )
    .innerJoin(
      departments,
      eq(departments.id, departmentAssignments.departmentId),
    )
    .where(
      and(eq(users.organizationId, organizationId), eq(users.isActive, true)),
    );
  const staff: StaffMatch[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.userId)) continue;
    seen.add(row.userId);
    staff.push(row);
  }
  return staff;
}

export async function loadAccessDepartments(organizationId: string) {
  return db
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(
      and(
        eq(departments.organizationId, organizationId),
        eq(departments.isActive, true),
      ),
    )
    .orderBy(departments.name);
}

export async function loadAccessDay(date: string) {
  const search = new URLSearchParams({ date });
  return parseAccessDay(await orionGet("/v1/day", search));
}

export async function loadAccessPassages(
  personId: number,
  date: string,
): Promise<{ passages: AccessPassage[]; truncated: boolean }> {
  const search = new URLSearchParams({
    from: date,
    to: date,
    person_id: String(personId),
  });
  const payload = await orionGet("/v1/passages", search);
  const truncated =
    Boolean(payload) &&
    typeof payload === "object" &&
    (payload as { truncated?: unknown }).truncated === true;
  return { passages: parsePassages(payload), truncated };
}

export function parseAccessSort(value: string | undefined): AccessSort {
  if (value === "name" || value === "in" || value === "out") return value;
  return "attention";
}

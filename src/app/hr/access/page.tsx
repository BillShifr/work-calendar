import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import {
  accessPosition,
  accessStats,
  filterAccessRows,
  matchStaff,
  passageSpans,
  sortAccessRows,
  type AccessSort,
} from "@/domain/access-day";
import {
  loadAccessDay,
  loadAccessDepartments,
  loadAccessPassages,
  loadAccessStaff,
  parseAccessSort,
} from "@/domain/access-service";
import { OrionRequestError } from "@/domain/orion-client";
import { requireHr } from "@/lib/auth";
import styles from "./access.module.css";

export const metadata: Metadata = { title: "Проходы" };

const sorts: Array<{ id: AccessSort; label: string }> = [
  { id: "attention", label: "Сначала без выхода" },
  { id: "name", label: "По фамилии" },
  { id: "in", label: "По входу" },
  { id: "out", label: "По выходу" },
];

function todayInOffice() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yekaterinburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function shiftDate(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + days));
  return next.toISOString().slice(0, 10);
}

function clock(value: string | null) {
  return value ? value.slice(0, 5) : "—";
}

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{
    date?: string;
    q?: string;
    sort?: string;
    department?: string;
    person?: string;
  }>;
}) {
  const actor = await requireHr();
  const params = await searchParams;
  const date =
    params.date && isIsoDate(params.date) ? params.date : todayInOffice();
  const query = params.q?.trim() ?? "";
  const sort = parseAccessSort(params.sort);
  const departmentId = params.department ?? "";
  const personId = Number(params.person);
  const href = (next: {
    date?: string;
    q?: string;
    sort?: AccessSort;
    department?: string;
    person?: number | null;
  }) => {
    const search = new URLSearchParams();
    const nextDate = next.date ?? date;
    const nextQuery = next.q ?? query;
    const nextSort = next.sort ?? sort;
    const nextDepartment = next.department ?? departmentId;
    const nextPerson = next.person === undefined ? params.person : next.person;
    if (nextDate !== todayInOffice()) search.set("date", nextDate);
    if (nextQuery) search.set("q", nextQuery);
    if (nextSort !== "attention") search.set("sort", nextSort);
    if (nextDepartment) search.set("department", nextDepartment);
    if (typeof nextPerson === "number")
      search.set("person", String(nextPerson));
    const suffix = search.toString();
    return suffix ? `/hr/access?${suffix}` : "/hr/access";
  };

  let failure = "";
  let rows: ReturnType<typeof filterAccessRows> = [];
  let stats = accessStats([]);
  let departments: Array<{ id: string; name: string }> = [];
  try {
    const [people, staff, departmentRows] = await Promise.all([
      loadAccessDay(date),
      loadAccessStaff(actor.organizationId),
      loadAccessDepartments(actor.organizationId),
    ]);
    departments = departmentRows;
    const matched = matchStaff(people, staff);
    stats = accessStats(matched);
    rows = sortAccessRows(
      filterAccessRows(matched, { query, departmentId }),
      sort,
    );
  } catch (error) {
    failure =
      error instanceof OrionRequestError
        ? error.message
        : "Не удалось прочитать проходы";
  }

  const selected = rows.find((row) => row.personId === personId) ?? null;
  let passages: Awaited<ReturnType<typeof loadAccessPassages>> | null = null;
  if (selected && !failure) {
    try {
      passages = await loadAccessPassages(selected.personId, date);
    } catch (error) {
      failure =
        error instanceof OrionRequestError
          ? error.message
          : "Не удалось прочитать события прохода";
    }
  }
  const spans = passages ? passageSpans(passages.passages) : [];

  return (
    <AppShell>
      <header className="pageHeader">
        <h1>Проходы</h1>
      </header>
      <section className={styles.panel}>
        <div className={styles.dayBar}>
          <Link href={href({ date: shiftDate(date, -1), person: null })}>
            Предыдущий день
          </Link>
          <strong>{date}</strong>
          <Link href={href({ date: shiftDate(date, 1), person: null })}>
            Следующий день
          </Link>
        </div>
        {failure ? <p className={styles.failure}>{failure}</p> : null}
        {!failure ? (
          <>
            <dl className={styles.stats}>
              <div>
                <dt>В сводке</dt>
                <dd>{stats.total}</dd>
              </div>
              <div data-level={stats.missingOut > 0 ? "empty" : "full"}>
                <dt>Нет выхода</dt>
                <dd>{stats.missingOut}</dd>
              </div>
              <div data-level={stats.missingIn > 0 ? "partial" : "full"}>
                <dt>Нет входа</dt>
                <dd>{stats.missingIn}</dd>
              </div>
              <div>
                <dt>Сопоставлено</dt>
                <dd>
                  {stats.matched}
                  <span> / {stats.unmatched} вне штата</span>
                </dd>
              </div>
            </dl>
            <form className={styles.filters} action="/hr/access">
              <input type="hidden" name="date" value={date} />
              {sort !== "attention" ? (
                <input type="hidden" name="sort" value={sort} />
              ) : null}
              {departmentId ? (
                <input type="hidden" name="department" value={departmentId} />
              ) : null}
              <label>
                Фамилия
                <input name="q" defaultValue={query} />
              </label>
              <button type="submit">Найти</button>
            </form>
            <nav className={styles.choices} aria-label="Подразделение">
              <Link
                href={href({ department: "", person: null })}
                aria-current={!departmentId ? "page" : undefined}
              >
                Все подразделения
              </Link>
              {departments.map((department) => (
                <Link
                  key={department.id}
                  href={href({ department: department.id, person: null })}
                  aria-current={
                    departmentId === department.id ? "page" : undefined
                  }
                >
                  {department.name}
                </Link>
              ))}
            </nav>
            <nav className={styles.choices} aria-label="Сортировка">
              {sorts.map((item) => (
                <Link
                  key={item.id}
                  href={href({ sort: item.id, person: null })}
                  aria-current={sort === item.id ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className={styles.list}>
              {rows.length === 0 ? (
                <p className={styles.empty}>За этот день проходов нет.</p>
              ) : (
                rows.map((row) => (
                  <Link
                    key={row.personId}
                    className={styles.row}
                    href={href({ person: row.personId })}
                    aria-current={
                      selected?.personId === row.personId ? "page" : undefined
                    }
                  >
                    <span>
                      <strong>{row.name}</strong>
                      <small>
                        {row.staff
                          ? row.staff.departmentName
                          : row.match === "ambiguous"
                            ? "Несколько карточек штата"
                            : "Нет в штате"}
                      </small>
                    </span>
                    <span className={styles.times}>
                      {clock(row.firstIn)} – {clock(row.lastOut)}
                    </span>
                    <span className={styles.labels}>
                      {row.missingOut ? (
                        <em data-level="empty">Нет выхода</em>
                      ) : null}
                      {row.missingIn ? (
                        <em data-level="partial">Нет входа</em>
                      ) : null}
                      {!row.missingIn && !row.missingOut ? (
                        <em data-level="full">
                          {row.ins}/{row.outs}
                        </em>
                      ) : null}
                    </span>
                  </Link>
                ))
              )}
            </div>
            {selected && passages ? (
              <article className={styles.detail}>
                <h2>{selected.name}</h2>
                <p>
                  {selected.staff?.departmentName ?? "Нет в штате"} · вход{" "}
                  {clock(selected.firstIn)}, выход {clock(selected.lastOut)}
                </p>
                <div className={styles.track} aria-hidden="true">
                  {spans.map((span) => (
                    <i
                      key={`${span.start}-${span.end}`}
                      style={{
                        left: `${accessPosition(span.start)}%`,
                        width: `${accessPosition(span.end) - accessPosition(span.start)}%`,
                      }}
                    />
                  ))}
                  {passages.passages.map((passage) => (
                    <b
                      key={passage.at}
                      data-direction={passage.direction}
                      style={{ left: `${accessPosition(passage.minutes)}%` }}
                    />
                  ))}
                </div>
                <ol>
                  {passages.passages.map((passage) => (
                    <li key={passage.at}>
                      <span>{passage.at.slice(11, 16)}</span>
                      <span>
                        {passage.direction === "in"
                          ? "Вход"
                          : passage.direction === "out"
                            ? "Выход"
                            : "Проход"}
                      </span>
                      <span>{passage.door}</span>
                    </li>
                  ))}
                </ol>
                {passages.truncated ? (
                  <p>Показана только часть событий.</p>
                ) : null}
              </article>
            ) : null}
          </>
        ) : null}
      </section>
    </AppShell>
  );
}

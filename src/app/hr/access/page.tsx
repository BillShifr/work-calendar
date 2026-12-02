import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { AccessDayCharts, AccessPersonCharts } from "./AccessCharts";
import {
  accessPosition,
  accessStats,
  analyzePassages,
  arrivalBuckets,
  compareAccessDays,
  departmentAccessStats,
  filterAccessRows,
  formatClock,
  formatDuration,
  isClosedDay,
  isFlicker,
  matchStaff,
  passageSpans,
  presenceMinutes,
  sortAccessRows,
  splitAccessRows,
  staffWithoutDayRow,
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

function orionFailure(error: unknown) {
  return error instanceof OrionRequestError
    ? error.message
    : "Не удалось прочитать проходы";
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
  let departments: Array<{ id: string; name: string }> = [];
  let rows = sortAccessRows([] as ReturnType<typeof matchStaff>, sort);
  let absentStaff: ReturnType<typeof staffWithoutDayRow> = [];
  let departmentStats = departmentAccessStats([], []);
  let stats = accessStats([]);
  let comparison: ReturnType<typeof compareAccessDays> | null = null;
  try {
    const [people, yesterdayPeople, staff, departmentRows] = await Promise.all([
      loadAccessDay(date),
      loadAccessDay(shiftDate(date, -1)).catch(() => null),
      loadAccessStaff(actor.organizationId),
      loadAccessDepartments(actor.organizationId),
    ]);
    departments = departmentRows;
    const matched = matchStaff(people, staff);
    rows = sortAccessRows(
      filterAccessRows(matched, { query, departmentId }),
      sort,
    );
    absentStaff = staffWithoutDayRow(
      departmentId
        ? staff.filter((person) => person.departmentId === departmentId)
        : staff,
      matched,
    );
    departmentStats = departmentAccessStats(matched, staff);
    stats = accessStats(rows);
    if (yesterdayPeople) {
      comparison = compareAccessDays(
        rows,
        filterAccessRows(matchStaff(yesterdayPeople, staff), {
          query,
          departmentId,
        }),
      );
    }
  } catch (error) {
    failure = orionFailure(error);
  }
  const { queue, unmatched } = splitAccessRows(failure ? [] : rows);
  const selected = queue.find((row) => row.personId === personId) ?? null;
  let passages: Awaited<ReturnType<typeof loadAccessPassages>> | null = null;
  let passageFailure = "";
  if (selected && !failure) {
    try {
      passages = await loadAccessPassages(selected.personId, date);
    } catch (error) {
      passageFailure = orionFailure(error);
    }
  }
  const report = passages ? analyzePassages(passages.passages) : null;
  const spans = passages ? passageSpans(passages.passages) : [];
  const hours = [6, 8, 10, 12, 14, 16, 18, 20, 22];

  return (
    <AppShell>
      <header className="pageHeader">
        <h1 className={styles.title}>Проходы</h1>
      </header>
      <section className={styles.panel}>
        <form className={styles.toolbar} action="/hr/access">
          <div className={styles.day}>
            <Link href={href({ date: shiftDate(date, -1), person: null })}>
              Предыдущий день
            </Link>
            <input
              type="date"
              name="date"
              defaultValue={date}
              aria-label="Дата"
            />
            <Link href={href({ date: shiftDate(date, 1), person: null })}>
              Следующий день
            </Link>
            {date !== todayInOffice() ? (
              <Link href={href({ date: todayInOffice(), person: null })}>
                Сегодня
              </Link>
            ) : null}
          </div>
          <label>
            Фамилия
            <input name="q" defaultValue={query} />
          </label>
          <label>
            Подразделение
            <select name="department" defaultValue={departmentId}>
              <option value="">Все</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Порядок
            <select name="sort" defaultValue={sort}>
              {sorts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">Показать</button>
        </form>

        {failure ? <p className={styles.failure}>{failure}</p> : null}

        {!failure ? (
          <>
            <div className={styles.signals}>
              <article>
                <span>Нет выхода</span>
                <strong>{stats.missingOut}</strong>
                {comparison ? (
                  <small>
                    к вчера {comparison.missingOutDelta > 0 ? "+" : ""}
                    {comparison.missingOutDelta}
                  </small>
                ) : null}
              </article>
              <article>
                <span>Нет входа</span>
                <strong>{stats.missingIn}</strong>
              </article>
              <article>
                <span>Закрыли день</span>
                <strong>{rows.filter((row) => isClosedDay(row)).length}</strong>
                {comparison && comparison.medianInDelta !== null ? (
                  <small>
                    медиана входа{" "}
                    {comparison.medianInDelta === 0
                      ? "как вчера"
                      : comparison.medianInDelta > 0
                        ? `на ${comparison.medianInDelta} мин позже`
                        : `на ${Math.abs(comparison.medianInDelta)} мин раньше`}
                  </small>
                ) : null}
              </article>
            </div>
            <p className={styles.quiet}>
              В сводке {stats.total}. Сопоставлено {stats.matched}. Не
              сопоставлено {stats.unmatched}.
            </p>
            {absentStaff.length > 0 ? (
              <details className={styles.unmatched}>
                <summary>
                  В штате без строки за день: {absentStaff.length}
                </summary>
                <ul>
                  {absentStaff.map((person) => (
                    <li key={person.userId}>
                      {person.fullName} — {person.departmentName}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <AccessDayCharts
              data={{
                composition: [
                  {
                    name: "Закрыли день",
                    value: rows.filter((row) => isClosedDay(row)).length,
                  },
                  {
                    name: "Нет выхода",
                    value: rows.filter((row) => row.missingOut).length,
                  },
                  {
                    name: "Нет входа",
                    value: rows.filter(
                      (row) => row.missingIn && !row.missingOut,
                    ).length,
                  },
                ],
                coverage: departmentStats.flatMap((department) =>
                  department.staffCount > 0
                    ? [
                        {
                          name: department.departmentName,
                          value: Math.round(
                            (100 * department.inSummary) /
                              department.staffCount,
                          ),
                          href: href({
                            department: department.departmentId,
                            person: null,
                          }),
                        },
                      ]
                    : [],
                ),
                medians: departmentStats.map((department) => ({
                  name: department.departmentName,
                  enter: department.medianIn,
                  leave: department.medianOut,
                })),
                shares: departmentStats.flatMap((department) =>
                  department.inSummary > 0
                    ? [
                        {
                          name: department.departmentName,
                          closed: Math.round(
                            (100 * department.closed) / department.inSummary,
                          ),
                          missingOut: Math.round(
                            (100 * department.openDays) / department.inSummary,
                          ),
                        },
                      ]
                    : [],
                ),
                flicker: rows.flatMap((row) => {
                  const presence = presenceMinutes(row);
                  if (presence === null) return [];
                  return [
                    {
                      name: row.name,
                      presence,
                      events: row.ins + row.outs,
                      flicker: isFlicker(row),
                    },
                  ];
                }),
                arrivals: arrivalBuckets(rows),
              }}
            />

            <div className={styles.departments}>
              <h2>По отделам</h2>
              {departmentStats.length === 0 ? (
                <p className={styles.empty}>
                  За этот день отделов в сводке нет.
                </p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Отдел</th>
                      <th>На месте</th>
                      <th>Не закрыли</th>
                      <th>Медиана входа</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departmentStats.map((department) => (
                      <tr key={department.departmentId}>
                        <td>
                          <Link
                            href={href({
                              department: department.departmentId,
                              person: null,
                            })}
                            aria-current={
                              departmentId === department.departmentId
                                ? "page"
                                : undefined
                            }
                          >
                            {department.departmentName}
                          </Link>
                          {department.staffCount > 0 ? (
                            <small>
                              {department.inSummary} из {department.staffCount}{" "}
                              в сводке
                              {department.inSummary > 0
                                ? `, закрыли ${department.closed} из ${department.inSummary}`
                                : ""}
                            </small>
                          ) : null}
                        </td>
                        <td>{department.onSite}</td>
                        <td>
                          <span className={styles.barLabel}>
                            {department.openDays}
                          </span>
                          {department.inSummary > 0 ? (
                            <span
                              className={styles.bar}
                              style={{
                                width: `${Math.round((department.openDays / department.inSummary) * 100)}%`,
                              }}
                            />
                          ) : null}
                        </td>
                        <td>
                          {department.medianIn === null
                            ? "—"
                            : formatClock(department.medianIn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className={styles.workspace}>
              <div className={styles.list}>
                {queue.length === 0 ? (
                  <p className={styles.empty}>За этот день проходов нет.</p>
                ) : (
                  queue.map((row) => {
                    const presence = presenceMinutes(row);
                    return (
                      <Link
                        key={row.personId}
                        className={styles.row}
                        href={href({ person: row.personId })}
                        aria-current={
                          selected?.personId === row.personId
                            ? "page"
                            : undefined
                        }
                      >
                        <span>
                          <strong>{row.name}</strong>
                          <small>{row.staff?.departmentName}</small>
                        </span>
                        <span className={styles.times}>
                          {clock(row.firstIn)} – {clock(row.lastOut)}
                        </span>
                        <span className={styles.presence}>
                          {presence === null
                            ? "не закрыт"
                            : formatDuration(presence)}
                        </span>
                        <span className={styles.labels}>
                          {row.missingOut ? <em>Нет выхода</em> : null}
                          {row.missingIn ? <em>Нет входа</em> : null}
                          {isFlicker(row) ? <em>Мигание</em> : null}
                        </span>
                      </Link>
                    );
                  })
                )}
                {unmatched.length > 0 ? (
                  <div className={styles.unmatched}>
                    <h2>Не сопоставлено со штатом</h2>
                    <ul>
                      {unmatched.map((row) => (
                        <li key={row.personId}>
                          {row.name}
                          {row.match === "ambiguous"
                            ? " — несколько карточек"
                            : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <article className={styles.detail}>
                {!selected ? (
                  <p className={styles.empty}>Выберите человека из очереди.</p>
                ) : (
                  <>
                    <h2>{selected.name}</h2>
                    <p>{selected.staff?.departmentName}</p>
                    {passageFailure ? (
                      <p className={styles.failure}>{passageFailure}</p>
                    ) : null}
                    {report ? (
                      <>
                        <div className={styles.scale}>
                          <div className={styles.track} aria-hidden="true">
                            {spans.map((span) => (
                              <i
                                key={`${span.start}-${span.end}`}
                                style={{
                                  left: `${accessPosition(span.start)}%`,
                                  width: `${Math.max(accessPosition(span.end) - accessPosition(span.start), 0.6)}%`,
                                }}
                              />
                            ))}
                            {passages?.passages.map((passage) => (
                              <b
                                key={passage.at}
                                data-direction={passage.direction}
                                style={{
                                  left: `${accessPosition(passage.minutes)}%`,
                                }}
                              />
                            ))}
                          </div>
                          <div className={styles.hours} aria-hidden="true">
                            {hours.map((hour) => (
                              <span key={hour}>
                                {String(hour).padStart(2, "0")}
                              </span>
                            ))}
                          </div>
                        </div>
                        <AccessPersonCharts
                          data={{
                            insideMinutes: report.insideMinutes,
                            outsideMinutes: report.outsideMinutes,
                            doors: report.doors.map((door) => ({
                              name: door.door,
                              value: door.count,
                            })),
                            directions: [
                              {
                                name: "Вход",
                                value: (passages?.passages ?? []).filter(
                                  (passage) => passage.direction === "in",
                                ).length,
                              },
                              {
                                name: "Выход",
                                value: (passages?.passages ?? []).filter(
                                  (passage) => passage.direction === "out",
                                ).length,
                              },
                              {
                                name: "Без направления",
                                value: report.unknown,
                              },
                            ],
                          }}
                        />
                        <dl className={styles.facts}>
                          <div>
                            <dt>В контуре</dt>
                            <dd>{formatDuration(report.insideMinutes)}</dd>
                          </div>
                          <div>
                            <dt>Вне</dt>
                            <dd>
                              {report.outsideMinutes === null
                                ? "—"
                                : formatDuration(report.outsideMinutes)}
                            </dd>
                          </div>
                          <div>
                            <dt>Пар</dt>
                            <dd>{report.pairs}</dd>
                          </div>
                          <div>
                            <dt>Первая дверь</dt>
                            <dd>{report.firstDoor ?? "—"}</dd>
                          </div>
                          <div>
                            <dt>Последняя дверь</dt>
                            <dd>{report.lastDoor ?? "—"}</dd>
                          </div>
                        </dl>
                        {report.openTail ? (
                          <p className={styles.note}>
                            Последнее событие — вход без выхода. Длительность
                            хвоста неизвестна.
                          </p>
                        ) : null}
                        {report.unknown > 0 ? (
                          <p className={styles.note}>
                            Событий без направления: {report.unknown}.
                          </p>
                        ) : null}
                        {report.doors.length > 0 ? (
                          <p className={styles.note}>
                            {report.doors
                              .map((door) => `${door.door}: ${door.count}`)
                              .join(", ")}
                          </p>
                        ) : null}
                        {passages?.truncated ? (
                          <p className={styles.note}>Лента обрезана.</p>
                        ) : null}
                        <details>
                          <summary>События</summary>
                          {passages && passages.passages.length === 0 ? (
                            <p className={styles.empty}>Событий за день нет.</p>
                          ) : (
                            <ol>
                              {passages?.passages.map((passage) => (
                                <li key={passage.at}>
                                  <span>{passage.at.slice(11, 16)}</span>
                                  <span>
                                    {passage.direction === "in"
                                      ? "Вход"
                                      : passage.direction === "out"
                                        ? "Выход"
                                        : "Без направления"}
                                  </span>
                                  <span>{passage.door}</span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </details>
                      </>
                    ) : null}
                  </>
                )}
              </article>
            </div>
          </>
        ) : null}
      </section>
    </AppShell>
  );
}

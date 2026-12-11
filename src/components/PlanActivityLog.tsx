import type { VacationRevisionSnapshot } from "@/domain/vacation-hr-proposal";
import styles from "./PlanActivityLog.module.css";

export type PlanApprovalEvent = {
  id: string;
  fromStatus: string;
  toStatus: string;
  comment: string | null;
  createdAt: Date;
  actorName: string;
};

export type PlanRevisionEvent = {
  id: string;
  version: number;
  actorName: string;
  actorRole: string;
  reason: string | null;
  createdAt: Date;
  snapshot: unknown;
};

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const shortDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function formatRange(startsOn: string, endsOn: string) {
  return `${shortDate.format(new Date(`${startsOn}T00:00:00Z`))} — ${shortDate.format(new Date(`${endsOn}T00:00:00Z`))}`;
}

function periodsFromSnapshot(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== "object") return [];
  const typed = snapshot as VacationRevisionSnapshot & {
    periods?: Array<{
      startsOn: string;
      endsOn: string;
      source?: string;
    }>;
  };
  if (!Array.isArray(typed.periods)) return [];
  return typed.periods.map((period) => ({
    range: formatRange(period.startsOn, period.endsOn),
    source: period.source,
  }));
}

function findRevisionForEvent(
  event: PlanApprovalEvent,
  revisions: PlanRevisionEvent[],
) {
  const eventTime = event.createdAt.getTime();
  return revisions.find(
    (revision) => Math.abs(revision.createdAt.getTime() - eventTime) < 120_000,
  );
}

export function PlanActivityLog({
  events,
  revisions,
  statusLabels,
  emptyLabel,
}: {
  events: PlanApprovalEvent[];
  revisions: PlanRevisionEvent[];
  statusLabels: Record<string, string>;
  emptyLabel: string;
}) {
  const sorted = [...events].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );

  return (
    <section className={`card ${styles.root}`}>
      <details className={styles.cascade}>
        <summary className={styles.rootSummary}>
          <span>
            <strong>Журнал плана</strong>
            <span className={styles.rootMeta}>
              {sorted.length ? `${sorted.length} записей` : "пока без событий"}
            </span>
          </span>
        </summary>
        {sorted.length ? (
          <div className={styles.entries}>
            {sorted.map((event) => {
              const revision = findRevisionForEvent(event, revisions);
              const periods = revision
                ? periodsFromSnapshot(revision.snapshot)
                : [];
              const fromLabel =
                statusLabels[event.fromStatus] ?? event.fromStatus;
              const toLabel = statusLabels[event.toStatus] ?? event.toStatus;
              return (
                <details key={event.id} className={styles.entry}>
                  <summary className={styles.entrySummary}>
                    <time dateTime={event.createdAt.toISOString()}>
                      {dateTime.format(event.createdAt)}
                    </time>
                    <strong>{event.actorName}</strong>
                    <span>
                      {fromLabel} → {toLabel}
                    </span>
                  </summary>
                  <div className={styles.entryBody}>
                    {event.comment ? (
                      <blockquote>{event.comment}</blockquote>
                    ) : null}
                    {revision?.reason && revision.reason !== event.comment ? (
                      <p className={styles.revisionReason}>
                        <strong>Причина в версии:</strong> {revision.reason}
                      </p>
                    ) : null}
                    {periods.length ? (
                      <details className={styles.periods}>
                        <summary>
                          Периоды на этом шаге ({periods.length})
                        </summary>
                        <ul>
                          {periods.map((period) => (
                            <li key={period.range}>
                              {period.range}
                              {period.source === "hr" ? (
                                <span className={styles.hrTag}>
                                  правка кадровика
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                    {revision ? (
                      <p className={styles.revisionMeta}>
                        Версия {revision.version} · {revision.actorRole}
                      </p>
                    ) : null}
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <p className={styles.empty}>{emptyLabel}</p>
        )}
      </details>
    </section>
  );
}

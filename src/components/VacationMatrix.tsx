"use client";

import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Save,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { daysInMonth } from "@/domain/overtime";
import {
  classifyProductionDay,
  weekdayIndexMonday,
  weekdayShortLabel,
} from "@/domain/production-calendar";
import {
  occupancyByDate,
  periodDays,
  shiftIsoDate,
  totalPeriodDays,
  type DatePeriod,
} from "@/domain/vacation";
import {
  beginRange,
  cancelRange,
  commitRange,
  insertPeriod,
  previewRange,
  type RangeDraft,
} from "@/domain/vacation-selection";
import {
  dateFromCalendarEvent,
  dateFromPoint,
  paintVacationPreview,
  vacationSelectionCopy,
} from "./vacation-preview";
import {
  ActionButton,
  IconButton,
  SegmentedControl,
  SubmissionFlight,
  type FlightState,
} from "./FormControls";
import { useWeekdayDisplayMode } from "./useWeekdayDisplayMode";
import styles from "./VacationMatrix.module.css";

const months = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];
const shortDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const longDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const formatDate = (value: string) =>
  shortDate.format(new Date(`${value}T00:00:00Z`));
const formatDayLabel = (value: string) =>
  longDate.format(new Date(`${value}T00:00:00Z`));
const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const compactQuery = "(max-width: 1500px)";
const DRAG_THRESHOLD_PX = 12;
const previewClasses = {
  preview: styles.preview,
  previewInvalid: styles.previewInvalid,
};
const weekdayClasses = [
  styles.weekday0,
  styles.weekday1,
  styles.weekday2,
  styles.weekday3,
  styles.weekday4,
  styles.weekday5,
  styles.weekday6,
];

function subscribeCompact(onStoreChange: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function useCompactCalendar() {
  return useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
    () => true,
  );
}

const VacationDayButton = memo(function VacationDayButton({
  date,
  day,
  valid,
  canEdit,
  compact,
  occupiedClass,
  segmentStart,
  segmentEnd,
  adjacentStart,
  isStart,
  label,
}: {
  date: string;
  day: number;
  valid: boolean;
  canEdit: boolean;
  compact: boolean;
  occupiedClass: string;
  segmentStart: boolean;
  segmentEnd: boolean;
  adjacentStart: boolean;
  isStart: boolean;
  label: string;
}) {
  const weekday = valid ? weekdayIndexMonday(date) : 0;
  const dayKind = valid ? classifyProductionDay(date) : "working";
  const weekdayLabel = valid ? weekdayShortLabel(date) : "";
  return (
    <button
      type="button"
      data-date={date}
      data-weekday={weekday}
      disabled={!valid || !canEdit}
      aria-label={valid ? label : undefined}
      className={[
        compact ? styles.mobileDay : styles.day,
        !valid ? styles.invalid : !canEdit ? styles.readonly : "",
        occupiedClass,
        weekdayClasses[weekday] ?? "",
        !occupiedClass && dayKind === "weekend" ? styles.weekend : "",
        !occupiedClass && dayKind === "holiday" ? styles.holiday : "",
        !occupiedClass && dayKind === "short" ? styles.shortDay : "",
        segmentStart ? styles.segmentStart : "",
        segmentEnd ? styles.segmentEnd : "",
        adjacentStart ? styles.adjacentStart : "",
        isStart ? styles.start : "",
      ].join(" ")}
    >
      {valid ? (
        <>
          {compact ? (
            <span className={styles.dayStack}>
              <span>{day}</span>
              <span className={styles.weekdayLabel} aria-hidden="true">
                {weekdayLabel}
              </span>
            </span>
          ) : (
            <span className={styles.dayStack}>
              <span className={styles.dayValue}>{day}</span>
              <span className={styles.weekdayLabel} aria-hidden="true">
                {weekdayLabel}
              </span>
            </span>
          )}
          {occupiedClass ? (
            <span className={styles.periodBracket} aria-hidden="true" />
          ) : null}
          {adjacentStart ? (
            <span className={styles.seamMark} aria-hidden="true" />
          ) : null}
        </>
      ) : (
        ""
      )}
    </button>
  );
});

export function VacationMatrix({
  initial,
  mode = "employee",
  directApprove = false,
}: {
  initial: {
    id: string;
    year: number;
    version: number;
    allowanceDays: number;
    status: string;
    periods: DatePeriod[];
    entryWindowOpen?: boolean;
  };
  mode?: "employee" | "hr";
  directApprove?: boolean;
}) {
  const router = useRouter();
  const compact = useCompactCalendar();
  const [weekdayMode, setWeekdayMode] = useWeekdayDisplayMode();
  const [year, setYear] = useState(initial.year);
  const [allowanceDays, setAllowanceDays] = useState(initial.allowanceDays);
  const [version, setVersion] = useState(initial.version);
  const [periods, setPeriods] = useState(initial.periods);
  const [pickingAnchor, setPickingAnchor] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [planId, setPlanId] = useState(initial.id);
  const [status, setStatus] = useState(initial.status);
  const [reason, setReason] = useState("");
  const [editingResponse, setEditingResponse] = useState(false);
  const [entryWindowOpen, setEntryWindowOpen] = useState(
    initial.entryWindowOpen ?? true,
  );
  const [mobileMonth, setMobileMonth] = useState(0);
  const [flight, setFlight] = useState<FlightState>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [hrEditing, setHrEditing] = useState(false);
  const [hrReopenMode, setHrReopenMode] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLSpanElement>(null);
  const draftRef = useRef<RangeDraft | null>(null);
  const periodsRef = useRef(periods);
  const hrBaselineRef = useRef(periods);
  const allowanceRef = useRef(allowanceDays);
  const canEditRef = useRef(false);
  const ignoreClickRef = useRef(false);
  const pointerRef = useRef<{
    date: string;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const hrCanReview =
    mode === "hr" &&
    ["submitted", "reopened", "hr_proposed", "approved"].includes(status);
  const hrCanReopen = mode === "hr" && status === "approved";
  const employeeMayEditHrResponse = status === "hr_proposed" && editingResponse;
  const canEdit =
    (hrCanReview && hrEditing) ||
    employeeMayEditHrResponse ||
    (mode === "employee" &&
      entryWindowOpen &&
      ["draft", "reopened"].includes(status));
  const occupancy = useMemo(() => occupancyByDate(periods), [periods]);
  const total = totalPeriodDays(periods);
  const excess = Math.max(0, total - allowanceDays);
  const remainingDays = Math.max(0, allowanceDays - total);
  const remainingRef = useRef(remainingDays);

  const paintDraft = useCallback((draft: RangeDraft | null) => {
    paintVacationPreview(
      calendarRef.current,
      previewClasses,
      draft,
      periodsRef.current,
      allowanceRef.current,
    );
    const copy = vacationSelectionCopy(
      draft,
      remainingRef.current,
      formatDate,
      canEditRef.current,
    );
    if (titleRef.current) titleRef.current.textContent = copy.title;
    if (detailRef.current) detailRef.current.textContent = copy.detail;
  }, []);

  useLayoutEffect(() => {
    periodsRef.current = periods;
    allowanceRef.current = allowanceDays;
    remainingRef.current = remainingDays;
    canEditRef.current = canEdit;
    paintDraft(draftRef.current);
  }, [
    paintDraft,
    periods,
    allowanceDays,
    remainingDays,
    compact,
    year,
    mobileMonth,
    canEdit,
  ]);

  const startDraft = useCallback(
    (anchor: string, editing: DatePeriod | null = null) => {
      const draft = beginRange(anchor, editing);
      draftRef.current = draft;
      setPickingAnchor(anchor);
      setMessage("Начало выбрано. Теперь укажите последний день.");
      paintDraft(draft);
    },
    [paintDraft],
  );

  const finishDraft = useCallback(
    (end: string) => {
      const draft = draftRef.current;
      if (!draft) return;
      const result = commitRange(
        draft,
        end,
        periodsRef.current,
        allowanceRef.current,
        mode,
      );
      if (result.status === "overlap") {
        draftRef.current = null;
        setPickingAnchor(null);
        setMessage("Этот период пересекается с уже выбранным.");
        paintDraft(null);
        return;
      }
      if (result.status === "allowance") {
        draftRef.current = result.draft;
        setMessage(
          `Нельзя добавить период: доступно ${Math.max(0, allowanceRef.current - totalPeriodDays(periodsRef.current))} из ${allowanceRef.current} дней. Выберите другую дату окончания.`,
        );
        paintDraft(result.draft);
        return;
      }
      const next = insertPeriod(periodsRef.current, result.period);
      periodsRef.current = next;
      draftRef.current = null;
      setPickingAnchor(null);
      setPeriods(next);
      setMessage("Период добавлен и пока не сохранён.");
    },
    [mode, paintDraft],
  );

  const onCalendarPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!canEdit) return;
      const date = dateFromCalendarEvent(event.target);
      if (!date) return;
      pointerRef.current = {
        date,
        x: event.clientX,
        y: event.clientY,
        dragging: false,
      };
    },
    [canEdit],
  );

  const onCalendarPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const pointer = pointerRef.current;
      if (!pointer) return;
      const distance = Math.hypot(
        event.clientX - pointer.x,
        event.clientY - pointer.y,
      );
      if (!pointer.dragging && distance < DRAG_THRESHOLD_PX) return;
      pointer.dragging = true;
      if (!draftRef.current) startDraft(pointer.date);
      const date =
        dateFromPoint(event.clientX, event.clientY) ??
        dateFromCalendarEvent(event.target);
      if (!date) return;
      const draft = draftRef.current;
      if (!draft || draft.hover === date) return;
      draftRef.current = previewRange(draft, date);
      paintDraft(draftRef.current);
    },
    [paintDraft, startDraft],
  );

  const onCalendarPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const pointer = pointerRef.current;
      pointerRef.current = null;
      if (!pointer?.dragging) return;
      const date =
        dateFromPoint(event.clientX, event.clientY) ??
        dateFromCalendarEvent(event.target) ??
        pointer.date;
      ignoreClickRef.current = true;
      finishDraft(date);
    },
    [finishDraft],
  );

  const onCalendarClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (ignoreClickRef.current) {
        ignoreClickRef.current = false;
        return;
      }
      if (!canEdit) return;
      const date = dateFromCalendarEvent(event.target);
      if (!date) return;
      if (!draftRef.current) {
        startDraft(date);
        return;
      }
      finishDraft(date);
    },
    [canEdit, finishDraft, startDraft],
  );

  function dayModel(date: string, day: number, monthLength: number) {
    const period = occupancy.get(date);
    const previousPeriod = period
      ? occupancy.get(shiftIsoDate(date, -1))
      : undefined;
    return {
      occupiedClass: [
        period ? (period.source === "hr" ? styles.hrRange : styles.range) : "",
        period?.status === "approved" ? styles.approved : "",
      ]
        .filter(Boolean)
        .join(" "),
      segmentStart: Boolean(period && (period.startsOn === date || day === 1)),
      segmentEnd: Boolean(
        period && (period.endsOn === date || day === monthLength),
      ),
      adjacentStart: Boolean(
        period &&
        period.startsOn === date &&
        previousPeriod &&
        previousPeriod.id !== period.id,
      ),
      label: `${weekdayShortLabel(date)}, ${formatDayLabel(date)}${period ? `, период ${formatDate(period.startsOn)} — ${formatDate(period.endsOn)}` : ""}`,
    };
  }

  function renderDay(
    date: string,
    day: number,
    monthLength: number,
    valid: boolean,
  ) {
    const model = valid
      ? dayModel(date, day, monthLength)
      : {
          occupiedClass: "",
          segmentStart: false,
          segmentEnd: false,
          adjacentStart: false,
          label: "",
        };
    return (
      <VacationDayButton
        key={date}
        date={date}
        day={day}
        valid={valid}
        canEdit={canEdit}
        compact={compact}
        occupiedClass={model.occupiedClass}
        segmentStart={model.segmentStart}
        segmentEnd={model.segmentEnd}
        adjacentStart={model.adjacentStart}
        isStart={date === pickingAnchor}
        label={model.label}
      />
    );
  }

  function editPeriod(period: DatePeriod) {
    if (!canEdit) return;
    const next = periodsRef.current.filter((item) => item.id !== period.id);
    periodsRef.current = next;
    setPeriods(next);
    startDraft(period.startsOn, period);
    setMessage("Изменение периода: выберите новую дату окончания.");
  }

  function cancelSelection() {
    const restored = cancelRange(draftRef.current);
    draftRef.current = null;
    setPickingAnchor(null);
    if (restored) {
      const next = insertPeriod(periodsRef.current, restored);
      periodsRef.current = next;
      setPeriods(next);
    }
    setMessage("");
    paintDraft(null);
  }

  async function changeYear(delta: number) {
    const nextYear = year + delta;
    const response = await fetch(`/api/vacations?year=${nextYear}`);
    const data = await response.json();
    draftRef.current = null;
    setPickingAnchor(null);
    setYear(nextYear);
    setVersion(data.version);
    setPeriods(data.periods);
    setAllowanceDays(data.allowanceDays);
    setPlanId(data.id);
    setStatus(data.status);
    setEntryWindowOpen(data.entryWindowOpen);
    setMobileMonth(0);
    setMessage("");
  }

  async function save() {
    if (draftRef.current) {
      setMessage("Завершите выбор периода или отмените начальную дату.");
      return false;
    }
    if (total > allowanceDays) {
      setMessage(`Уберите ещё ${excess} дн., чтобы сохранить план.`);
      return false;
    }
    setSaving(true);
    setMessage("Сохраняем…");
    const response = await fetch(
      mode === "hr" ? `/api/hr/vacations/${planId}` : "/api/vacations",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ year, version, periods, reason }),
      },
    );
    const data = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error ?? "Не удалось сохранить");
      return false;
    }
    setVersion(data.version);
    if (data.status) setStatus(data.status);
    if (data.periods) {
      setPeriods(data.periods);
      periodsRef.current = data.periods;
      hrBaselineRef.current = data.periods;
    }
    setEditingResponse(false);
    setHrEditing(false);
    setHrReopenMode(false);
    setReason("");
    if (mode === "hr") {
      setMessage("Предложение отправлено сотруднику");
    } else if (data.status === "submitted" && status === "hr_proposed") {
      setMessage("Ваш вариант отправлен кадровой службе");
    } else {
      setMessage("Сохранено");
    }
    if (mode === "hr") router.refresh();
    return true;
  }

  async function submit() {
    if (!(await save())) return;
    setSaving(true);
    setConfirmSubmit(false);
    setMessage(directApprove ? "Утверждаем…" : "Отправляем…");
    const response = await fetch("/api/workflow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        aggregate: "vacation_plan",
        id: planId,
        to: directApprove ? "approved" : "submitted",
      }),
    });
    const data = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error ?? "Не удалось отправить");
      return;
    }
    setStatus(data.status);
    setVersion(data.version);
    setMessage(
      data.status === "approved"
        ? "План утверждён"
        : data.status === "manager_review"
          ? "План отправлен руководителю"
          : "План отправлен кадровой службе",
    );
    const button = document.querySelector<HTMLElement>(
      "[data-vacation-submit]",
    );
    const target = document.querySelector<HTMLElement>(
      "[data-vacation-status]",
    );
    const box = button?.getBoundingClientRect();
    const targetBox = target?.getBoundingClientRect();
    if (box && targetBox)
      setFlight({
        id: Date.now(),
        x: box.left + box.width / 2,
        y: box.top,
        targetX: targetBox.left + targetBox.width / 2,
        targetY: targetBox.top + targetBox.height / 2,
      });
  }

  async function supplementPlan() {
    setSaving(true);
    setMessage("Возвращаем план в черновик…");
    const response = await fetch("/api/workflow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        aggregate: "vacation_plan",
        id: planId,
        to: "draft",
        comment: "Дополнение плана",
      }),
    });
    const data = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error ?? "Не удалось вернуть план");
      return;
    }
    setStatus(data.status);
    setVersion(data.version);
    setMessage(
      remainingDays > 0
        ? `Можно добрать ещё ${remainingDays} дн. и отправить снова.`
        : "План снова в черновике.",
    );
  }

  async function reopenPlan() {
    if (!reason.trim()) {
      setMessage("Укажите причину открытия плана.");
      return;
    }
    setSaving(true);
    setMessage("Открываем план…");
    const response = await fetch("/api/workflow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        aggregate: "vacation_plan",
        id: planId,
        to: "reopened",
        comment: reason,
      }),
    });
    const data = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error ?? "Не удалось открыть план");
      return;
    }
    setStatus(data.status);
    setVersion(data.version);
    setHrReopenMode(false);
    setReason("");
    setMessage("План открыт для повторного заполнения сотрудником");
    if (mode === "hr") router.refresh();
  }

  async function approve() {
    setSaving(true);
    setMessage("Подтверждаем…");
    const response = await fetch("/api/workflow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        aggregate: "vacation_plan",
        id: planId,
        to: "approved",
      }),
    });
    const data = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error ?? "Не удалось подтвердить");
      return;
    }
    setStatus(data.status);
    setVersion(data.version);
    setPeriods((current) =>
      current.map((period) => ({ ...period, status: "approved" })),
    );
    setMessage(
      mode === "hr" ? "План утверждён" : "Предложение кадровика утверждено",
    );
  }

  const calendarEvents = {
    onPointerDown: onCalendarPointerDown,
    onPointerMove: onCalendarPointerMove,
    onPointerUp: onCalendarPointerUp,
    onPointerCancel: () => {
      pointerRef.current = null;
    },
    onClick: onCalendarClick,
  };

  return (
    <section className={styles.workspace}>
      {mode === "employee" && !entryWindowOpen ? (
        <div className={styles.accessNotice} role="status">
          Заполнение на {year} год закрыто кадровой службой
        </div>
      ) : null}
      {mode === "employee" && status === "hr_proposed" && !editingResponse ? (
        <div className={styles.proposalNotice} role="status">
          Кадровая служба предложила изменить часть периодов. Фиолетовым
          отмечены новые даты. Можно подтвердить как есть или нажать «Изменить
          снова», скорректировать периоды и отправить свой вариант кадровику —
          руководитель подразделения не нужен.
        </div>
      ) : null}
      {mode === "employee" && status === "hr_proposed" && editingResponse ? (
        <div className={styles.proposalNotice} role="status">
          Редактируется ответ на предложение кадровика. Сохраните изменения и
          отправьте свой вариант.
        </div>
      ) : null}
      {mode === "employee" &&
      entryWindowOpen &&
      ["manager_review", "submitted", "approved"].includes(status) ? (
        <div className={styles.accessNotice} role="status">
          {status === "manager_review"
            ? "План у руководителя. Добор дней — через «Дополнить план»."
            : status === "submitted"
              ? "План у кадровой службы. Добор дней — через «Дополнить план»."
              : "Утверждённый план доступен только для просмотра"}
        </div>
      ) : null}
      {mode === "hr" && status === "approved" && !hrEditing && !hrReopenMode ? (
        <div className={styles.accessNotice} role="status">
          План уже утверждён. Можно предложить другие даты сотруднику или
          открыть план повторно для самостоятельного редактирования.
        </div>
      ) : null}
      {mode === "employee" && confirmSubmit ? (
        <div
          className={styles.confirmBar}
          role="region"
          aria-label="Подтверждение отправки"
        >
          <div>
            <strong>
              {total} из {allowanceDays} дн.
              {remainingDays > 0 ? ` · останется ${remainingDays}` : ""}
            </strong>
            <span>
              {directApprove
                ? "План будет утверждён сразу, без отправки на согласование."
                : "Сначала проверит руководитель подразделения, затем кадровая служба. Пока план на проверке, даты нельзя менять без отзыва."}
            </span>
          </div>
          <div className={styles.confirmActions}>
            <ActionButton
              variant="quiet"
              disabled={saving}
              onClick={() => setConfirmSubmit(false)}
            >
              Назад
            </ActionButton>
            <ActionButton
              data-vacation-submit
              variant="primary"
              icon={Send}
              disabled={saving}
              onClick={submit}
            >
              Подтвердить отправку
            </ActionButton>
          </div>
        </div>
      ) : null}
      <div className={styles.commandBar} aria-label="Действия с планом">
        <div className={styles.yearControl}>
          <IconButton
            label="Предыдущий год"
            icon={ChevronLeft}
            onClick={() => changeYear(-1)}
          />
          <strong>{year}</strong>
          <IconButton
            label="Следующий год"
            icon={ChevronRight}
            onClick={() => changeYear(1)}
          />
        </div>
        <div
          className={`${styles.total} ${total > allowanceDays ? styles.totalExceeded : ""}`}
        >
          <strong>{total}</strong>
          <span>из {allowanceDays} дней</span>
        </div>
        <span className={styles.message} role="status" data-vacation-status>
          {message}
        </span>
        <div className={`actions ${styles.actions}`}>
          <ActionButton
            variant="quiet"
            icon={X}
            disabled={!pickingAnchor}
            onClick={cancelSelection}
          >
            Отменить выбор
          </ActionButton>
          {hrCanReview &&
            !hrEditing &&
            !hrReopenMode &&
            ["submitted", "reopened"].includes(status) && (
              <ActionButton
                disabled={saving || total > allowanceDays}
                onClick={approve}
              >
                Утвердить без изменений
              </ActionButton>
            )}
          {hrCanReopen && !hrEditing && !hrReopenMode && (
            <ActionButton
              disabled={saving}
              onClick={() => {
                setHrReopenMode(true);
                setMessage("Укажите причину и подтвердите открытие плана.");
              }}
            >
              Открыть повторно
            </ActionButton>
          )}
          {hrCanReview && !hrEditing && !hrReopenMode && (
            <ActionButton
              variant="primary"
              icon={Pencil}
              disabled={saving}
              onClick={() => {
                hrBaselineRef.current = periodsRef.current;
                setHrEditing(true);
                setMessage("Измените нужные периоды и укажите причину.");
              }}
            >
              {status === "approved" ? "Предложить другие даты" : "Изменить"}
            </ActionButton>
          )}
          {hrReopenMode && (
            <>
              <ActionButton
                variant="quiet"
                icon={X}
                disabled={saving}
                onClick={() => {
                  setHrReopenMode(false);
                  setReason("");
                  setMessage("");
                }}
              >
                Отмена
              </ActionButton>
              <ActionButton
                variant="primary"
                disabled={saving || !reason.trim()}
                onClick={reopenPlan}
              >
                Подтвердить открытие
              </ActionButton>
            </>
          )}
          {hrCanReview && hrEditing && (
            <>
              <ActionButton
                variant="quiet"
                icon={X}
                disabled={saving}
                onClick={() => {
                  const baseline = hrBaselineRef.current;
                  periodsRef.current = baseline;
                  setPeriods(baseline);
                  draftRef.current = null;
                  setPickingAnchor(null);
                  paintDraft(null);
                  setReason("");
                  setHrEditing(false);
                  setMessage("");
                }}
              >
                Отменить правку
              </ActionButton>
              <ActionButton
                variant="primary"
                disabled={saving || !reason.trim() || total > allowanceDays}
                onClick={save}
              >
                Предложить изменения
              </ActionButton>
            </>
          )}
          {mode === "employee" &&
            (["draft", "reopened"].includes(status) || editingResponse) && (
              <ActionButton
                icon={Save}
                disabled={
                  saving || (!entryWindowOpen && !employeeMayEditHrResponse)
                }
                onClick={save}
              >
                {editingResponse
                  ? "Отправить свой вариант"
                  : "Сохранить черновик"}
              </ActionButton>
            )}
          {mode === "employee" &&
            ["draft", "reopened"].includes(status) &&
            !confirmSubmit && (
              <ActionButton
                variant="primary"
                icon={Send}
                disabled={
                  saving ||
                  !entryWindowOpen ||
                  !periods.length ||
                  total > allowanceDays
                }
                onClick={() =>
                  directApprove ? void submit() : setConfirmSubmit(true)
                }
              >
                {directApprove ? "Утвердить" : "Отправить"}
              </ActionButton>
            )}
          {mode === "employee" &&
            entryWindowOpen &&
            ["manager_review", "submitted"].includes(status) && (
              <ActionButton
                icon={Pencil}
                disabled={saving}
                onClick={supplementPlan}
              >
                Дополнить план
              </ActionButton>
            )}
          {mode === "employee" &&
            status === "hr_proposed" &&
            !editingResponse && (
              <>
                <ActionButton
                  onClick={() => {
                    setEditingResponse(true);
                    setMessage("Измените периоды и отправьте свой вариант.");
                  }}
                >
                  Изменить снова
                </ActionButton>
                <ActionButton
                  variant="primary"
                  disabled={saving}
                  onClick={approve}
                >
                  Подтвердить правку
                </ActionButton>
              </>
            )}
        </div>
      </div>

      {excess > 0 ? (
        <div className={styles.correctionNotice} role="alert">
          <strong>План превышает лимит на {excess} дн.</strong>
          <span>
            Откройте один из периодов и сократите его — после этого черновик
            можно сохранить.
          </span>
        </div>
      ) : null}

      {((hrCanReview && hrEditing) || hrReopenMode) && (
        <label className={styles.reason}>
          {hrReopenMode ? "Причина повторного открытия" : "Причина изменений"}
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={
              hrReopenMode
                ? "Почему план снова открыт для сотрудника"
                : "Укажите причину изменения"
            }
          />
        </label>
      )}

      <div className={styles.periodBar} aria-live="polite">
        <div className={styles.periodRow}>
          <div className={styles.selection}>
            <strong ref={titleRef} />
            <span ref={detailRef} />
          </div>
          {periods.length ? (
            <ul className={styles.periods}>
              {periods.map((period) => (
                <li
                  className={[
                    styles.period,
                    period.source === "hr"
                      ? styles.periodHr
                      : styles.periodEmployee,
                  ].join(" ")}
                  key={period.id}
                >
                  <span>
                    <strong>
                      {formatDate(period.startsOn)} —{" "}
                      {formatDate(period.endsOn)}
                    </strong>
                    <small>
                      {period.source === "hr"
                        ? "Правка кадровика"
                        : "Ваш период"}{" "}
                      · {periodDays(period)} дн.
                    </small>
                  </span>
                  {canEdit ? (
                    <>
                      <IconButton
                        label={`Изменить период ${formatDate(period.startsOn)} — ${formatDate(period.endsOn)}`}
                        icon={Pencil}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          editPeriod(period);
                        }}
                      />
                      <IconButton
                        label={`Удалить период ${formatDate(period.startsOn)} — ${formatDate(period.endsOn)}`}
                        icon={Trash2}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          const next = periodsRef.current.filter(
                            (item) => item.id !== period.id,
                          );
                          periodsRef.current = next;
                          setPeriods(next);
                          setMessage("Период удалён и пока не сохранён.");
                        }}
                      />
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <span className={styles.empty}>Не выбраны</span>
          )}
        </div>
        <div className={styles.legend} aria-label="Обозначения">
          <strong>Статусы</strong>
          <span className={styles.legendEmployee}>
            <i /> <b>Ваш период</b>
          </span>
          <span className={styles.legendHr}>
            <i /> <b>Изменено кадровиком</b>
          </span>
          <span className={styles.legendApproved}>
            <i /> <b>Утверждено</b>
          </span>
          <span className={styles.legendHoliday}>
            <i /> <b>Праздник</b>
          </span>
          <span className={styles.legendShort}>
            <i /> <b>Сокращённый</b>
          </span>
          <div className={styles.weekdayMode}>
            <SegmentedControl
              label="Дни недели"
              value={weekdayMode}
              onChange={(value) =>
                setWeekdayMode(value === "extended" ? "extended" : "simple")
              }
              options={[
                { value: "simple", label: "Простой" },
                { value: "extended", label: "Расширенный" },
              ]}
            />
          </div>
        </div>
      </div>

      {compact ? (
        <div
          ref={calendarRef}
          className={[
            styles.mobileCalendar,
            weekdayMode === "extended" ? styles.weekdayExtended : "",
          ].join(" ")}
          aria-label="Календарь отпускных дней"
          {...calendarEvents}
        >
          <div className={styles.mobileMonthHead}>
            <IconButton
              label="Предыдущий месяц"
              icon={ChevronLeft}
              onClick={() => setMobileMonth((value) => Math.max(0, value - 1))}
              disabled={mobileMonth === 0}
            />
            <strong>
              <CalendarDays aria-hidden="true" size={19} />{" "}
              {months[mobileMonth]} {year}
            </strong>
            <IconButton
              label="Следующий месяц"
              icon={ChevronRight}
              onClick={() => setMobileMonth((value) => Math.min(11, value + 1))}
              disabled={mobileMonth === 11}
            />
          </div>
          <div className={styles.mobileWeekdays}>
            {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className={styles.mobileDays}>
            {Array.from(
              {
                length:
                  (new Date(Date.UTC(year, mobileMonth, 1)).getUTCDay() + 6) %
                  7,
              },
              (_, index) => (
                <span key={`empty-${index}`} />
              ),
            )}
            {Array.from(
              { length: daysInMonth(year, mobileMonth + 1) },
              (_, index) => {
                const day = index + 1;
                return renderDay(
                  iso(year, mobileMonth + 1, day),
                  day,
                  daysInMonth(year, mobileMonth + 1),
                  true,
                );
              },
            )}
          </div>
        </div>
      ) : (
        <div
          ref={calendarRef}
          className={[
            styles.scroll,
            weekdayMode === "extended" ? styles.weekdayExtended : "",
          ].join(" ")}
          aria-label="Матрица отпускных дней"
          {...calendarEvents}
        >
          <div className={styles.matrix}>
            <span className={styles.corner} />
            {Array.from({ length: 31 }, (_, index) => (
              <span className={styles.dayHead} key={index}>
                {index + 1}
              </span>
            ))}
            {months.map((monthName, monthIndex) => {
              const monthLength = daysInMonth(year, monthIndex + 1);
              return (
                <div style={{ display: "contents" }} key={monthName}>
                  <span className={styles.month}>{monthName}</span>
                  {Array.from({ length: 31 }, (_, index) => {
                    const day = index + 1;
                    return renderDay(
                      iso(year, monthIndex + 1, day),
                      day,
                      monthLength,
                      day <= monthLength,
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <SubmissionFlight flight={flight} onComplete={() => setFlight(null)} />
    </section>
  );
}

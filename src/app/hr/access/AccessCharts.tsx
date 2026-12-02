"use client";

import { useEffect, useRef } from "react";
import styles from "./access.module.css";

type Slice = { name: string; value: number };

export type AccessDayCharts = {
  composition: Slice[];
  coverage: Array<{ name: string; value: number; href: string }>;
  medians: Array<{ name: string; enter: number | null; leave: number | null }>;
  shares: Array<{
    name: string;
    closed: number | null;
    missingOut: number | null;
  }>;
  flicker: Array<{
    name: string;
    presence: number;
    events: number;
    flicker: boolean;
  }>;
  arrivals: Array<{ label: string; count: number }>;
};

export type AccessPersonCharts = {
  insideMinutes: number;
  outsideMinutes: number | null;
  doors: Slice[];
  directions: Slice[];
};

type Chart = { dispose: () => void; resize: () => void };

function clockLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function useCharts(
  nodes: { current: HTMLDivElement[] },
  draw: (echarts: typeof import("echarts"), slots: HTMLDivElement[]) => Chart[],
  deps: unknown[],
) {
  useEffect(() => {
    let disposed = false;
    const charts: Chart[] = [];
    void import("echarts").then((echarts) => {
      if (disposed) return;
      charts.push(...draw(echarts, nodes.current));
    });
    const resize = () => charts.forEach((chart) => chart.resize());
    window.addEventListener("resize", resize);
    return () => {
      disposed = true;
      window.removeEventListener("resize", resize);
      charts.forEach((chart) => chart.dispose());
    };
    // The draw callback closes over the latest series. Recreate when those series change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function textStyle() {
  return {
    fontFamily: '"Golos Text Variable", sans-serif',
    fontSize: 14,
    color: "#17242d",
  };
}

function pie(slices: Slice[]) {
  return slices.filter((slice) => slice.value > 0);
}

export function AccessDayCharts({ data }: { data: AccessDayCharts }) {
  const composition = pie(data.composition);
  const coverage = data.coverage.filter((row) => row.value > 0);
  const medians = data.medians.filter(
    (row) => row.enter !== null || row.leave !== null,
  );
  const shares = data.shares.filter(
    (row) => row.closed !== null || row.missingOut !== null,
  );
  const arrivals = data.arrivals.some((row) => row.count > 0)
    ? data.arrivals
    : [];
  const refs = useRef<HTMLDivElement[]>([]);
  useCharts(
    refs,
    (echarts, slots) => {
      const charts: Chart[] = [];
      const base = {
        textStyle: textStyle(),
        color: ["#176b87", "#a04040", "#91620b", "#237553", "#6b56a5"],
      };
      const mount = (node: HTMLDivElement | undefined, option: object) => {
        if (!node) return;
        const chart = echarts.init(node);
        chart.setOption({ ...base, ...option });
        charts.push(chart);
        return chart;
      };
      mount(slots[0], {
        tooltip: { trigger: "item" },
        series: [
          {
            type: "pie",
            radius: ["42%", "68%"],
            data: composition,
            label: { fontSize: 13 },
          },
        ],
      });
      const coverageChart = mount(slots[1], {
        tooltip: { trigger: "axis" },
        grid: { left: 48, right: 16, top: 16, bottom: 72 },
        xAxis: {
          type: "category",
          data: coverage.map((row) => row.name),
          axisLabel: {
            rotate: 35,
            width: 88,
            overflow: "truncate",
            fontSize: 12,
          },
        },
        yAxis: {
          type: "value",
          max: 100,
          axisLabel: { formatter: "{value}%" },
        },
        series: [
          {
            type: "bar",
            data: coverage.map((row) => ({ value: row.value, href: row.href })),
          },
        ],
      });
      coverageChart?.on("click", (params: { data?: unknown }) => {
        const href = (params.data as { href?: string } | undefined)?.href;
        if (href) window.location.assign(href);
      });
      mount(slots[2], {
        tooltip: {
          trigger: "axis",
          valueFormatter: (value: unknown) =>
            typeof value === "number" ? clockLabel(value) : "",
        },
        legend: { top: 0 },
        grid: { left: 56, right: 16, top: 36, bottom: 72 },
        xAxis: {
          type: "category",
          data: medians.map((row) => row.name),
          axisLabel: {
            rotate: 35,
            width: 88,
            overflow: "truncate",
            fontSize: 12,
          },
        },
        yAxis: {
          type: "value",
          min: 6 * 60,
          max: 22 * 60,
          axisLabel: { formatter: (value: number) => clockLabel(value) },
        },
        series: [
          {
            name: "Медиана входа",
            type: "line",
            data: medians.map((row) => row.enter),
            connectNulls: false,
          },
          {
            name: "Медиана выхода",
            type: "line",
            data: medians.map((row) => row.leave),
            connectNulls: false,
          },
        ],
      });
      mount(slots[3], {
        tooltip: { trigger: "axis" },
        legend: { top: 0 },
        grid: { left: 48, right: 16, top: 36, bottom: 72 },
        xAxis: {
          type: "category",
          data: shares.map((row) => row.name),
          axisLabel: {
            rotate: 35,
            width: 88,
            overflow: "truncate",
            fontSize: 12,
          },
        },
        yAxis: {
          type: "value",
          max: 100,
          axisLabel: { formatter: "{value}%" },
        },
        series: [
          {
            name: "Закрыли",
            type: "line",
            data: shares.map((row) => row.closed),
          },
          {
            name: "Нет выхода",
            type: "line",
            data: shares.map((row) => row.missingOut),
          },
        ],
      });
      mount(slots[4], {
        tooltip: { trigger: "item" },
        grid: { left: 48, right: 16, top: 16, bottom: 32 },
        xAxis: { name: "Минуты", type: "value" },
        yAxis: { name: "События", type: "value", minInterval: 1 },
        series: [
          {
            type: "scatter",
            data: data.flicker.map((point) => ({
              name: point.name,
              value: [point.presence, point.events],
              itemStyle: { color: point.flicker ? "#a04040" : "#176b87" },
            })),
            markLine: {
              silent: true,
              symbol: "none",
              data: [{ xAxis: 180 }, { yAxis: 6 }],
              lineStyle: { color: "#a04040", type: "dashed" },
            },
          },
        ],
      });
      mount(slots[5], {
        tooltip: { trigger: "axis" },
        grid: { left: 40, right: 12, top: 16, bottom: 32 },
        xAxis: {
          type: "category",
          data: arrivals.map((row) => row.label),
          axisLabel: { interval: 1, fontSize: 12 },
        },
        yAxis: { type: "value", minInterval: 1 },
        series: [{ type: "bar", data: arrivals.map((row) => row.count) }],
      });
      return charts;
    },
    [composition, coverage, medians, shares, arrivals, data.flicker],
  );

  const cards = [
    composition.length > 0
      ? ["Состав дня", "Кольцо: закрыли, нет выхода, нет входа"]
      : null,
    coverage.length > 0
      ? ["Покрытие штата", "Столбцы: строки дня к активному штату отдела"]
      : null,
    medians.length > 0 ? ["Медианы входа и выхода", "Линии по отделам"] : null,
    shares.length > 0
      ? ["Доли по отделам", "Линии: закрытые дни и нет выхода"]
      : null,
    data.flicker.length > 0
      ? ["Мигание", "Точки: события и короткое присутствие"]
      : null,
    arrivals.length > 0 ? ["Когда пришли", "Столбцы по получасам"] : null,
  ];
  let slot = 0;
  if (cards.every((card) => card === null)) return null;
  return (
    <div className={styles.charts}>
      {cards.map((card) => {
        const index = slot;
        slot += 1;
        if (!card) return null;
        return (
          <section className={styles.chartCard} key={card[0]}>
            <h2>{card[0]}</h2>
            <p>{card[1]}</p>
            <div
              ref={(node) => {
                if (node) refs.current[index] = node;
              }}
              className={styles.chart}
              role="img"
              aria-label={card[0]}
            />
          </section>
        );
      })}
    </div>
  );
}

export function AccessPersonCharts({ data }: { data: AccessPersonCharts }) {
  const time = pie([
    { name: "В контуре", value: data.insideMinutes },
    { name: "Вне", value: data.outsideMinutes ?? 0 },
  ]);
  const doors = pie(data.doors);
  const directions = pie(data.directions);
  const refs = useRef<HTMLDivElement[]>([]);
  useCharts(
    refs,
    (echarts, slots) => {
      const charts: Chart[] = [];
      const mount = (node: HTMLDivElement | undefined, option: object) => {
        if (!node) return;
        const chart = echarts.init(node);
        chart.setOption({
          textStyle: textStyle(),
          color: ["#176b87", "#c47a4a", "#91620b", "#237553", "#6b56a5"],
          ...option,
        });
        charts.push(chart);
      };
      if (time.length > 0) {
        mount(slots[0], {
          tooltip: { trigger: "item" },
          series: [
            { type: "pie", radius: "68%", data: time, label: { fontSize: 13 } },
          ],
        });
      }
      if (doors.length > 0) {
        mount(slots[1], {
          tooltip: { trigger: "item" },
          series: [
            {
              type: "pie",
              radius: ["36%", "68%"],
              data: doors,
              label: { fontSize: 13 },
            },
          ],
        });
      }
      if (directions.length > 0) {
        mount(slots[2], {
          tooltip: { trigger: "axis" },
          grid: { left: 40, right: 12, top: 16, bottom: 28 },
          xAxis: {
            type: "category",
            data: directions.map((slice) => slice.name),
          },
          yAxis: { type: "value", minInterval: 1 },
          series: [
            { type: "bar", data: directions.map((slice) => slice.value) },
          ],
        });
      }
      return charts;
    },
    [time, doors, directions],
  );
  const cards = [
    time.length > 0 ? "В контуре и вне" : null,
    doors.length > 0 ? "Двери" : null,
    directions.length > 0 ? "Направление событий" : null,
  ];
  if (cards.every((card) => card === null)) return null;
  return (
    <div className={styles.charts}>
      {cards.map((title, index) =>
        title ? (
          <section className={styles.chartCard} key={title}>
            <h2>{title}</h2>
            <div
              ref={(node) => {
                if (node) refs.current[index] = node;
              }}
              className={styles.chart}
              role="img"
              aria-label={title}
            />
          </section>
        ) : null,
      )}
    </div>
  );
}

import React from "react";
import {
  TimeseriesChart,
  ChartLegend,
  ChartPalette,
} from "@cloudflare/kumo/components/chart";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import {
  GridComponent,
  BrushComponent,
  ToolboxComponent,
  TooltipComponent,
  AriaComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
echarts.use([
  BarChart,
  GridComponent,
  BrushComponent,
  ToolboxComponent,
  TooltipComponent,
  AriaComponent,
  CanvasRenderer,
]);
const fmt = (n) => n.toLocaleString("en-US");
const clock = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const day = new Intl.DateTimeFormat("en-US", {
  month: "numeric",
  day: "numeric",
});
const stamp = (t) => day.format(t) + " " + clock.format(t);
export default function Trend({ bars, step, total, pass }) {
  const data = [
    {
      name: "Successful",
      color: ChartPalette.categorical(0),
      data: bars.map((b) => [b.time, b.pass]),
    },
    {
      name: "Failed",
      color: ChartPalette.semantic("Warning"),
      data: bars.map((b) => [b.time, b.total - b.pass]),
    },
  ];
  return (
    <>
      <div className="trend-heading">
        <h2>Request trend</h2>
        <div className="tools">
          {data.map((s, i) => (
            <ChartLegend.SmallItem
              key={s.name}
              name={s.name}
              value={fmt(i ? total - pass : pass)}
              color={s.color}
            />
          ))}
        </div>
      </div>
      <TimeseriesChart
        echarts={echarts}
        type="bar"
        data={data}
        height={238}
        yAxisMinInterval={1}
        xAxisHideLabelOverlap
        xAxisTickFormat={(t) => (step >= 21600 ? stamp(t) : clock.format(t))}
        tooltipTimestampFormat={(t) =>
          stamp(t) +
          " – " +
          (day.format(t) === day.format(t + step * 1000)
            ? clock.format(t + step * 1000)
            : stamp(t + step * 1000))
        }
        tooltipValueFormat={fmt}
        ariaDescription={`Requests per ${step / 60} minutes: ${pass} successful, ${total - pass} failed`}
      />
    </>
  );
}

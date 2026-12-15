"use client";

import type { BarChartWidgetConfig, WidgetDataResult } from "../../types";
import { CartesianChartWidget, type ChartDetails } from "./CartesianChartWidget";

export function BarChartWidget(props: { widget: BarChartWidgetConfig; result?: WidgetDataResult } & ChartDetails) {
  return <CartesianChartWidget {...props} />;
}

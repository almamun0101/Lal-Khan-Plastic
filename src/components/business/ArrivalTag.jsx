"use client";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { formatMinutes } from "@/lib/utils";
import { lateGrace, lateMinutes } from "@/lib/payroll";

/**
 * Shows how an arrival time compares with the shift start.
 *   no time       -> grey "No time"
 *   within grace  -> green "On time" (or "10m early")
 *   after grace   -> amber "Late 25m", red from 60 minutes
 * Pass either `mins` (already worked out) or `shift` + `time` + `settings`.
 */
export function arrivalInfo({ time, mins, shift, settings }) {
  const m = mins ?? (time ? lateMinutes(shift, time, settings) : null);
  if (m === null || m === undefined) return { tone: "gray", label: "No time", mins: null };
  const grace = lateGrace(settings);
  if (m > grace) return { tone: m >= 60 ? "red" : "amber", label: `Late ${formatMinutes(m)}`, mins: m };
  if (m < -1) return { tone: "green", label: `${formatMinutes(-m)} early`, mins: m };
  return { tone: "green", label: "On time", mins: m };
}

export function ArrivalTag({ time, mins, shift, settings, showTime = true, className }) {
  const info = arrivalInfo({ time, mins, shift, settings });
  if (info.mins === null) return <span className={`text-xs text-steel-300 dark:text-steel-600 ${className ?? ""}`}>no arrival time</span>;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className ?? ""}`}>
      {showTime && time && <span className="inline-flex items-center gap-1 font-mono text-xs text-steel-500"><Clock className="h-3 w-3" />{time}</span>}
      <Badge tone={info.tone}>{info.label}</Badge>
    </span>
  );
}

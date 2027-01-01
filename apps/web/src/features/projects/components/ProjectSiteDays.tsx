import { useState } from "react";
import { siteDayLabel, siteDayMonths, type SiteDay } from "@everlumen/shared";
import { cn } from "@/lib/utils";

/** Wraps on a desktop; on a phone it is one row to swipe, so the photos stay near. */
const ROW = "flex items-center gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible";

/**
 * A button for each day this job has photos from, over the photo grid.
 *
 * It replaces the project's Calendar tab: on a two-day job that was a month of
 * empty squares to hunt through (Aj, 2027-01-01). A one-day job draws nothing,
 * since the line at the top of the page already says the day. A long job shows
 * its months, and a month opens to its days.
 */
export function ProjectSiteDays({
  days,
  value,
  onChange,
}: {
  days: SiteDay[];
  value: string | null;
  onChange: (day: string | null) => void;
}) {
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  if (days.length < 2) return null;

  const months = siteDayMonths(days);
  const shown = months ? (months.find((m) => m.key === openMonth)?.days ?? []) : days;

  const dayButtons = shown.map((day) => (
    <DayButton
      key={day.date}
      active={value === day.date}
      onClick={() => onChange(value === day.date ? null : day.date)}
      label={siteDayLabel(day.date, days)}
      detail={`${day.count.toLocaleString()} ${day.count === 1 ? "photo" : "photos"}`}
    />
  ));

  return (
    <div role="group" aria-label="Photos by day" className="mb-3.5 space-y-2">
      <div className={ROW}>
        <DayButton active={value === null} onClick={() => onChange(null)} label="All days" />
        {months
          ? months.map((month) => (
              <DayButton
                key={month.key}
                active={value?.startsWith(month.key) ?? false}
                expanded={openMonth === month.key}
                onClick={() => setOpenMonth(openMonth === month.key ? null : month.key)}
                label={month.label}
                detail={`${month.days.length} ${month.days.length === 1 ? "day" : "days"}`}
              />
            ))
          : dayButtons}
      </div>
      {months && shown.length > 0 && (
        <div className={cn(ROW, "border-l-2 border-primary/30 pl-3")}>{dayButtons}</div>
      )}
    </div>
  );
}

function DayButton({
  active,
  expanded,
  onClick,
  label,
  detail,
}: {
  active: boolean;
  /** Set on a month, which opens its days rather than filtering by itself. */
  expanded?: boolean;
  onClick: () => void;
  label: string;
  detail?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={expanded === undefined ? active : undefined}
      aria-expanded={expanded}
      className={cn(
        "shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:border-primary/50",
        expanded && !active && "border-primary/50",
      )}
    >
      {label}
      {detail && (
        <span className={cn("font-medium", active ? "opacity-85" : "text-muted-foreground")}>
          {" · "}
          {detail}
        </span>
      )}
    </button>
  );
}

import { useState, useEffect } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";

interface MonthPickerProps {
  monthYear: string; // "YYYY-MM"
  onSelectMonthYear: (value: string) => void;
  className?: string;
  hideAllYear?: boolean;
}

const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function MonthPicker({ monthYear, onSelectMonthYear, className, hideAllYear }: MonthPickerProps) {
  const [open, setOpen] = useState(false);

  const currentDate = new Date();
  const currentYearNum = currentDate.getFullYear();
  const currentMonthIdx = currentDate.getMonth();

  // Parse selected: format can be "YYYY-MM" or "YYYY-all"
  const isAllYear = monthYear.endsWith("-all");
  const [selectedYear, selectedMonthStr] = monthYear
    ? monthYear.split("-")
    : [currentYearNum.toString(), (currentMonthIdx + 1).toString().padStart(2, "0")];

  const activeYearNum = parseInt(selectedYear) || currentYearNum;
  const activeMonthIdx = (parseInt(selectedMonthStr) || currentMonthIdx + 1) - 1;

  const [viewYear, setViewYear] = useState(activeYearNum);

  useEffect(() => {
    if (open) {
      setViewYear(activeYearNum);
    }
  }, [open, activeYearNum]);

  const isPlaceholder = !monthYear;
  let displayString = "";
  if (isAllYear) {
    displayString = `${activeYearNum}`;
  } else if (isPlaceholder) {
    displayString = "All Months";
  } else {
    displayString = `${FULL_MONTHS[activeMonthIdx]} ${activeYearNum}`;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn("picker-trigger min-w-[130px]", className)}
        >
          <span className={cn("truncate whitespace-nowrap", isPlaceholder ? "picker-placeholder" : "text-xs font-semibold text-foreground")}>
            {displayString}
          </span>
          <CalendarDays className="w-4 h-4 text-muted-foreground shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-64 p-0 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl bg-card z-50 overflow-hidden"
        align="start"
      >
        {/* Purple Header */}
        <div className="flex items-center justify-between bg-[#942392] text-white px-3 py-3">
          <button
            type="button"
            onClick={() => setViewYear((prev) => prev - 1)}
            className="p-1 hover:bg-white/10 rounded-md transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-bold tracking-wide">
            {viewYear}
          </span>
          <button
            type="button"
            onClick={() => setViewYear((prev) => prev + 1)}
            className="p-1 hover:bg-white/10 rounded-md transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 pb-3">
          {/* 3x4 Grid of Months */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            {MONTHS.map((m, idx) => {
              const isSelected = !isAllYear && viewYear === activeYearNum && idx === activeMonthIdx;

              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    const monthStr = (idx + 1).toString().padStart(2, "0");
                    onSelectMonthYear(`${viewYear}-${monthStr}`);
                  }}
                  className={`py-2 px-1 text-xs font-semibold rounded-lg transition-all text-center ${
                    isSelected
                      ? "bg-[#942392] text-white shadow-sm"
                      : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                const monthStr = (currentMonthIdx + 1).toString().padStart(2, "0");
                onSelectMonthYear(`${currentYearNum}-${monthStr}`);
                setViewYear(currentYearNum);
              }}
              className="text-[#942392] dark:text-fuchsia-400 hover:underline text-xs font-semibold"
            >
              This Month
            </button>
            {!hideAllYear && (
              <button
                type="button"
                onClick={() => {
                  onSelectMonthYear(`${viewYear}-all`);
                }}
                className={`text-xs font-semibold rounded-md transition-colors ${
                  isAllYear && viewYear === activeYearNum
                    ? "bg-[#942392] text-white px-2.5 py-1 shadow-sm"
                    : "text-[#942392] dark:text-fuchsia-400 hover:underline"
                }`}
              >
                This Year
              </button>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

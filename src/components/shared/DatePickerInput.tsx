import { cn } from "@/lib/utils";
import { CustomDatePicker } from "@/components/ui/custom-date-picker";

interface DatePickerInputProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minDate?: string;
  maxDate?: string;
  className?: string;
  disabled?: boolean;
  displayFormat?: "DD/MM/YYYY" | "DD MMM YYYY";
}

export function DatePickerInput({
  value = "",
  onChange,
  placeholder = "Select date",
  minDate,
  maxDate,
  className,
  disabled,
  displayFormat = "DD MMM YYYY",
}: DatePickerInputProps) {
  return (
    <CustomDatePicker
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      minDate={minDate}
      maxDate={maxDate}
      disabled={disabled}
      displayFormat={displayFormat}
      className={cn("w-full", className)}
    />
  );
}

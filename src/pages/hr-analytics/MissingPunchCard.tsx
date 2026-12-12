import { useState } from "react";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { AlertCircle, ChevronRight, Search, FileText , X} from 'lucide-react';
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type MissingPunchEmployee = {
  name: string;
  department: string;
  branch?: string;
  missingPunches: number;
  lastOccurrence: string;
};

interface MissingPunchCardProps {
  employees: MissingPunchEmployee[];
  indicator: string;
}

export function MissingPunchCard({ employees, indicator }: MissingPunchCardProps) {
  const [searchTerm, setSearchTerm] = useState("");

  const filteredEmployees = employees.filter((emp) =>
    emp.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    emp.department.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (emp.branch && emp.branch.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Card className="kpi-interactive-card p-5 shadow-sm border border-red-200 dark:border-red-900/30 bg-red-50/50 dark:bg-red-900/10 cursor-pointer">
          <div className="flex justify-between items-center mb-4 border-b border-red-100 dark:border-red-900/20 pb-3">
            <CardTitle className="text-base font-bold text-slate-800 dark:text-slate-200">Missing Punches</CardTitle>
          </div>
          
          <div className="flex flex-col gap-1">
            <p className="text-sm text-foreground dark:text-foreground font-medium">Total Number of Missing Punches</p>
            <div className="flex items-end gap-3 mt-1">
              <h2 className="text-4xl font-black text-red-600 dark:text-red-500">{employees.length.toString().padStart(2, '0')}</h2>
              <span className="px-2 py-0.5 bg-red-100 text-red-700 text-xs font-bold rounded mb-1">Critical</span>
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mt-2">
              Employees with repeated missing Clock Out
            </p>
            
            <div className="flex items-center justify-between mt-4">
              <div className="flex -space-x-2">
                {employees.slice(0, 4).map((emp, i) => (
                  <div key={i} className="w-8 h-8 rounded-full bg-slate-200 border-2 border-white flex items-center justify-center text-xs font-bold text-slate-600 overflow-hidden">
                    {emp.name.substring(0, 2).toUpperCase()}
                  </div>
                ))}
                {employees.length > 4 && (
                  <div className="w-8 h-8 rounded-full bg-slate-100 border-2 border-white flex items-center justify-center text-xs font-bold text-slate-600">
                    +{employees.length - 4}
                  </div>
                )}
              </div>
              
              <div className="flex flex-col items-end gap-1">
                <div className="flex items-center gap-1 bg-white dark:bg-slate-800 px-2 py-1 rounded-full border border-slate-200 dark:border-slate-700">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{indicator.split(' ')[0]} {indicator.split(' ')[1]}</span>
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center ${indicator.includes('↑') ? 'bg-red-500' : indicator.includes('↓') ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                    <ChevronRight className={`w-3 h-3 text-white ${indicator.includes('↑') ? '-rotate-90' : indicator.includes('↓') ? 'rotate-90' : ''}`} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </DialogTrigger>

      <DialogContent className="w-[calc(100vw-2.5rem)] max-w-[380px] sm:max-w-[560px] p-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-2xl">
        <DialogHeader className="px-5 py-4 pr-11 text-left border-b border-rose-600/80 dark:border-rose-700 bg-rose-500 dark:bg-rose-600 space-y-0">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <AlertCircle className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-black text-white leading-tight">
                Missing Punch Details
              </DialogTitle>
              <p className="text-xs text-white/90 mt-1 leading-snug">
                Employees who have frequently missed their clock out records.
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="p-4 sm:p-5">
          <div className="relative mb-3.5">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name or department..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 pl-9 pr-8 text-xs sm:text-sm rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700"
            />
                {searchTerm && (
                  <button 
                    onClick={() => setSearchTerm('')} 
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
          </div>

          <div className="max-h-[320px] overflow-y-auto pr-1 custom-scrollbar">
            {filteredEmployees.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <FileText className="w-10 h-10 text-slate-200 dark:text-slate-700 mb-2.5" />
                <p className="text-xs sm:text-sm font-semibold text-foreground dark:text-foreground">No records found</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredEmployees.map((emp, i) => (
                  <div key={i} className="flex items-center justify-between gap-2.5 p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800 hover:border-red-200 dark:hover:border-red-900/50 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 font-bold flex items-center justify-center text-xs shrink-0">
                        {emp.name.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-black dark:text-white truncate">{emp.name}</p>
                        <p className="text-xs text-foreground dark:text-foreground truncate">
                          {emp.department} {emp.branch ? `• ${emp.branch}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/30 whitespace-nowrap">
                        {emp.missingPunches} Times
                      </div>
                      <p className="text-[11px] text-foreground mt-1 whitespace-nowrap">
                        Last: {emp.lastOccurrence ? new Date(emp.lastOccurrence).toLocaleDateString("en-MY", { day: "2-digit", month: "short", year: "numeric" }) : "-"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

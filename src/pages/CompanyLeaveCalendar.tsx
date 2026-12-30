import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import { useToast } from "@/hooks/use-toast";
import PageHeader from "@/components/layout/PageHeader";
import PageActions from "@/components/layout/PageActions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar as CalendarIcon, Plus, Trash2, Edit2, ShieldAlert , X} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search } from "lucide-react";
import { DatePickerInput } from "@/components/shared/DatePickerInput";
import { TablePagination } from "@/components/common/TablePagination";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";
import { API_BASE_URL } from "@/config/api";

interface CompanyLeave {
  id: number;
  leave_name: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  applies_to: string;
  branch_id?: string;
  department_id?: string;
  is_paid: boolean;
  attendance_required: boolean;
  status: string;
  remarks?: string;
  created_by?: string;
}

const CompanyLeaveCalendar = () => {
  const { role } = useRole();
  const { user } = useAuth();
  const { toast } = useToast();
  
  const [leaves, setLeaves] = useState<CompanyLeave[]>([]);
  const [branchesList, setBranchesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  
  // Only hr_admin gets CRUD access. Others view only.
  const isHR = role === 'hr_admin';

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const [deletingLeave, setDeletingLeave] = useState(false);
  const [deleteLeaveError, setDeleteLeaveError] = useState<string | null>(null);
  const [branchSearch, setBranchSearch] = useState('');
  const [deptSearch, setDeptSearch] = useState('');
  
  const [formData, setFormData] = useState<Partial<CompanyLeave>>({
    leave_name: '',
    leave_type: 'Holiday',
    start_date: '',
    end_date: '',
    applies_to: 'all',
    branch_id: '',
    department_id: '',
    is_paid: true,
    attendance_required: false,
    status: 'Active',
    remarks: ''
  });

  const fetchLeaves = async () => {
    setIsLoading(true);
    let attempts = 0;
    while (attempts < 3) {
      try {
        attempts++;
        const res = await fetch(`${API_BASE_URL}/api/company-leaves`);
        const data = await res.json();
        if (data.success) {
          setLeaves(data.leaves);
        }
        
        const bRes = await fetch(`${API_BASE_URL}/api/branches`);
        const bData = await bRes.json();
        if (bData.success) setBranchesList(bData.branches);
        
        const dRes = await fetch(`${API_BASE_URL}/api/departments`);
        const dData = await dRes.json();
        if (dData.success) setDepartmentsList(dData.departments);
        break;
      } catch (error) {
        console.warn(`CompanyLeaveCalendar fetch attempt ${attempts} failed:`, error);
        if (attempts >= 3) {
          // Keep existing leaves without interrupting user on background retry
        } else {
          await new Promise((r) => setTimeout(r, 1200 * attempts));
        }
      }
    }
    setIsLoading(false);
  };

  useEffect(() => {
    const handleRefresh = () => { fetchLeaves(); };
    window.addEventListener('app:refresh', handleRefresh);
    window.addEventListener('rayhar_branches_updated', handleRefresh);
    fetchLeaves();
    return () => {
      window.removeEventListener('app:refresh', handleRefresh);
      window.removeEventListener('rayhar_branches_updated', handleRefresh);
    };
  }, []);

  const handleOpenDialog = (leave?: CompanyLeave) => {
    if (leave) {
      setEditingId(leave.id);
      setFormData({
        ...leave,
        start_date: leave.start_date.split('T')[0],
        end_date: leave.end_date.split('T')[0],
      });
    } else {
      setEditingId(null);
      setFormData({
        leave_name: '',
        leave_type: 'Holiday',
        start_date: new Date().toISOString().split('T')[0],
        end_date: new Date().toISOString().split('T')[0],
        applies_to: 'all',
        branch_id: '',
        department_id: '',
        is_paid: true,
        attendance_required: false,
        status: 'Active',
        remarks: ''
      });
    }
    setBranchSearch('');
    setDeptSearch('');
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.leave_name || !formData.start_date || !formData.end_date) {
      toast({ title: "Error", description: "Name, start date, and end date are required.", variant: "destructive" });
      return;
    }
    if (!formData.leave_type) {
      toast({ title: "Error", description: "Please select a Leave Type.", variant: "destructive" });
      return;
    }
    if (formData.end_date < formData.start_date) {
      toast({ title: "Invalid Date", description: "End date cannot be earlier than start date.", variant: "destructive" });
      return;
    }
    try {
      const url = editingId ? `${API_BASE_URL}/api/company-leaves/${editingId}` : `${API_BASE_URL}/api/company-leaves`;
      const method = editingId ? "PUT" : "POST";
      
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, leave_name: formData.leave_name?.toUpperCase().trim(), created_by: user?.full_name || 'HR' })
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Success", description: "Company leave saved successfully." });
        setIsDialogOpen(false);
        fetchLeaves();
      } else {
        toast({ title: "Error", description: data.error, variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Error", description: "Failed to save.", variant: "destructive" });
    }
  };

  const handleDelete = (id: number) => {
    setDeleteLeaveError(null);
    setDeleteTargetId(id);
  };

  const confirmDeleteLeave = async () => {
    if (deleteTargetId === null) return;
    setDeletingLeave(true);
    setDeleteLeaveError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/company-leaves/${deleteTargetId}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Success", description: "Deleted successfully." });
        setDeleteTargetId(null);
        fetchLeaves();
      } else {
        const msg = data.error || "Failed to delete company leave.";
        setDeleteLeaveError(msg);
        toast({ title: "Error", description: msg, variant: "destructive" });
      }
    } catch (err) {
      setDeleteLeaveError("Failed to delete company leave. Please try again.");
      toast({ title: "Error", description: "Failed to delete.", variant: "destructive" });
    } finally {
      setDeletingLeave(false);
    }
  };

  return (
    <div className="space-y-6">

      {!isHR && (
        <div className="bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 p-4 rounded-lg flex items-start gap-3 border border-blue-200 dark:border-blue-800">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm">
            Only Human Resources and authorized administrators can create or edit company leaves. 
            Company leaves automatically override regular attendance statuses for affected employees.
          </p>
        </div>
      )}

      <PageActions>
        {isHR && (
          <Button onClick={() => handleOpenDialog()} className="rounded-xl px-3.5 py-2 h-9 text-xs font-black uppercase tracking-wider bg-[#942392] hover:bg-[#5e0080] text-white shadow-md flex items-center gap-1.5 shrink-0">
            <Plus className="w-3.5 h-3.5" />
            <span>Add Company Leave</span>
          </Button>
        )}
      </PageActions>

      <Card>
        <CardContent className="pt-6">
          {isLoading ? (
            <div className="space-y-3 py-2">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="grid grid-cols-6 gap-4 items-center p-3 border-b border-border/50">
                  <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                  <Skeleton className="h-3.5 w-32 rounded" />
                  <Skeleton className="h-3.5 w-24 rounded" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
              ))}
            </div>
          ) : leaves.length === 0 ? (
            <div className="text-center py-8 text-foreground border-2 border-dashed rounded-lg border-gray-200 dark:border-gray-800">
              No company leaves found. {isHR && "Click 'Add Company Leave' to create one."}
            </div>
          ) : (
            <div className="relative overflow-x-auto rounded-xl">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase bg-[#942392] text-white shadow-xs">
                  <tr>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap first:rounded-l-lg">Leave Name</th>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap">Date Range</th>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap">Applies To</th>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap">Type</th>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap">Paid?</th>
                    <th className="px-4 py-3 text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap last:rounded-r-lg">Status</th>
                    {isHR && <th className="px-4 py-3 text-right text-[10px] font-black text-white uppercase tracking-widest whitespace-nowrap last:rounded-r-lg">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {leaves.slice((page - 1) * limit, page * limit).map((leave) => {
                    const endDateStr = (leave.end_date || leave.start_date || '').toString().slice(0, 10);
                    const todayStr = new Date().toISOString().slice(0, 10);
                    const isCompleted = leave.status === 'Completed' || Boolean(endDateStr && endDateStr < todayStr);
                    const displayStatus = isCompleted ? 'Completed' : (leave.status || 'Active');

                    return (
                      <tr key={leave.id} className="border-b last:border-0 hover:bg-muted/50 transition-colors">
                        <td className="px-4 py-3 font-medium uppercase text-sm">{leave.leave_name}</td>
                        <td className="px-4 py-3 text-foreground whitespace-nowrap text-sm">
                          <div className="flex items-center gap-1.5">
                            <CalendarIcon className="w-3.5 h-3.5" />
                            {new Date(leave.start_date).toLocaleDateString()} 
                            {leave.start_date !== leave.end_date && ` - ${new Date(leave.end_date).toLocaleDateString()}`}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {leave.applies_to === 'all' && <span className="bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded text-xs">All Staff</span>}
                          {leave.applies_to === 'branch' && <span className="bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 px-2 py-1 rounded text-xs">Branch: {leave.branch_id}</span>}
                          {leave.applies_to === 'department' && <span className="bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 px-2 py-1 rounded text-xs">Dept: {leave.department_id}</span>}
                        </td>
                        <td className="px-4 py-3 text-sm">{leave.leave_type}</td>
                        <td className="px-4 py-3 text-sm">
                          {leave.is_paid ? (
                            <span className="text-green-600 dark:text-green-400 font-medium">Yes</span>
                          ) : (
                            <span className="text-red-600 dark:text-red-400 font-medium">No</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm">
                          <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${
                            isCompleted
                              ? 'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/20'
                              : displayStatus === 'Active'
                                ? 'bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20'
                                : 'bg-gray-50 text-gray-600 border-gray-200 dark:bg-gray-500/10 dark:border-gray-500/20'
                          }`}>
                            {displayStatus}
                          </span>
                        </td>
                        {isHR && (
                          <td className="px-4 py-3 text-right text-sm">
                            <div className="flex items-center justify-end gap-2">
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                disabled={isCompleted}
                                onClick={() => !isCompleted && handleOpenDialog(leave)} 
                                title={isCompleted ? "Completed company leave cannot be edited" : "Edit leave"}
                                className={`h-8 w-8 ${isCompleted ? 'opacity-30 cursor-not-allowed text-muted-foreground' : 'text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/20'}`}
                              >
                                <Edit2 className="w-4 h-4" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                disabled={isCompleted}
                                onClick={() => !isCompleted && handleDelete(leave.id)} 
                                title={isCompleted ? "Completed company leave cannot be deleted" : "Delete leave"}
                                className={`h-8 w-8 ${isCompleted ? 'opacity-30 cursor-not-allowed text-muted-foreground' : 'text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20'}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!isLoading && leaves.length > 0 && (
            <TablePagination
              currentPage={page}
              totalItems={leaves.length}
              pageSize={limit}
              onPageChange={setPage}
              onPageSizeChange={setLimit}
            />
          )}
        </CardContent>
      </Card>

      {/* Dialog for Add/Edit */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="w-[calc(100vw-2.5rem)] max-w-[360px] sm:max-w-lg p-0 overflow-hidden border-none shadow-2xl bg-card rounded-2xl sm:rounded-[24px] [&>button]:text-white [&>button]:top-4 [&>button]:right-4 sm:[&>button]:top-5 sm:[&>button]:right-5">
          <DialogHeader className="bg-[#942392] px-5 py-4 pr-11 sm:px-6 sm:py-5 text-left flex flex-row items-center justify-between">
            <DialogTitle className="text-white font-bold text-base sm:text-xl">{editingId ? "Edit Company Leave" : "Add Company Leave"}</DialogTitle>
          </DialogHeader>
          <div className="p-4 sm:p-6 pt-4 space-y-4 sm:space-y-5 max-h-[72vh] overflow-y-auto">
            <div className="grid gap-2">
              <Label className="text-xs sm:text-sm">Leave Name (e.g. Hari Raya, Company Trip)</Label>
              <Input 
                value={formData.leave_name} 
                onChange={(e) => setFormData({ ...formData, leave_name: e.target.value.toUpperCase() })} 
                placeholder="HOLIDAY NAME"
                className="uppercase h-9 sm:h-10 text-xs sm:text-sm"
              />
            </div>
            
            <div className="grid grid-cols-2 gap-3 sm:gap-5">
              <div className="grid gap-2 min-w-0">
                <Label className="text-xs sm:text-sm">Start Date</Label>
                <DatePickerInput 
                  value={formData.start_date} 
                  onChange={(val) => {
                    setFormData(prev => ({
                      ...prev,
                      start_date: val,
                      end_date: prev.end_date && prev.end_date < val ? val : prev.end_date
                    }));
                  }}
                  placeholder="dd/mm/yyyy"
                />
              </div>
              <div className="grid gap-2 min-w-0">
                <Label className="text-xs sm:text-sm">End Date</Label>
                <DatePickerInput 
                  minDate={formData.start_date || undefined}
                  value={formData.end_date} 
                  onChange={(val) => setFormData({ ...formData, end_date: val })} 
                  placeholder="dd/mm/yyyy"
                />
              </div>
            </div>

            {/* Total Days indicator */}
            {formData.start_date && formData.end_date && formData.end_date >= formData.start_date && (() => {
              const start = new Date(formData.start_date);
              const end = new Date(formData.end_date);
              const totalDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
              return (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800">
                  <span className="text-purple-600 dark:text-purple-400 text-lg">📅</span>
                  <span className="text-sm font-semibold text-purple-700 dark:text-purple-300">
                    Total Duration: <span className="text-base">{totalDays}</span> day{totalDays !== 1 ? 's' : ''}
                  </span>
                  {totalDays > 1 && (
                    <span className="text-xs text-purple-500 dark:text-purple-400 ml-auto">
                      {new Date(formData.start_date).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })} – {new Date(formData.end_date).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-3 sm:gap-5">
              <div className="grid gap-2 min-w-0">
                <Label className="text-xs sm:text-sm">Leave Type</Label>
                <Select value={formData.leave_type} onValueChange={(val) => setFormData({ ...formData, leave_type: val })}>
                  <SelectTrigger className="h-9 sm:h-10 text-xs sm:text-sm"><SelectValue placeholder="Select type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Public Holiday">Public Holiday</SelectItem>
                    <SelectItem value="Company Holiday">Company Holiday</SelectItem>
                    <SelectItem value="Emergency Leave">Emergency Leave</SelectItem>
                    <SelectItem value="Special Leave">Special Leave</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2 min-w-0">
                <Label className="text-xs sm:text-sm">Applies To</Label>
                <Select value={formData.applies_to} onValueChange={(val) => setFormData({ ...formData, applies_to: val })}>
                  <SelectTrigger className="h-9 sm:h-10 text-xs sm:text-sm"><SelectValue placeholder="Select coverage" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Staff</SelectItem>
                    <SelectItem value="branch">Specific Branch</SelectItem>
                    <SelectItem value="department">Specific Department</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {formData.applies_to === 'branch' && (
              <div className="grid gap-2">
                <Label>Select Branches</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground" />
                  <Input 
                    value={branchSearch} 
                    onChange={(e) => setBranchSearch(e.target.value)} 
                    placeholder="Search branch name or code..."
                    className="pl-9"
                  />
                {branchSearch && (
                  <button 
                    onClick={() => setBranchSearch('')} 
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                </div>
                <div className="border rounded-md max-h-48 overflow-y-auto p-2 bg-gray-50 dark:bg-gray-900">
                  {branchesList
                    .filter(b => (b.code + " " + b.name).toLowerCase().includes(branchSearch.toLowerCase()))
                    .map(b => {
                      const selected = (formData.branch_id || '').split(',').map(s => s.trim()).filter(Boolean);
                      const isSelected = selected.includes(b.code);
                      return (
                        <div key={b.code} className="flex items-center space-x-2 py-1.5 px-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
                          <Checkbox 
                            id={`branch-${b.code}`} 
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              let newSelected = [...selected];
                              if (checked) newSelected.push(b.code);
                              else newSelected = newSelected.filter(s => s !== b.code);
                              setFormData({ ...formData, branch_id: newSelected.join(',') });
                            }}
                          />
                          <Label htmlFor={`branch-${b.code}`} className="cursor-pointer flex-1">{b.code} — {b.name}</Label>
                        </div>
                      );
                    })
                  }
                  {branchesList.length > 0 && branchesList.filter(b => (b.code + " " + b.name).toLowerCase().includes(branchSearch.toLowerCase())).length === 0 && (
                    <div className="text-sm text-foreground text-center py-4">No branches found</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(formData.branch_id || '').split(',').filter(Boolean).map(code => (
                    <Badge key={code} variant="secondary" className="text-xs">
                      {code}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {formData.applies_to === 'department' && (
              <div className="grid gap-2">
                <Label>Select Departments</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground" />
                  <Input 
                    value={deptSearch} 
                    onChange={(e) => setDeptSearch(e.target.value)} 
                    placeholder="Search department..."
                    className="pl-9"
                  />
                {deptSearch && (
                  <button 
                    onClick={() => setDeptSearch('')} 
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                </div>
                <div className="border rounded-md max-h-48 overflow-y-auto p-2 bg-gray-50 dark:bg-gray-900">
                  {departmentsList
                    .filter(d => (d.name || d.department_name || d).toLowerCase().includes(deptSearch.toLowerCase()))
                    .map(deptObj => {
                      const d = deptObj.name || deptObj.department_name || deptObj;
                      const selected = (formData.department_id || '').split(',').map(s => s.trim()).filter(Boolean);
                      const isSelected = selected.includes(d);
                      return (
                        <div key={d} className="flex items-center space-x-2 py-1.5 px-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded">
                          <Checkbox 
                            id={`dept-${d}`} 
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              let newSelected = [...selected];
                              if (checked) newSelected.push(d);
                              else newSelected = newSelected.filter(s => s !== d);
                              setFormData({ ...formData, department_id: newSelected.join(',') });
                            }}
                          />
                          <Label htmlFor={`dept-${d}`} className="cursor-pointer flex-1">{d}</Label>
                        </div>
                      );
                    })
                  }
                  {departmentsList.length > 0 && departmentsList.filter(d => (d.name || d.department_name || d).toLowerCase().includes(deptSearch.toLowerCase())).length === 0 && (
                    <div className="text-sm text-foreground text-center py-4">No departments found</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(formData.department_id || '').split(',').filter(Boolean).map(name => (
                    <Badge key={name} variant="secondary" className="text-xs">
                      {name}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center space-x-2 pt-2">
              <Checkbox 
                id="is_paid" 
                checked={formData.is_paid} 
                onCheckedChange={(checked) => setFormData({ ...formData, is_paid: checked === true })} 
              />
              <Label htmlFor="is_paid" className="cursor-pointer">This is a paid leave</Label>
            </div>
            
            <div className="grid gap-2 pt-1">
              <Label className="text-xs sm:text-sm">Remarks (Optional)</Label>
              <Input 
                value={formData.remarks || ''} 
                onChange={(e) => setFormData({ ...formData, remarks: e.target.value })} 
                placeholder="Additional notes"
                className="h-9 sm:h-10 text-xs sm:text-sm"
              />
            </div>
          </div>
          <DialogFooter className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-border/40 flex-row justify-end gap-2">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="flex-1 sm:flex-initial h-9 sm:h-10 text-xs sm:text-sm">Cancel</Button>
            <Button onClick={handleSave} className="flex-1 sm:flex-initial h-9 sm:h-10 text-xs sm:text-sm bg-purple-600 hover:bg-purple-700">Save Leave</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={deleteTargetId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTargetId(null);
            setDeleteLeaveError(null);
          }
        }}
        title="Delete Company Leave?"
        description="Are you sure you want to permanently delete this company leave?"
        itemLabel={leaves.find((l) => l.id === deleteTargetId)?.leave_name || ""}
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Delete Leave"
        isDeleting={deletingLeave}
        error={deleteLeaveError}
        onConfirm={confirmDeleteLeave}
      />
    </div>
  );
};

export default CompanyLeaveCalendar;

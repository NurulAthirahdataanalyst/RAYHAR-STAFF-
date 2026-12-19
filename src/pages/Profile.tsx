import { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { formatMyKad, parseMyKad, formatMalaysianPhone, formatDisplayDate, calculateWorkExperience } from "@/utils/mykadUtils";
import { FileText, CalendarDays, Clock as ClockIcon, PhoneCall, CalendarCheck, User, Mail, Building2, ShieldCheck, Calendar, MapPin, Lock, Loader2, ArrowLeft, ArrowRight, Plus, Sparkles, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { API_BASE_URL } from "@/config/api";
import { supabase } from "@/integrations/supabase/client";
import { UserAvatar, getSavedAvatar } from "@/utils/avatarUtils";
import { AvatarPickerModal } from "@/components/profile/AvatarPickerModal";
import profileSkyBanner from "@/assets/profile-sky-banner.png";

const getFullBranchName = (code: string) => {
  const branchNames: Record<string, string> = {
    "HQ": "Rayhar HQ",
    "KMM": "Kemaman",
    "TGG": "Kuala Terengganu",
    "CNH": "Cheneh",
    "KBG": "Kuala Berang",
    "DGN": "Dungun",
    "JTH": "Jertih",
    "KBR": "Kota Baru",
    "RMP": "Rompin",
    "MZM": "Muadzam Shah",
    "SHA": "Shah Alam",
    "BBB": "Bandar Baru Bangi",
    "KUL": "Kuala Lumpur",
    "IPH": "Ipoh",
    "MJG": "Manjung",
    "MLK": "Melaka",
    "KKS": "Kuala Kangsar",
    "TWU": "Tawau",
    "SNS": "Seremban",
    "AOR": "Alor Setar",
    "BTM": "Bertam",
    "BTP": "Batu Pahat",
    "JB": "Johor Bharu"
  };
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode) return "N/A";
  const name = branchNames[cleanCode];
  if (name) {
    return `${name.toUpperCase()} (${cleanCode})`;
  }
  return cleanCode;
};

const Profile = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { role: resolvedRole, userName, userBranch, userDepartment, userId } = useRole();
  const email = user?.email || ""; 

  const [showResetBox, setShowResetBox] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);

  const currentUserId = userId || user?.user_id || user?.id;

  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarId, setAvatarId] = useState<string>(() => getSavedAvatar(currentUserId, email));
  const [profileData, setProfileData] = useState<any>(null);

  useEffect(() => {
    const fetchFullProfile = async () => {
      try {
        if (currentUserId) {
          try {
            const singleRes = await fetch(`${API_BASE_URL}/api/employees/${encodeURIComponent(currentUserId)}`);
            if (singleRes.ok) {
              const singleData = await singleRes.json();
              if (singleData?.success && singleData.employee) {
                setProfileData(singleData.employee);
                return;
              }
            }
          } catch (e) {
            // fallback to list fetch
          }
        }
        const res = await fetch(`${API_BASE_URL}/api/employees`);
        const data = await res.json();
        if (data && Array.isArray(data.employees)) {
          const matched = data.employees.find(
            (e: any) =>
              (currentUserId && String(e.user_id).trim().toLowerCase() === String(currentUserId).trim().toLowerCase()) ||
              (email && String(e.email).trim().toLowerCase() === String(email).trim().toLowerCase())
          );
          if (matched) {
            setProfileData(matched);
          }
        }
      } catch (err) {
        console.warn("Could not fetch user profile details:", err);
      }
    };
    if (currentUserId || email) {
      fetchFullProfile();
    }
  }, [currentUserId, email]);

  const parsedIc = useMemo(() => {
    return parseMyKad(profileData?.ic_number || "");
  }, [profileData?.ic_number]);

  const workExperience = useMemo(() => {
    return calculateWorkExperience(profileData?.join_date);
  }, [profileData?.join_date]);

  useEffect(() => {
    const handleAvatarUpdate = (e: any) => {
      const { avatarId: newAvatarId, userId: eventUserId, email: eventEmail } = e?.detail || {};
      if (eventUserId || eventEmail) {
        const matches = 
          (eventUserId && currentUserId && eventUserId === currentUserId) ||
          (eventEmail && email && eventEmail.toLowerCase() === email.toLowerCase());
        if (matches && newAvatarId) {
          setAvatarId(newAvatarId);
        } else if (matches) {
          setAvatarId(getSavedAvatar(currentUserId, email));
        }
        return;
      }
      setAvatarId(getSavedAvatar(currentUserId, email));
    };
    window.addEventListener("avatarChanged", handleAvatarUpdate);
    return () => window.removeEventListener("avatarChanged", handleAvatarUpdate);
  }, [currentUserId, email]);

  useEffect(() => {
    setAvatarId(getSavedAvatar(currentUserId, email));
  }, [currentUserId, email]);

  const handlePasswordReset = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetEmail = resetEmail.trim() || email;
    if (!targetEmail) {
      toast.error("Please enter your email to proceed.");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(targetEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }

    setResetLoading(true);
    try {
      // 1. Supabase Auth reset
      try {
        await supabase.auth.resetPasswordForEmail(targetEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
      } catch (sbErr) {
        console.warn("Supabase auth reset warning:", sbErr);
      }

      // 2. Backend reset
      try {
        await fetch(`${API_BASE_URL}/api/request-password-reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: targetEmail }),
        });
      } catch (apiErr) {
        console.warn("Backend reset API warning:", apiErr);
      }

      toast.success("If an account exists with this email address, a password reset link has been sent. Please check your inbox.");
      setShowResetBox(false);
      setResetEmail("");
    } catch (err: any) {
      console.error("Password reset error:", err);
      toast.success("If an account exists with this email address, a password reset link has been sent. Please check your inbox.");
      setShowResetBox(false);
      setResetEmail("");
    } finally {
      setResetLoading(false);
    }
  };

  if (!user) return null;

  const profileItems = [
    { label: "Full Name", value: profileData?.name || userName || "N/A", icon: User },
    { label: "Email Address", value: profileData?.email || email || "N/A", icon: Mail },
    { label: "User ID", value: profileData?.user_id || userId || "N/A", icon: ShieldCheck, isMono: true },
    { label: "Branch", value: getFullBranchName(profileData?.branch || userBranch || "HQ"), icon: Building2 },
    { label: "Department", value: profileData?.department || userDepartment || "N/A", icon: MapPin },
    { label: "Status", value: profileData?.status || "Active", icon: Calendar },
    { label: "IC Number (MyKad)", value: profileData?.ic_number ? formatMyKad(profileData.ic_number) : (parsedIc.formatted || "—"), icon: FileText, isMono: true },
    { label: "Date of Birth", value: parsedIc.formattedDob || (profileData?.dob ? new Date(profileData.dob).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : "—"), icon: CalendarDays },
    { label: "Age", value: parsedIc.age !== null ? `${parsedIc.age} years old` : "—", icon: ClockIcon, highlight: true },
    { label: "Gender", value: profileData?.gender || parsedIc.gender || "—", icon: User },
    { label: "Phone Number", value: profileData?.phone ? formatMalaysianPhone(profileData.phone) : "—", icon: PhoneCall, isMono: true },
    { label: "Date of Join", value: profileData?.join_date ? formatDisplayDate(profileData.join_date).toUpperCase() : "—", icon: CalendarCheck },
    { label: "Date Created", value: profileData?.created_at ? formatDisplayDate(profileData.created_at).toUpperCase() : "—", icon: Calendar },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Back to Dashboard + Move to Notification */}
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          className="group mb-1 gap-2 px-0 text-[#942392] hover:bg-transparent hover:text-[#5e0080] transition-all duration-200 touch-target no-global-hover cursor-pointer active:scale-95"
          onClick={() => navigate("/")}
        >
          <ArrowLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-1" />
          <span className="text-[10px] font-black uppercase tracking-widest">
            Back to Dashboard
          </span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="group mb-1 gap-2 px-0 text-[#942392] hover:bg-transparent hover:text-[#5e0080] transition-all duration-200 touch-target no-global-hover cursor-pointer active:scale-95"
          onClick={() => navigate("/notifications")}
        >
          <span className="text-[10px] font-black uppercase tracking-widest">
            Move to Notification
          </span>
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </Button>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 sm:gap-4 lg:gap-6 items-start">
        {/* Left Column (Profile Info & Security Card) */}
        <div className="w-full lg:w-1/3 flex flex-col gap-3 sm:gap-4">
          {/* Profile Info Card - Modern Sky Banner with Overlapping Avatar & Rainbow Ring */}
          <Card className="no-card-anim border border-border/60 shadow-sm bg-card rounded-[28px] overflow-hidden">
            {/* 1. Sky Banner with realistic clouds wallpaper and '+' button (matching Screenshot 2) */}
            <div className="relative h-36 sm:h-44 w-full overflow-hidden bg-sky-200 dark:bg-slate-900">
              <img 
                src={profileSkyBanner} 
                alt="Sky Clouds Banner" 
                className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none" 
              />
              {/* Subtle top gradient vignette for depth */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/10 dark:from-black/30 dark:to-black/30 pointer-events-none" />

              {/* Circular plus (+) button in top right of banner */}
              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 shadow-md backdrop-blur-md flex items-center justify-center hover:scale-110 active:scale-95 transition-all cursor-pointer border border-white/60 dark:border-slate-700 hover:bg-white z-10 group"
                title="Change Avatar"
              >
                <Plus className="w-5 h-5 stroke-[2.5] group-hover:rotate-90 transition-transform duration-300" />
              </button>
            </div>

            {/* 2. Overlapping Avatar with Rainbow Ring */}
            <div className="relative -mt-14 sm:-mt-16 flex justify-center mb-2.5">
              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="relative group cursor-pointer outline-none"
                title="Click to change profile avatar"
              >
                {/* Rainbow Gradient Ring (like Instagram/Story border in Screenshot 1) */}
                <div className="p-[3.5px] rounded-full bg-gradient-to-tr from-[#ec4899] via-[#a855f7] via-[#3b82f6] via-[#10b981] to-[#eab308] shadow-2xl group-hover:scale-105 transition-transform duration-300">
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-card p-1 overflow-hidden flex items-center justify-center border-2 border-white dark:border-slate-900">
                    <UserAvatar avatarId={avatarId} name={userName} className="w-full h-full" />
                  </div>
                </div>

                {/* Edit badge */}
                <div className="absolute bottom-1 right-1 w-7 h-7 rounded-full bg-[#942392] text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform border-2 border-white dark:border-slate-900">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
              </button>
            </div>

            {/* 3. User Details */}
            <div className="text-center px-4 space-y-1">
              <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight uppercase">
                {userName || "User"}
              </h2>
              <div className="flex items-center justify-center gap-2 pt-0.5">
                <Badge variant="secondary" className="text-[10px] uppercase font-black tracking-wider px-3 py-0.5 bg-[#942392]/10 text-[#942392] dark:bg-[#942392]/20 dark:text-purple-300 border-none">
                  {resolvedRole?.replace(/_/g, ' ') || "Employee"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground font-semibold pt-0.5">
                {userDepartment ? `${userDepartment} · ` : ""}{getFullBranchName(userBranch || "HQ")}
              </p>
            </div>

            {/* 4. Stats Summary Pill Box */}
            <div className="mt-4 mx-4 p-3 rounded-2xl bg-muted/40 dark:bg-muted/20 border border-border/50">
              <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
                <div className="px-1.5">
                  <p className="text-xs font-black text-foreground truncate">{userBranch || "HQ"}</p>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">Branch</p>
                </div>
                <div className="px-1.5">
                  <p className="text-xs font-black text-foreground truncate font-mono">{userId || "E001"}</p>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">User ID</p>
                </div>
                <div className="px-1.5">
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <p className="text-xs font-black text-emerald-600 dark:text-emerald-400">Active</p>
                  </div>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">Status</p>
                </div>
              </div>
            </div>

            {/* 5. Change Avatar Button */}
            <div className="mt-3.5 px-4 pb-5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAvatarModalOpen(true)}
                className="w-full rounded-xl text-[11px] font-black uppercase tracking-wider border-[#942392]/30 text-[#942392] hover:bg-[#942392]/10 dark:text-purple-300 dark:border-purple-500/30 transition-colors h-9 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 mr-2 text-[#942392] dark:text-purple-300" />
                Change Profile Avatar
              </Button>
            </div>
          </Card>

          {/* Security & Password Reset Card */}
          <Card className="no-card-anim border border-border/60 shadow-sm bg-card rounded-[28px] p-5 sm:p-6 relative overflow-hidden">
            <div className="absolute right-0 top-0 w-24 h-24 bg-primary/10 rounded-md -mr-8 -mt-8 blur-2xl animate-pulse" />
            <div className="flex items-center gap-3 mb-3 relative z-10">
              <div className="p-2 bg-primary/10 rounded-xl text-primary">
                <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <h2 className="text-sm sm:text-base font-black text-foreground uppercase tracking-tight">Security Settings</h2>
            </div>
            
            <p className="text-xs text-muted-foreground font-semibold leading-relaxed mb-4 relative z-10">
              Need to change or forgot your password? Request a secure password reset link directly to your registered email address.
            </p>

            {/* Email Reset Box */}
            <div className="flex flex-col gap-3 p-3 rounded-[16px] bg-[#FBF0FF] dark:bg-[#942392]/10 border border-[#942392]/15 text-xs shadow-sm relative z-10">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-bold">
                  <svg className="w-4 h-4 text-[#942392]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6l8-6a2 2 0 0 1 2.4 0l8 6Z"/>
                    <path d="m22 10-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10"/>
                  </svg>
                  <button
                    type="button"
                    onClick={() => setShowResetBox(!showResetBox)}
                    className="hover:underline text-left cursor-pointer transition-all text-slate-600 dark:text-slate-300 font-bold"
                  >
                    Forgot Password?
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowResetBox(!showResetBox)}
                  className="text-[#942392] dark:text-purple-400 font-black hover:underline cursor-pointer transition-colors"
                >
                  Reset via Email
                </button>
              </div>

              {showResetBox && (
                <div className="pt-2 border-t border-[#942392]/10 animate-in fade-in slide-in-from-top-2 duration-300">
                  <p className="text-[10px] text-slate-600 dark:text-slate-400 mb-2 font-medium">
                    Enter your email to receive a secure password reset link.
                  </p>
                  <div className="flex gap-2">
                    <Input
                      type="email"
                      placeholder="you@company.com"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="h-8 text-xs !bg-white dark:!bg-slate-900 !text-slate-900 dark:!text-slate-100 border-[#942392]/30 placeholder:!text-slate-400 placeholder:!text-gray-400 placeholder:!font-normal focus-visible:!ring-[#942392]"
                    />
                    <Button
                      type="button"
                      onClick={handlePasswordReset}
                      disabled={resetLoading}
                      className="h-8 bg-[#942392] hover:bg-[#5e0080] text-white text-xs font-bold rounded-md px-3 flex items-center justify-center shrink-0"
                    >
                      {resetLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        "Send Link"
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Details Card */}
        <Card className="no-card-anim flex-1 border border-border/60 shadow-sm bg-card rounded-[28px] w-full">
          <CardHeader className="border-b border-border/50 py-4 px-5 sm:px-6">
            <CardTitle className="text-sm sm:text-base font-black uppercase tracking-tight text-foreground flex items-center gap-3">
              <div className="p-2 bg-[#942392]/10 rounded-xl text-[#942392]">
                <User className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <span>Account Information</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:gap-3.5 grid-cols-1 sm:grid-cols-2 p-4 sm:p-5 md:p-6">
            {profileItems.map((item, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 flex items-start gap-3 transition-colors hover:border-[#942392]/30"
              >
                <item.icon className="w-4 h-4 text-[#942392] mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black dark:text-white block">
                    {item.label}
                  </span>
                  <span
                    className={`text-xs font-bold block mt-1 break-words ${item.isMono ? "font-mono" : ""} ${
                      item.highlight ? "text-[#942392]" : "text-foreground"
                    }`}
                  >
                    {item.value}
                  </span>
                </div>
              </div>
            ))}

            {/* Work Experience Card (matching Employee Detail) */}
            <div className="p-4 bg-purple-50/60 dark:bg-purple-950/20 rounded-2xl border border-purple-200/70 dark:border-purple-800/50 flex items-start gap-3">
              <TrendingUp className="w-4 h-4 text-[#942392] mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-[10px] font-black text-[#942392] uppercase tracking-widest block">
                  Work Experience
                </span>
                {workExperience.isValid ? (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="text-xs font-black text-[#942392]">
                      Total Days: {workExperience.totalDaysLabel}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-purple-900 border border-purple-200 text-[#942392] dark:text-purple-200">
                      Duration: {workExperience.durationLabel}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-bold text-muted-foreground block mt-1">—</span>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Avatar Selection Modal */}
      <AvatarPickerModal
        open={avatarModalOpen}
        onOpenChange={setAvatarModalOpen}
        currentAvatarId={avatarId}
        userName={userName || "User"}
        userId={currentUserId}
        userEmail={email}
        onAvatarSaved={(newId) => setAvatarId(newId)}
      />
    </div>
  );
};

export default Profile;

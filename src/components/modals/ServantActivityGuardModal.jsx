import React, { useState, useEffect } from 'react';
import { useServantActivityCheck } from '../../hooks/useServantActivityCheck';
import { formatFridayDateArabic } from '../../utils/dateHelpers';
import { db, doc, setDoc, updateDoc } from '../../firebase';
import { logAuditEvent, AUDIT_CATEGORIES } from '../../services/auditLogger';
import { triggerHapticSuccess } from '../../utils/feedback';
import { 
  CheckCircle2, 
  XCircle, 
  Calendar, 
  Sparkles, 
  Loader2, 
  Send, 
  ShieldAlert,
  Church,
  BookOpen,
  Users,
  Wine
} from 'lucide-react';

// الأنشطة الأساسية الأربعة للخدمة مع أيقونات ووصف توضيحي
const SERVICE_ACTIVITIES = [
  { id: 'service', label: 'حضور الخدمة', desc: 'المشاركة والتواجد في خدمة مدارس الأحد', icon: Church },
  { id: 'liturgy', label: 'حضور القداس', desc: 'حضور القداس الإلهي والتناول', icon: Wine },
  { id: 'meeting', label: 'حضور اجتماع الخدام', desc: 'حضور اجتماع الخدام الأسبوعي والصلاة', icon: Users },
  { id: 'preparation', label: 'التحضير للدرس', desc: 'إعداد وتحضير درس الفصل للأسبوع', icon: BookOpen }
];

export default function ServantActivityGuardModal() {
  const { isPendingCheck, setIsPendingCheck, lastFridayDate, servant } = useServantActivityCheck();

  const [status, setStatus] = useState(null); // 'attended' | 'absent' | null
  const [selectedActivities, setSelectedActivities] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // ── القفل التام والإجباري (Hard Lock): منع الهروب عبر زر Escape ──
  useEffect(() => {
    if (!isPendingCheck) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isPendingCheck]);

  // إذا لم يكن الفحص معلقاً، لا يتم رسم أي شيء
  if (!isPendingCheck) return null;

  const formattedDate = formatFridayDateArabic(lastFridayDate);

  // الخادم مسجل: استخراج البيانات للتخزين
  const servantId = String(servant?.id || servant?.code || servant?.servantCode || '');
  const servantName = typeof servant?.name === 'object' 
    ? servant?.name?.name 
    : (servant?.name || servant?.displayName || 'خادم');
  const servantPhone = servant?.phone || servant?.phoneNumber || '';
  const stage = servant?.assignedStage || servant?.stage || servant?.grade || 
    (Array.isArray(servant?.assignedStages) ? servant.assignedStages[0] : '') || '';
  const className = servant?.assignedClass || servant?.myClass || 
    (Array.isArray(servant?.myClasses) ? servant.myClasses[0] : '') || servant?.className || '';

  // التحقق من صحة الإدخال لتمكين زر التسجيل
  const isAttendedValid = status === 'attended' && selectedActivities.length > 0;
  const isAbsentValid = status === 'absent';
  const canSubmit = (isAttendedValid || isAbsentValid) && !isSubmitting;

  const handleSelectStatus = (newStatus) => {
    setStatus(newStatus);
    setErrorMessage('');
    if (newStatus === 'absent') {
      setSelectedActivities([]);
    }
  };

  const handleToggleActivity = (label) => {
    setErrorMessage('');
    setSelectedActivities((prev) => 
      prev.includes(label) 
        ? prev.filter((item) => item !== label)
        : [...prev, label]
    );
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      const docId = `${servantId}_${lastFridayDate}`;

      const payload = {
        servantId: servantId || 'unknown',
        servantName: servantName || 'خادم',
        servantPhone: servantPhone || '',
        stage: stage || '',
        className: className || '',
        fridayDate: lastFridayDate,
        status: status, // 'attended' | 'absent'
        activities: status === 'attended' ? selectedActivities : [],
        submittedAt: new Date().toISOString()
      };

      // 1. حفظ المستند في Firestore داخل مجموعة servantActivityLogs
      const logDocRef = doc(db, 'servantActivityLogs', docId);
      await setDoc(logDocRef, payload);

      // 2. تحديث الحقل الأسبوعي في سجل الخادم (weeklyFollowUp) للتكامل مع الشاشات الأخرى
      if (servant?.id) {
        try {
          const isAttended = status === 'attended';
          const weeklyFollowUpUpdate = {
            ...(servant.weeklyFollowUp || {}),
            [lastFridayDate]: {
              attendanceService: isAttended && (selectedActivities.includes('حضور الخدمة') || selectedActivities.length > 0),
              attendanceLiturgy: isAttended && selectedActivities.includes('حضور القداس'),
              attendanceMeeting: isAttended && selectedActivities.includes('حضور اجتماع الخدام'),
              preparation: isAttended && (selectedActivities.includes('التحضير للدرس') || selectedActivities.includes('تحضير درس'))
            }
          };

          await updateDoc(doc(db, 'servants', servant.id), {
            weeklyFollowUp: weeklyFollowUpUpdate
          });
        } catch (syncErr) {
          console.warn('[ServantActivityGuardModal] Could not sync weeklyFollowUp:', syncErr);
        }
      }

      // 3. تخزين الكاش المحلي لتفادي أي وميض
      localStorage.setItem(`servant_activity_logged_${docId}`, 'true');

      // 4. تسجيل في سجل التدقيق والمراجعة
      try {
        await logAuditEvent({
          action: 'توثيق نشاط الخادم الأسبوعي (أنا رايح فين؟)',
          category: AUDIT_CATEGORIES.SERVANTS,
          details: `سجل الخادم ${servantName} نشاط يوم الجمعة ${lastFridayDate}: الحالة [${status === 'attended' ? 'حاضر' : 'غائب'}]، الأنشطة: [${payload.activities.join('، ') || 'لا يوجد'}]`,
          targetName: servantName,
          targetId: servantId,
          performerName: servantName,
          performerId: servantId,
          performerRole: servant?.role || 'خادم'
        });
      } catch (auditErr) {
        console.warn('[ServantActivityGuardModal] Audit log error:', auditErr);
      }

      // 5. تغذية راجعة حسية
      await triggerHapticSuccess();

      // 6. رفع القفل فورياً
      setIsPendingCheck(false);
    } catch (err) {
      console.error('[ServantActivityGuardModal] Error submitting activity log:', err);
      setErrorMessage('حدث خطأ أثناء حفظ النشاط. يرجى التأكد من اتصال الإنترنت والمحاولة ثانية.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto pointer-events-auto select-none"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="servant-activity-title"
    >
      <div 
        className="relative w-full max-w-xl bg-white dark:bg-[#1e293b] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/80 p-6 sm:p-8 my-auto text-right animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Badge & Title */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-blue-500/30 mb-3">
            <Sparkles className="w-7 h-7 text-white animate-pulse" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-black mb-2">
            <span>📌</span>
            <span>أنا رايح فين؟</span>
          </div>

          <h2 id="servant-activity-title" className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mb-2 tracking-tight">
            توثيق نشاط خدمة الجمعة الماضي
          </h2>

          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 text-sm font-bold border border-slate-200/80 dark:border-slate-700">
            <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>نشاط خدمة يوم {formattedDate || lastFridayDate}</span>
          </div>

          <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm font-semibold mt-3 max-w-md leading-relaxed">
            يرجى توثيق حضورك وأنشطتك في الخدمة لتتمكن من متابعة افتقاد فصولك واستخدام النظام.
          </p>
        </div>

        {/* Servant Info Strip */}
        <div className="bg-slate-50 dark:bg-[#0f172a]/60 rounded-2xl p-3 sm:p-4 mb-6 border border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 dark:text-slate-500">الخادم:</span>
            <span className="text-slate-900 dark:text-white font-black">{servantName}</span>
          </div>
          {(stage || className) && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400 dark:text-slate-500">المسؤولية:</span>
              <span className="text-blue-600 dark:text-blue-400 font-bold">{[stage, className].filter(Boolean).join(' - ')}</span>
            </div>
          )}
        </div>

        {/* ── الخياران الأساسيان (حضرت / محضرتش) ── */}
        <div className="mb-6">
          <label className="block text-slate-700 dark:text-slate-300 text-sm font-black mb-3">
            هل حضرت الخدمة يوم الجمعة الماضي؟ <span className="text-rose-500">*</span>
          </label>

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {/* خيار حضرت */}
            <button
              type="button"
              onClick={() => handleSelectStatus('attended')}
              className={`p-4 sm:p-5 rounded-2xl border-2 font-black transition-all duration-200 flex flex-col items-center justify-center gap-2 text-center cursor-pointer ${
                status === 'attended'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-md shadow-emerald-500/10 ring-2 ring-emerald-500/30'
                  : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/30'
              }`}
            >
              <CheckCircle2 className={`w-8 h-8 ${status === 'attended' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
              <span className="text-base sm:text-lg">✅ حضرت</span>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">تحديد الأنشطة التي قمت بها</span>
            </button>

            {/* خيار محضرتش */}
            <button
              type="button"
              onClick={() => handleSelectStatus('absent')}
              className={`p-4 sm:p-5 rounded-2xl border-2 font-black transition-all duration-200 flex flex-col items-center justify-center gap-2 text-center cursor-pointer ${
                status === 'absent'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-700 dark:text-rose-300 shadow-md shadow-rose-500/10 ring-2 ring-rose-500/30'
                  : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-300 dark:hover:border-rose-700 hover:bg-rose-50/30'
              }`}
            >
              <XCircle className={`w-8 h-8 ${status === 'absent' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
              <span className="text-base sm:text-lg">❌ محضرتش</span>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">تسجيل الاعتذار عن الحضور</span>
            </button>
          </div>
        </div>

        {/* ── قائمة الأنشطة (تظهر فقط عند اختيار "حضرت") ── */}
        {status === 'attended' && (
          <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-[#0f172a]/70 border border-slate-200 dark:border-slate-800 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center justify-between mb-3">
              <label className="text-slate-900 dark:text-white text-sm font-black">
                حدد الأنشطة التي شاركت بها في هذا الأسبوع: <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md">
                اختر نشاطاً واحداً على الأقل
              </span>
            </div>

            <div className="space-y-2.5">
              {SERVICE_ACTIVITIES.map((activity) => {
                const IconComponent = activity.icon;
                const isChecked = selectedActivities.includes(activity.label);
                return (
                  <label
                    key={activity.id}
                    onClick={() => handleToggleActivity(activity.label)}
                    className={`flex items-center gap-3.5 p-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                      isChecked
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-700 text-blue-900 dark:text-blue-200 shadow-sm'
                        : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-300 dark:hover:border-blue-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}} // Controlled by label click
                      className="w-5 h-5 rounded-md text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />

                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700/80 text-blue-600 dark:text-blue-400 shrink-0">
                      <IconComponent className="w-4 h-4" />
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-black text-sm text-slate-900 dark:text-white">
                        {activity.label}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold truncate">
                        {activity.desc}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>

            {selectedActivities.length === 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400 font-bold mt-2.5 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>يجب اختيار نشاط واحد على الأقل لتفعيل زر التسجيل.</span>
              </p>
            )}
          </div>
        )}

        {/* Error message if any */}
        {errorMessage && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* ── زر الإرسال (تنفيذ وتسجيل) ── */}
        <div className="pt-2">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className={`w-full py-4 px-6 rounded-2xl font-black text-base sm:text-lg flex items-center justify-center gap-3 transition-all duration-200 shadow-xl cursor-pointer ${
              canSubmit
                ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-blue-500/25 hover:shadow-blue-500/40 active:scale-[0.99]'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 shadow-none cursor-not-allowed border border-slate-300 dark:border-slate-700'
            }`}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>جاري الحفظ والتسجيل...</span>
              </>
            ) : (
              <>
                <Send className="w-5 h-5" />
                <span>تنفيذ وتسجيل</span>
              </>
            )}
          </button>
        </div>

        {/* Footer Note */}
        <div className="text-center mt-4">
          <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
            🔒 نظام التوثيق الإجباري الأسبوعي لنشاط الخادم — غير قابل للتخطي
          </p>
        </div>
      </div>
    </div>
  );
}

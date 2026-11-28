import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../../constants';
import { normalizeArabic } from '../../utils/dashboardHelpers';
import {
  BarChart2,
  Users,
  UserCheck,
  Calendar,
  Church,
  Heart,
  ShoppingBag,
  ArrowLeftRight,
  Flame,
  Gift,
  Bell
} from 'lucide-react';

export function MasterAdminConsole({ studentsList = [], servantsList = [], portalMode = 'admin' }) {
  const navigate = useNavigate();
  const { isStageServant, isClassServant, servant, isGeneralAdmin, authorizedClasses } = useAuth();

  const allowedStages = useMemo(() => {
    if (isGeneralAdmin) return Object.keys(STAGE_CLASS_MAP);
    if (!servant) return [];
    if (Array.isArray(servant.assignedStages) && servant.assignedStages.length > 0) {
      const stages = servant.assignedStages.filter(st => Object.keys(STAGE_CLASS_MAP).includes(st));
      if (stages.length > 0) return stages;
    }
    const rawStage = servant.assignedStage || servant.grade || '';
    const stages = [];
    if (rawStage.includes('ابتدائي') || rawStage.includes('ابتدائى')) stages.push('ابتدائي');
    if (rawStage.includes('اعدادي') || rawStage.includes('اعدادى')) stages.push('اعدادي');
    if (rawStage.includes('ثانوي') || rawStage.includes('ثانوى')) stages.push('ثانوي');
    if (stages.length === 0 && authorizedClasses && authorizedClasses.length > 0) {
      Object.entries(STAGE_CLASS_MAP).forEach(([st, classes]) => {
        if (classes.some(c => authorizedClasses.includes(c))) stages.push(st);
      });
    }
    return stages.length > 0 ? stages : Object.keys(STAGE_CLASS_MAP);
  }, [isGeneralAdmin, servant, authorizedClasses]);

  const myStage = allowedStages[0] || '';
  const isStageLocked = !isGeneralAdmin && (isStageServant || isClassServant || allowedStages.length <= 1) && Boolean(myStage);

  const [selectedStage, setSelectedStage] = useState(() => (
    isStageLocked ? myStage : (localStorage.getItem('master_console_stage') || '')
  ));
  const [selectedClass, setSelectedClass] = useState(() => localStorage.getItem('master_console_class') || '');

  const effectiveStage = isStageLocked ? myStage : selectedStage;

  const availableClassOptions = useMemo(() => {
    if (!effectiveStage) return [];
    const stageClasses = STAGE_CLASS_MAP[effectiveStage] || [];
    if (isGeneralAdmin) return stageClasses;
    const authList = authorizedClasses || [];
    const intersection = stageClasses.filter(c => authList.some(ac => normalizeArabic(ac) === normalizeArabic(c)));
    return intersection.length > 0 ? intersection : authList;
  }, [effectiveStage, isGeneralAdmin, authorizedClasses]);

  const effectiveClass = useMemo(() => {
    if (!effectiveStage) return '';
    if (!isGeneralAdmin && availableClassOptions.length > 0) {
      return availableClassOptions.includes(selectedClass) ? selectedClass : availableClassOptions[0];
    }
    return selectedClass;
  }, [effectiveStage, isGeneralAdmin, availableClassOptions, selectedClass]);

  const handleStageChange = (e) => {
    if (isStageLocked) return;
    const val = e.target.value;
    setSelectedStage(val);
    setSelectedClass('');
    localStorage.setItem('master_console_stage', val);
    localStorage.removeItem('master_console_class');
  };

  const handleClassChange = (e) => {
    const val = e.target.value;
    setSelectedClass(val);
    localStorage.setItem('master_console_class', val);
  };

  const stats = useMemo(() => {
    if (!effectiveStage || !effectiveClass) return null;

    const normStage = normalizeArabic(effectiveStage);
    const normClass = normalizeArabic(effectiveClass);

    const filteredStudents = studentsList.filter(s => (
      normalizeArabic(s.stage || s.schoolGrade || '') === normStage &&
      normalizeArabic(s.class || s.assignedClass || '') === normClass
    ));

    const filteredServants = servantsList.filter(s => {
      const stageMatch = normalizeArabic(s.assignedStage || s.grade || '') === normStage;
      if (!stageMatch) return false;

      const allClasses = [
        ...(s.myClasses || []),
        ...(s.managedClasses || []),
        ...(s.assignedClass ? [s.assignedClass] : []),
        ...(s.assignment ? [s.assignment] : []),
      ];

      return allClasses.some(c => normalizeArabic(c) === normClass);
    });

    const today = new Date();
    const lastFriday = new Date();
    lastFriday.setDate(today.getDate() - ((today.getDay() + 2) % 7));
    const y = lastFriday.getFullYear();
    const m = String(lastFriday.getMonth() + 1).padStart(2, '0');
    const d = String(lastFriday.getDate()).padStart(2, '0');
    const targetFridayStr = `${y}-${m}-${d}`;
    const targetFridayEndTime = new Date(y, lastFriday.getMonth(), lastFriday.getDate(), 23, 59, 59).getTime();

    const currentMonthEndTime = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59).getTime();
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    const getCleanCreatedAtTime = (st) => {
      if (!st) return 0;
      if (st.createdAt === null) return Date.now();
      if (typeof st.createdAt === 'undefined') return 0;
      if (typeof st.createdAt.toDate === 'function') return st.createdAt.toDate().getTime();
      if (st.createdAt && typeof st.createdAt.seconds === 'number') {
        return st.createdAt.seconds * 1000;
      }
      const t = new Date(st.createdAt).getTime();
      return isNaN(t) ? 0 : t;
    };

    let totalStudentsForAttendance = 0;
    let totalStudentsForMonthly = 0;
    let lastFridayCount = 0;
    let lastFridayLiturgyCount = 0;
    let absentStudentsCount = 0;
    let phoneCalledCount = 0;
    let homeVisitedCount = 0;

    filteredStudents.forEach(st => {
      const createdAtTime = getCleanCreatedAtTime(st);
      const isAttended = st.attendance && st.attendance.some(dStr => dStr && dStr.startsWith(targetFridayStr));
      const isLiturgyAttended = st.liturgyAttendance && st.liturgyAttendance.some(dStr => dStr && dStr.startsWith(targetFridayStr));

      const existedLastFriday = (targetFridayEndTime >= createdAtTime) || isAttended || isLiturgyAttended;
      const existedInMonth = currentMonthEndTime >= createdAtTime;

      if (existedLastFriday) {
        totalStudentsForAttendance++;
        if (isAttended) {
          lastFridayCount++;
        } else {
          absentStudentsCount++;
          const phoneStatus = st.phoneVisitations?.[targetFridayStr]?.status;
          if (phoneStatus === 'called' || phoneStatus === 'visited' || phoneStatus === 'late_attended') {
            phoneCalledCount++;
          }
        }
        if (isLiturgyAttended) {
          lastFridayLiturgyCount++;
        }
      }

      if (existedInMonth) {
        totalStudentsForMonthly++;
        const hv = st.homeVisitations || {};
        const isHomeVisited = hv[currentMonthStr] && (hv[currentMonthStr].status === 'visited' || hv[currentMonthStr].status === 'late_attended');
        if (isHomeVisited) {
          homeVisitedCount++;
        }
      }
    });

    const homeRate = totalStudentsForMonthly ? Math.round((homeVisitedCount / totalStudentsForMonthly) * 100) : 0;
    const phoneRate = absentStudentsCount > 0 ? Math.round((phoneCalledCount / absentStudentsCount) * 100) : 100;
    const totalStreak = filteredStudents.reduce((acc, curr) => acc + (curr.currentStreak ?? curr.attendanceStreak ?? 0), 0);

    return {
      totalStudents: filteredStudents.length,
      totalStudentsForAttendance,
      totalServants: filteredServants.length,
      lastFriday: lastFridayCount,
      lastFridayLiturgy: lastFridayLiturgyCount,
      phoneRate,
      homeRate,
      streak: totalStreak
    };
  }, [effectiveStage, effectiveClass, studentsList, servantsList]);

  const handleNavigation = (path, extraState = {}) => {
    if (!effectiveStage || !effectiveClass) return;
    navigate(path, { state: { prefilledStage: effectiveStage, prefilledClass: effectiveClass, ...extraState } });
  };

  const basePath = portalMode === 'servant' ? '/servant' : '/admin';
  const notificationsPath = portalMode === 'servant' ? '/servant/dashboard?tab=notifications' : '/admin?tab=notifications';

  return (
    <div className="bg-slate-900/50 border border-slate-800 p-6 rounded-2xl w-full text-right mt-6">
      <div className="flex items-center gap-2 mb-6 border-b border-slate-800 pb-3">
        <BarChart2 className="text-blue-500" size={24} />
        <h2 className="text-xl font-bold text-white">
          {isStageServant
            ? `لوحة التحكم المخصصة لمرحلة ${myStage} 🏫`
            : portalMode === 'servant'
            ? 'لوحة التحكم المخصصة للخادم 🏫'
            : 'الرئيسه للأمين العام'}
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div>
          <label className="block text-slate-400 text-sm mb-2 font-medium">المرحلة الدراسية</label>
          <select
            value={effectiveStage}
            onChange={handleStageChange}
            disabled={isStageLocked}
            className="w-full bg-[#1e293b]/60 border border-slate-700/50 text-white rounded-xl p-3 focus:outline-none focus:border-blue-500 disabled:opacity-75 disabled:cursor-not-allowed font-bold"
          >
            <option value="" className="bg-[#0f172a] text-white">-- اختر المرحلة الدراسية --</option>
            {allowedStages.map(stage => (
              <option key={stage} value={stage} className="bg-[#0f172a] text-white">{stage}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-400 text-sm mb-2 font-medium">اختر الفصل</label>
          <select
            value={effectiveClass}
            onChange={handleClassChange}
            disabled={!effectiveStage || (!isGeneralAdmin && availableClassOptions.length <= 1)}
            className="w-full bg-[#1e293b]/60 border border-slate-700/50 text-white rounded-xl p-3 focus:outline-none focus:border-blue-500 disabled:opacity-50 font-bold"
          >
            {(isGeneralAdmin || availableClassOptions.length > 1) && (
              <option value="" className="bg-[#0f172a] text-white">-- اختر الفصل --</option>
            )}
            {availableClassOptions.map(cls => (
              <option key={cls} value={cls} className="bg-[#0f172a] text-white">{cls}</option>
            ))}
          </select>
        </div>
      </div>

      {stats ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
            <div className="bg-[#1e293b]/40 p-4 rounded-xl border border-slate-700/40">
              <div className="flex justify-between items-center mb-2"><Users className="text-blue-400" size={20} /><span className="text-xs text-slate-400 font-bold">إجمالي الطلاب</span></div>
              <p className="text-2xl font-bold text-white">{stats.totalStudents}</p>
            </div>

            <div className="bg-[#1e293b]/40 p-4 rounded-xl border border-slate-700/40">
              <div className="flex justify-between items-center mb-2"><UserCheck className="text-green-400" size={20} /><span className="text-xs text-slate-400 font-bold">عدد خدام مدارس الأحد</span></div>
              <p className="text-2xl font-bold text-white">{stats.totalServants}</p>
            </div>

            <div className="bg-[#1e293b]/40 p-4 rounded-xl border border-slate-700/40">
              <div className="flex justify-between items-center mb-2"><Calendar className="text-purple-400" size={20} /><span className="text-xs text-slate-400 font-bold">حضور آخر جمعة</span></div>
              <p className="text-2xl font-bold text-white">{stats.lastFriday}/{stats.totalStudentsForAttendance}</p>
            </div>

            <div className="bg-[#1e293b]/40 p-4 rounded-xl border border-slate-700/40">
              <div className="flex justify-between items-center mb-2"><Church className="text-teal-400" size={20} /><span className="text-xs text-slate-400 font-bold">حضور القداس</span></div>
              <p className="text-2xl font-bold text-white">{stats.lastFridayLiturgy}/{stats.totalStudentsForAttendance}</p>
            </div>

            <div className="bg-[#1e293b]/40 p-3 rounded-xl border border-slate-700/40 flex flex-col justify-between">
              <div className="flex justify-between items-center mb-1 pb-1 border-b border-slate-700/30">
                <Heart className="text-rose-400" size={16} />
                <span className="text-xs text-slate-400 font-bold">نسبة الافتقاد</span>
              </div>
              <div className="flex flex-col gap-1 text-right mt-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-300 font-medium">الافتقاد الأسبوعي:</span>
                  <span className="font-bold text-white text-sm">{stats.phoneRate}%</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-300 font-medium">الافتقاد المنزلي:</span>
                  <span className="font-bold text-white text-sm">{stats.homeRate}%</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button type="button" onClick={() => handleNavigation(`${basePath}/attendance`)} className="flex items-center justify-center gap-2 p-4 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><Calendar size={18} /><span>كشوف حضور المخدومين للفصل</span></button>
            <button type="button" onClick={() => handleNavigation(`${basePath}/visitation`)} className="flex items-center justify-center gap-2 p-4 bg-teal-600 hover:bg-teal-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><Heart size={18} /><span>كشوف الافتقاد للفصل</span></button>
            {(isGeneralAdmin || isStageServant) && (
              <button type="button" onClick={() => handleNavigation('/admin/servants')} className="flex items-center justify-center gap-2 p-4 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><UserCheck size={18} /><span>إدارة خدام مدارس الأحد للفصل</span></button>
            )}
            <button type="button" onClick={() => handleNavigation('/admin/store')} className="flex items-center justify-center gap-2 p-4 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-xl border border-slate-700 transition-all cursor-pointer"><ShoppingBag size={18} /><span>المعرض</span></button>
            <button type="button" onClick={() => handleNavigation(`${basePath}/orders`)} className="flex items-center justify-center gap-2 p-4 bg-violet-600 hover:bg-violet-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><ArrowLeftRight size={18} /><span>طلبات معرض الصفات</span></button>
            <button type="button" onClick={() => handleNavigation(`${basePath}/gifts`, { activeTab: 'four_weeks' })} className="flex items-center justify-center gap-2 p-4 bg-orange-600 hover:bg-orange-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><Flame size={18} /><span>نظام متابعة الـ 4 أسابيع</span></button>
            <button type="button" onClick={() => handleNavigation(`${basePath}/gifts`, { activeTab: 'birthdays' })} className="flex items-center justify-center gap-2 p-4 bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-xl transition-all cursor-pointer border-none"><Gift size={18} /><span>نظام متابعة أعياد الميلاد</span></button>
            <button type="button" onClick={() => navigate(notificationsPath)} className="flex items-center justify-center gap-2 p-4 bg-[#271e48] hover:bg-[#34275e] text-white font-medium rounded-xl transition-all cursor-pointer border-none"><Bell size={18} /><span>لوحة تحكم الإشعارات 🔔</span></button>
          </div>
        </>
      ) : (
        <div className="text-center py-6 text-slate-500 text-sm bg-slate-950/40 rounded-xl border border-slate-800/50 border-dashed">يرجى اختيار المرحلة والفصل لعرض الإحصائيات الفورية والوصول السريع.</div>
      )}
    </div>
  );
}

export default MasterAdminConsole;

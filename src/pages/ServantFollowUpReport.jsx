import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, db, collection, setDoc } from '../firebase';
import { Save, ArrowRight, ClipboardList, Activity, Phone, CheckCircle2, ChevronLeft, User, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getLastFridayDate } from '../utils/dateHelpers';

const normalizeArabic = (str) => {
    if (!str) return '';
    return str
        .replace(/[أإآا]/g, 'ا')
        .replace(/[ىي]/g, 'ي')
        .replace(/[ةه]/g, 'ه')
        .trim();
};

const getCleanCreatedAtTime = (s) => {
    try {
        if (!s || !s.createdAt) return 0;
        if (s.createdAt.toDate) {
            return s.createdAt.toDate().getTime();
        }
        if (typeof s.createdAt.seconds === 'number') {
            return s.createdAt.seconds * 1000;
        }
        return new Date(s.createdAt).getTime();
    } catch (e) {
        console.error("Error parsing createdAt:", e);
        return 0;
    }
};

const isServantActiveInWeek = (s, fridayStr) => {
    const createdTime = getCleanCreatedAtTime(s);
    if (createdTime === 0) return true; // default active
    
    const parts = fridayStr.split('-');
    const friday = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    friday.setHours(23, 59, 59, 999);
    
    return createdTime <= friday.getTime();
};

const getFridayKeyForDate = (dateObj) => {
    try {
        if (!dateObj) return '';
        const d = new Date(dateObj);
        if (isNaN(d.getTime())) return '';
        const daysToFriday = (5 - d.getDay() + 7) % 7;
        const friday = new Date(d);
        friday.setDate(d.getDate() + daysToFriday);
        const y = friday.getFullYear();
        const m = String(friday.getMonth() + 1).padStart(2, '0');
        const day = String(friday.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    } catch (e) {
        return '';
    }
};

const generateWeeks = () => {
    const weeks = [];
    const today = new Date();
    
    const currentFridayKey = getLastFridayDate(today);
    const parts = currentFridayKey ? currentFridayKey.split('-') : [];
    const currentFriday = parts.length === 3 
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) 
        : new Date();
    currentFriday.setHours(23, 59, 59, 999);
    
    const minFriday = new Date(2026, 5, 19); // Friday June 19, 2026
    minFriday.setHours(0, 0, 0, 0);
    
    for (let i = 0; i < 52; i++) {
        const friday = new Date(currentFriday);
        friday.setDate(currentFriday.getDate() - (i * 7));
        friday.setHours(23, 59, 59, 999);
        
        if (friday.getTime() < minFriday.getTime()) {
            break;
        }
        
        const saturday = new Date(friday);
        saturday.setDate(friday.getDate() - 6);
        saturday.setHours(0, 0, 0, 0);
        
        const y = friday.getFullYear();
        const m = String(friday.getMonth() + 1).padStart(2, '0');
        const dStr = String(friday.getDate()).padStart(2, '0');
        const fridayStr = `${y}-${m}-${dStr}`;
        
        const options = { month: 'short', day: 'numeric' };
        const label = `أسبوع الجمعة ${friday.toLocaleDateString('ar-EG', options)} (${saturday.toLocaleDateString('ar-EG', options)} - ${friday.toLocaleDateString('ar-EG', options)})`;
        
        weeks.push({
            key: fridayStr,
            label: label,
            fridayDate: friday,
            saturdayDate: saturday
        });
    }
    return weeks;
};

const getFridaysInMonth = (year, month) => {
    const fridays = [];
    const minFriday = new Date(2026, 5, 19); // Friday June 19, 2026
    minFriday.setHours(0, 0, 0, 0);
    
    const date = new Date(year, month - 1, 1);
    while (date.getDay() !== 5) {
        date.setDate(date.getDate() + 1);
    }
    
    while (date.getMonth() === month - 1) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const dStr = String(date.getDate()).padStart(2, '0');
        const fridayStr = `${y}-${m}-${dStr}`;
        
        const tempDate = new Date(date);
        tempDate.setHours(0, 0, 0, 0);
        
        if (tempDate.getTime() >= minFriday.getTime()) {
            fridays.push(fridayStr);
        }
        date.setDate(date.getDate() + 7);
    }
    return fridays;
};

export default function ServantFollowUpReport() {
    const navigate = useNavigate();
    const { servant: authServant, loading: authLoading } = useAuth();
    const [servant, setServant] = useState(authServant || null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);

    const weeksList = useMemo(() => generateWeeks(), []);
    const [reportType, setReportType] = useState('weekly');
    const [selectedWeekKey, setSelectedWeekKey] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [students, setStudents] = useState([]);
    const [studentsLoading, setStudentsLoading] = useState(true);

    // Sync servant in real-time from Firestore
    useEffect(() => {
        if (!authServant?.id) {
            if (!authLoading) {
                navigate('/login');
            }
            return;
        }

        const unsub = onSnapshot(doc(db, 'servants', authServant.id), (snap) => {
            if (snap.exists()) {
                setServant({ id: snap.id, ...snap.data() });
            } else {
                setServant(authServant);
            }
            setLoading(false);
        }, (err) => {
            console.error("Error fetching servant profile:", err);
            setLoading(false);
        });

        return () => unsub();
    }, [authServant?.id, authLoading, navigate]);

    // Fetch students to aggregate visitation data
    useEffect(() => {
        const unsub = onSnapshot(collection(db, 'students'), (snap) => {
            const list = [];
            snap.forEach(docSnap => {
                list.push({ id: docSnap.id, ...docSnap.data() });
            });
            setStudents(list);
            setStudentsLoading(false);
        }, (error) => {
            console.error("Error fetching students:", error);
            setStudentsLoading(false);
        });
        return unsub;
    }, []);

    // Set default selected week key
    useEffect(() => {
        if (weeksList.length > 0 && !selectedWeekKey) {
            const currentFridayKey = getFridayKeyForDate(new Date());
            const matched = weeksList.find(w => w.key === currentFridayKey);
            if (matched) {
                setSelectedWeekKey(matched.key);
            } else {
                setSelectedWeekKey(weeksList[0].key);
            }
        }
    }, [weeksList, selectedWeekKey]);

    const currentFridaysOfMonth = useMemo(() => {
        return getFridaysInMonth(selectedYear, selectedMonth);
    }, [selectedYear, selectedMonth]);

    const activeFridays = useMemo(() => {
        return currentFridaysOfMonth.filter(fKey => isServantActiveInWeek(servant, fKey));
    }, [currentFridaysOfMonth, servant]);

    const monthlyStats = useMemo(() => {
        const fCount = activeFridays.length;
        if (fCount === 0) return { service: 0, liturgy: 0, meeting: 0, prep: 0, fCount: 0 };
        
        let service = 0;
        let liturgy = 0;
        let meeting = 0;
        let prep = 0;
        
        activeFridays.forEach(fKey => {
            const data = servant?.weeklyFollowUp?.[fKey] || {};
            if (data.attendanceService) service++;
            if (data.attendanceLiturgy) liturgy++;
            if (data.attendanceMeeting) meeting++;
            if (data.preparation) prep++;
        });
        
        return {
            service,
            liturgy,
            meeting,
            prep,
            fCount
        };
    }, [activeFridays, servant]);

    const visitationActivity = useMemo(() => {
        if (!servant || !servant.id || students.length === 0) {
            return { homeVisits: [], phoneVisits: [] };
        }

        const homeVisits = [];
        const phoneVisits = [];

        const isMatchServant = (record) => {
            if (!record) return false;
            
            const servantIdStr = String(servant.id || '').trim();
            const servantCode = String(servant.code || servant.servantCode || servant.id || '').trim();
            const rawName = typeof servant.name === 'object' ? servant.name?.name : servant.name;
            const servantName = (rawName || '').trim();
            const normServantName = normalizeArabic(servantName);
            const servantUid = String(servant.uid || '').trim();

            const recordServantId = String(record.servantId || '').trim();
            const recordServantName = String(record.servantName || '').trim();

            // 1. Direct ID / Code / UID matching
            if (recordServantId) {
                if (servantIdStr && recordServantId === servantIdStr) return true;
                if (servantCode && recordServantId === servantCode) return true;
                if (servantUid && recordServantId === servantUid) return true;
            }

            // 2. Array of IDs (for home visitation partners)
            if (Array.isArray(record.visitedByIds) && record.visitedByIds.some(vId => {
                const sVId = String(vId || '').trim();
                return (servantIdStr && sVId === servantIdStr) || (servantCode && sVId === servantCode) || (servantUid && sVId === servantUid);
            })) {
                return true;
            }

            // 3. Array of servant names (visitedBy) with Arabic Normalization
            if (Array.isArray(record.visitedBy) && record.visitedBy.some(nameStr => {
                if (!nameStr) return false;
                const normNameStr = normalizeArabic(nameStr);
                if (normServantName && normNameStr.includes(normServantName)) return true;
                if (servantCode && nameStr.includes(servantCode)) return true;
                return false;
            })) {
                return true;
            }

            // 4. Servant name string (servantName) - handle "Name - Code" format with Arabic Normalization
            if (recordServantName) {
                const normRecordName = normalizeArabic(recordServantName);
                if (normServantName && normRecordName.includes(normServantName)) return true;
                if (servantCode && recordServantName.includes(servantCode)) return true;
            }

            return false;
        };

        if (reportType === 'weekly') {
            const selectedWeek = weeksList.find(w => w.key === selectedWeekKey);
            if (!selectedWeek) return { homeVisits: [], phoneVisits: [] };

            const startOfWeek = new Date(selectedWeek.saturdayDate);
            startOfWeek.setHours(0, 0, 0, 0);
            const endOfWeek = new Date(selectedWeek.fridayDate);
            endOfWeek.setHours(23, 59, 59, 999);

            students.forEach(st => {
                if (st.homeVisitations) {
                    Object.entries(st.homeVisitations).forEach(([key, record]) => {
                        if (record && (record.status === 'visited' || record.status === 'late_attended')) {
                            if (isMatchServant(record)) {
                                let isMatchWeek = false;
                                if (record.timestamp) {
                                    const t = new Date(record.timestamp).getTime();
                                    if (!isNaN(t) && t >= startOfWeek.getTime() && t <= endOfWeek.getTime()) {
                                        isMatchWeek = true;
                                    }
                                }
                                if (!isMatchWeek) {
                                    const fKey = getFridayKeyForDate(record.timestamp);
                                    if (key === selectedWeekKey || (fKey && fKey === selectedWeekKey)) {
                                        isMatchWeek = true;
                                    }
                                }

                                if (isMatchWeek) {
                                    homeVisits.push({
                                        studentId: st.id,
                                        studentName: st.name,
                                        className: st.assignedClass || st.grade || '—',
                                        type: 'home',
                                        date: record.timestamp ? new Date(record.timestamp).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }) : '—',
                                        status: record.status === 'visited' ? 'افتُقد' : 'افتقاد متأخر',
                                        note: record.note || ''
                                    });
                                }
                            }
                        }
                    });
                }

                if (st.phoneVisitations) {
                    Object.entries(st.phoneVisitations).forEach(([key, record]) => {
                        if (record && (record.status === 'called' || record.status === 'late_attended')) {
                            if (isMatchServant(record)) {
                                let isMatchWeek = (key === selectedWeekKey);
                                if (!isMatchWeek && record.timestamp) {
                                    const t = new Date(record.timestamp).getTime();
                                    if (!isNaN(t) && t >= startOfWeek.getTime() && t <= endOfWeek.getTime()) {
                                        isMatchWeek = true;
                                    }
                                }

                                if (isMatchWeek) {
                                    phoneVisits.push({
                                        studentId: st.id,
                                        studentName: st.name,
                                        className: st.assignedClass || st.grade || '—',
                                        type: 'phone',
                                        date: record.timestamp ? new Date(record.timestamp).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }) : '—',
                                        status: record.status === 'called' ? 'مكالمة تليفونية' : 'مكالمة متأخرة',
                                        note: record.note || ''
                                    });
                                }
                            }
                        }
                    });
                }
            });
        } else {
            const monthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

            students.forEach(st => {
                if (st.homeVisitations) {
                    Object.entries(st.homeVisitations).forEach(([key, record]) => {
                        if (record && (record.status === 'visited' || record.status === 'late_attended')) {
                            if (isMatchServant(record)) {
                                let isMatchMonth = key === monthPrefix || key.startsWith(monthPrefix);
                                if (!isMatchMonth && record.timestamp) {
                                    const d = new Date(record.timestamp);
                                    if (!isNaN(d.getTime())) {
                                        isMatchMonth = d.getFullYear() === selectedYear && (d.getMonth() + 1) === selectedMonth;
                                    }
                                }

                                if (isMatchMonth) {
                                    homeVisits.push({
                                        studentId: st.id,
                                        studentName: st.name,
                                        className: st.assignedClass || st.grade || '—',
                                        type: 'home',
                                        date: record.timestamp ? new Date(record.timestamp).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }) : '—',
                                        status: record.status === 'visited' ? 'افتُقد' : 'افتقاد متأخر',
                                        note: record.note || ''
                                    });
                                }
                            }
                        }
                    });
                }

                if (st.phoneVisitations) {
                    Object.entries(st.phoneVisitations).forEach(([key, record]) => {
                        if (record && (record.status === 'called' || record.status === 'late_attended')) {
                            if (isMatchServant(record)) {
                                let isMatchMonth = key.startsWith(monthPrefix);
                                if (!isMatchMonth && record.timestamp) {
                                    const d = new Date(record.timestamp);
                                    if (!isNaN(d.getTime())) {
                                        isMatchMonth = d.getFullYear() === selectedYear && (d.getMonth() + 1) === selectedMonth;
                                    }
                                }

                                if (isMatchMonth) {
                                    phoneVisits.push({
                                        studentId: st.id,
                                        studentName: st.name,
                                        className: st.assignedClass || st.grade || '—',
                                        type: 'phone',
                                        date: record.timestamp ? new Date(record.timestamp).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }) : '—',
                                        status: record.status === 'called' ? 'مكالمة تليفونية' : 'مكالمة متأخرة',
                                        note: record.note || '',
                                        weekKey: key
                                    });
                                }
                            }
                        }
                    });
                }
            });
        }

        return { homeVisits, phoneVisits };
    }, [students, servant, reportType, selectedWeekKey, selectedMonth, selectedYear, weeksList]);

    const handleToggleWeeklyFollowUp = async (weekKey, field, currentValue) => {
        if (!servant?.id || servant.allowSelfFollowUp === false) return;
        
        const updatedWeeklyFollowUp = {
            ...(servant.weeklyFollowUp || {}),
            [weekKey]: {
                ...(servant.weeklyFollowUp?.[weekKey] || {}),
                [field]: !currentValue
            }
        };

        // Update local state immediately for instant responsive UI
        setServant(prev => ({
            ...prev,
            weeklyFollowUp: updatedWeeklyFollowUp
        }));

        try {
            await updateDoc(doc(db, 'servants', servant.id), {
                weeklyFollowUp: updatedWeeklyFollowUp
            });

            // مزامنة مع سجل توثيق نشاط الخادم (servantActivityLogs)
            const targetData = updatedWeeklyFollowUp[weekKey] || {};
            const activities = [];
            if (targetData.attendanceService) activities.push('حضور الخدمة');
            if (targetData.attendanceLiturgy) activities.push('حضور القداس');
            if (targetData.attendanceMeeting) activities.push('حضور اجتماع الخدام');
            if (targetData.preparation) activities.push('التحضير للدرس');
            
            setDoc(doc(db, 'servantActivityLogs', `${servant.id}_${weekKey}`), {
                servantId: String(servant?.id || servant?.code || ''),
                servantName: typeof servant?.name === 'object' ? servant?.name?.name : (servant?.name || ''),
                servantPhone: servant?.phone || '',
                stage: servant?.assignedStage || servant?.stage || '',
                className: servant?.assignedClass || servant?.myClass || '',
                fridayDate: weekKey,
                status: activities.length > 0 ? 'attended' : 'absent',
                activities,
                submittedAt: new Date().toISOString()
            }, { merge: true }).catch(() => {});
        } catch (error) {
            console.error("Error updating weekly follow-up:", error);
            alert('حدث خطأ أثناء تحديث المتابعة');
        }
    };

    const handleSaveAll = async () => {
        if (!servant?.id || servant.allowSelfFollowUp === false) return;
        setSaving(true);
        try {
            if (selectedWeekKey) {
                const targetData = servant?.weeklyFollowUp?.[selectedWeekKey] || {};
                const activities = [];
                if (targetData.attendanceService) activities.push('حضور الخدمة');
                if (targetData.attendanceLiturgy) activities.push('حضور القداس');
                if (targetData.attendanceMeeting) activities.push('حضور اجتماع الخدام');
                if (targetData.preparation) activities.push('التحضير للدرس');
                
                await setDoc(doc(db, 'servantActivityLogs', `${servant.id}_${selectedWeekKey}`), {
                    servantId: String(servant?.id || servant?.code || ''),
                    servantName: typeof servant?.name === 'object' ? servant?.name?.name : (servant?.name || ''),
                    servantPhone: servant?.phone || '',
                    stage: servant?.assignedStage || servant?.stage || '',
                    className: servant?.assignedClass || servant?.myClass || '',
                    fridayDate: selectedWeekKey,
                    status: activities.length > 0 ? 'attended' : 'absent',
                    activities,
                    submittedAt: new Date().toISOString()
                }, { merge: true });
            }

            setSaveSuccess(true);
            setTimeout(() => setSaveSuccess(false), 3000);
        } catch (error) {
            console.error("Error saving follow up:", error);
            alert('حدث خطأ أثناء حفظ التعديلات');
        } finally {
            setSaving(false);
        }
    };

    if (loading || authLoading) {
        return (
            <div className="min-h-[70vh] flex flex-col items-center justify-center gap-4" dir="rtl">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 dark:border-blue-400"></div>
                <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">جاري تحميل سجل المتابعة والتقارير...</p>
            </div>
        );
    }

    const servantName = typeof servant?.name === 'object' ? servant?.name?.name : (servant?.name || 'الخادم');
    const servantRole = normalizeArabic(servant?.role) === 'امين فصل' ? 'خادم فصل' : (servant?.role || 'خادم');
    const isSelfFollowUpAllowed = servant?.allowSelfFollowUp !== false;

    return (
        <div className="max-w-5xl mx-auto px-4 py-8" dir="rtl">
            {/* Top Navigation & Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <Link
                        to="/servant/profile"
                        className="inline-flex items-center gap-2 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 font-bold text-sm mb-2 transition-colors"
                    >
                        <ArrowRight size={18} />
                        العودة للملف الشخصي
                    </Link>
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
                        <span>سجل المتابعة والتقارير الشاملة</span>
                        <span className="text-xs bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400 px-3 py-1 rounded-full font-bold">
                            {servantRole}
                        </span>
                    </h1>
                    <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mt-1">
                        خادم المسيح: <strong className="text-slate-800 dark:text-slate-200">{servantName}</strong> {servant?.assignedClass ? `• ${servant.assignedClass}` : ''}
                    </p>
                </div>

                {/* Report Type Switcher */}
                <div className="flex bg-slate-100 dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 self-start sm:self-center">
                    <button
                        type="button"
                        onClick={() => setReportType('weekly')}
                        className={`px-5 py-2.5 rounded-xl font-black text-sm transition-all cursor-pointer border-0 ${
                            reportType === 'weekly'
                            ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                        }`}
                    >
                        تقرير أسبوعي
                    </button>
                    <button
                        type="button"
                        onClick={() => setReportType('monthly')}
                        className={`px-5 py-2.5 rounded-xl font-black text-sm transition-all cursor-pointer border-0 ${
                            reportType === 'monthly'
                            ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                        }`}
                    >
                        تقرير شهري
                    </button>
                </div>
            </div>

            {/* Main Content Card */}
            <div className="bg-white dark:bg-[#1e293b] rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-200 dark:border-slate-800 mb-8 space-y-8">
                
                {/* Header & Filter Controls */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
                            <ClipboardList size={26} />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-900 dark:text-white">سجل متابعة الخادم الأسبوعية والشهرية</h2>
                            <p className="text-slate-500 dark:text-slate-400 text-xs font-bold mt-0.5">استعراض وتعديل حضور وتقييم الخادم الذاتي</p>
                        </div>
                    </div>

                    <div className="w-full sm:w-auto">
                        {reportType === 'weekly' ? (
                            <div className="flex gap-2 items-center w-full sm:w-auto">
                                <span className="font-bold text-slate-600 dark:text-slate-400 shrink-0 text-sm">الأسبوع:</span>
                                <select
                                    value={selectedWeekKey}
                                    onChange={e => setSelectedWeekKey(e.target.value)}
                                    className="w-full sm:w-auto p-2.5 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors cursor-pointer text-sm"
                                >
                                    {weeksList.map(w => (
                                        <option key={w.key} value={w.key}>{w.label}</option>
                                    ))}
                                </select>
                            </div>
                        ) : (
                            <div className="flex gap-2 items-center w-full sm:w-auto flex-wrap">
                                <span className="font-bold text-slate-600 dark:text-slate-400 shrink-0 text-sm">الشهر:</span>
                                <select
                                    value={selectedMonth}
                                    onChange={e => setSelectedMonth(Number(e.target.value))}
                                    className="p-2.5 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors cursor-pointer text-sm"
                                >
                                    {Array.from({ length: 12 }, (_, idx) => (
                                        <option key={idx + 1} value={idx + 1}>
                                            {new Date(0, idx).toLocaleDateString('ar-EG', { month: 'long' })}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    value={selectedYear}
                                    onChange={e => setSelectedYear(Number(e.target.value))}
                                    className="p-2.5 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors cursor-pointer text-sm"
                                >
                                    {[2025, 2026, 2027].map(year => (
                                        <option key={year} value={year}>{year}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                </div>

                {/* Status Display: Weekly vs Monthly */}
                {reportType === 'weekly' ? (
                    (() => {
                        const fData = servant?.weeklyFollowUp?.[selectedWeekKey] || {};
                        const isWeekActive = isServantActiveInWeek(servant, selectedWeekKey);
                        
                        if (!isWeekActive) {
                            return (
                                <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl text-slate-500 dark:text-slate-400 text-sm font-bold flex items-center gap-2">
                                    <span>ℹ️</span>
                                    <span>هذا الأسبوع يسبق تاريخ انضمامك الفعلي للخدمة، ولذلك لا يدخل ضمن متابعتك الأسبوعية.</span>
                                </div>
                            );
                        }

                        return (
                            <>
                                {!isSelfFollowUpAllowed && (
                                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 rounded-2xl text-amber-800 dark:text-amber-300 text-sm font-bold flex items-center gap-2">
                                        <span>🔒</span>
                                        <span>تم إيقاف التسجيل الذاتي لنشاط الأسبوع الماضي لحسابك. يقوم أمين المرحلة بتسجيل المتابعة الأسبوعية لك من عنده.</span>
                                    </div>
                                )}
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                                {/* 1. حضور الخدمة */}
                                <div className="flex flex-col gap-2 p-5 bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl items-center text-center shadow-xs">
                                    <span className="text-slate-600 dark:text-slate-300 font-bold text-sm">حضور الخدمة</span>
                                    <button
                                        type="button"
                                        disabled={!isSelfFollowUpAllowed}
                                        onClick={() => isSelfFollowUpAllowed && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceService', !!fData.attendanceService)}
                                        className={`mt-2 w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl font-black text-sm transition-all border-0 ${!isSelfFollowUpAllowed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer active:scale-95'} ${
                                            fData.attendanceService
                                            ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 shadow-xs'
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        {fData.attendanceService ? '✅ حضر' : '❌ غياب / لم يسجل'}
                                    </button>
                                </div>

                                {/* 2. حضور القداس */}
                                <div className="flex flex-col gap-2 p-5 bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl items-center text-center shadow-xs">
                                    <span className="text-slate-600 dark:text-slate-300 font-bold text-sm">حضور القداس</span>
                                    <button
                                        type="button"
                                        disabled={!isSelfFollowUpAllowed}
                                        onClick={() => isSelfFollowUpAllowed && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceLiturgy', !!fData.attendanceLiturgy)}
                                        className={`mt-2 w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl font-black text-sm transition-all border-0 ${!isSelfFollowUpAllowed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer active:scale-95'} ${
                                            fData.attendanceLiturgy
                                            ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 shadow-xs'
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        {fData.attendanceLiturgy ? '✅ حضر' : '❌ غياب / لم يسجل'}
                                    </button>
                                </div>

                                {/* 3. حضور اجتماع الخدام */}
                                <div className="flex flex-col gap-2 p-5 bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl items-center text-center shadow-xs">
                                    <span className="text-slate-600 dark:text-slate-300 font-bold text-sm">حضور اجتماع الخدام</span>
                                    <button
                                        type="button"
                                        disabled={!isSelfFollowUpAllowed}
                                        onClick={() => isSelfFollowUpAllowed && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceMeeting', !!fData.attendanceMeeting)}
                                        className={`mt-2 w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl font-black text-sm transition-all border-0 ${!isSelfFollowUpAllowed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer active:scale-95'} ${
                                            fData.attendanceMeeting
                                            ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 shadow-xs'
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        {fData.attendanceMeeting ? '✅ حضر' : '❌ غياب / لم يسجل'}
                                    </button>
                                </div>

                                {/* 4. التحضير للدرس */}
                                <div className="flex flex-col gap-2 p-5 bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl items-center text-center shadow-xs">
                                    <span className="text-slate-600 dark:text-slate-300 font-bold text-sm">التحضير للدرس</span>
                                    <button
                                        type="button"
                                        disabled={!isSelfFollowUpAllowed}
                                        onClick={() => isSelfFollowUpAllowed && handleToggleWeeklyFollowUp(selectedWeekKey, 'preparation', !!fData.preparation)}
                                        className={`mt-2 w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl font-black text-sm transition-all border-0 ${!isSelfFollowUpAllowed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer active:scale-95'} ${
                                            fData.preparation
                                            ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 shadow-xs'
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        {fData.preparation ? '✅ حضر' : '❌ غياب / لم يسجل'}
                                    </button>
                                </div>
                            </div>
                            </>
                        );
                    })()
                ) : (
                    (() => {
                        if (monthlyStats.fCount === 0) {
                            return (
                                <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl text-slate-500 dark:text-slate-400 text-sm font-bold flex items-center gap-2">
                                    <span>ℹ️</span>
                                    <span>لا توجد أسابيع نشطة لك في هذا الشهر.</span>
                                </div>
                            );
                        }

                        const statsList = [
                            { label: 'حضور الخدمة', value: monthlyStats.service, color: 'from-blue-500 to-indigo-600' },
                            { label: 'حضور القداس', value: monthlyStats.liturgy, color: 'from-emerald-500 to-teal-600' },
                            { label: 'حضور اجتماع الخدام', value: monthlyStats.meeting, color: 'from-purple-500 to-violet-600' },
                            { label: 'التحضير للدرس', value: monthlyStats.prep, color: 'from-amber-500 to-orange-500' }
                        ];

                        return (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                                {statsList.map(st => {
                                    const pct = Math.round((st.value / monthlyStats.fCount) * 100);
                                    return (
                                        <div key={st.label} className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between shadow-xs">
                                            <span className="text-slate-800 dark:text-white font-bold text-sm mb-2 block">{st.label}</span>
                                            <div className="flex items-baseline gap-2 mb-3">
                                                <span className="text-2xl font-black text-slate-900 dark:text-white">{pct}%</span>
                                                <span className="text-sm font-extrabold text-slate-500 dark:text-slate-400">({st.value} من {monthlyStats.fCount})</span>
                                            </div>
                                            <div className="w-full bg-slate-200 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                                                <div className={`bg-gradient-to-r ${st.color} h-full rounded-full transition-all duration-500`} style={{ width: `${pct}%` }}></div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        );
                    })()
                )}

                {/* Visitation Activity Section */}
                <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
                            <Activity size={26} />
                        </div>
                        <div>
                            <h3 className="text-lg font-black text-slate-900 dark:text-white">نشاط الافتقاد للخادم</h3>
                            <p className="text-slate-500 dark:text-slate-400 text-xs font-semibold mt-0.5">
                                {reportType === 'weekly' ? 'إجمالي ومتابعة الافتقاد خلال هذا الأسبوع' : 'إجمالي ومتابعة الافتقاد خلال هذا الشهر'}
                            </p>
                        </div>
                    </div>

                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                        <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between relative overflow-hidden shadow-xs">
                            <div>
                                <span className="text-slate-500 dark:text-slate-400 font-bold text-sm block mb-1">الافتقاد المنزلي</span>
                                <h4 className="text-2xl font-black text-slate-900 dark:text-white">
                                    {visitationActivity.homeVisits.length} {visitationActivity.homeVisits.length === 1 ? 'زيارة' : visitationActivity.homeVisits.length === 2 ? 'زيارتان' : visitationActivity.homeVisits.length >= 3 && visitationActivity.homeVisits.length <= 10 ? 'زيارات' : 'زيارة'}
                                </h4>
                            </div>
                            <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-500 to-teal-600"></div>
                        </div>

                        <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between relative overflow-hidden shadow-xs">
                            <div>
                                <span className="text-slate-500 dark:text-slate-400 font-bold text-sm block mb-1">الافتقاد التلفوني</span>
                                <h4 className="text-2xl font-black text-slate-900 dark:text-white">
                                    {visitationActivity.phoneVisits.length} {visitationActivity.phoneVisits.length === 1 ? 'مكالمة' : visitationActivity.phoneVisits.length === 2 ? 'مكالمتان' : visitationActivity.phoneVisits.length >= 3 && visitationActivity.phoneVisits.length <= 10 ? 'مكالمات' : 'مكالمة'}
                                </h4>
                            </div>
                            <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-500 to-indigo-600"></div>
                        </div>
                    </div>

                    {/* Detailed Log Table */}
                    <div className="bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                        <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
                            <h4 className="font-bold text-slate-800 dark:text-white text-sm">سجل تفاصيل الافتقاد</h4>
                        </div>
                        
                        {studentsLoading ? (
                            <div className="p-8 text-center text-slate-400 font-bold text-sm">جاري تحميل بيانات الافتقاد...</div>
                        ) : (visitationActivity.homeVisits.length === 0 && visitationActivity.phoneVisits.length === 0) ? (
                            <div className="p-8 text-center text-slate-400 font-bold text-sm">
                                لا توجد افتقادات مسجلة باسمك في هذه الفترة.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-right border-collapse text-sm">
                                    <thead>
                                        <tr className="bg-slate-100/60 dark:bg-slate-900/40 text-slate-700 dark:text-white text-xs font-black uppercase tracking-wider">
                                            <th className="py-3 px-4 border-b border-slate-200 dark:border-slate-800">المخدوم</th>
                                            <th className="py-3 px-4 border-b border-slate-200 dark:border-slate-800">الفصل</th>
                                            <th className="py-3 px-4 border-b border-slate-200 dark:border-slate-800 text-center">النوع</th>
                                            <th className="py-3 px-4 border-b border-slate-200 dark:border-slate-800 text-center">التاريخ</th>
                                            <th className="py-3 px-4 border-b border-slate-200 dark:border-slate-800">تفاصيل / ملاحظات</th>
                                        </tr>
                                    </thead>
                                    <tbody className="text-slate-600 dark:text-slate-300 divide-y divide-slate-100 dark:divide-slate-800">
                                        {[...visitationActivity.homeVisits, ...visitationActivity.phoneVisits].map((v, index) => (
                                            <tr key={index} className="hover:bg-blue-50/20 dark:hover:bg-blue-900/10 transition-colors">
                                                <td className="py-3.5 px-4 font-black">
                                                    <Link to={`/servant/student/${v.studentId}`} className="text-blue-600 dark:text-blue-400 hover:underline">
                                                        {v.studentName}
                                                    </Link>
                                                </td>
                                                <td className="py-3.5 px-4 font-bold">{v.className}</td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black ${
                                                        v.type === 'home' 
                                                        ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400' 
                                                        : 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                                                    }`}>
                                                        {v.type === 'home' ? '🏠 زيارة منزلية' : '📞 مكالمة تلفونية'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-center font-bold">{v.date}</td>
                                                <td className="py-3.5 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 max-w-xs truncate" title={v.note}>
                                                    {v.note || <span className="text-slate-300 dark:text-slate-600 italic">لا توجد ملاحظات</span>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                {/* Save Feedback Alert */}
                {saveSuccess && (
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 rounded-2xl flex items-center gap-2 font-bold text-sm animate-in fade-in">
                        <CheckCircle2 size={20} />
                        <span>تم حفظ وتوثيق جميع التعديلات في سجلك بنجاح! 🌟</span>
                    </div>
                )}

                {/* Action Save Button */}
                {isSelfFollowUpAllowed && (
                    <button 
                        onClick={handleSaveAll} 
                        disabled={saving}
                        className="w-full bg-blue-600 dark:bg-blue-500 text-white py-4 rounded-2xl font-black shadow-lg hover:bg-blue-700 dark:hover:bg-blue-600 transition-all flex items-center justify-center gap-2 text-lg active:scale-[0.99] cursor-pointer disabled:opacity-50"
                    >
                        <Save size={24} />
                        {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                    </button>
                )}
            </div>
        </div>
    );
}

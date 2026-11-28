import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { collection, doc, onSnapshot, updateDoc, setDoc, db } from '../firebase';
import { Users, User, CheckCircle, Home, CalendarDays, ShoppingBag, Flame, ClipboardList, Gift, MapPin, Bell, Save, Lock, ChevronLeft } from 'lucide-react';
import { STAGE_CLASS_MAP } from '../constants';
import { normalizeArabic, filterStudentsForServant } from '../utils/dashboardHelpers';
import { getLastFridayDate } from '../utils/dateHelpers';
import { useAuth } from '../context/AuthContext';

const MODULE_LOAD_TIME = Date.now();

const generateWeeks = () => {
    const weeks = [];
    const today = new Date();
    
    // Find the Friday at the end of the current week (from Saturday to Friday)
    const lastFridayStr = getLastFridayDate(today);
    const [y, m, d] = lastFridayStr.split('-').map(Number);
    const currentFriday = new Date(y, m - 1, d);
    currentFriday.setHours(23, 59, 59, 999);
    
    const minFriday = new Date(2026, 5, 19); // Friday June 19, 2026
    minFriday.setHours(0, 0, 0, 0);
    
    for (let i = 0; i < 52; i++) { // max 52 weeks
        const friday = new Date(currentFriday);
        friday.setDate(currentFriday.getDate() - (i * 7));
        friday.setHours(0, 0, 0, 0);
        
        if (friday.getTime() < minFriday.getTime()) {
            break;
        }
        
        const saturday = new Date(friday);
        saturday.setDate(friday.getDate() - 6);
        
        const y = friday.getFullYear();
        const m = String(friday.getMonth() + 1).padStart(2, '0');
        const dStr = String(friday.getDate()).padStart(2, '0');
        const fridayStr = `${y}-${m}-${dStr}`;
        
        const options = { month: 'short', day: 'numeric' };
        const label = `الجمعة ${friday.toLocaleDateString('ar-EG', options)} (من السبت ${saturday.toLocaleDateString('ar-EG', options)} إلى الجمعة ${friday.toLocaleDateString('ar-EG', options)})`;
        
        weeks.push({
            key: fridayStr,
            label: label,
            fridayDate: friday,
            saturdayDate: saturday
        });
    }
    return weeks;
};

const weeksList = generateWeeks();

const getCleanCreatedAtTime = (s) => {
    if (!s) return 0;
    if (s.createdAt === null) return MODULE_LOAD_TIME;
    if (typeof s.createdAt === 'undefined') return 0;
    try {
        if (typeof s.createdAt.toDate === 'function') {
            return s.createdAt.toDate().getTime();
        }
        if (typeof s.createdAt.seconds === 'number') {
            return s.createdAt.seconds * 1000;
        }
        const t = new Date(s.createdAt).getTime();
        return Number.isNaN(t) ? 0 : t;
    } catch (e) {
        console.error("Error parsing createdAt:", e);
        return 0;
    }
};

const isServantActiveInWeek = (s, fridayStr) => {
    const createdTime = getCleanCreatedAtTime(s);
    if (createdTime === 0) return true; // default active for older accounts
    
    const parts = fridayStr.split('-');
    const friday = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    friday.setHours(23, 59, 59, 999);
    
    return createdTime <= friday.getTime();
};

export default function ServantProfile() {
    const { servant: authServant, isGeneralAdmin, isServant, loading: authLoading, authorizedClasses } = useAuth();
    const [servant, setServant] = useState(null);
    const [loading, setLoading] = useState(true);
    const [formData, setFormData] = useState({ name: '', phone: '', address: '', birthDate: '' });
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [students, setStudents] = useState([]);
    const [selectedStage, setSelectedStage] = useState(() => localStorage.getItem('selectedStageFilter') || '');
    const [selectedClass, setSelectedClass] = useState(() => localStorage.getItem('selectedClassFilter') || '');
    const [selectedWeekKey, setSelectedWeekKey] = useState(() => weeksList[0].key);
    const isActive = isServantActiveInWeek(servant, selectedWeekKey);

    const isInit = useRef(false);
    const navigate = useNavigate();

    const resolvedServantId = authServant?.id || localStorage.getItem('servantId') || '';

    useEffect(() => {
        if (authLoading) return;

        if (!isGeneralAdmin && !isServant) {
            navigate('/admin/login');
            return;
        }

        if (isGeneralAdmin && !resolvedServantId) {
            navigate('/admin');
            return;
        }

        if (!resolvedServantId) {
            navigate('/admin/login');
            return;
        }

        const unsub = onSnapshot(doc(db, 'servants', resolvedServantId), (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                setServant({ id: docSnap.id, ...data });
                
                if (!isInit.current) {
                    const sanitizedName = typeof data.name === 'object' ? data.name.name : data.name;
                    setFormData({
                        name: sanitizedName || '',
                        phone: data.phone || '',
                        address: data.address || '',
                        birthDate: data.birthDate || ''
                    });
                    isInit.current = true;
                }
            } else {
                navigate('/admin/login');
            }
            setLoading(false);
        }, (error) => {
            console.error("Error fetching servant:", error);
            setLoading(false);
        });

        return () => unsub();
    }, [authLoading, isGeneralAdmin, isServant, resolvedServantId, navigate]);

    const servantScope = useMemo(() => {
        const target = servant || authServant;
        if (!target) return null;
        return target;
    }, [servant, authServant]);

    const servantScopeKey = useMemo(() => {
        if (!servantScope) return '';
        return [
            servantScope.id,
            servantScope.role,
            servantScope.assignedStage,
            servantScope.grade,
            servantScope.assignedClass,
            servantScope.assignment,
            ...(Array.isArray(servantScope.assignedStages) ? servantScope.assignedStages : []),
            ...(Array.isArray(servantScope.managedClasses) ? servantScope.managedClasses : []),
            ...(Array.isArray(servantScope.myClasses) ? servantScope.myClasses : []),
            ...(Array.isArray(authorizedClasses) ? authorizedClasses : [])
        ].filter(Boolean).join('|');
    }, [servantScope, authorizedClasses]);

    // Decoupled students listener — does NOT tear down on weeklyFollowUp checkbox toggles
    useEffect(() => {
        if (authLoading || !servantScopeKey || !servantScope) return;
        const unsubStudents = onSnapshot(collection(db, 'students'), (snap) => {
            const stuList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            const visibleStudents = filterStudentsForServant(stuList, servantScope, authorizedClasses);
            setStudents(visibleStudents);
        }, (error) => {
            console.error("Error fetching servant students:", error);
        });

        return () => unsubStudents();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [authLoading, servantScopeKey]);

    const allowedStages = useMemo(() => {
        if (!servant) return [];
        if (Array.isArray(servant.assignedStages) && servant.assignedStages.length > 0) {
            const stages = servant.assignedStages.filter(st => Object.keys(STAGE_CLASS_MAP).includes(st));
            if (stages.length > 0) return stages;
        }
        const rawStage = servant.assignedStage || servant.grade || '';
        const normRawStage = normalizeArabic(rawStage);
        const stages = [];
        if (normRawStage.includes('ابتدائي')) stages.push('ابتدائي');
        if (normRawStage.includes('اعدادي')) stages.push('اعدادي');
        if (normRawStage.includes('ثانوي')) stages.push('ثانوي');
        
        const allClasses = [
            ...(Array.isArray(servant.managedClasses) ? servant.managedClasses : []),
            ...(Array.isArray(servant.myClasses) ? servant.myClasses : []),
            servant.assignedClass,
            servant.assignment
        ].filter(Boolean);
        
        if (stages.length === 0 && allClasses.length > 0) {
            Object.entries(STAGE_CLASS_MAP).forEach(([st, clses]) => {
                if (clses.some(c => allClasses.includes(c))) stages.push(st);
            });
        }
        
        return stages.length > 0 ? stages : Object.keys(STAGE_CLASS_MAP);
    }, [servant]);

    const myStage = allowedStages[0] || '';

    const allAuthorizedClasses = useMemo(() => {
        if (!servant) return [];
        const roleNorm = servant.role ? normalizeArabic(servant.role) : '';
        if (roleNorm.includes('مرحله')) {
            const managed = Array.isArray(servant.managedClasses) && servant.managedClasses.length > 0 
                ? servant.managedClasses 
                : [];
            if (managed.length > 0) return managed;
            return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
        }
        
        const myClasses = servant.myClasses && servant.myClasses.length > 0
            ? servant.myClasses
            : (servant.assignedClass || servant.assignment ? [servant.assignedClass || servant.assignment] : []);
        if (myClasses.length > 0) return myClasses;
        return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
    }, [servant, allowedStages]);

    const myClassesList = allAuthorizedClasses;

    const stageClassesForDropdown = useMemo(() => {
        if (!selectedStage || selectedStage === 'الكل') {
            return allAuthorizedClasses;
        }
        const stageCls = STAGE_CLASS_MAP[selectedStage] || [];
        const filtered = allAuthorizedClasses.filter(c => stageCls.includes(c));
        return filtered.length > 0 ? filtered : stageCls;
    }, [selectedStage, allAuthorizedClasses]);

    // Initialize/Sync filters based on servant role and stage on load
    useEffect(() => {
        if (servant) {
            const storedStage = localStorage.getItem('selectedStageFilter');
            const storedClass = localStorage.getItem('selectedClassFilter');

            const stageToUse = (storedStage && allowedStages.includes(storedStage))
                ? storedStage
                : (allowedStages.length === 1 ? allowedStages[0] : (storedStage || allowedStages[0] || ''));

            setSelectedStage(stageToUse);

            const stageCls = stageToUse ? (STAGE_CLASS_MAP[stageToUse] || []) : allAuthorizedClasses;
            const validClasses = allAuthorizedClasses.filter(c => !stageToUse || stageCls.includes(c));

            if (storedClass && validClasses.includes(storedClass)) {
                setSelectedClass(storedClass);
            } else if (validClasses.length === 1) {
                setSelectedClass(validClasses[0]);
                localStorage.setItem('selectedClassFilter', validClasses[0]);
            } else {
                setSelectedClass('');
            }
        }
    }, [servant, allowedStages, allAuthorizedClasses]);

    const handleStageFilterChange = (newStage) => {
        setSelectedStage(newStage);
        localStorage.setItem('selectedStageFilter', newStage);
        if (!newStage || newStage === 'الكل') return;
        const stageClasses = STAGE_CLASS_MAP[newStage] || [];
        if (selectedClass && !stageClasses.includes(selectedClass)) {
            setSelectedClass('');
            localStorage.removeItem('selectedClassFilter');
        }
    };



    const getLastFridayStr = () => {
        const d = new Date();
        d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const getCurrentMonthKey = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };

    const calculateStats = () => {
        let classFilteredStudents = students;

        if (selectedStage && selectedStage !== 'الكل') {
            const stageClasses = (STAGE_CLASS_MAP[selectedStage] || []).map(normalizeArabic);
            const normSelectedStage = normalizeArabic(selectedStage);
            classFilteredStudents = classFilteredStudents.filter(s =>
                normalizeArabic(s.schoolGrade || '') === normSelectedStage || stageClasses.includes(normalizeArabic(s.assignedClass || ''))
            );
        }

        if (selectedClass) {
            const normSelectedClass = normalizeArabic(selectedClass);
            classFilteredStudents = classFilteredStudents.filter(s => normalizeArabic(s.assignedClass || '') === normSelectedClass);
        }

        if (!classFilteredStudents || classFilteredStudents.length === 0) return { total: 0, attended: 0, attendedLiturgy: 0, totalStudentsForAttendance: 0, visitedRatio: 0, visitedCount: 0, homeRate: 0, phoneRate: 100 };
        const lastFriday = getLastFridayStr();
        const curMonth = getCurrentMonthKey();
        
        const lastFridayParts = lastFriday.split('-');
        const lastFridayEndTime = new Date(parseInt(lastFridayParts[0], 10), parseInt(lastFridayParts[1], 10) - 1, parseInt(lastFridayParts[2], 10), 23, 59, 59).getTime();
        const curMonthEndTime = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0, 23, 59, 59).getTime();

        let attended = 0;
        let attendedLiturgy = 0;
        let visited = 0;
        let totalStudentsForAttendance = 0;
        let totalStudentsForMonthly = 0;
        let absentCount = 0;
        let phoneCalledCount = 0;

        classFilteredStudents.forEach(st => {
            const createdAtTime = getCleanCreatedAtTime(st);

            const isAttended = st.attendance && st.attendance.some(d => d.startsWith(lastFriday));
            const isLiturgyAttended = st.liturgyAttendance && st.liturgyAttendance.some(d => d.startsWith(lastFriday));

            const existedLastFriday = (lastFridayEndTime >= createdAtTime) || isAttended || isLiturgyAttended;
            if (existedLastFriday) {
                totalStudentsForAttendance++;
                if (isAttended) {
                    attended++;
                } else {
                    absentCount++;
                    const phoneStatus = st.phoneVisitations?.[lastFriday]?.status;
                    if (phoneStatus === 'called' || phoneStatus === 'visited' || phoneStatus === 'late_attended') {
                        phoneCalledCount++;
                    }
                }

                if (isLiturgyAttended) {
                    attendedLiturgy++;
                }
            }

            const existedInMonth = curMonthEndTime >= createdAtTime;
            if (existedInMonth) {
                totalStudentsForMonthly++;
                const hvStatus = st.homeVisitations?.[curMonth]?.status;
                if (hvStatus === 'visited' || hvStatus === 'late_attended') {
                    visited++;
                }
            }
        });

        const homeRate = totalStudentsForMonthly ? Math.round((visited / totalStudentsForMonthly) * 100) : 0;
        const phoneRate = absentCount > 0 ? Math.round((phoneCalledCount / absentCount) * 100) : 100;

        return {
            total: classFilteredStudents.length,
            attended,
            attendedLiturgy,
            totalStudentsForAttendance,
            visitedRatio: homeRate,
            visitedCount: visited,
            homeRate,
            phoneRate
        };
    };

    const handleToggleWeeklyFollowUp = async (weekKey, field, currentValue) => {
        if (!servant?.id || servant.allowSelfFollowUp === false) return;
        const updatedWeeklyFollowUp = {
            ...(servant.weeklyFollowUp || {}),
            [weekKey]: {
                ...(servant.weeklyFollowUp?.[weekKey] || {}),
                [field]: !currentValue
            }
        };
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
            alert('حدث خطأ أثناء حفظ التحديث');
        }
    };

    const handleUpdateInfo = async () => {
        try {
            await updateDoc(doc(db, 'servants', servant.id), {
                name: formData.name,
                phone: formData.phone,
                address: formData.address,
                birthDate: formData.birthDate || ''
            });
            alert('تم تحديث بياناتك بنجاح 🌟');
        } catch (error) {
            console.error("Error updating info:", error);
            alert('حدث خطأ أثناء التحديث');
        }
    };

    const handleUpdatePassword = async () => {
        if (!newPassword || !confirmPassword) {
            alert('الرجاء إدخال كلمة المرور وتأكيدها');
            return;
        }
        if (newPassword !== confirmPassword) {
            alert('كلمتا المرور غير متطابقتين');
            return;
        }

        try {
            await updateDoc(doc(db, 'servants', servant.id), {
                password: newPassword,
                isPasswordChanged: true
            });
            alert('تم تغيير كلمة المرور بنجاح 🔒');
            setNewPassword('');
            setConfirmPassword('');
        } catch (error) {
            console.error("Error updating password:", error);
            alert('حدث خطأ أثناء تغيير كلمة المرور');
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600"></div>
                <p className="text-lg font-medium text-slate-500 dark:text-slate-400">جاري التحميل...</p>
            </div>
        );
    }
    
    if (!servant) return null;

    const stats = calculateStats();
    const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
    const isSelfFollowUpAllowed = servant?.allowSelfFollowUp !== false;

    const classLabel = servant?.myClasses && servant.myClasses.length > 0
        ? servant.myClasses.join('، ')
        : (servant?.myClass || servant?.assignedClass || servant?.assignedStage || '');
    const renderedServiceResponsibility = servant?.openingService
        ? [classLabel, 'خدمة افتتاحية'].filter(Boolean).join(' • ')
        : (classLabel || 'عام');

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0f172a] dark:text-slate-50 transition-colors duration-300 py-8" dir="rtl">
            <div className="max-w-5xl mx-auto px-4">
                <header className="mb-8 text-right w-full flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 pb-5" dir="rtl">
                    {/* Back Link */}
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                        {/* Header Text */}
                        <div>
                            <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-1">أهلاً استاذ {formData.name || (typeof servant.name === 'object' ? servant.name.name : servant.name)}</h1>
                            <p className="text-slate-500 dark:text-slate-400 text-s font-bold">وَأَنَا أَشْكُرُ الْمَسِيحَ يَسُوعَ رَبَّنَا الَّذِي قَوَّانِي، أَنَّهُ حَسِبَنِي أَمِينًا، إِذْ جَعَلَنِي لِلْخِدْمَةِ (1 تي 1: 12)</p>
                            <p className="text-slate-500 dark:text-slate-400 text-sm font-bold">مرحباً بك في لوحة تحكم الخدمة - ({servant.role || 'خادم'})</p>
                        </div>

                        {/* Interactive Dropdown Selectors */}
                        <div className="flex items-center gap-3 shrink-0">
                            <select
                                value={selectedStage}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    handleStageFilterChange(val);
                                }}
                                disabled={allowedStages.length <= 1}
                                className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-blue-500 cursor-pointer outline-none font-bold shadow-sm disabled:opacity-75 disabled:cursor-not-allowed"
                            >
                                {allowedStages.length > 1 && <option value="">كل المراحل</option>}
                                {allowedStages.map(stg => (
                                    <option key={stg} value={stg}>{stg}</option>
                                ))}
                            </select>
                            <select
                                value={selectedClass}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setSelectedClass(val);
                                    localStorage.setItem('selectedClassFilter', val);
                                }}
                                className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-blue-500 cursor-pointer outline-none font-bold shadow-sm disabled:opacity-75 disabled:cursor-not-allowed"
                                disabled={stageClassesForDropdown.length <= 1}
                            >
                                {stageClassesForDropdown.length > 1 && <option value="">كل الفصول</option>}
                                {stageClassesForDropdown.map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                </header>
                    <>
                        {/* Quick Stats Cards */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
                            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-md rounded-2xl p-6 text-slate-800 dark:text-slate-200 flex items-center gap-4">
                                <div className="bg-blue-100 dark:bg-blue-900/30 p-4 rounded-xl text-blue-600 dark:text-blue-400 font-bold shrink-0">
                                    <Users size={32} />
                                </div>
                                <div>
                                    <p className="text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">عدد المخدومين</p>
                                    <p className="text-3xl font-black text-slate-900 dark:text-white">{stats.total} <span className="text-base font-bold text-slate-400 dark:text-slate-500">مخدوم</span></p>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-md rounded-2xl p-4 text-slate-800 dark:text-slate-200 flex items-center gap-4">
                                <div className="bg-emerald-100 dark:bg-emerald-900/30 p-3.5 rounded-xl text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                                    <CalendarDays size={28} />
                                </div>
                                <div className="w-full">
                                    <div className="flex justify-between items-center mb-1.5 pb-1 border-b border-slate-100 dark:border-slate-800">
                                        <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">حضور آخر جمعة</span>
                                    </div>
                                    <div className="flex flex-col gap-2 text-right mt-1.5">
                                        <div className="flex justify-between items-center text-sm">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold">حضور الخدمة:</span>
                                            <span className="font-black text-emerald-600 dark:text-emerald-400 text-base">{stats.attended} <span className="text-xs font-bold text-slate-400 dark:text-slate-500">من {stats.totalStudentsForAttendance}</span></span>
                                        </div>
                                        <div className="flex justify-between items-center text-sm">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold">حضور القداس:</span>
                                            <span className="font-black text-purple-600 dark:text-purple-400 text-base">{stats.attendedLiturgy} <span className="text-xs font-bold text-slate-400 dark:text-slate-500">من {stats.totalStudentsForAttendance}</span></span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-md rounded-2xl p-4 text-slate-800 dark:text-slate-200 flex items-center gap-4">
                                <div className="bg-amber-100 dark:bg-amber-900/30 p-3.5 rounded-xl text-amber-600 dark:text-amber-400 font-bold shrink-0">
                                    <Home size={28} />
                                </div>
                                <div className="w-full">
                                    <div className="flex justify-between items-center mb-1.5 pb-1 border-b border-slate-100 dark:border-slate-800">
                                        <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">نسبة الافتقاد</span>
                                    </div>
                                    <div className="flex flex-col gap-2 text-right mt-1.5">
                                        <div className="flex justify-between items-center text-sm">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold">الافتقاد المنزلي:</span>
                                            <span className="font-black text-slate-900 dark:text-white text-base">{stats.homeRate}%</span>
                                        </div>
                                        <div className="flex justify-between items-center text-sm">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold">الافتقاد الأسبوعي:</span>
                                            <span className="font-black text-slate-900 dark:text-white text-base">{stats.phoneRate}%</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Dedicated Clickable Streak stats card */}
                            {myClassesList.length > 0 && (
                                <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-md rounded-2xl p-6 text-slate-800 dark:text-slate-200 flex flex-col justify-center gap-4 transition-all duration-200 min-w-0">
                                    <div 
                                        onClick={() => navigate('/servant/gifts', { 
                                            state: { 
                                                activeTab: 'four_weeks', 
                                                prefilledStage: selectedStage || myStage, 
                                                prefilledClass: selectedClass 
                                            } 
                                        })}
                                        className="flex items-center gap-3.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 p-2.5 -mx-2.5 rounded-xl transition-all duration-200 group min-w-0"
                                    >
                                        <div className="bg-orange-100 dark:bg-orange-950/40 p-3 rounded-xl text-orange-600 dark:text-orange-400 font-bold shrink-0">
                                            <Flame size={24} />
                                        </div>
                                        <div className="text-right min-w-0 flex-1">
                                            <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold mb-0.5">استريك</p>
                                            <p className="text-sm md:text-base font-black text-slate-800 dark:text-white group-hover:text-blue-500 dark:group-hover:text-blue-400 transition-colors truncate" title="نظام متابعة الـ 4 أسابيع">نظام متابعة الـ 4 أسابيع</p>
                                        </div>
                                    </div>
                                    
                                    <hr className="border-slate-200 dark:border-slate-700/80 my-1.5" />
                                    
                                    <div 
                                        onClick={() => navigate('/servant/gifts', { 
                                            state: { 
                                                activeTab: 'birthdays', 
                                                prefilledStage: selectedStage || myStage, 
                                                prefilledClass: selectedClass 
                                            } 
                                        })}
                                        className="flex items-center gap-3.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 p-2.5 -mx-2.5 rounded-xl transition-all duration-200 group min-w-0"
                                    >
                                        <div className="bg-amber-100 dark:bg-amber-950/40 p-3 rounded-xl text-amber-600 dark:text-amber-400 font-bold shrink-0">
                                            <Gift size={24} />
                                        </div>
                                        <div className="text-right min-w-0 flex-1">
                                            <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold mb-0.5">أعياد الميلاد</p>
                                            <p className="text-sm md:text-base font-black text-slate-800 dark:text-white group-hover:text-blue-500 dark:group-hover:text-blue-400 transition-colors truncate" title="نظام متابعة أعياد الميلاد">نظام متابعة أعياد الميلاد</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Functional Routing Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-10">
                            <button 
                                onClick={() => navigate('/servant/dashboard', { state: { prefilledClass: selectedClass } })}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white p-8 rounded-2xl shadow-md border border-indigo-700 dark:border-indigo-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <Users size={48} strokeWidth={2.5} className="mx-auto text-indigo-200 group-hover:-translate-y-1 transition-transform" />
                                <h3 className="text-xl font-black">إدارة المخدومين</h3>
                                <p className="text-indigo-100 text-sm font-bold">تسجيل حضور الخدمة و القداس و اضافه الصفات و اضافة مخدوم جديد و تعديل بيانات المخدومين و طباعة كارنيهات المخدومين</p>
                            </button>

                            <button 
                                onClick={() => navigate('/servant/attendance')}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white p-8 rounded-2xl shadow-md border border-emerald-700 dark:border-emerald-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <CheckCircle size={48} strokeWidth={2.5} className="mx-auto text-emerald-200 group-hover:-translate-y-1 transition-transform" />
                                <h3 className="text-xl font-black">كشوف حضور المخدومين</h3>
                                <p className="text-white text-sm font-bold">متابعة حضور و غياب مخدومي الفصل وطباعة الكشوف</p>
                            </button>

                            <button 
                                onClick={() => navigate('/servant/visitation')}
                                className="bg-blue-600 hover:bg-blue-700 text-white p-8 rounded-2xl shadow-md border border-blue-700 dark:border-blue-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <Home size={48} strokeWidth={2.5} className="mx-auto text-blue-200 group-hover:-translate-y-1 transition-transform" />
                                <h3 className="text-xl font-black">الافتقاد و المتابعه</h3>
                                <p className="text-blue-100 text-sm font-bold">متابعة الافتقاد المنزلي والهاتفي</p>
                            </button>



                            {roleNorm.includes('مرحله') ? (
                                <button 
                                    onClick={() => navigate('/admin/servants', { state: { prefilledStage: selectedStage || myStage, prefilledClass: selectedClass } })}
                                    className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#1e293b]/80 text-slate-805 dark:text-slate-200 p-8 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                                >
                                    <Users size={48} strokeWidth={2.5} className="mx-auto text-blue-600 dark:text-blue-400 group-hover:-translate-y-1 transition-transform" />
                                    <h3 className="text-xl font-black">إدارة خدام مدارس الأحد</h3>
                                    <p className="text-slate-505 dark:text-slate-400 text-sm font-bold">متابعة بيانات الخدام و طلبات التسجيل و المتابعة الاسبوعية</p>
                                </button>
                            ) : (
                                <button 
                                    onClick={() => navigate('/class-servants')}
                                    className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#1e293b]/80 text-slate-805 dark:text-slate-200 p-8 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                                >
                                    <Users size={48} strokeWidth={2.5} className="mx-auto text-blue-600 dark:text-blue-400 group-hover:-translate-y-1 transition-transform" />
                                    <h3 className="text-xl font-black">خدام مدارس الأحد في فصلي</h3>
                                    <p className="text-slate-505 dark:text-slate-400 text-sm font-bold">قائمة بيانات التواصل مع خدام فصلي</p>
                                </button>
                            )}

                            <button 
                                onClick={() => navigate('/admin/store')}
                                className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#1e293b]/80 text-slate-805 dark:text-slate-200 p-8 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <div className="bg-amber-100 dark:bg-amber-900/30 p-4 rounded-xl text-amber-600 dark:text-amber-400 transition-colors">
                                    <ShoppingBag size={48} strokeWidth={2.5} className="mx-auto group-hover:-translate-y-1 transition-transform" />
                                </div>
                                <h3 className="text-xl font-black text-slate-900 dark:text-white">إدارة معرض الصفات</h3>
                                <p className="text-sm text-slate-400 dark:text-slate-505 font-medium mt-1">إدارة الهدايا والمخزن وقفل و فتح المتجر</p>
                            </button>

                            <button 
                                onClick={() => navigate('/servant/orders')}
                                className="bg-slate-800 hover:bg-slate-700 dark:bg-[#1e293b] dark:hover:bg-[#1e293b]/80 text-white p-8 rounded-2xl shadow-md border border-slate-700 dark:border-slate-850 text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <div className="bg-slate-750 dark:bg-slate-800 p-4 rounded-xl text-white transition-colors">
                                    <ClipboardList size={48} strokeWidth={2.5} className="mx-auto group-hover:-translate-y-1 transition-transform" />
                                </div>
                                <h3 className="text-xl font-black text-white">طلبات معرض الصفات</h3>
                                <p className="text-sm text-slate-300 dark:text-slate-400 font-bold mt-1">متابعة طلبات معرض الصفات</p>
                            </button>

                            <button 
                                onClick={() => navigate('/servant/dashboard?tab=notifications')}
                                className="bg-[#271e48] hover:bg-[#34275e] text-white p-8 rounded-2xl shadow-md border border-[#271e48] text-center transition-all group scale-100 hover:scale-[1.02] flex flex-col items-center justify-center gap-3 cursor-pointer"
                            >
                                <div className="bg-white/10 p-4 rounded-xl text-teal-350 transition-colors">
                                    <Bell size={48} strokeWidth={2.5} className="mx-auto group-hover:-translate-y-1 transition-transform" />
                                </div>
                                <h3 className="text-xl font-black text-white">لوحة تحكم الإشعارات</h3>
                                <p className="text-sm text-slate-300 font-bold mt-1">إعدادات الإشعارات التلقائية وأعياد الميلاد وبث الرسائل 🔔</p>
                            </button>
                        </div>

                        <div className="space-y-8">
                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-md border border-slate-200 dark:border-slate-800">
                                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                                    <div className="p-2 bg-amber-50 dark:bg-amber-950/30 text-amber-500 dark:text-amber-400 rounded-lg"><User size={24} /></div>
                                    <h3 className="text-xl font-black text-slate-900 dark:text-white">بيانات خادم الفصل (لا يمكن تعديلها)</h3>
                                </div>
                                
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-slate-900 dark:text-slate-100 font-medium text-center shadow-inner flex flex-col justify-center">
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">إيميل الخادم</label>
                                        <div className="font-black text-slate-900 dark:text-white text-base tracking-normal text-center" dir="ltr">{(servant.servantCode || servant.code) ? `${servant.servantCode || servant.code}@church.com` : '-'}</div>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-slate-900 dark:text-slate-100 font-medium text-center shadow-inner flex flex-col justify-center">
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">المسؤولية</label>
                                        <div className="font-bold text-blue-600 dark:text-blue-400">{servant.role || '-'}</div>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-slate-900 dark:text-slate-100 font-medium text-center shadow-inner flex flex-col justify-center">
                                         <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">مسئولية الخدمة</label>
                                        <div className="font-bold text-slate-700 dark:text-slate-300 break-words">{renderedServiceResponsibility}</div>
                                    </div>
                                </div>
                            </div>

                            {/* My Weekly Self-Follow-up Card */}
                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-md border border-slate-200 dark:border-slate-800">
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-lg">
                                            <MapPin size={24} />
                                        </div>
                                        <div>
                                            <h3 className="text-xl font-black text-slate-900 dark:text-white">انا رايح فين ؟  </h3>
                                            <p className="text-slate-505 dark:text-slate-400 text-xs font-bold mt-0.5">تسجيل التقييم الذاتي الأسبوعي لخدمتك</p>
                                        </div>
                                    </div>
                                    
                                    <select
                                        value={selectedWeekKey}
                                        onChange={(e) => setSelectedWeekKey(e.target.value)}
                                        className="p-2 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors text-sm"
                                    >
                                        {weeksList.map(w => (
                                            <option key={w.key} value={w.key}>{w.label}</option>
                                        ))}
                                    </select>
                                </div>

                                {!isActive ? (
                                    <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 p-5 rounded-2xl text-blue-800 dark:text-blue-400 text-sm font-bold flex items-center gap-2 mb-6">
                                        <span>ℹ️</span>
                                        <span>هذا الأسبوع يسبق تاريخ انضمامك الفعلي للخدمة، ولذلك لا يدخل ضمن متابعتك الأسبوعية.</span>
                                    </div>
                                ) : (
                                    <>
                                        {!isSelfFollowUpAllowed ? (
                                            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 rounded-xl mb-6 text-amber-800 dark:text-amber-300 text-sm font-bold flex items-center gap-2">
                                                <span>🔒</span>
                                                <span>تم إيقاف التسجيل الذاتي لنشاط الأسبوع الماضي لحسابك. يقوم أمين المرحلة بتسجيل المتابعة الأسبوعية لك.</span>
                                            </div>
                                        ) : selectedWeekKey === weeksList[0].key ? (
                                            !(new Date().getDay() === 5) && (
                                                <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 p-4 rounded-xl mb-6 text-amber-800 dark:text-amber-400 text-sm font-bold flex items-center gap-2">
                                                    <span>⚠️</span>
                                                    <span>تنبيه: تسجيل حضور الخدمة والقداس والاجتماع متاح فقط يوم الجمعة. يمكنك تحديد خانة التحضير في أي وقت.</span>
                                                </div>
                                            )
                                        ) : (
                                            <div className="bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 p-4 rounded-xl mb-6 text-slate-500 dark:text-slate-400 text-sm font-bold flex items-center gap-2">
                                                <span>ℹ️</span>
                                                <span>أنت تستعرض أسبوعاً سابقاً. لا يمكن تعديل البيانات للأسابيع الماضية.</span>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                                            {/* 1. حضور الخدمة */}
                                            <label className={`flex items-center gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${
                                                servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceService
                                                ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-400'
                                                : 'bg-slate-50 border-slate-200 dark:bg-[#0f172a]/60 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                            } ${!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) ? 'opacity-60 cursor-not-allowed' : 'hover:scale-[1.01]'}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={!!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceService}
                                                    onChange={() => (selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceService', !!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceService)}
                                                    disabled={!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed)}
                                                    className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer disabled:cursor-not-allowed"
                                                />
                                                <span className="font-bold text-base">حضور الخدمة</span>
                                            </label>

                                            {/* 2. حضور القداس */}
                                            <label className={`flex items-center gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${
                                                servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceLiturgy
                                                ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-400'
                                                : 'bg-slate-50 border-slate-200 dark:bg-[#0f172a]/60 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                            } ${!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) ? 'opacity-60 cursor-not-allowed' : 'hover:scale-[1.01]'}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={!!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceLiturgy}
                                                    onChange={() => (selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceLiturgy', !!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceLiturgy)}
                                                    disabled={!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed)}
                                                    className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer disabled:cursor-not-allowed"
                                                />
                                                <span className="font-bold text-base">حضور القداس</span>
                                            </label>

                                            {/* 3. حضور اجتماع الخدام */}
                                            <label className={`flex items-center gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${
                                                servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceMeeting
                                                ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-400'
                                                : 'bg-slate-50 border-slate-200 dark:bg-[#0f172a]/60 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                            } ${!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) ? 'opacity-60 cursor-not-allowed' : 'hover:scale-[1.01]'}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={!!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceMeeting}
                                                    onChange={() => (selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed) && handleToggleWeeklyFollowUp(selectedWeekKey, 'attendanceMeeting', !!servant.weeklyFollowUp?.[selectedWeekKey]?.attendanceMeeting)}
                                                    disabled={!(selectedWeekKey === weeksList[0].key && new Date().getDay() === 5 && isSelfFollowUpAllowed)}
                                                    className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer disabled:cursor-not-allowed"
                                                />
                                                <span className="font-bold text-base">حضور اجتماع الخدام</span>
                                            </label>

                                            {/* 4. التحضير للدرس */}
                                            <label className={`flex items-center gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${
                                                servant.weeklyFollowUp?.[selectedWeekKey]?.preparation
                                                ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-400'
                                                : 'bg-slate-50 border-slate-200 dark:bg-[#0f172a]/60 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                            } ${!(selectedWeekKey === weeksList[0].key && isSelfFollowUpAllowed) ? 'opacity-60 cursor-not-allowed' : 'hover:scale-[1.01]'}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={!!servant.weeklyFollowUp?.[selectedWeekKey]?.preparation}
                                                    onChange={() => (selectedWeekKey === weeksList[0].key && isSelfFollowUpAllowed) && handleToggleWeeklyFollowUp(selectedWeekKey, 'preparation', !!servant.weeklyFollowUp?.[selectedWeekKey]?.preparation)}
                                                    disabled={!(selectedWeekKey === weeksList[0].key && isSelfFollowUpAllowed)}
                                                    className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer disabled:cursor-not-allowed"
                                                />
                                                <span className="font-bold text-base">التحضير للدرس</span>
                                            </label>
                                        </div>

                                        {/* زر/بنر التقرير الشامل مباشرة تحت خيار تحضير الدرس */}
                                        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 rounded-2xl p-5 text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                            <div className="flex items-center gap-3">
                                                <div className="p-3 bg-white/15 rounded-2xl text-white">
                                                    <ClipboardList size={26} />
                                                </div>
                                                <div>
                                                    <h4 className="text-lg font-black text-white">سجل المتابعة والتقارير الشاملة لخدمتي</h4>
                                                    <p className="text-blue-100 text-xs font-semibold mt-0.5">
                                                        استعراض وتعديل الحضور والغياب الأسبوعي والشهري، تقييمك الذاتي، وتفاصيل نشاط الافتقاد
                                                    </p>
                                                </div>
                                            </div>
                                            <Link
                                                to="/servant/reports"
                                                className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 bg-white text-blue-700 hover:bg-blue-50 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800 rounded-xl font-black text-sm shadow-sm transition-all active:scale-95"
                                            >
                                                <span>عرض التقرير الشامل والمتابعة الذاتية</span>
                                                <ChevronLeft size={18} />
                                            </Link>
                                        </div>
                                    </>
                                )}
                    </div>

                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-md border border-slate-200 dark:border-slate-800">
                                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                                    <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-lg"><Save size={24} /></div>
                                    <h3 className="text-xl font-black text-slate-900 dark:text-white">تحديث البيانات الشخصية للإتصال</h3>
                                </div>
                                
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                                    <div className="md:col-span-2">
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">الاسم</label>
                                        <input 
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold" 
                                            value={formData.name}
                                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                            placeholder="اسم الخادم رباعي"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">رقم التليفون / الواتساب</label>
                                        <input 
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold text-left" 
                                            dir="ltr"
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                            placeholder="01XXXXXXXXX"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">العنوان</label>
                                        <input 
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold" 
                                            value={formData.address}
                                            onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                                            placeholder="المنطقة، الشارع، العمارة..."
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">تاريخ الميلاد</label>
                                        <input 
                                            type="date"
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold text-right" 
                                            value={formData.birthDate || ''}
                                            onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                                        />
                                    </div>
                                </div>
                                
                                <button onClick={handleUpdateInfo} className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white py-4 rounded-xl font-bold hover:bg-blue-700 transition-colors">
                                    <Save size={20} /> حفظ البيانات
                                </button>
                            </div>

                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-md border border-slate-200 dark:border-slate-800">
                                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                                    <div className="p-2 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 rounded-lg"><Lock size={24} /></div>
                                    <h3 className="text-xl font-black text-slate-900 dark:text-white">إعدادات الأمان</h3>
                                </div>
                                
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                                    <div>
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">كلمة المرور الجديدة</label>
                                        <input 
                                            type="password"
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold" 
                                            value={newPassword}
                                            onChange={(e) => setNewPassword(e.target.value)}
                                            placeholder="أدخل كلمة مرور جديدة"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-slate-500 dark:text-slate-400 text-sm font-semibold mb-1.5">تأكيد كلمة المرور</label>
                                        <input 
                                            type="password"
                                            className="w-full py-3 px-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl font-bold" 
                                            value={confirmPassword}
                                            onChange={(e) => setConfirmPassword(e.target.value)}
                                            placeholder="أعد إدخال كلمة المرور"
                                        />
                                    </div>
                                </div>
                                
                                <button onClick={handleUpdatePassword} className="w-full flex items-center justify-center gap-2 bg-slate-800 dark:bg-slate-700 text-white py-4 rounded-xl font-bold hover:bg-slate-900 dark:hover:bg-slate-600 transition-colors">
                                    <Lock size={20} /> تغيير كلمة المرور
                                </button>
                            </div>
                        </div>
                    </>
            </div>
        </div>
    );
}

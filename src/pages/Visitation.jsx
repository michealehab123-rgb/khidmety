import { useState, useEffect, useMemo, useRef } from 'react';
import { collection, onSnapshot, doc, writeBatch, db, query, where, updateDoc, deleteField, setDoc, getDoc, getDocFromCache } from '../firebase';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Home, PhoneCall, CheckCircle, XCircle, Clock, AlertCircle, Phone, MapPin, UserCheck, Calendar, Users, X, Printer, FileSpreadsheet, Undo2, Navigation, Search, FileText, Edit3, HelpCircle, User, ZoomIn, Plus, Camera, Lock, RefreshCw } from 'lucide-react';
import { exportToExcelGeneric } from '../utils/excelExport';
import { matchArabicText } from '../utils/arabicSearch';
import PullToRefresh from '../components/PullToRefresh';
import { addPendingVisitationTask, cancelOrUndoVisitationTask } from '../services/offlineQueue';
import { playSuccessSound, triggerHapticSuccess } from '../utils/feedback';
import { useQueryClient } from '@tanstack/react-query';
import StudentPhotoModal from '../components/StudentPhotoModal';

const STAGE_CLASS_MAP = {
    'ابتدائي': ['حضانة/ملائكة', 'أولى ابتدائى', 'ثانية ابتدائى', 'ثالثة ابتدائى', 'رابعة ابتدائى', 'خامسة ابتدائى', 'سادسة ابتدائي'],
    'اعدادي': ['اولي اعدادي', 'تانيه اعدادي', 'تالته اعدادي'],
    'ثانوي': ['اولي ثانوي', 'تانيه ثانوي', 'تالته ثانوي'],
};

const normalizeArabic = (str) => {
    if (!str) return '';
    return str
        .replace(/[أإآا]/g, 'ا')
        .replace(/[ىي]/g, 'ي')
        .replace(/[ةه]/g, 'ه')
        .trim();
};

const getDistributionDocId = (fridayStr, cls) => {
    if (!fridayStr || !cls) return '';
    const cleanClass = normalizeArabic(cls).replace(/[\/\s\\#?%*:]+/g, '_');
    return `${fridayStr}_${cleanClass}`;
};

const isSameLocalDate = (isoStr, localDateStr) => {
    if (!isoStr || !localDateStr) return false;
    try {
        const date = new Date(isoStr);
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}` === localDateStr;
    } catch (e) {
        return false;
    }
};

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

// بداية الفترة الخدمية الحالية / مسح الموقع 18/9/2026
const SEASON_START_DATE = '2026-09-18';

// عدد مرات الافتقاد المنزلي منذ بداية الموسم (يُستخدم لترتيب الأولوية)
const getHomeVisitCountSinceSeason = (st) => {
    if (!st) return 0;
    const hv = st.homeVisitations || {};
    const seasonStart = new Date(SEASON_START_DATE);
    let count = 0;
    Object.entries(hv).forEach(([monthKey, rec]) => {
        if (!monthKey || !rec || rec.status !== 'visited') return;
        // monthKey format: "YYYY-MM"
        const parts = monthKey.split('-');
        if (parts.length < 2) return;
        const monthDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, 1);
        if (monthDate >= new Date(seasonStart.getFullYear(), seasonStart.getMonth(), 1)) {
            count++;
        }
    });
    return count;
};

// فحص سبب غياب الجمعة السابقة (إن وُجد) لمتابعة المخدوم
const getPreviousFridayAbsenceInfo = (student, currentFridayStr) => {
    if (!student || !currentFridayStr) return null;

    // حساب تاريخ الجمعة السابقة مباشرة (7 أيام قبل الجمعة المحددة)
    const parts = currentFridayStr.split('-');
    if (parts.length < 3) return null;
    const currentFridayDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const prevFridayDate = new Date(currentFridayDate);
    prevFridayDate.setDate(currentFridayDate.getDate() - 7);

    const prevY = prevFridayDate.getFullYear();
    const prevM = String(prevFridayDate.getMonth() + 1).padStart(2, '0');
    const prevD = String(prevFridayDate.getDate()).padStart(2, '0');
    const prevFridayStr = `${prevY}-${prevM}-${prevD}`;

    // لا يتم الرجوع قبل تاريخ مسح الموقع وبداية العام الخدمي الجديد (18/9/2026)
    if (prevFridayStr < SEASON_START_DATE) return null;

    // لا يتم الفحص إذا كان المخدوم قد سُجل بعد تاريخ الجمعة السابقة
    const studentCreatedTime = getCleanCreatedAtTime(student);
    if (studentCreatedTime > 0) {
        const prevFridayEnd = new Date(parseInt(prevY, 10), parseInt(prevM, 10) - 1, parseInt(prevD, 10), 23, 59, 59).getTime();
        if (prevFridayEnd < studentCreatedTime) return null;
    }

    // فحص ما إذا كان المخدوم حاضرًا الجمعة السابقة
    const att = student.attendance || [];
    const wasPresentPrev = att.some(dStr => isSameLocalDate(dStr, prevFridayStr));

    // إذا كان المخدوم حاضرًا في الجمعة السابقة: لا نعرض أي سبب غياب (لأنه لم يكن غائباً ولا ينطبق عليه غياب سابق)
    if (wasPresentPrev) {
        return null;
    }

    // المخدوم غاب الجمعة السابقة أيضاً!
    // فحص سجل الافتقاد التليفوني لتلك الجمعة
    const pv = student.phoneVisitations || {};
    const prevRecord = pv[prevFridayStr];

    if (prevRecord && prevRecord.status === 'called') {
        const note = (prevRecord.note || prevRecord.notes || '').trim();
        if (note) {
            return {
                status: 'has_reason',
                reason: note,
                prevFridayStr,
                servantName: prevRecord.servantName || ''
            };
        }
        return {
            status: 'not_specified',
            reason: 'لم يُذكر',
            prevFridayStr,
            servantName: prevRecord.servantName || ''
        };
    }

    // لم يتم افتقاده تليفونياً في الجمعة السابقة
    return {
        status: 'not_visited',
        reason: 'لم يُفتقد',
        prevFridayStr
    };
};

// جلب تفاصيل وملاحظات آخر افتقاد منزلي للمخدوم (لمتابعة تحسنه والاطمئنان عليه)
const getLastHomeVisitationInfo = (st) => {
    if (!st) return null;
    const hv = st.homeVisitations || {};

    const seasonStart = new Date(SEASON_START_DATE);
    const seasonMonthKey = `${seasonStart.getFullYear()}-${String(seasonStart.getMonth() + 1).padStart(2, '0')}`;

    // فلترة الزيارات المنزلية التي تم تأكيدها (status === 'visited') منذ بداية العام الخدمي (18/9/2026)
    const validEntries = Object.entries(hv).filter(([key, rec]) => {
        if (!key || !rec || rec.status !== 'visited') return false;
        return key >= seasonMonthKey;
    });

    if (validEntries.length === 0) {
        return {
            status: 'never_visited',
            label: 'لم يُفتقد منزلياً هذا العام بعد'
        };
    }

    // ترتيب تنازلي حسب التاريخ (YYYY-MM) للحصول على أحدث افتقاد منزلي
    validEntries.sort((a, b) => b[0].localeCompare(a[0]));
    const [latestMonthKey, latestRec] = validEntries[0];

    const note = (latestRec.note || latestRec.notes || '').trim();
    const visitedByList = Array.isArray(latestRec.visitedBy)
        ? latestRec.visitedBy.join(' ، ')
        : (latestRec.visitedBy || latestRec.servantName || '');

    // تحويل الشهر لاسم عربي مفهوم (مثال: سبتمبر 2026)
    const [yStr, mStr] = latestMonthKey.split('-');
    const monthDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
    const monthName = monthDate.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });

    if (note) {
        return {
            status: 'has_note',
            note,
            monthKey: latestMonthKey,
            monthName,
            visitedBy: visitedByList,
            date: latestRec.timestamp ? new Date(latestRec.timestamp).toLocaleDateString('ar-EG') : null
        };
    }

    return {
        status: 'no_note',
        label: 'لم تُسجل ملاحظات',
        monthKey: latestMonthKey,
        monthName,
        visitedBy: visitedByList,
        date: latestRec.timestamp ? new Date(latestRec.timestamp).toLocaleDateString('ar-EG') : null
    };
};

const generateWeeks = (count = 12) => {
    const weeks = [];
    const today = new Date();
    
    const currentFriday = new Date();
    currentFriday.setDate(today.getDate() - ((today.getDay() + 2) % 7));
    
    for (let i = 0; i < count; i++) {
        const friday = new Date(currentFriday);
        friday.setDate(currentFriday.getDate() - (i * 7));
        
        const thursday = new Date(friday);
        thursday.setDate(friday.getDate() + 6);
        
        const y = friday.getFullYear();
        const m = String(friday.getMonth() + 1).padStart(2, '0');
        const dStr = String(friday.getDate()).padStart(2, '0');
        const fridayStr = `${y}-${m}-${dStr}`;
        
        const options = { month: 'short', day: 'numeric' };
        const yearOption = { year: 'numeric' };
        const label = `الجمعة ${friday.toLocaleDateString('ar-EG', options)} - الخميس ${thursday.toLocaleDateString('ar-EG', { ...options, ...yearOption })}`;
        
        weeks.push({
            key: fridayStr,
            label: label,
            fridayDate: friday,
            thursdayDate: thursday
        });
    }
    return weeks;
};

// لا تتضمن أي أسابيع سابقة لتاريخ مسح الموقع وبداية العام الخدمي (18/9/2026)
const weeksList = (() => {
    const all = generateWeeks(20);
    const filtered = all.filter(w => w.key >= SEASON_START_DATE);
    return filtered.length > 0 ? filtered : all.slice(0, 4);
})();

export default function Visitation({ isEmbedded = false, embeddedStage = '', embeddedClass = '' }) {
    const { user, servant, isGeneralAdmin, isServant, loading: authLoading, authorizedClasses } = useAuth();
    const queryClient = useQueryClient();

    const handlePullRefresh = async () => {
        await queryClient.invalidateQueries({ queryKey: ['students'] });
        await queryClient.invalidateQueries({ queryKey: ['servants'] });
    };
    
    const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
    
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
        
        const allClasses = [
            ...(Array.isArray(servant.managedClasses) ? servant.managedClasses : []),
            ...(Array.isArray(servant.myClasses) ? servant.myClasses : []),
            servant.assignedClass,
            servant.assignment,
            ...(authorizedClasses || [])
        ].filter(Boolean);
        
        if (stages.length === 0 && allClasses.length > 0) {
            Object.entries(STAGE_CLASS_MAP).forEach(([st, classes]) => {
                if (classes.some(c => allClasses.includes(c))) stages.push(st);
            });
        }
        return stages.length > 0 ? stages : Object.keys(STAGE_CLASS_MAP);
    }, [isGeneralAdmin, servant, authorizedClasses]);

    const myStage = allowedStages[0] || '';

    const allAuthorizedClasses = useMemo(() => {
        if (isGeneralAdmin) return Object.values(STAGE_CLASS_MAP).flat();
        if (!servant) return [];
        const currentRoleNorm = servant?.role ? normalizeArabic(servant.role) : '';
        if (currentRoleNorm === 'امين مرحله') {
            // 1. الأولوية: managedClasses (الفصول التي كُلّف بها صراحةً)
            const managed = Array.isArray(servant.managedClasses) && servant.managedClasses.length > 0
                ? servant.managedClasses
                : [];
            if (managed.length > 0) return managed;
            // 2. myClasses (الفصول المسجلة في بياناته)
            const myClassesDirect = Array.isArray(servant.myClasses) && servant.myClasses.length > 0
                ? servant.myClasses
                : (typeof servant.myClasses === 'string' && servant.myClasses.trim()
                    ? servant.myClasses.split(',').map(c => c.trim()).filter(Boolean)
                    : []);
            if (myClassesDirect.length > 0) return myClassesDirect;
            // 3. assignedClass
            if (servant.assignedClass) {
                const cls = Array.isArray(servant.assignedClass) ? servant.assignedClass : [servant.assignedClass];
                if (cls.length > 0) return cls;
            }
            // 4. Fallback أخير: كل فصول المرحلة (لو ما فيش تحديد فصول على الإطلاق)
            return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
        }
        const myClassesList = authorizedClasses && authorizedClasses.length > 0
            ? authorizedClasses
            : (servant.myClasses && servant.myClasses.length > 0
                ? servant.myClasses
                : (servant.assignedClass || servant.assignment ? [servant.assignedClass || servant.assignment] : []));
        if (myClassesList.length > 0) return myClassesList;
        return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
    }, [isGeneralAdmin, servant, allowedStages, authorizedClasses]);

    const myClasses = allAuthorizedClasses;
    const classesKey = useMemo(() => myClasses.join(','), [myClasses]);

    const navigate = useNavigate();
    const location = useLocation();
    const [servantsInClass, setServantsInClass] = useState([]);
    const [allServants, setAllServants] = useState([]);

    const allClassServants = useMemo(() => {
        const list = [];

        const isClassServantRole = (roleStr) => {
            const r = roleStr ? normalizeArabic(roleStr) : '';
            if (r === 'امين مرحله' || r === 'امين عام' || r === 'ادمن' || r === 'مشرف عام') return false;
            return true;
        };

        const currentRoleNorm = servant?.role ? normalizeArabic(servant.role) : '';
        const isCurrentClassServant = !isGeneralAdmin && currentRoleNorm !== 'امين مرحله' && currentRoleNorm !== 'امين عام';

        if (isCurrentClassServant && servant && servant.id && isClassServantRole(servant.role)) {
            list.push({
                id: servant.id,
                name: servant.nameStr || servant.name || user?.email || 'خادم',
                code: servant.code || servant.servantCode || ''
            });
        }
        servantsInClass.forEach(s => {
            if (s && s.id && isClassServantRole(s.role) && !list.some(existing => existing.id === s.id)) {
                list.push({
                    id: s.id,
                    name: s.nameStr || s.name || 'خادم',
                    code: s.code || s.servantCode || ''
                });
            }
        });
        return list.sort((a, b) => (a.id || '').localeCompare(b.id || ''));
    }, [servant, servantsInClass, user?.email, isGeneralAdmin]);
    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    
    const [activeTab, setActiveTab] = useState('home');
    const [filterStage, setFilterStage] = useState('');
    const [filterClass, setFilterClass] = useState('');
    const [addressSearch, setAddressSearch] = useState('');
    const [phoneSearch, setPhoneSearch] = useState('');
    
    const [partnerModal, setPartnerModal] = useState({ show: false, studentId: null, isPhone: false, missedFriday: null });
    const [selectedServants, setSelectedServants] = useState([]);
    const [lateModal, setLateModal] = useState({ show: false, studentId: null, isPhone: false, periodKey: null });
    const [lateNote, setLateNote] = useState('');
    const [visitationNote, setVisitationNote] = useState('');
    const [editNoteModal, setEditNoteModal] = useState({ show: false, studentId: null, studentName: '', isPhone: false, periodKey: null, note: '' });

    // Geolocation Modal State
    const [locationModal, setLocationModal] = useState({ show: false, student: null });
    const [locationInput, setLocationInput] = useState('');
    const [locationLoading, setLocationLoading] = useState(false);

    // Student Photo Modal State
    const [photoModalStudent, setPhotoModalStudent] = useState(null);

    const handlePhotoUpdatedInVisitation = (newPhotoUrl) => {
        if (!photoModalStudent) return;
        setStudents(prev => prev.map(s => s.id === photoModalStudent.id ? { ...s, photoUrl: newPhotoUrl } : s));
        setPhotoModalStudent(prev => prev ? { ...prev, photoUrl: newPhotoUrl } : null);
    };

    // Phone Distribution State
    const lastFridayStr = useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const dStr = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${dStr}`;
    }, []);

    const [phoneDistributions, setPhoneDistributions] = useState({});
    const [distributionsLoaded, setDistributionsLoaded] = useState(false);
    const [servantsLoaded, setServantsLoaded] = useState(false);
    const [recreateDistModal, setRecreateDistModal] = useState({ show: false, className: '' });
    const lockingInProgressRef = useRef(new Set());
    const [showOnlyMyAssigned, setShowOnlyMyAssigned] = useState(false);

    // Reports State
    const [selectedReportType, setSelectedReportType] = useState('home');
    const [reportStage, setReportStage] = useState('');
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [selectedWeekKey, setSelectedWeekKey] = useState('');
    const [reportStudents, setReportStudents] = useState([]);
    const [reportLoading, setReportLoading] = useState(false);

    const isFilterInitialized = useRef(false);
    const prevUserIdRef = useRef(null);

    // Synchronize filters when embedded
    useEffect(() => {
        if (isEmbedded) {
            if (embeddedStage) setFilterStage(embeddedStage);
            if (embeddedClass) setFilterClass(embeddedClass);
        }
    }, [isEmbedded, embeddedStage, embeddedClass]);

    const handleExportExcel = (list, listName) => {
        const headers = ['م', 'كود التعريف', 'الاسم', 'المرحلة', 'الفصل', 'رقم الموبايل', 'العنوان', 'ملاحظات / تفاصيل الافتقاد'];
        const rows = list.map((st, idx) => {
            let details = '';
            if (listName.includes('تم')) {
                // If visited, get the visitation record details
                const record = selectedReportType === 'home' 
                    ? st.homeVisitations?.[`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`]
                    : st.phoneVisitations?.[selectedWeekKey];
                
                if (record) {
                    const servant = record.visitedBy ? record.visitedBy.join(' ، ') : (record.servantName || '');
                    const date = record.timestamp ? new Date(record.timestamp).toLocaleDateString('ar-EG') : '';
                    details = `افتُقد بواسطة: ${servant} بتاريخ: ${date} ${record.note ? ` - ملاحظة: ${record.note}` : ''}`;
                } else if (st.homeVisitations?.[currentMonth]) {
                    const rec = st.homeVisitations[currentMonth];
                    const servant = rec.visitedBy ? rec.visitedBy.join(' ، ') : (rec.servantName || '');
                    details = `تم الافتقاد بواسطة: ${servant} ${rec.note ? ` - ملاحظة: ${rec.note}` : ''}`;
                } else if (st.phoneVisitations?.[lastFridayStr]) {
                    const rec = st.phoneVisitations[lastFridayStr];
                    details = `تم الاتصال بواسطة: ${rec.servantName || ''} ${rec.note ? ` - ملاحظة: ${rec.note}` : ''}`;
                } else {
                    details = 'تم الافتقاد';
                }
            } else {
                details = 'لم يفتقد بعد';
            }
            return [
                idx + 1,
                st.code || '',
                st.name || '',
                st.schoolGrade || st.assignedStage || '',
                st.assignedClass || '',
                st.phone || '',
                st.address || '',
                details
            ];
        });
        const clsName = filterClass || 'الكل';
        exportToExcelGeneric(headers, rows, listName, `تقرير_افتقاد_${listName.replace(/\s+/g, '_')}_فصل_${clsName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}`);
    };

    // فحص ما إذا كان الخادم مسجلاً لخدمة فصل معين
    const isServantInClass = (s, targetClass) => {
        if (!s || !targetClass) return false;
        const normTarget = normalizeArabic(targetClass);

        const checkList = [];
        if (s.assignedClass) {
            if (Array.isArray(s.assignedClass)) {
                checkList.push(...s.assignedClass);
            } else if (typeof s.assignedClass === 'string') {
                checkList.push(...s.assignedClass.split(/[,،]/));
            }
        }
        if (s.myClasses) {
            if (Array.isArray(s.myClasses)) {
                checkList.push(...s.myClasses);
            } else if (typeof s.myClasses === 'string') {
                checkList.push(...s.myClasses.split(/[,،]/));
            }
        }
        if (s.managedClasses && Array.isArray(s.managedClasses)) {
            checkList.push(...s.managedClasses);
        }
        if (s.assignment && typeof s.assignment === 'string') {
            checkList.push(...s.assignment.split(/[,،]/));
        }

        return checkList.some(c => normalizeArabic(c.trim()) === normTarget);
    };

    // جلب خدام الفصل المعتمدين النشطين حصراً لهذا الفصل (مع إمكانية مشاركة أمين المرحلة إذا فعّل خيار المشاركة)
    const getClassServants = (targetClass) => {
        if (!targetClass) return [];
        const list = [];
        const seenIds = new Set();
        const normTarget = normalizeArabic(targetClass);

        const isServantEligibleForClass = (s) => {
            if (!s || !s.id) return false;
            if (s.isActive === false || s.status !== 'approved') return false;

            const rNorm = s.role ? normalizeArabic(s.role) : '';
            const isStageServant = rNorm === 'امين مرحله';

            // إذا كان أمين مرحلة: يشارك فقط في الفصول التي اختارها صراحةً في phoneVisitationClasses
            if (isStageServant) {
                const chosenClasses = Array.isArray(s.phoneVisitationClasses) ? s.phoneVisitationClasses : [];
                if (chosenClasses.length === 0) return false;
                // هل الفصل المستهدف ضمن الفصول المختارة؟
                return chosenClasses.some(c => normalizeArabic(c) === normTarget);
            }

            // الخادم العادي (خادم فصل)
            if (rNorm === 'امين عام' || rNorm === 'ادمن' || rNorm === 'مشرف عام') return false;

            return isServantInClass(s, targetClass);
        };

        if (servant && servant.id && isServantEligibleForClass(servant)) {
            list.push({
                id: servant.id,
                name: servant.nameStr || servant.name || user?.email || 'خادم',
                code: servant.code || servant.servantCode || ''
            });
            seenIds.add(servant.id);
        }

        allServants.forEach(s => {
            if (!s || !s.id || seenIds.has(s.id)) return;
            if (isServantEligibleForClass(s)) {
                list.push({
                    id: s.id,
                    name: s.nameStr || s.name || 'خادم',
                    code: s.code || s.servantCode || ''
                });
                seenIds.add(s.id);
            }
        });

        return list.sort((a, b) => (a.id || '').localeCompare(b.id || ''));
    };

    // قائمة الطلاب المتاحة لحساب غائبي الفصل بدقة
    const allAvailableStudents = useMemo(() => {
        const map = new Map();
        students.forEach(st => map.set(st.id, st));
        reportStudents.forEach(st => {
            if (!map.has(st.id)) map.set(st.id, st);
        });
        return Array.from(map.values());
    }, [students, reportStudents]);

    // تحديد الخادم المكلف بافتقاد مخدوم معين من بين خدام فصله حصراً (مع أولوية التوزيع المثبت المحفوظ)
    const getAssignedServantForStudent = (student, targetFridayStr = lastFridayStr) => {
        if (!student) return null;
        const studentClass = student.assignedClass || student.schoolGrade;
        if (!studentClass) return null;

        // 1. التحقق أولاً من وجود توزيع مثبت ومحفوظ في قاعدة البيانات لهذه الجمعة وهذا الفصل
        const docId = getDistributionDocId(targetFridayStr, studentClass);
        const lockedDist = phoneDistributions[docId];

        if (lockedDist && lockedDist.assignments) {
            // أ) المخدوم كان موجوداً ومكلفاً ضمن التوزيع المثبت
            if (lockedDist.assignments[student.id]) {
                return {
                    id: lockedDist.assignments[student.id].servantId,
                    name: lockedDist.assignments[student.id].servantName,
                    code: lockedDist.assignments[student.id].servantCode || '',
                    isLocked: true
                };
            }

            // ب) مخدوم استثنائي أُضيف أو رُصد غيابه بعد التثبيت: يُسند للخادم صاحب الحصة الأقل دون زحزحة باقي المخدومين
            if (lockedDist.servantsList && lockedDist.servantsList.length > 0) {
                const counts = {};
                lockedDist.servantsList.forEach(s => { counts[s.id] = 0; });
                Object.values(lockedDist.assignments).forEach(as => {
                    if (as && as.servantId && counts[as.servantId] !== undefined) {
                        counts[as.servantId]++;
                    }
                });

                let leastServant = lockedDist.servantsList[0];
                let minCount = counts[leastServant.id] ?? 0;
                lockedDist.servantsList.forEach(s => {
                    const c = counts[s.id] ?? 0;
                    if (c < minCount) {
                        minCount = c;
                        leastServant = s;
                    }
                });

                return {
                    id: leastServant.id,
                    name: leastServant.name,
                    code: leastServant.code || '',
                    isLocked: true,
                    isSupplemental: true
                };
            }
        }

        // عدم عرض حساب لحظي مؤقت قبل اكتمال تحميل التوزيعات والخدام من قاعدة البيانات لمنع تغير الاسم أمام المستخدم
        if (!distributionsLoaded || !servantsLoaded) return null;

        // 2. الحساب اللحظي التلقائي كـ Fallback في حال عدم وجود توزيع مثبت بعد
        const classServants = getClassServants(studentClass);
        if (classServants.length === 0) return null;
        if (classServants.length === 1) return classServants[0];

        const normClass = normalizeArabic(studentClass);
        const targetFridayEnd = (() => {
            const parts = (targetFridayStr || '').split('-');
            if (parts.length < 3) return 0;
            return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 23, 59, 59).getTime();
        })();

        // غائبو هذا الفصل تحديداً لنفس الجمعة
        const classMissed = allAvailableStudents.filter(st => {
            const stClass = normalizeArabic(st.assignedClass || st.schoolGrade || '');
            if (stClass !== normClass) return false;

            const stCreated = getCleanCreatedAtTime(st);
            if (targetFridayEnd > 0 && stCreated > 0 && targetFridayEnd < stCreated) return false;

            const att = st.attendance || [];
            const wasPresent = att.some(dStr => isSameLocalDate(dStr, targetFridayStr));
            return !wasPresent;
        });

        classMissed.sort((a, b) => (a.id || '').localeCompare(b.id || ''));

        const studentIndex = classMissed.findIndex(s => s.id === student.id);
        if (studentIndex === -1) return null;

        const totalMissed = classMissed.length;
        const totalServants = classServants.length;

        const hash = (targetFridayStr || '').split('-').reduce((acc, p) => acc + (parseInt(p, 10) || 0), 0);
        const rotationOffset = hash % totalServants;

        const baseQuota = Math.floor(totalMissed / totalServants);
        const remainder = totalMissed % totalServants;

        let currentOffset = 0;
        for (let i = 0; i < totalServants; i++) {
            const sIndex = (rotationOffset + i) % totalServants;
            const quota = baseQuota + (i < remainder ? 1 : 0);
            const start = currentOffset;
            const end = currentOffset + quota;
            if (studentIndex >= start && studentIndex < end) {
                return classServants[sIndex];
            }
            currentOffset = end;
        }

        return null;
    };

    // تثبيت وتخزين توزيع الافتقاد التليفوني في Firestore (Snapshot)
    const lockDistributionForClass = async (targetFridayStr, targetClass, forceRecreate = false) => {
        if (!forceRecreate && (!distributionsLoaded || !servantsLoaded || loading)) return;
        if (!targetFridayStr || !targetClass) return;
        const docId = getDistributionDocId(targetFridayStr, targetClass);
        if (!docId) return;

        if (!forceRecreate && phoneDistributions[docId]?.isLocked) return;
        if (lockingInProgressRef.current.has(docId) && !forceRecreate) return;
        lockingInProgressRef.current.add(docId);

        try {
            const existingDocRef = doc(db, 'phoneDistributions', docId);
            if (!forceRecreate) {
                try {
                    const cachedSnap = await getDocFromCache(existingDocRef);
                    if (cachedSnap.exists() && cachedSnap.data()?.isLocked) return;
                } catch (_) {}
                try {
                    const serverSnap = await getDoc(existingDocRef);
                    if (serverSnap.exists() && serverSnap.data()?.isLocked) return;
                } catch (readErr) {
                    return;
                }
            }
            const classServants = getClassServants(targetClass);
            if (classServants.length === 0) return;

            const normClass = normalizeArabic(targetClass);
            const parts = targetFridayStr.split('-');
            if (parts.length < 3) return;
            const targetFridayEnd = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 23, 59, 59).getTime();

            const classMissed = allAvailableStudents.filter(st => {
                const stClass = normalizeArabic(st.assignedClass || st.schoolGrade || '');
                if (stClass !== normClass) return false;

                const stCreated = getCleanCreatedAtTime(st);
                if (targetFridayEnd > 0 && stCreated > 0 && targetFridayEnd < stCreated) return false;

                const att = st.attendance || [];
                const wasPresent = att.some(dStr => isSameLocalDate(dStr, targetFridayStr));
                return !wasPresent;
            });

            if (classMissed.length === 0) return;

            classMissed.sort((a, b) => (a.id || '').localeCompare(b.id || ''));

            const totalMissed = classMissed.length;
            const totalServants = classServants.length;

            const hash = targetFridayStr.split('-').reduce((acc, p) => acc + (parseInt(p, 10) || 0), 0);
            const rotationOffset = hash % totalServants;

            const baseQuota = Math.floor(totalMissed / totalServants);
            const remainder = totalMissed % totalServants;

            const assignments = {};
            const servantsListWithQuotas = [];

            // في حالة إعادة التوزيع: نحافظ على المخدومين الذين تم الاتصال بهم بالفعل
            const existingCalls = {};
            if (true) {
                classMissed.forEach(st => {
                    const pv = st.phoneVisitations?.[targetFridayStr];
                    if (pv && pv.status === 'called' && pv.servantId) {
                        existingCalls[st.id] = {
                            servantId: pv.servantId,
                            servantName: pv.servantName || 'خادم',
                            servantCode: pv.servantCode || ''
                        };
                    }
                });
            }

            let currentOffset = 0;
            for (let i = 0; i < totalServants; i++) {
                const sIndex = (rotationOffset + i) % totalServants;
                const quota = baseQuota + (i < remainder ? 1 : 0);
                const start = currentOffset;
                const end = currentOffset + quota;

                const currentServantObj = classServants[sIndex];
                servantsListWithQuotas.push({
                    id: currentServantObj.id,
                    name: currentServantObj.name,
                    code: currentServantObj.code || '',
                    quota
                });

                for (let j = start; j < end; j++) {
                    const st = classMissed[j];
                    if (st) {
                        if (existingCalls[st.id]) {
                            assignments[st.id] = existingCalls[st.id];
                        } else {
                            assignments[st.id] = {
                                servantId: currentServantObj.id,
                                servantName: currentServantObj.name,
                                servantCode: currentServantObj.code || ''
                            };
                        }
                    }
                }
                currentOffset = end;
            }

            const stageName = Object.keys(STAGE_CLASS_MAP).find(stg => (STAGE_CLASS_MAP[stg] || []).includes(targetClass)) || '';
            const docRef = doc(db, 'phoneDistributions', docId);

            const payload = {
                fridayDate: targetFridayStr,
                className: targetClass,
                stage: stageName,
                createdAt: new Date().toISOString(),
                createdBy: isGeneralAdmin ? (user?.email || 'الأمين العام') : (servant?.nameStr || servant?.name || 'تلقائي'),
                isLocked: true,
                totalMissed,
                servantsCount: totalServants,
                servantsList: servantsListWithQuotas,
                assignments
            };

            await setDoc(docRef, payload);
        } catch (err) {
            console.error('Error locking distribution:', err);
        } finally {
            lockingInProgressRef.current.delete(docId);
        }
    };

    const handleRecreateDistribution = async (cls) => {
        if (!isGeneralAdmin || !cls) return;
        await lockDistributionForClass(lastFridayStr, cls, true);
        setRecreateDistModal({ show: false, className: '' });
        playSuccessSound();
        triggerHapticSuccess();
    };

    // حساب عدد أسابيع الغياب المتتالية (بدءاً من 18/9/2026 أو تاريخ إنشاء المخدوم)
    const getConsecutiveMissedWeeks = (st) => {
        if (!st) return 0;
        const att = st.attendance || [];
        const studentCreatedTime = getCleanCreatedAtTime(st);
        let count = 0;
        for (let i = 0; i < weeksList.length; i++) {
            const wKey = weeksList[i].key;
            // لا يتم الرجوع قبل تاريخ مسح الموقع وبداية العام الخدمي الجديد
            if (wKey < SEASON_START_DATE) break;

            // لا يتم احتساب أي جمعة انتهت قبل تسجيل المخدوم في النظام
            if (studentCreatedTime > 0) {
                const wParts = wKey.split('-');
                const fridayEnd = new Date(parseInt(wParts[0], 10), parseInt(wParts[1], 10) - 1, parseInt(wParts[2], 10), 23, 59, 59).getTime();
                if (fridayEnd < studentCreatedTime) break;
            }

            const wasPresent = att.some(dStr => isSameLocalDate(dStr, wKey));
            if (wasPresent) break;
            count++;
        }
        return count;
    };

    const handleExportReportExcel = () => {
        const listName = selectedReportType === 'home' ? 'تقرير الافتقاد المنزلي' : 'تقرير الافتقاد التليفوني';

        const isPhone = selectedReportType === 'phone';

        const headers = [
            'م',
            'الاسم',
            'كود المخدوم',
            'الفصل',
            'الحالة',
            ...(isPhone ? ['عدد أسابيع الغياب', 'الخادم المكلف بالافتقاد', 'سبب غياب الجمعة الماضية'] : []),
            'تاريخ تسجيل الافتقاد',
            'بواسطة',
            'تفاصيل الافتقاد'
        ];

        // Combine visited and not visited
        const allRows = [];
        let idx = 1;

        visitedList.forEach(st => {
            let recordDate = '—';
            let recordBy = '—';
            let details = '—';

            if (selectedReportType === 'home') {
                const rec = st.homeVisitations?.[currentMonth] || {};
                recordDate = rec.date || '—';
                recordBy = rec.visitedBy ? rec.visitedBy.join(' ، ') : (rec.servantName || '—');
                details = rec.note || rec.notes || '—';
            } else {
                const rec = st.phoneVisitations?.[selectedWeekKey] || {};
                recordDate = rec.date || '—';
                recordBy = rec.servantName || '—';
                details = rec.note || rec.notes || '—';
            }

            const assigned = isPhone ? getAssignedServantForStudent(st, selectedWeekKey) : null;
            const assignedName = assigned?.name || (recordBy !== '—' ? recordBy : '—');
            const prevAbs = isPhone ? getPreviousFridayAbsenceInfo(st, selectedWeekKey) : null;
            const prevReason = prevAbs ? prevAbs.reason : '—';

            allRows.push([
                idx++,
                st.name || '',
                st.code || '',
                st.assignedClass || '',
                'تم الافتقاد ✅',
                ...(isPhone ? [getConsecutiveMissedWeeks(st), assignedName, prevReason] : []),
                recordDate,
                recordBy,
                details
            ]);
        });

        notVisitedList.forEach(st => {
            const assigned = isPhone ? getAssignedServantForStudent(st, selectedWeekKey) : null;
            const assignedName = assigned?.name || 'غير محدد';
            const prevAbs = isPhone ? getPreviousFridayAbsenceInfo(st, selectedWeekKey) : null;
            const prevReason = prevAbs ? prevAbs.reason : '—';

            const lastHome = !isPhone ? getLastHomeVisitationInfo(st) : null;
            const lastHomeDetails = lastHome && lastHome.status === 'has_note'
                ? `آخر افتقاد (${lastHome.monthName}): ${lastHome.note}`
                : (lastHome && lastHome.status === 'no_note' ? `آخر افتقاد (${lastHome.monthName}): بدون ملاحظات` : '—');
            const lastHomeBy = lastHome && lastHome.visitedBy ? lastHome.visitedBy : '—';
            const lastHomeDate = lastHome && lastHome.monthName ? lastHome.monthName : '—';

            allRows.push([
                idx++,
                st.name || '',
                st.code || '',
                st.assignedClass || '',
                'لم يتم الافتقاد ❌',
                ...(isPhone ? [getConsecutiveMissedWeeks(st), assignedName, prevReason] : []),
                isPhone ? '—' : lastHomeDate,
                isPhone ? '—' : lastHomeBy,
                isPhone ? '—' : lastHomeDetails
            ]);
        });

        const clsName = selectedClass || 'الكل';
        exportToExcelGeneric(
            headers, 
            allRows, 
            listName, 
            `تقرير_افتقاد_${selectedReportType === 'home' ? 'منزلي' : 'تليفوني'}_فصل_${clsName.replace(/\s+/g, '_')}_تاريخ_${selectedReportType === 'home' ? `${selectedYear}_${selectedMonth}` : selectedWeekKey}`
        );
    };

    const getStudentPhones = (st) => {
        if (!st) return [];
        const numbers = [];
        if (st.phones && Array.isArray(st.phones)) {
            st.phones.forEach(p => { if (p && p.trim()) numbers.push(p.trim()); });
        }
        ['phone', 'phone1', 'phone2', 'fatherPhone', 'motherPhone'].forEach(field => {
            if (st[field] && typeof st[field] === 'string' && st[field].trim()) {
                numbers.push(st[field].trim());
            }
        });
        return [...new Set(numbers)];
    };

    const getContactOptions = (st) => {
        if (!st) return [];
        const options = [];
        
        // 1. Add student's own phones
        if (st.phones && Array.isArray(st.phones)) {
            st.phones.forEach((p, idx) => {
                if (p && p.trim()) {
                    options.push({
                        label: `مخدوم${st.phones.length > 1 ? ` ${idx + 1}` : ''}`,
                        phone: p.trim(),
                        type: 'student'
                    });
                }
            });
        }
        ['phone', 'phone1', 'phone2'].forEach((field) => {
            if (st[field] && typeof st[field] === 'string' && st[field].trim()) {
                const phoneVal = st[field].trim();
                if (!options.some(opt => opt.phone === phoneVal)) {
                    options.push({
                        label: 'مخدوم (رقم إضافي)',
                        phone: phoneVal,
                        type: 'student'
                    });
                }
            }
        });
        
        // 2. Add fatherPhone / motherPhone if they exist (old schema fields)
        if (st.fatherPhone && typeof st.fatherPhone === 'string' && st.fatherPhone.trim()) {
            const phoneVal = st.fatherPhone.trim();
            if (!options.some(opt => opt.phone === phoneVal)) {
                options.push({
                    label: 'أب (قديم)',
                    phone: phoneVal,
                    type: 'father'
                });
            }
        }
        if (st.motherPhone && typeof st.motherPhone === 'string' && st.motherPhone.trim()) {
            const phoneVal = st.motherPhone.trim();
            if (!options.some(opt => opt.phone === phoneVal)) {
                options.push({
                    label: 'أم (قديم)',
                    phone: phoneVal,
                    type: 'mother'
                });
            }
        }

        // 3. Add new parents contacts
        if (st.parentsContacts && Array.isArray(st.parentsContacts)) {
            st.parentsContacts.forEach(contact => {
                if (contact && contact.phone && contact.phone.trim()) {
                    const phoneVal = contact.phone.trim();
                    const relLabel = contact.relation === 'father' ? 'أب' : contact.relation === 'mother' ? 'أم' : 'غيره';
                    const displayLabel = contact.name ? `${relLabel} (${contact.name})` : relLabel;
                    if (!options.some(opt => opt.phone === phoneVal)) {
                        options.push({
                            label: displayLabel,
                            phone: phoneVal,
                            type: contact.relation || 'other'
                        });
                    }
                }
            });
        }

        return options;
    };

    // Initialize selected week to the most recent week key
    useEffect(() => {
        if (weeksList.length > 0 && !selectedWeekKey) {
            setSelectedWeekKey(weeksList[0].key);
        }
    }, [selectedWeekKey]);

    // Initialize filters securely with initialization guards
    useEffect(() => {
        if (authLoading) return;

        const currentUserId = (isGeneralAdmin && user?.uid) || servant?.id || 'guest';
        
        if (prevUserIdRef.current !== currentUserId) {
            isFilterInitialized.current = false;
            prevUserIdRef.current = currentUserId;
        }

        if (isFilterInitialized.current) return;

        const prefilledStage = location.state?.prefilledStage;
        const prefilledClass = location.state?.prefilledClass;
        const storedStage = localStorage.getItem('selectedStageFilter');
        const storedClass = localStorage.getItem('selectedClassFilter');

        const stageToUse = (prefilledStage && (prefilledStage === '' || allowedStages.includes(prefilledStage)))
            ? prefilledStage
            : ((storedStage && (storedStage === '' || allowedStages.includes(storedStage)))
                ? storedStage
                : (allowedStages.length > 1 ? '' : (allowedStages[0] || '')));

        const stageCls = stageToUse ? (STAGE_CLASS_MAP[stageToUse] || []) : allAuthorizedClasses;
        const validClasses = allAuthorizedClasses.filter(c => !stageToUse || stageCls.includes(c));

        let classToUse = '';
        if (prefilledClass && (prefilledClass === '' || validClasses.includes(prefilledClass))) {
            classToUse = prefilledClass;
        } else if (storedClass && (storedClass === '' || validClasses.includes(storedClass))) {
            classToUse = storedClass;
        } else if (validClasses.length === 1 && !isGeneralAdmin) {
            classToUse = validClasses[0];
        }

        setFilterStage(stageToUse);
        setReportStage(stageToUse);
        setFilterClass(classToUse);
        setSelectedClass(classToUse);
        isFilterInitialized.current = true;
    }, [isServant, isGeneralAdmin, authLoading, user?.uid, servant?.id, servant?.role, servant?.assignedStage, servant?.grade, classesKey, location, allAuthorizedClasses, allowedStages]);

    // Keep main filters and report filters in sync securely
    useEffect(() => {
        if (filterStage) {
            localStorage.setItem('selectedStageFilter', filterStage);
            if (reportStage !== filterStage) setReportStage(filterStage);
        }
    }, [filterStage]);

    useEffect(() => {
        localStorage.setItem('selectedClassFilter', filterClass || '');
        if (selectedClass !== filterClass) setSelectedClass(filterClass);
    }, [filterClass]);

    useEffect(() => {
        if (reportStage) {
            localStorage.setItem('selectedStageFilter', reportStage);
            if (filterStage !== reportStage) setFilterStage(reportStage);
        }
    }, [reportStage]);

    useEffect(() => {
        localStorage.setItem('selectedClassFilter', selectedClass || '');
        if (filterClass !== selectedClass) setFilterClass(selectedClass);
    }, [selectedClass]);



    const uniqueClasses = [...new Set(students.map(st => st.assignedClass).filter(Boolean))].sort();

    const getServantsForCurrentStudent = () => {
        const student = students.find(s => s.id === partnerModal.studentId);
        if (!student) return [];
        const studentClass = student.assignedClass || student.schoolGrade;
        if (!studentClass) return [];
        
        const normalize = (str) => str?.trim()?.toLowerCase() || '';
        const targetClass = normalize(studentClass);

        return servantsInClass.filter(s => {
            let otherServantClasses = [];
            if (Array.isArray(s.myClasses)) {
                otherServantClasses = [...s.myClasses];
            } else if (typeof s.myClasses === 'string') {
                otherServantClasses = [s.myClasses];
            }
            
            if (Array.isArray(s.managedClasses)) {
                otherServantClasses = [...otherServantClasses, ...s.managedClasses];
            }
            
            if (s.assignedClass) {
                if (Array.isArray(s.assignedClass)) {
                    otherServantClasses = [...otherServantClasses, ...s.assignedClass];
                } else if (typeof s.assignedClass === 'string') {
                    if (s.assignedClass.includes(',')) {
                        otherServantClasses = [...otherServantClasses, ...s.assignedClass.split(',').map(c => c.trim())];
                    } else {
                        otherServantClasses = [...otherServantClasses, s.assignedClass];
                    }
                }
            }
            
            return otherServantClasses.some(c => normalize(c) === targetClass);
        });
    };

    // Fetch reports data with a strict state loading gate to avoid re-render loop
    useEffect(() => {
        if (activeTab !== 'reports') {
            if (reportStudents.length > 0) {
                setReportStudents([]);
            }
            return;
        }

        if (!authLoading && !isGeneralAdmin && isServant && servant) {
            const roleNorm = servant.role ? normalizeArabic(servant.role) : '';
            if (roleNorm === 'امين مرحله') {
                const allowedClasses = allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
                if (selectedClass && !allowedClasses.includes(selectedClass)) {
                    if (reportStudents.length > 0) setReportStudents([]);
                    return;
                }
            } else {
                if (selectedClass && !allAuthorizedClasses.includes(selectedClass)) {
                    if (reportStudents.length > 0) setReportStudents([]);
                    return;
                }
            }
        }

        let q;
        if (selectedClass) {
            q = query(collection(db, 'students'), where('assignedClass', '==', selectedClass));
        } else if (reportStage) {
            q = query(collection(db, 'students'), where('schoolGrade', '==', reportStage));
        } else {
            setReportStudents([]);
            return;
        }

        setReportLoading(true);
        const unsub = onSnapshot(q, (snapshot) => {
            let list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            
            // If they are a class servant and selectedClass is empty, filter by myClasses
            if (!selectedClass && !isGeneralAdmin && isServant && servant) {
                const roleNorm = servant.role ? normalizeArabic(servant.role) : '';
                if (roleNorm === 'خادم فصل' || roleNorm === 'امين فصل' || roleNorm === 'خادم') {
                    list = list.filter(st => myClasses.includes(st.assignedClass));
                }
            }

            setReportStudents(list);
            setReportLoading(false);
        }, (error) => {
            setReportLoading(false);
        });

        return () => unsub();
    }, [selectedClass, reportStage, activeTab, isGeneralAdmin, isServant, servant?.id, servant?.role, servant?.assignedStage, servant?.grade, authLoading, classesKey, myClasses]);

    // Live Database Synchronization Core Hook
    useEffect(() => {
        if (authLoading) return;

        if (!isGeneralAdmin && !isServant) {
            navigate('/login');
            return;
        }

        const unsubServants = onSnapshot(collection(db, 'servants'), snap => {
            const svts = snap.docs.map(d => ({id: d.id, ...d.data()}));
            setAllServants(svts);
            setServantsLoaded(true);
            const filteredSvts = svts.filter(s => {
                if (s.isActive === false || s.status !== 'approved' || s.id === servant?.id) return false;
                if (isGeneralAdmin) return true;
                
                let otherServantClasses = [];
                if (Array.isArray(s.myClasses)) {
                    otherServantClasses = [...s.myClasses];
                } else if (typeof s.myClasses === 'string') {
                    otherServantClasses = [s.myClasses];
                }
                
                if (Array.isArray(s.managedClasses)) {
                    otherServantClasses = [...otherServantClasses, ...s.managedClasses];
                }
                
                if (s.assignedClass) {
                    if (Array.isArray(s.assignedClass)) {
                        otherServantClasses = [...otherServantClasses, ...s.assignedClass];
                    } else if (typeof s.assignedClass === 'string') {
                        if (s.assignedClass.includes(',')) {
                            otherServantClasses = [...otherServantClasses, ...s.assignedClass.split(',').map(c => c.trim())];
                        } else {
                            otherServantClasses = [...otherServantClasses, s.assignedClass];
                        }
                    }
                }

                const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
                if (roleNorm === 'امين مرحله') {
                    const allowedClasses = allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
                    return otherServantClasses.some(c => allowedClasses.includes(c));
                } else {
                    return otherServantClasses.some(c => allAuthorizedClasses.includes(c));
                }
                return false;
            });
            setServantsInClass(filteredSvts);
        });

        const unsubStudents = onSnapshot(collection(db, 'students'), async (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            
            const visibleStudentsList = isGeneralAdmin 
                ? list 
                : list.filter(st => {
                    const studentClass = normalizeArabic(st.assignedClass || '');
                    const studentGrade = normalizeArabic(st.schoolGrade || '');
                    const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
                    if (roleNorm.includes('مرحله')) {
                        // إذا كان أمين المرحلة لديه فصول محددة (managedClasses) → نفلتر بها حصراً
                        // وإلا نرجع لكل فصول المرحلة المسموح بها
                        const normAuthClasses = allAuthorizedClasses.map(normalizeArabic);
                        if (normAuthClasses.length > 0) {
                            return normAuthClasses.includes(studentClass);
                        }
                        // fallback: لو ما فيش فصول محددة، نفلتر بالمراحل المسموح بها فقط
                        const allowedClassesFallback = allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []).map(normalizeArabic);
                        const normAllowedStages = allowedStages.map(normalizeArabic);
                        return normAllowedStages.includes(studentGrade) || allowedClassesFallback.includes(studentClass);
                    } else {
                        const normAuthClasses = allAuthorizedClasses.map(normalizeArabic);
                        return normAuthClasses.includes(studentClass);
                    }
                });

            await runAutoMigrations(visibleStudentsList);
            setStudents(visibleStudentsList);
            setLoading(false);
        });

        const unsubDistributions = onSnapshot(collection(db, 'phoneDistributions'), (snap) => {
            const map = {};
            snap.docs.forEach(docSnap => {
                map[docSnap.id] = { id: docSnap.id, ...docSnap.data() };
            });
            setPhoneDistributions(map);
            setDistributionsLoaded(true);
        });

        return () => {
            unsubServants();
            unsubStudents();
            unsubDistributions();
        };
    }, [isGeneralAdmin, isServant, servant?.id, servant?.role, servant?.assignedStage, servant?.grade, authLoading, navigate, classesKey, myClasses]);

    // التثبيت التلقائي الذكي لتوزيع الافتقاد التليفوني عند الدخول لتبويب الافتقاد التليفوني
    useEffect(() => {
        if (loading || authLoading || !distributionsLoaded || !servantsLoaded || activeTab !== 'phone') return;
        if (allAvailableStudents.length === 0 || allServants.length === 0) return;

        const classesToLock = filterClass 
            ? [filterClass] 
            : (allAuthorizedClasses && allAuthorizedClasses.length > 0 ? allAuthorizedClasses : []);

        classesToLock.forEach(cls => {
            const docId = getDistributionDocId(lastFridayStr, cls);
            if (docId && !phoneDistributions[docId]?.isLocked) {
                lockDistributionForClass(lastFridayStr, cls, false);
            }
        });
    }, [activeTab, filterClass, allAuthorizedClasses, loading, authLoading, distributionsLoaded, servantsLoaded, allAvailableStudents.length, allServants.length, phoneDistributions, lastFridayStr]);

    useEffect(() => {
        const originalTitle = document.title;
        const handleBeforePrint = () => {
            if (activeTab === 'reports') {
                const stage = reportStage || filterStage || 'الكل';
                const cls = selectedClass || filterClass || 'الكل';
                const typeStr = selectedReportType === 'home' ? 'المنزلي' : 'التليفوني';
                const periodStr = selectedReportType === 'home'
                    ? `شهر ${selectedMonth} - سنة ${selectedYear}`
                    : `أسبوع ${selectedWeekKey}`;
                document.title = `تقرير الافتقاد ${typeStr} - مرحلة ${stage} - فصل ${cls} - ${periodStr}`;
            }
        };
        const handleAfterPrint = () => {
            document.title = originalTitle;
        };

        window.addEventListener('beforeprint', handleBeforePrint);
        window.addEventListener('afterprint', handleAfterPrint);
        return () => {
            window.removeEventListener('beforeprint', handleBeforePrint);
            window.removeEventListener('afterprint', handleAfterPrint);
            document.title = originalTitle;
        };
    }, [activeTab, reportStage, filterStage, selectedClass, filterClass, selectedReportType, selectedMonth, selectedYear, selectedWeekKey]);

    const getCurrentMonthKey = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };

    const getPreviousMonthKey = () => {
        const d = new Date();
        d.setMonth(d.getMonth() - 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };

    const getLastFridays = (count) => {
        const fridays = [];
        const d = new Date();
        d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
        for (let i = 0; i < count; i++) {
            fridays.push(new Date(d));
            d.setDate(d.getDate() - 7);
        }
        return fridays.map(dt => {
            const y = dt.getFullYear();
            const m = String(dt.getMonth() + 1).padStart(2, '0');
            const dStr = String(dt.getDate()).padStart(2, '0');
            return `${y}-${m}-${dStr}`;
        });
    };

    const runAutoMigrations = async (visibleStudents) => {
        const batch = writeBatch(db);
        let hasChanges = false;
        
        const prevMonth = getPreviousMonthKey();
        const pastFridays = getLastFridays(4);

        visibleStudents.forEach(st => {
            const studentCreatedTime = getCleanCreatedAtTime(st);
            const stRef = doc(db, 'students', st.id);
            let updates = {};

            const hv = st.homeVisitations || {};
            const prevParts = prevMonth.split('-');
            const prevMonthEnd = new Date(parseInt(prevParts[0], 10), parseInt(prevParts[1], 10), 0, 23, 59, 59);
            const prevMonthEndTime = prevMonthEnd.getTime();
            if (!hv[prevMonth] && prevMonthEndTime >= studentCreatedTime) {
                updates[`homeVisitations.${prevMonth}`] = { status: 'missed', timestamp: new Date().toISOString() };
            }

            const pv = st.phoneVisitations || {};
            const att = st.attendance || [];
            
            for (let i = 1; i < pastFridays.length; i++) {
                const fDate = pastFridays[i];
                const fParts = fDate.split('-');
                const fDateEnd = new Date(parseInt(fParts[0], 10), parseInt(fParts[1], 10) - 1, parseInt(fParts[2], 10), 23, 59, 59);
                const fridayEndTime = fDateEnd.getTime();
                if (fridayEndTime < studentCreatedTime) {
                    continue;
                }

                const wasPresent = att.some(dStr => isSameLocalDate(dStr, fDate));
                if (!wasPresent && !pv[fDate]) {
                    updates[`phoneVisitations.${fDate}`] = { status: 'missed', timestamp: new Date().toISOString() };
                }
            }

            if (Object.keys(updates).length > 0) {
                batch.update(stRef, updates);
                hasChanges = true;
            }
        });

        if (hasChanges) {
            try {
                await batch.commit();
            } catch (err) {
                console.error("Migration error: ", err);
            }
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600"></div>
                <p className="text-lg font-bold text-slate-400 dark:text-slate-500">تحميل الافتقاد و المتابعه...</p>
            </div>
        );
    }

    if (!isGeneralAdmin && !isServant) return null;

    const visibleStudents = students.filter(st => {
        if (filterClass) {
            if (st.assignedClass !== filterClass) return false;
        } else if (filterStage) {
            const allowedClasses = STAGE_CLASS_MAP[filterStage] || [];
            if (!allowedClasses.includes(st.assignedClass)) return false;
        }
        return true;
    });

    const currentMonth = getCurrentMonthKey();

    // Compute Home Visitation Lists
    const homeNeedsVisit = [];
    const homeVisited = [];

    const currentMonthEndDate = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0, 23, 59, 59);
    const currentMonthEndTime = currentMonthEndDate.getTime();
    const homeVisibleStudents = visibleStudents.filter(st => {
        const studentCreatedTime = getCleanCreatedAtTime(st);
        if (currentMonthEndTime < studentCreatedTime) return false;

        if (addressSearch && addressSearch.trim()) {
            const combinedLocation = [
                st.name,
                st.code,
                st.address,
                st.location,
                ...(Array.isArray(st.addresses) ? st.addresses : [])
            ].filter(Boolean).join(' ');
            if (!matchArabicText(addressSearch, combinedLocation)) return false;
        }

        return true;
    });

    homeVisibleStudents.forEach(st => {
        const hv = st.homeVisitations || {};
        if (hv[currentMonth] && hv[currentMonth].status === 'visited') {
            homeVisited.push(st);
        } else {
            homeNeedsVisit.push(st);
        }
    });

    // ترتيب قائمة "لم يُفتقد بعد" حسب الأولوية: الأقل افتقاداً منذ بداية الموسم يظهر أولاً
    homeNeedsVisit.sort((a, b) => getHomeVisitCountSinceSeason(a) - getHomeVisitCountSinceSeason(b));

    // Compute Phone Visitation Lists
    const phoneNeedsCall = [];
    const phoneCalled = [];

    const lastFridayParts = lastFridayStr.split('-');
    const lastFridayEnd = new Date(parseInt(lastFridayParts[0], 10), parseInt(lastFridayParts[1], 10) - 1, parseInt(lastFridayParts[2], 10), 23, 59, 59);
    const lastFridayEndTime = lastFridayEnd.getTime();
    const phoneVisibleStudents = visibleStudents.filter(st => {
        const studentCreatedTime = getCleanCreatedAtTime(st);
        if (lastFridayEndTime < studentCreatedTime) return false;

        if (phoneSearch && phoneSearch.trim()) {
            const studentPhones = getStudentPhones(st);
            const combinedInfo = [
                st.name,
                st.code,
                ...studentPhones
            ].filter(Boolean).join(' ');

            if (!matchArabicText(phoneSearch, combinedInfo)) return false;
        }

        return true;
    });

    const phoneAllMissed = [];

    phoneVisibleStudents.forEach(st => {
        const att = st.attendance || [];
        const pv = st.phoneVisitations || {};
        
        const wasPresentLastFriday = att.some(dStr => isSameLocalDate(dStr, lastFridayStr));
        
        if (!wasPresentLastFriday) {
            phoneAllMissed.push(st);
            if (pv[lastFridayStr]?.status === 'called') {
                phoneCalled.push(st);
            } else {
                phoneNeedsCall.push(st);
            }
        }
    });

    // Sort phoneAllMissed deterministically by student ID to guarantee identical order across all devices
    phoneAllMissed.sort((a, b) => (a.id || '').localeCompare(b.id || ''));

    const currentRoleNorm = servant?.role ? normalizeArabic(servant.role) : '';
    const isStageAdmin = !isGeneralAdmin && currentRoleNorm === 'امين مرحله';
    const isCurrentClassServant = !isGeneralAdmin && currentRoleNorm !== 'امين مرحله' && currentRoleNorm !== 'امين عام';

    // أمين المرحلة يُعتبر مشاركًا إذا اختار فصلاً واحداً على الأقل
    const stageAdminPhoneClasses = (() => {
        const fromServant = Array.isArray(servant?.phoneVisitationClasses) ? servant.phoneVisitationClasses : [];
        if (fromServant.length > 0) return fromServant;
        const fromAll = allServants.find(s => s.id === servant?.id);
        return Array.isArray(fromAll?.phoneVisitationClasses) ? fromAll.phoneVisitationClasses : [];
    })();
    const stageAdminParticipates = isStageAdmin && stageAdminPhoneClasses.length > 0;

    const isEligibleForPhoneDistribution = isCurrentClassServant || stageAdminParticipates;


    // Equal Distribution & Rotation Logic for Phone Visitation (Class Servants & Participating Stage Admins - Per Class)
    const myPhoneAssignment = (() => {
        if (!isEligibleForPhoneDistribution) {
            return {
                myNeedsCall: phoneNeedsCall,
                myCalled: phoneCalled,
                myQuota: phoneNeedsCall.length,
                totalMissed: phoneAllMissed.length,
                totalServants: 1,
                isClassServant: false
            };
        }

        const myNeedsCall = phoneNeedsCall.filter(st => {
            const assigned = getAssignedServantForStudent(st, lastFridayStr);
            return assigned?.id === servant?.id;
        });

        const myCalled = phoneCalled.filter(st => {
            const assigned = getAssignedServantForStudent(st, lastFridayStr);
            return assigned?.id === servant?.id;
        });

        const targetClasses = filterClass ? [filterClass] : (myClasses.length > 0 ? myClasses : []);
        const sIds = new Set();
        targetClasses.forEach(c => {
            getClassServants(c).forEach(s => sIds.add(s.id));
        });
        const totalServants = Math.max(sIds.size, 1);

        return {
            myNeedsCall,
            myCalled,
            myQuota: myNeedsCall.length + myCalled.length,
            totalMissed: phoneAllMissed.length,
            totalServants,
            isClassServant: true
        };
    })();

    // Sort phoneNeedsCall: most missed weeks first (ascending attendance = most urgent first)
    const sortedPhoneNeedsCall = [...phoneNeedsCall].sort((a, b) => {
        const missedA = getConsecutiveMissedWeeks(a);
        const missedB = getConsecutiveMissedWeeks(b);
        return missedB - missedA; // most missed first
    });

    const displayedPhoneNeedsCall = (showOnlyMyAssigned && isEligibleForPhoneDistribution) ? myPhoneAssignment.myNeedsCall.sort((a, b) => getConsecutiveMissedWeeks(b) - getConsecutiveMissedWeeks(a)) : sortedPhoneNeedsCall;
    const displayedPhoneCalled = (showOnlyMyAssigned && isEligibleForPhoneDistribution) ? myPhoneAssignment.myCalled : phoneCalled;

    const markVisitation = async () => {
        if (!partnerModal.studentId) return;
        
        const stRef = doc(db, 'students', partnerModal.studentId);
        const updates = {};
        const timestamp = new Date().toISOString();

        const sId = isGeneralAdmin ? (user?.uid || servant?.id || 'admin') : servant?.id;
        
        const currentCode = isGeneralAdmin ? '' : (servant?.code || servant?.servantCode || '');
        const sNameWithCode = isGeneralAdmin 
            ? (servant?.nameStr || servant?.name || user?.email || 'الأمين العام') 
            : `${servant?.nameStr || servant?.name || 'خادم غير معروف'}${currentCode ? ` - ${currentCode}` : ''}`;

        const trimmedNote = visitationNote.trim();

        if (partnerModal.isPhone) {
            updates[`phoneVisitations.${partnerModal.missedFriday}`] = {
                status: 'called',
                servantId: sId,
                servantName: sNameWithCode,
                timestamp,
                ...(trimmedNote ? { note: trimmedNote } : {})
            };
        } else {
            const selectedNames = selectedServants.map(id => {
                const found = servantsInClass.find(sv => sv.id === id);
                if (found) {
                    const code = found.code || found.servantCode || '';
                    return `${found.nameStr || found.name}${code ? ` - ${code}` : ''}`;
                }
                return 'خادم غير معروف';
            });

            updates[`homeVisitations.${currentMonth}`] = {
                status: 'visited',
                servantId: sId,
                servantName: sNameWithCode,
                visitedBy: [sNameWithCode, ...selectedNames],
                visitedByIds: [sId, ...selectedServants],
                partnerId: selectedServants.length > 0 ? 'multi_partner' : null,
                timestamp,
                ...(trimmedNote ? { note: trimmedNote } : {})
            };
        }

        // Optimistic local state update
        setStudents(prev => prev.map(s => {
            if (s.id === partnerModal.studentId) {
                const copy = { ...s };
                Object.entries(updates).forEach(([k, v]) => {
                    const parts = k.split('.');
                    if (parts.length === 2) {
                        copy[parts[0]] = { ...(copy[parts[0]] || {}), [parts[1]]: v };
                    } else {
                        copy[k] = v;
                    }
                });
                return copy;
            }
            return s;
        }));

        playSuccessSound();
        triggerHapticSuccess();

        const studentIdToUpdate = partnerModal.studentId;
        setPartnerModal({ show: false, studentId: null, isPhone: false, missedFriday: null });
        setSelectedServants([]);
        setVisitationNote('');

        if (!navigator.onLine) {
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
            return;
        }

        try {
            const batch = writeBatch(db);
            batch.update(stRef, updates);
            batch.commit().catch(err => {
                console.warn("Background commit failed, saving offline:", err);
                addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
            });
        } catch (error) {
            console.warn("Error saving visitation, saving offline:", error);
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
        }
    };

    const saveEditedNote = async () => {
        if (!editNoteModal.studentId || !editNoteModal.periodKey) return;

        const fieldKey = editNoteModal.isPhone
            ? `phoneVisitations.${editNoteModal.periodKey}.note`
            : `homeVisitations.${editNoteModal.periodKey}.note`;

        const trimmedNote = editNoteModal.note.trim();
        const updates = { [fieldKey]: trimmedNote };

        // Optimistic local state update
        setStudents(prev => prev.map(s => {
            if (s.id !== editNoteModal.studentId) return s;
            const copy = { ...s };
            if (editNoteModal.isPhone) {
                const pv = { ...(copy.phoneVisitations || {}) };
                if (pv[editNoteModal.periodKey]) {
                    pv[editNoteModal.periodKey] = { ...pv[editNoteModal.periodKey], note: trimmedNote };
                }
                copy.phoneVisitations = pv;
            } else {
                const hv = { ...(copy.homeVisitations || {}) };
                if (hv[editNoteModal.periodKey]) {
                    hv[editNoteModal.periodKey] = { ...hv[editNoteModal.periodKey], note: trimmedNote };
                }
                copy.homeVisitations = hv;
            }
            return copy;
        }));

        playSuccessSound();
        triggerHapticSuccess();

        const studentIdToUpdate = editNoteModal.studentId;
        setEditNoteModal({ show: false, studentId: null, studentName: '', isPhone: false, periodKey: null, note: '' });

        if (!navigator.onLine) {
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
            return;
        }

        try {
            const stRef = doc(db, 'students', studentIdToUpdate);
            await updateDoc(stRef, updates);
        } catch (error) {
            console.warn("Failed to update note online, queuing offline:", error);
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
        }
    };

    const saveLateVisitation = async () => {
        if (!lateModal.studentId || !lateModal.periodKey) return;
        
        const stRef = doc(db, 'students', lateModal.studentId);
        const updates = {};
        const timestamp = new Date().toISOString();

        const sId = isGeneralAdmin ? (user?.uid || servant?.id || 'admin') : servant?.id;
        
        const currentCode = isGeneralAdmin ? '' : (servant?.code || servant?.servantCode || '');
        const sNameWithCode = isGeneralAdmin 
            ? (servant?.nameStr || servant?.name || user?.email || 'الأمين العام') 
            : `${servant?.nameStr || servant?.name || 'خادم غير معروف'}${currentCode ? ` - ${currentCode}` : ''}`;

        if (lateModal.isPhone) {
            updates[`phoneVisitations.${lateModal.periodKey}`] = {
                status: 'late_attended',
                servantId: sId,
                servantName: sNameWithCode,
                timestamp,
                note: lateNote
            };
        } else {
            updates[`homeVisitations.${lateModal.periodKey}`] = {
                status: 'late_attended',
                servantId: sId,
                servantName: sNameWithCode,
                visitedBy: [sNameWithCode],
                visitedByIds: [sId],
                timestamp,
                note: lateNote
            };
        }

        // Optimistic local state update
        setStudents(prev => prev.map(s => {
            if (s.id === lateModal.studentId) {
                const copy = { ...s };
                Object.entries(updates).forEach(([k, v]) => {
                    const parts = k.split('.');
                    if (parts.length === 2) {
                        copy[parts[0]] = { ...(copy[parts[0]] || {}), [parts[1]]: v };
                    } else {
                        copy[k] = v;
                    }
                });
                return copy;
            }
            return s;
        }));

        playSuccessSound();
        triggerHapticSuccess();

        const studentIdToUpdate = lateModal.studentId;
        setLateModal({ show: false, studentId: null, isPhone: false, periodKey: null });
        setLateNote('');

        if (!navigator.onLine) {
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
            return;
        }

        try {
            const batch = writeBatch(db);
            batch.update(stRef, updates);
            batch.commit().catch(err => {
                console.warn("Background late visitation failed, saving offline:", err);
                addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
            });
        } catch (error) {
            console.warn("Error saving late visitation, saving offline:", error);
            addPendingVisitationTask({ studentId: studentIdToUpdate, updates });
        }
    };

    // Helper for Student Profile Navigation URL
    const getStudentProfileUrl = (studentId) => {
        return isGeneralAdmin ? `/admin/student/${studentId}` : `/servant/student/${studentId}`;
    };

    // Geolocation Management Handlers
    const parseCoordinates = (str) => {
        if (!str || typeof str !== 'string') return null;
        const trimmed = str.trim();
        const urlMatch = trimmed.match(/(?:@|q=|destination=|ll=)(-?\d+\.\d+),(-?\d+\.\d+)/);
        if (urlMatch) {
            return { latitude: parseFloat(urlMatch[1]), longitude: parseFloat(urlMatch[2]) };
        }
        const directMatch = trimmed.match(/^(-?\d+\.\d+)\s*[,|\s]\s*(-?\d+\.\d+)$/);
        if (directMatch) {
            return { latitude: parseFloat(directMatch[1]), longitude: parseFloat(directMatch[2]) };
        }
        return null;
    };

    const handleSaveGpsLocation = async (student) => {
        if (!student?.id) return;
        if (!navigator.geolocation) {
            alert('عذراً، متصفحك لا يدعم خاصية تحديد الموقع الجغرافي GPS');
            return;
        }
        setLocationLoading(true);
        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                try {
                    const stRef = doc(db, 'students', student.id);
                    const homeLocation = {
                        latitude,
                        longitude,
                        updatedAt: new Date().toISOString()
                    };
                    await updateDoc(stRef, { homeLocation });
                    alert(`📍 تم تحديد وحفظ موقع ${student.name} الجغرافي بنجاح!`);
                    setLocationModal({ show: false, student: null });
                    setLocationInput('');
                } catch (error) {
                    console.error('Error saving GPS location:', error);
                    alert('حدث خطأ أثناء حفظ الموقع الجغرافي.');
                } finally {
                    setLocationLoading(false);
                }
            },
            (error) => {
                console.error('GPS error:', error);
                let msg = 'تعذر التقاط الموقع.';
                if (error.code === error.PERMISSION_DENIED) {
                    msg = 'يرجى تفعيل صلاحية الوصول للموقع الجغرافي في جهازك/متصفحك.';
                } else if (error.code === error.POSITION_UNAVAILABLE) {
                    msg = 'معلومات الموقع الجغرافي غير متاحة حالياً.';
                } else if (error.code === error.TIMEOUT) {
                    msg = 'انتهت مهلة الحصول على الموقع.';
                }
                alert(msg);
                setLocationLoading(false);
            },
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
    };

    const handleSaveManualLocation = async (student) => {
        if (!student?.id || !locationInput.trim()) return;
        const coords = parseCoordinates(locationInput);
        if (!coords) {
            alert('صيغة الإحداثيات أو الرابط غير صحيحة.\nيرجى إدخال إحداثيات مثل: 30.0444, 31.2357 أو إلصاق رابط خريطة جوجل تحتوي إحداثيات.');
            return;
        }
        setLocationLoading(true);
        try {
            const stRef = doc(db, 'students', student.id);
            const homeLocation = {
                latitude: coords.latitude,
                longitude: coords.longitude,
                updatedAt: new Date().toISOString()
            };
            await updateDoc(stRef, { homeLocation });
            alert(`📍 تم حفظ موقع ${student.name} الجغرافي بنجاح!`);
            setLocationModal({ show: false, student: null });
            setLocationInput('');
        } catch (error) {
            console.error('Error saving manual location:', error);
            alert('حدث خطأ أثناء حفظ الموقع.');
        } finally {
            setLocationLoading(false);
        }
    };

    const handleRemoveLocation = async (student) => {
        if (!student?.id) return;
        if (!window.confirm(`هل أنت متأكد من حذف الموقع الجغرافي المحفوظ لـ ${student.name}؟`)) return;
        setLocationLoading(true);
        try {
            const stRef = doc(db, 'students', student.id);
            await updateDoc(stRef, { homeLocation: deleteField() });
            alert('تم حذف الموقع الجغرافي بنجاح.');
            setLocationModal({ show: false, student: null });
            setLocationInput('');
        } catch (error) {
            console.error('Error removing location:', error);
            alert('حدث خطأ أثناء حذف الموقع.');
        } finally {
            setLocationLoading(false);
        }
    };

    // Report Logic Computations
    let visitedList = [];
    let notVisitedList = [];
    let attendedFridayList = [];

    let activeReportStudents = [];

    if (selectedReportType === 'home') {
        const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
        const selectedDate = new Date(selectedYear, selectedMonth, 0, 23, 59, 59);
        const selectedDateTime = selectedDate.getTime();

        activeReportStudents = reportStudents.filter(st => {
            const studentCreatedTime = getCleanCreatedAtTime(st);
            return selectedDateTime >= studentCreatedTime;
        });
        
        activeReportStudents.forEach(st => {
            const hv = st.homeVisitations || {};
            if (hv[monthKey] && (hv[monthKey].status === 'visited' || hv[monthKey].status === 'late_attended')) {
                visitedList.push(st);
            } else {
                notVisitedList.push(st);
            }
        });
    } else if (selectedReportType === 'phone') {
        if (selectedWeekKey) {
            const wParts = selectedWeekKey.split('-');
            const selectedDate = new Date(parseInt(wParts[0], 10), parseInt(wParts[1], 10) - 1, parseInt(wParts[2], 10), 23, 59, 59);
            const selectedDateTime = selectedDate.getTime();

            activeReportStudents = reportStudents.filter(st => {
                const studentCreatedTime = getCleanCreatedAtTime(st);
                return selectedDateTime >= studentCreatedTime;
            });

            activeReportStudents.forEach(st => {
                const att = st.attendance || [];
                const pv = st.phoneVisitations || {};
                
                const wasPresent = att.some(dStr => isSameLocalDate(dStr, selectedWeekKey));
                
                if (wasPresent) {
                    attendedFridayList.push(st);
                } else {
                    if (pv[selectedWeekKey] && (pv[selectedWeekKey].status === 'called' || pv[selectedWeekKey].status === 'late_attended')) {
                        visitedList.push(st);
                    } else {
                        notVisitedList.push(st);
                    }
                }
            });
        }
    }

    const totalReportStudents = activeReportStudents.length;
    const denominator = selectedReportType === 'home' 
        ? totalReportStudents 
        : (visitedList.length + notVisitedList.length);

    const complianceRate = denominator > 0 
        ? Math.round((visitedList.length / denominator) * 100) 
        : 100;

    const years = [2024, 2025, 2026];
    const months = [
        { value: 1, label: 'يناير (1)' },
        { value: 2, label: 'فبراير (2)' },
        { value: 3, label: 'مارس (3)' },
        { value: 4, label: 'أبريل (4)' },
        { value: 5, label: 'مايو (5)' },
        { value: 6, label: 'يونيو (6)' },
        { value: 7, label: 'يوليو (7)' },
        { value: 8, label: 'أغسطس (8)' },
        { value: 9, label: 'سبتمبر (9)' },
        { value: 10, label: 'أكتوبر (10)' },
        { value: 11, label: 'نوفمبر (11)' },
        { value: 12, label: 'ديسمبر (12)' }
    ];

    return (
        <PullToRefresh onRefresh={handlePullRefresh}>
            <div className={isEmbedded ? "w-full" : "max-w-6xl mx-auto px-4 py-8 bg-slate-50 text-slate-900 dark:bg-[#0f172a] dark:text-slate-50 transition-colors duration-300 min-h-[75vh]"} dir="rtl">
            {!isEmbedded && (
                <header className="mb-8 print:hidden">
                    <h1 className="text-3xl font-black text-slate-800 dark:text-slate-100 mb-2">الافتقاد و المتابعه</h1>
                    <p className="text-slate-500 dark:text-slate-400">  من هنا يمكنك متابعة افتقادات فصلك </p>
                </header>
            )}
            
            <div className="mt-4 p-6 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm print:hidden">
                <p className="text-slate-500 dark:text-slate-400 font-bold text-sm mb-3">تصفية بناءً على المرحلة والفصل:</p>
                <div className="flex flex-col sm:flex-row gap-3">
                    {/* Stage selector */}
                    <select
                        className="p-3 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 font-bold max-w-sm w-full transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                        value={filterStage}
                        onChange={e => { setFilterStage(e.target.value); setFilterClass(''); }}
                        disabled={!isGeneralAdmin && allowedStages.length <= 1}
                    >
                        {allowedStages.length > 1 && <option value="">كل المراحل</option>}
                        {allowedStages.map(s => (
                            <option key={s} value={s}>{s}</option>
                        ))}
                    </select>

                    {/* Class selector */}
                    <select
                        className="p-3 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 font-bold max-w-sm w-full transition-colors duration-300 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                        value={filterClass}
                        onChange={e => setFilterClass(e.target.value)}
                        disabled={!isGeneralAdmin && ((filterStage ? (STAGE_CLASS_MAP[filterStage] || []).filter(cls => isGeneralAdmin || allAuthorizedClasses.includes(cls)) : allAuthorizedClasses).length <= 1)}
                    >
                        <option value="">{filterStage ? 'كل فصول المرحلة' : 'كل الفصول'}</option>
                        {(
                            filterStage
                                ? (STAGE_CLASS_MAP[filterStage] || []).filter(cls => isGeneralAdmin || myClasses.includes(cls))
                                : (isGeneralAdmin ? Object.values(STAGE_CLASS_MAP).flat() : myClasses)
                        ).map(cls => (
                            <option key={cls} value={cls}>{cls}</option>
                        ))}
                    </select>
                </div>
            </div>

            <div className="flex gap-4 mt-8 mb-8 border-b border-slate-200 dark:border-slate-800 print:hidden">
                <button 
                    onClick={() => setActiveTab('home')}
                    className={`pb-4 px-4 font-black flex items-center gap-2 border-b-4 transition-all cursor-pointer ${activeTab === 'home' ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
                >
                    <Home size={20} /> الافتقاد المنزلي
                </button>
                <button 
                    onClick={() => setActiveTab('phone')}
                    className={`pb-4 px-4 font-black flex items-center gap-2 border-b-4 transition-all cursor-pointer ${activeTab === 'phone' ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
                >
                    <PhoneCall size={20} /> الافتقاد التليفوني
                </button>
                {(isGeneralAdmin || isServant) && (
                    <button 
                        onClick={() => setActiveTab('reports')}
                        className={`pb-4 px-4 font-black flex items-center gap-2 border-b-4 transition-all cursor-pointer ${activeTab === 'reports' ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
                    >
                        <UserCheck size={20} /> كشوف الافتقاد
                    </button>
                )}
            </div>

            {activeTab === 'home' && (
                <div className="space-y-6">
                    {/* Address Search Bar */}
                    <div className="relative max-w-md w-full">
                        <span className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400 dark:text-slate-500">
                            <MapPin size={20} />
                        </span>
                        <input
                            type="text"
                            value={addressSearch}
                            onChange={e => setAddressSearch(e.target.value)}
                            placeholder="ابحث بالمنطقة أو الشارع (مثال: الأهرام)..."
                            className="w-full max-w-md pr-10 pl-10 p-3 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white shadow-sm focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        {addressSearch && (
                            <button 
                                onClick={() => setAddressSearch('')}
                                className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer border-none bg-transparent"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 min-h-[40vh]">
                        {/* Home: Needs Visit */}
                        <div className="bg-white dark:bg-[#1e293b]/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm dark:shadow-inner">
                            <div className="flex justify-between items-center pb-3 border-b border-slate-150 dark:border-slate-800/60">
                                <h3 className="font-bold text-orange-800 dark:text-blue-400 flex items-center gap-2">
                                    <Clock size={18} className="text-orange-600 dark:text-blue-400" />
                                    لم يُفتقد بعد
                                </h3>
                                <span className="bg-orange-100 dark:bg-blue-500/10 text-orange-800 dark:text-blue-400 px-3 py-1 rounded-full text-xs font-black">{homeNeedsVisit.length}</span>
                            </div>
                            <div className="space-y-4 max-h-[60vh] overflow-y-auto mt-4 pr-1">
                                {homeNeedsVisit.length === 0 ? <p className="text-center text-slate-400 text-sm py-8">لا يوجد مخدومين هنا</p> : 
                                    homeNeedsVisit.map(st => (
                                        <div key={st.id} className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#243146] border border-slate-200 dark:border-slate-700/50 rounded-xl p-4 shadow-sm transition-all duration-200">
                                            {/* Top Dedicated Bar: Photo on right, Actions/Badges on left */}
                                            <div className="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/80">
                                                {/* Student Photo Box */}
                                                <button
                                                    type="button"
                                                    onClick={() => setPhotoModalStudent(st)}
                                                    className="relative shrink-0 group cursor-pointer focus:outline-none"
                                                    title="اضغط لعرض وتعديل صورة المخدوم"
                                                >
                                                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-sm flex items-center justify-center transition-all duration-200 group-hover:scale-105 group-hover:border-blue-500 group-hover:shadow-md">
                                                        {st.photoUrl ? (
                                                            <img 
                                                                src={st.photoUrl} 
                                                                alt={st.name} 
                                                                className="w-full h-full object-cover" 
                                                            />
                                                        ) : (
                                                            <User className="w-8 h-8 sm:w-10 sm:h-10 text-slate-400 dark:text-slate-500 group-hover:text-blue-500 transition-colors" />
                                                        )}
                                                        <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 rounded-2xl transition-opacity flex items-center justify-center text-white">
                                                            <ZoomIn size={18} />
                                                        </div>
                                                    </div>
                                                    <span className={`absolute -bottom-1 -left-1 text-white p-1 rounded-full shadow-xs group-hover:scale-110 transition-transform ${st.photoUrl ? 'bg-blue-600' : 'bg-amber-500'}`} title={st.photoUrl ? 'تعديل الصورة' : 'إضافة صورة'}>
                                                        {st.photoUrl ? <Camera size={11} /> : <Plus size={11} />}
                                                    </span>
                                                </button>

                                                {/* أزرار الموقع والأولوية */}
                                                <div className="flex flex-col items-end gap-1.5 shrink-0">
                                                    {st.homeLocation ? (
                                                        <div className="flex items-center gap-1">
                                                            <a 
                                                                href={`https://www.google.com/maps/dir/?api=1&destination=${st.homeLocation.latitude},${st.homeLocation.longitude}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="flex items-center gap-1 bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/40 px-2.5 py-1 rounded-lg text-xs font-black hover:bg-blue-100 dark:hover:bg-blue-900/60 shadow-xs transition active:scale-95 cursor-pointer shrink-0"
                                                                title="افتح الاتجاهات على خريطة جوجل"
                                                            >
                                                                <MapPin size={11} className="fill-blue-600 dark:fill-blue-400" />
                                                                <span>خريطة 🗺️</span>
                                                            </a>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setLocationModal({ show: true, student: st });
                                                                    setLocationInput(st.homeLocation ? `${st.homeLocation.latitude}, ${st.homeLocation.longitude}` : '');
                                                                }}
                                                                className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                                                                title="تعديل الموقع الجغرافي"
                                                            >
                                                                <MapPin size={11} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setLocationModal({ show: true, student: st });
                                                                setLocationInput('');
                                                            }}
                                                            className="flex items-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 px-2.5 py-1 rounded-lg text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shadow-xs transition active:scale-95 cursor-pointer shrink-0"
                                                            title="تحديد الموقع الجغرافي"
                                                        >
                                                            <MapPin size={11} />
                                                            <span>📍 تحديد الموقع</span>
                                                        </button>
                                                    )}
                                                    {/* بادج الأولوية — تحت زرار الموقع مباشرة بحجم مناسب */}
                                                    {(() => {
                                                        const visitCount = getHomeVisitCountSinceSeason(st);
                                                        const color = visitCount === 0
                                                            ? 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900/40'
                                                            : 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-900/40';
                                                        const label = visitCount === 0
                                                            ? 'تم افتقاد 0 مرات'
                                                            : visitCount === 1
                                                            ? 'تم افتقاد 1 مرة'
                                                            : `تم افتقاد ${visitCount} مرات`;
                                                        return (
                                                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-black border shadow-xs whitespace-nowrap ${color}`}>
                                                                {label}
                                                            </span>
                                                        );
                                                    })()}
                                                </div>
                                            </div>

                                            {/* بيانات المخدوم بكامل العرض بدون مزاحمة */}
                                            <div className="mb-3">
                                                <Link 
                                                    to={getStudentProfileUrl(st.id)} 
                                                    className="font-black text-slate-800 dark:text-slate-100 text-lg hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors block leading-snug"
                                                    title="انتقل إلى ملف المخدوم للتعديل"
                                                >
                                                    {st.name}
                                                </Link>
                                                {st.assignedClass && (
                                                    <span className="inline-block mt-0.5 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
                                                        {st.assignedClass}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400 mb-4">
                                                <p className="flex items-center gap-2"><Phone size={14} className="text-slate-400 dark:text-slate-500"/> {st.phones?.[0] || '—'} <span className="font-mono text-xs bg-slate-100 dark:bg-[#0f172a] text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">{st.code}</span></p>
                                                <p className="flex items-start gap-2">
                                                    <MapPin size={14} className="text-slate-400 dark:text-slate-500 mt-0.5 shrink-0"/> 
                                                    <span>{st.addresses?.[0] || '—'}</span>
                                                </p>
                                            </div>
                                            {(() => {
                                                const contactOptions = getContactOptions(st);
                                                if (contactOptions.length > 0) {
                                                    return (
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
                                                            {contactOptions.map((opt, idx) => {
                                                                const bgClass = opt.type === 'father' ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-transparent hover:bg-blue-100 dark:hover:bg-blue-900/30' : opt.type === 'mother' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-955/20 dark:text-rose-400 dark:border-transparent hover:bg-rose-100 dark:hover:bg-rose-900/30' : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700';
                                                                return (
                                                                    <a 
                                                                        key={idx} 
                                                                        href={`tel:${opt.phone}`} 
                                                                        className={`py-2.5 px-3 border rounded-xl text-xs font-bold transition flex items-center justify-between gap-1 hover:shadow-sm cursor-pointer ${bgClass}`}
                                                                    >
                                                                        <span className="truncate max-w-[85%]">{opt.label}: {opt.phone}</span>
                                                                        <Phone size={12} className="shrink-0"/>
                                                                    </a>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                }
                                                return null;
                                            })()}

                                            {/* ملاحظات آخر افتقاد منزلي للمخدوم */}
                                            {(() => {
                                                const lastHomeVisit = getLastHomeVisitationInfo(st);
                                                if (!lastHomeVisit) return null;

                                                if (lastHomeVisit.status === 'has_note') {
                                                    return (
                                                        <div className="mb-3 p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/25 border border-amber-200/90 dark:border-amber-900/40 text-xs">
                                                            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5 pb-1.5 border-b border-amber-200/60 dark:border-amber-900/30">
                                                                <span className="font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                                                    <FileText size={13} className="shrink-0 text-amber-600 dark:text-amber-400" />
                                                                    <span>ملاحظات آخر افتقاد ({lastHomeVisit.monthName}):</span>
                                                                </span>
                                                                {lastHomeVisit.visitedBy && (
                                                                    <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80 font-bold truncate max-w-[200px]" title={lastHomeVisit.visitedBy}>
                                                                        بواسطة: {lastHomeVisit.visitedBy}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="font-semibold text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words text-xs sm:text-[13px] pr-4">
                                                                {lastHomeVisit.note}
                                                            </p>
                                                        </div>
                                                    );
                                                }

                                                if (lastHomeVisit.status === 'no_note') {
                                                    return (
                                                        <div className="mb-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 text-xs flex items-center justify-between">
                                                            <span className="font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                                                                <FileText size={13} className="text-slate-400 shrink-0" />
                                                                <span>آخر افتقاد ({lastHomeVisit.monthName}):</span>
                                                            </span>
                                                            <span className="font-bold text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-700/60 px-2 py-0.5 rounded-md text-[11px]">
                                                                لم تُسجل ملاحظات
                                                            </span>
                                                        </div>
                                                    );
                                                }

                                                if (lastHomeVisit.status === 'never_visited') {
                                                    return (
                                                        <div className="mb-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 text-xs flex items-center justify-between">
                                                            <span className="font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                                                                <Home size={13} className="text-slate-400 shrink-0" />
                                                                <span>آخر افتقاد منزلي:</span>
                                                            </span>
                                                            <span className="font-bold text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-700/60 px-2 py-0.5 rounded-md text-[11px]">
                                                                لم يُفتقد منزلياً بعد
                                                            </span>
                                                        </div>
                                                    );
                                                }

                                                return null;
                                            })()}

                                            <button onClick={() => { setPartnerModal({ show: true, studentId: st.id, isPhone: false }); setVisitationNote(''); }} className="w-full py-2.5 bg-orange-50 dark:bg-orange-950/20 border border-orange-200 dark:border-transparent text-orange-700 dark:text-orange-400 rounded-xl text-sm font-bold hover:bg-orange-100 dark:hover:bg-orange-900/30 transition cursor-pointer">
                                                تسجيل زيارة
                                            </button>
                                        </div>
                                    ))
                                }
                            </div>
                        </div>

                        {/* Home: Visited */}
                        <div className="bg-white dark:bg-[#1e293b]/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm dark:shadow-inner">
                            <div className="flex justify-between items-center pb-3 border-b border-slate-150 dark:border-slate-800/60">
                                <h3 className="font-bold text-emerald-800 dark:text-blue-400 flex items-center gap-2">
                                    <CheckCircle size={18} className="text-emerald-600 dark:text-blue-400" />
                                    تم الافتقاد
                                </h3>
                                <span className="bg-emerald-100 dark:bg-blue-500/10 text-emerald-800 dark:text-blue-400 px-3 py-1 rounded-full text-xs font-black">{homeVisited.length}</span>
                            </div>
                            <div className="space-y-4 max-h-[60vh] overflow-y-auto mt-4 pr-1">
                                {homeVisited.length === 0 ? <p className="text-center text-slate-400 text-sm py-8">لا يوجد سجلات هذا الشهر</p> : 
                                    homeVisited.map(st => (
                                        <div key={st.id} className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#243146] border border-slate-200 dark:border-slate-700/50 rounded-xl p-4 shadow-sm transition-all duration-200">
                                            {/* Top Dedicated Bar: Photo on right, Map & Undo on left */}
                                            <div className="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/80">
                                                {/* Student Photo Box */}
                                                <button
                                                    type="button"
                                                    onClick={() => setPhotoModalStudent(st)}
                                                    className="relative shrink-0 group cursor-pointer focus:outline-none"
                                                    title="اضغط لعرض وتعديل صورة المخدوم"
                                                >
                                                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-sm flex items-center justify-center transition-all duration-200 group-hover:scale-105 group-hover:border-blue-500 group-hover:shadow-md">
                                                        {st.photoUrl ? (
                                                            <img 
                                                                src={st.photoUrl} 
                                                                alt={st.name} 
                                                                className="w-full h-full object-cover" 
                                                            />
                                                        ) : (
                                                            <User className="w-8 h-8 sm:w-10 sm:h-10 text-slate-400 dark:text-slate-500 group-hover:text-blue-500 transition-colors" />
                                                        )}
                                                        <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 rounded-2xl transition-opacity flex items-center justify-center text-white">
                                                            <ZoomIn size={18} />
                                                        </div>
                                                    </div>
                                                    <span className={`absolute -bottom-1 -left-1 text-white p-1 rounded-full shadow-xs group-hover:scale-110 transition-transform ${st.photoUrl ? 'bg-blue-600' : 'bg-amber-500'}`} title={st.photoUrl ? 'تعديل الصورة' : 'إضافة صورة'}>
                                                        {st.photoUrl ? <Camera size={11} /> : <Plus size={11} />}
                                                    </span>
                                                </button>

                                                {/* أزرار الخريطة والتراجع */}
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {st.homeLocation ? (
                                                        <div className="flex items-center gap-1">
                                                            <a 
                                                                href={`https://www.google.com/maps/dir/?api=1&destination=${st.homeLocation.latitude},${st.homeLocation.longitude}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="flex items-center gap-1 bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/40 px-2.5 py-1 rounded-lg text-xs font-black hover:bg-blue-100 dark:hover:bg-blue-900/60 shadow-xs transition active:scale-95 cursor-pointer"
                                                                title="افتح الاتجاهات على خريطة جوجل"
                                                            >
                                                                <MapPin size={11} className="fill-blue-600 dark:fill-blue-400" />
                                                                <span>خريطة 🗺️</span>
                                                            </a>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setLocationModal({ show: true, student: st });
                                                                    setLocationInput(st.homeLocation ? `${st.homeLocation.latitude}, ${st.homeLocation.longitude}` : '');
                                                                }}
                                                                className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                                                                title="تعديل الموقع الجغرافي"
                                                            >
                                                                <MapPin size={11} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setLocationModal({ show: true, student: st });
                                                                setLocationInput('');
                                                            }}
                                                            className="flex items-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 px-2.5 py-1 rounded-lg text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shadow-xs transition active:scale-95 cursor-pointer"
                                                            title="تحديد الموقع الجغرافي"
                                                        >
                                                            <MapPin size={11} />
                                                            <span>📍 موقع</span>
                                                        </button>
                                                    )}

                                                    <button
                                                        onClick={() => {
                                                            if (window.confirm(`هل أنت متأكد من التراجع عن افتقاد ${st.name}؟`)) {
                                                                // ✅ Optimistic local state update — works offline & online
                                                                setStudents(prev => prev.map(s => {
                                                                    if (s.id !== st.id) return s;
                                                                    const copy = { ...s };
                                                                    const hv = { ...(copy.homeVisitations || {}) };
                                                                    delete hv[currentMonth];
                                                                    copy.homeVisitations = hv;
                                                                    return copy;
                                                                }));
                                                                if (!navigator.onLine) {
                                                                    // Offline: cancel/reverse the custom queue — avoids re-add race
                                                                    cancelOrUndoVisitationTask({
                                                                        studentId: st.id,
                                                                        fieldKey: `homeVisitations.${currentMonth}`
                                                                    });
                                                                } else {
                                                                    // Online: direct Firestore call
                                                                    const stRef = doc(db, 'students', st.id);
                                                                    updateDoc(stRef, {
                                                                        [`homeVisitations.${currentMonth}`]: deleteField()
                                                                    }).catch(err => console.error('خطأ في التراجع:', err));
                                                                }
                                                            }
                                                        }}
                                                        className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-all shrink-0 cursor-pointer"
                                                        title="تراجع عن الافتقاد"
                                                    >
                                                        <Undo2 size={18} />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* بيانات المخدوم بكامل العرض */}
                                            <div className="mb-2">
                                                <Link 
                                                    to={getStudentProfileUrl(st.id)}
                                                    className="font-black text-slate-800 dark:text-slate-100 text-lg hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors block leading-snug"
                                                    title="انتقل إلى ملف المخدوم للتعديل"
                                                >
                                                    {st.name}
                                                </Link>
                                                <div className="text-xs text-slate-500 dark:text-slate-400 font-bold space-y-1 mt-1">
                                                    <span className="text-slate-500 dark:text-slate-300">الخدام المسؤولين: <span className="text-slate-700 dark:text-white font-black">{st.homeVisitations[currentMonth].visitedBy ? st.homeVisitations[currentMonth].visitedBy.join(' ، ') : st.homeVisitations[currentMonth].servantName}</span></span>
                                                    {!st.homeVisitations[currentMonth].visitedBy && st.homeVisitations[currentMonth].partnerId && <span className="mr-1">ومشاركة خادم آخر</span>}
                                                </div>
                                            </div>

                                            {/* ملاحظات الافتقاد المنزلي في خانة تم الافتقاد */}
                                            {st.homeVisitations?.[currentMonth]?.note ? (
                                                <div className="mt-2.5 p-2.5 bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-xl">
                                                    <div className="flex justify-between items-center mb-1">
                                                        <span className="flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-400">
                                                            <FileText size={12} />
                                                            ملاحظات الافتقاد:
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditNoteModal({
                                                                show: true,
                                                                studentId: st.id,
                                                                studentName: st.name,
                                                                isPhone: false,
                                                                periodKey: currentMonth,
                                                                note: st.homeVisitations[currentMonth].note || ''
                                                            })}
                                                            className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                                                            title="تعديل الملاحظة"
                                                        >
                                                            <Edit3 size={11} /> تعديل
                                                        </button>
                                                    </div>
                                                    <p className="text-xs text-slate-700 dark:text-slate-300 font-medium whitespace-pre-wrap leading-relaxed">
                                                        {st.homeVisitations[currentMonth].note}
                                                    </p>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setEditNoteModal({
                                                        show: true,
                                                        studentId: st.id,
                                                        studentName: st.name,
                                                        isPhone: false,
                                                        periodKey: currentMonth,
                                                        note: ''
                                                    })}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400 hover:underline mt-2 cursor-pointer transition-colors"
                                                >
                                                    <FileText size={12} />
                                                    <span>+ إضافة ملاحظة</span>
                                                </button>
                                            )}
                                        </div>
                                    ))
                                }
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'phone' && (
                <div className="space-y-4">
                    {/* Search Bar for Phone Visitation */}
                    <div className="relative max-w-md w-full">
                        <span className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400 dark:text-slate-500">
                            <Search size={20} />
                        </span>
                        <input
                            type="text"
                            value={phoneSearch}
                            onChange={e => setPhoneSearch(e.target.value)}
                            placeholder="ابحث بالاسم أو الكود أو رقم التليفون..."
                            className="w-full max-w-md pr-10 pl-10 p-3 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white shadow-sm focus:ring-2 focus:ring-emerald-500 outline-none font-medium"
                        />
                        {phoneSearch && (
                            <button 
                                onClick={() => setPhoneSearch('')}
                                className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer border-none bg-transparent"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>

                    {/* Stage Admin — Info about phone visitation participation (read-only) */}
                    {isStageAdmin && stageAdminParticipates && (
                        <div className="bg-purple-50/70 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-800/50 rounded-2xl p-3.5 flex items-center gap-3 text-xs font-bold text-purple-800 dark:text-purple-300">
                            <Users size={16} className="shrink-0 text-purple-500 dark:text-purple-400" />
                            <span>أنت مشارك في الافتقاد التليفوني لفصل/فصول: <span className="font-black">{stageAdminPhoneClasses.join('، ')}</span></span>
                        </div>
                    )}

                    {/* Phone Distribution Snapshot Status Bar */}
                    {(() => {
                        const activeClass = filterClass || (allAuthorizedClasses.length === 1 ? allAuthorizedClasses[0] : null);
                        if (!activeClass) return null;
                        const docId = getDistributionDocId(lastFridayStr, activeClass);
                        const dist = phoneDistributions[docId];
                        const isLocked = !!dist?.isLocked;

                        return (
                            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 text-xs shadow-sm">
                                <div className="flex items-center gap-2.5">
                                    <div className={`p-2 rounded-xl shrink-0 ${isLocked ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40' : 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/40'}`}>
                                        <Lock size={15} />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-black text-slate-800 dark:text-slate-100 text-xs">
                                                {isLocked ? `توزيع ${activeClass} مثبت ومحفوظ للأسبوع الحالي` : `جاري تثبيت توزيع ${activeClass}...`}
                                            </span>
                                            {isLocked && (
                                                <span className="bg-emerald-100 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-400 px-2 py-0.5 rounded-md text-[10px] font-black">
                                                    محمي ومثبت 🔒
                                                </span>
                                            )}
                                        </div>
                                        {dist?.createdAt && (
                                            <p className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold mt-0.5">
                                                ثُبت بتاريخ {new Date(dist.createdAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} • إجمالي الغائبين: {dist.totalMissed} مخدومين على {dist.servantsCount} خادم
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {isGeneralAdmin && (
                                    <button
                                        type="button"
                                        onClick={() => setRecreateDistModal({ show: true, className: activeClass })}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 font-bold transition-all text-xs cursor-pointer shadow-sm active:scale-95"
                                        title="إعادة توزيع الحصص للأسبوع الحالي بالتساوي"
                                    >
                                        <RefreshCw size={12} className="text-blue-600 dark:text-blue-400" />
                                        <span>إعادة التوزيع للأسبوع الحالي</span>
                                    </button>
                                )}
                            </div>
                        );
                    })()}

                    {/* Distribution Control Bar */}
                    <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer font-bold text-sm text-slate-800 dark:text-slate-200 select-none">
                            <input 
                                type="checkbox"
                                checked={showOnlyMyAssigned}
                                onChange={(e) => setShowOnlyMyAssigned(e.target.checked)}
                                className="w-4.5 h-4.5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer"
                            />
                            <span>
                                {isStageAdmin ? 'عرض المطلوب افتقادهم مني فقط (المكلف بي كأمين مرحلة)' : 'عرض المطلوب افتقادهم مني فقط (المكلف بي كخادم فصل)'}
                            </span>
                        </label>
                        {showOnlyMyAssigned && (
                            isEligibleForPhoneDistribution ? (
                                <span className="bg-blue-100 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900/40 px-3 py-1 rounded-xl text-xs font-black">
                                    حصتك هذا الأسبوع: {myPhoneAssignment.myQuota} مخدومين (مقسمة من إجمالي {myPhoneAssignment.totalMissed} غائبين على {myPhoneAssignment.totalServants} خادم)
                                </span>
                            ) : (
                                <span className="bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 px-3 py-1 rounded-xl text-xs font-bold">
                                    ملاحظة: لم يتم تفعيل مشاركتك في الافتقاد التليفوني بعد. تواصل مع الأمين العام.
                                </span>
                            )
                        )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 min-h-[40vh]">
                        {/* Phone: Needs Call */}
                        <div className="bg-white dark:bg-[#1e293b]/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm dark:shadow-inner">
                            <div className="flex justify-between items-center pb-3 border-b border-slate-150 dark:border-slate-800/60">
                                <h3 className="font-bold text-blue-800 dark:text-emerald-400 flex items-center gap-2">
                                    <PhoneCall size={18} className="text-blue-600 dark:text-emerald-400" />
                                    {showOnlyMyAssigned ? 'المكلف بي لاتصالهم' : 'يحتاج لاتصال'}
                                </h3>
                                <span className="bg-blue-100 dark:bg-emerald-500/10 text-blue-800 dark:text-emerald-400 px-3 py-1 rounded-full text-xs font-black">{displayedPhoneNeedsCall.length}</span>
                            </div>
                            <div className="space-y-4 max-h-[60vh] overflow-y-auto mt-4 pr-1">
                                {displayedPhoneNeedsCall.length === 0 ? <p className="text-center text-slate-400 text-sm py-8">{phoneSearch ? 'لا توجد نتائج تطابق البحث' : (showOnlyMyAssigned ? 'أتممت جميع المكالمات المكلف بها هذا الأسبوع! 🎉' : 'الجميع حضر الجمعة الماضية!')}</p> : 
                                    displayedPhoneNeedsCall.map(st => (
                                    <div key={st.id} className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#243146] border border-slate-200 dark:border-slate-700/50 rounded-xl p-4 shadow-sm transition-all duration-200">
                                        {/* Header row: name + missed weeks badge */}
                                        <div className="flex items-start justify-between gap-2 mb-1">
                                            <Link 
                                                to={getStudentProfileUrl(st.id)}
                                                className="font-black text-slate-800 dark:text-slate-100 text-lg hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors inline-block"
                                                title="انتقل إلى ملف المخدوم للتعديل"
                                            >
                                                {st.name}
                                            </Link>
                                            {(() => {
                                                const weeks = getConsecutiveMissedWeeks(st);
                                                if (weeks === 0) return null;
                                                const color = weeks >= 4
                                                    ? 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900/40'
                                                    : weeks >= 2
                                                    ? 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-900/40'
                                                    : 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900/40';
                                                const text = weeks === 1 ? 'غائب أسبوع' : weeks === 2 ? 'غائب أسبوعين' : `غائب ${weeks} أسابيع`;
                                                return (
                                                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-black border ${color}`}>
                                                        {text}
                                                    </span>
                                                );
                                            })()}
                                        </div>
                                        {st.assignedClass && (
                                            <span className="block bg-transparent border-none p-0 text-sm font-medium text-slate-500 dark:text-slate-400 mb-1">
                                                {st.assignedClass}
                                            </span>
                                        )}
                                        {/* Assigned servant info */}
                                        {(() => {
                                            const assignedServant = getAssignedServantForStudent(st, lastFridayStr);
                                            if (!assignedServant) return null;
                                            const isMe = assignedServant.id === servant?.id;
                                            return (
                                                <div className={`flex items-center gap-1.5 text-[11px] font-bold mb-2 px-2 py-1 rounded-lg border ${isMe ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-900/50' : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800/50 dark:text-slate-400 dark:border-slate-700'}`}>
                                                    <UserCheck size={11} />
                                                    <span>المكلف بالافتقاد: <strong>{isMe ? 'أنا' : (assignedServant.name || 'خادم')}</strong></span>
                                                    {assignedServant.isLocked && <Lock size={10} className="text-slate-400 dark:text-slate-500 mr-auto" title="مكلف بموجب التوزيع المثبت للأسبوع" />}
                                                </div>
                                            );
                                        })()}

                                        {/* سبب غياب الجمعة السابقة (يظهر فقط إذا كان غائباً الجمعة السابقة أيضاً) */}
                                        {(() => {
                                            const prevAbsence = getPreviousFridayAbsenceInfo(st, lastFridayStr);
                                            if (!prevAbsence) return null;

                                            if (prevAbsence.status === 'has_reason') {
                                                return (
                                                    <div className="mb-2 p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/40 text-xs">
                                                        <div className="flex items-center gap-1.5 font-bold mb-1 text-amber-800 dark:text-amber-300">
                                                            <FileText size={12} className="shrink-0" />
                                                            <span>سبب غياب الجمعة الماضية:</span>
                                                        </div>
                                                        <p className="font-semibold text-slate-700 dark:text-slate-200 pr-4 leading-relaxed whitespace-pre-wrap">
                                                            {prevAbsence.reason}
                                                        </p>
                                                    </div>
                                                );
                                            }

                                            if (prevAbsence.status === 'not_specified') {
                                                return (
                                                    <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between">
                                                        <span className="font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                                                            <HelpCircle size={12} className="text-slate-400 shrink-0" />
                                                            <span>سبب غياب الجمعة الماضية:</span>
                                                        </span>
                                                        <span className="font-bold text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-700/60 px-2 py-0.5 rounded-md text-[11px]">
                                                            لم يُذكر
                                                        </span>
                                                    </div>
                                                );
                                            }

                                            if (prevAbsence.status === 'not_visited') {
                                                return (
                                                    <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/40 text-xs flex items-center justify-between">
                                                        <span className="font-bold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                                                            <AlertCircle size={12} className="text-rose-500 shrink-0" />
                                                            <span>سبب غياب الجمعة الماضية:</span>
                                                        </span>
                                                        <span className="font-black text-rose-700 dark:text-rose-400 bg-rose-100/80 dark:bg-rose-900/40 px-2 py-0.5 rounded-md text-[11px]">
                                                            لم يُفتقد
                                                        </span>
                                                    </div>
                                                );
                                            }

                                            return null;
                                        })()}

                                        {(() => {
                                            const contactOptions = getContactOptions(st);
                                            if (contactOptions.length > 0) {
                                                return (
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
                                                        {contactOptions.map((opt, idx) => {
                                                            const bgClass = opt.type === 'father' ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-transparent hover:bg-blue-100 dark:hover:bg-blue-900/30' : opt.type === 'mother' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-955/20 dark:text-rose-400 dark:border-transparent hover:bg-rose-100 dark:hover:bg-rose-900/30' : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700';
                                                            return (
                                                                <a 
                                                                    key={idx} 
                                                                    href={`tel:${opt.phone}`} 
                                                                    onClick={(e) => {
                                                                        setPartnerModal({ show: true, studentId: st.id, isPhone: true, missedFriday: lastFridayStr });
                                                                        setVisitationNote('');
                                                                    }}
                                                                    className={`py-2.5 px-3 border rounded-xl text-xs font-bold transition flex items-center justify-between gap-1 hover:shadow-sm cursor-pointer ${bgClass}`}
                                                                >
                                                                    <span className="truncate max-w-[85%]">{opt.label}: {opt.phone}</span>
                                                                    <Phone size={12} className="shrink-0"/>
                                                                </a>
                                                            );
                                                        })}
                                                    </div>
                                                );
                                            }
                                            return (
                                                <div className="text-sm font-semibold text-slate-450 dark:text-slate-500 mb-4 text-center">
                                                    لا يوجد رقم هاتف مسجل
                                                </div>
                                            );
                                        })()}
                                        <button onClick={() => { setPartnerModal({ show: true, studentId: st.id, isPhone: true, missedFriday: lastFridayStr }); setVisitationNote(''); }} className="w-full py-2.5 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-transparent text-blue-700 dark:text-blue-400 rounded-xl text-sm font-bold hover:bg-blue-100 dark:hover:bg-blue-900/30 transition cursor-pointer">
                                            تسجيل الافتقاد
                                        </button>
                                    </div>
                                ))
                            }
                        </div>
                    </div>

                    {/* Phone: Called */}
                    <div className="bg-white dark:bg-[#1e293b]/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm dark:shadow-inner">
                        <div className="flex justify-between items-center pb-3 border-b border-slate-150 dark:border-slate-800/60">
                            <h3 className="font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-2">
                                <UserCheck size={18} className="text-emerald-600 dark:text-emerald-400" />
                                {showOnlyMyAssigned ? 'تم التواصل (من حصتي)' : 'تم التواصل'}
                            </h3>
                            <span className="bg-emerald-100 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-400 px-3 py-1 rounded-full text-xs font-black">{displayedPhoneCalled.length}</span>
                        </div>
                        <div className="space-y-4 max-h-[60vh] overflow-y-auto mt-4 pr-1">
                            {displayedPhoneCalled.length === 0 ? <p className="text-center text-slate-400 text-sm py-8">{phoneSearch ? 'لا توجد نتائج تطابق البحث' : (showOnlyMyAssigned ? 'لم تقم بإجراء أي مكالمات من حصتك حتى الآن' : 'لا يوجد مكالمات ليوم الجمعة الماضي')}</p> : 
                                displayedPhoneCalled.map(st => (
                                    <div key={st.id} className="bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-[#243146] border border-slate-200 dark:border-slate-700/50 rounded-xl p-4 shadow-sm transition-all duration-200">
                                        <div className="flex justify-between items-start gap-2">
                                            <div className="flex-1">
                                                <Link 
                                                    to={getStudentProfileUrl(st.id)}
                                                    className="font-black text-slate-800 dark:text-slate-100 text-lg mb-1 hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors inline-block"
                                                    title="انتقل إلى ملف المخدوم للتعديل"
                                                >
                                                    {st.name}
                                                </Link>
                                                <div className="text-xs text-slate-550 dark:text-slate-400 font-bold space-y-1">
                                                    <p className="text-slate-500 dark:text-slate-200">تم المتابعة الهاتفية بنجاح</p>
                                                    {st.phoneVisitations?.[lastFridayStr]?.servantName && (
                                                        <p className="text-slate-400 dark:text-slate-400 text-[10px]">
                                                            بواسطة: <span className="text-slate-600 dark:text-slate-200 font-black">{st.phoneVisitations[lastFridayStr].servantName}</span>
                                                        </p>
                                                    )}
                                                </div>

                                                {/* ملاحظات التواصل الهاتفي في خانة تم التواصل */}
                                                {st.phoneVisitations?.[lastFridayStr]?.note ? (
                                                    <div className="mt-2.5 p-2.5 bg-blue-50/80 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/40 rounded-xl">
                                                        <div className="flex justify-between items-center mb-1">
                                                            <span className="flex items-center gap-1 text-[11px] font-bold text-blue-800 dark:text-blue-400">
                                                                <FileText size={12} />
                                                                ملاحظات التواصل:
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditNoteModal({
                                                                    show: true,
                                                                    studentId: st.id,
                                                                    studentName: st.name,
                                                                    isPhone: true,
                                                                    periodKey: lastFridayStr,
                                                                    note: st.phoneVisitations[lastFridayStr].note || ''
                                                                })}
                                                                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                                                                title="تعديل الملاحظة"
                                                            >
                                                                <Edit3 size={11} /> تعديل
                                                            </button>
                                                        </div>
                                                        <p className="text-xs text-slate-700 dark:text-slate-300 font-medium whitespace-pre-wrap leading-relaxed">
                                                            {st.phoneVisitations[lastFridayStr].note}
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditNoteModal({
                                                            show: true,
                                                            studentId: st.id,
                                                            studentName: st.name,
                                                            isPhone: true,
                                                            periodKey: lastFridayStr,
                                                            note: ''
                                                        })}
                                                        className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400 hover:underline mt-2 cursor-pointer transition-colors"
                                                    >
                                                        <FileText size={12} />
                                                        <span>+ إضافة ملاحظة</span>
                                                    </button>
                                                )}
                                            </div>
                                            <button
                                                onClick={() => {
                                                    if (window.confirm(`هل أنت متأكد من التراجع عن الاتصال بـ${st.name}؟`)) {
                                                        // ✅ Optimistic local state update — works offline & online
                                                        setStudents(prev => prev.map(s => {
                                                            if (s.id !== st.id) return s;
                                                            const copy = { ...s };
                                                            const pv = { ...(copy.phoneVisitations || {}) };
                                                            delete pv[lastFridayStr];
                                                            copy.phoneVisitations = pv;
                                                            return copy;
                                                        }));
                                                        if (!navigator.onLine) {
                                                            // Offline: cancel/reverse the custom queue — avoids re-add race
                                                            cancelOrUndoVisitationTask({
                                                                studentId: st.id,
                                                                fieldKey: `phoneVisitations.${lastFridayStr}`
                                                            });
                                                        } else {
                                                            // Online: direct Firestore call
                                                            const stRef = doc(db, 'students', st.id);
                                                            updateDoc(stRef, {
                                                                [`phoneVisitations.${lastFridayStr}`]: deleteField()
                                                            }).catch(err => console.error('خطأ في التراجع:', err));
                                                        }
                                                    }
                                                }}
                                                className="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-all shrink-0"
                                                title="تراجع عن الاتصال"
                                            >
                                                <Undo2 size={18} />
                                            </button>
                                        </div>
                                    </div>
                                ))
                            }
                        </div>
                    </div>
                </div>
            </div>
            )}
            {activeTab === 'reports' && (
                <div className="space-y-8 animate-in fade-in duration-300">
                    {/* Filters Container */}
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl p-6 shadow-sm border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-6 print:hidden">
                        {/* 1. Visitation Type */}
                        <div>
                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-2">
                                <Users size={16} className="text-slate-400" /> نوع الافتقاد
                            </label>
                            <select
                                className="w-full p-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-bold transition duration-300"
                                value={selectedReportType}
                                onChange={(e) => {
                                    setSelectedReportType(e.target.value);
                                }}
                            >
                                <option value="home">الافتقاد المنزلي (شهري)</option>
                                <option value="phone">الافتقاد التليفوني (أسبوعي)</option>
                            </select>
                        </div>

                        {/* 2. Dynamic Date Selection */}
                        <div>
                            {selectedReportType === 'home' ? (
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-2">
                                            <Calendar size={16} className="text-slate-400" /> الشهر
                                        </label>
                                        <select
                                            className="w-full p-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-bold text-slate-700 dark:text-slate-200 transition"
                                            value={selectedMonth}
                                            onChange={(e) => setSelectedMonth(Number(e.target.value))}
                                        >
                                            {months.map(m => (
                                                <option key={m.value} value={m.value}>{m.label}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">السنة</label>
                                        <select
                                            className="w-full p-4 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-bold text-slate-700 dark:text-slate-200 transition"
                                            value={selectedYear}
                                            onChange={(e) => setSelectedYear(Number(e.target.value))}
                                        >
                                            {years.map(y => (
                                                <option key={y} value={y}>{y}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-2">
                                        <Calendar size={16} className="text-slate-400" /> الأسبوع
                                    </label>
                                    <select
                                        className="w-full p-4 bg-white dark:bg-[#1e293b] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-bold text-slate-700 dark:text-slate-200 transition"
                                        value={selectedWeekKey}
                                        onChange={(e) => setSelectedWeekKey(e.target.value)}
                                    >
                                        {weeksList.map(w => (
                                            <option key={w.key} value={w.key}>{w.label}</option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Report Output */}
                    {!selectedClass && !reportStage ? (
                        <div className="py-20 text-center bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-4">
                            <Clock size={64} className="text-slate-300 dark:text-slate-600 animate-pulse" />
                            <p className="text-xl font-bold text-slate-400 dark:text-slate-400">برجاء اختيار المرحلة والفصل لعرض كشف الافتقاد</p>
                        </div>
                    ) : reportLoading ? (
                        <div className="py-20 text-center space-y-4">
                            <div className="w-12 h-12 border-4 border-slate-200 dark:border-slate-800 border-t-indigo-600 rounded-full animate-spin mx-auto"></div>
                            <p className="text-xl font-bold text-slate-400 dark:text-slate-500">جاري جلب البيانات من Firestore...</p>
                        </div>
                    ) : (
                        <div className="space-y-8">
                            {/* Dashboard Stats */}
                            <div className="bg-gradient-to-r from-indigo-50/50 to-blue-50/50 dark:from-indigo-950/10 dark:to-blue-950/10 border border-indigo-100/60 dark:border-indigo-900/30 rounded-3xl p-6 md:p-8 flex flex-col md:flex-row justify-between items-center gap-6">
                                <div className="space-y-2 text-center md:text-right">
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 print:hidden">
                                        <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100">
                                            {selectedReportType === 'home' ? 'تقرير الافتقاد المنزلي' : 'تقرير الافتقاد التليفوني'}
                                        </h3>
                                        <div className="flex gap-2">
                                            {(visitedList.length > 0 || notVisitedList.length > 0) && (
                                                <button 
                                                    type="button"
                                                    onClick={handleExportReportExcel}
                                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow transition-all flex items-center justify-center gap-2 cursor-pointer border-none text-sm"
                                                    title="تصدير تقرير الافتقاد لإكسيل"
                                                >
                                                    <FileSpreadsheet size={16} />
                                                    <span>تصدير لإكسيل</span>
                                                </button>
                                            )}
                                            <button 
                                                type="button"
                                                onClick={() => window.print()}
                                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow transition-all flex items-center justify-center gap-2 cursor-pointer border-none text-sm"
                                            >
                                                <Printer size={16} />
                                                <span>طباعة التقرير</span>
                                            </button>
                                        </div>
                                    </div>
                                    <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100 hidden print:block">
                                        {selectedReportType === 'home' ? 'تقرير الافتقاد المنزلي' : 'تقرير الافتقاد التليفوني'}
                                    </h3>
                                    <p className="text-slate-600 dark:text-slate-300 font-bold">
                                        الفصل: <span className="text-indigo-600 dark:text-indigo-400 font-black">{selectedClass || 'كل الفصول'}</span>
                                    </p>
                                    <p className="text-sm text-slate-500 dark:text-slate-400 font-semibold">
                                        {selectedReportType === 'home' 
                                            ? `الفترة: شهر ${selectedMonth} سنة ${selectedYear}`
                                            : `الفترة: الأسبوع المحدد من خلال الجمعة الموافق ${selectedWeekKey}`}
                                    </p>
                                </div>

                                <div className="flex flex-wrap justify-center gap-8 items-center">
                                    <div className="text-center">
                                        <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">إجمالي الطلاب</p>
                                        <p className="text-3xl font-black text-slate-800 dark:text-slate-200">{totalReportStudents}</p>
                                    </div>
                                    
                                    {selectedReportType === 'phone' && (
                                        <div className="text-center">
                                            <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">حاضرين الجمعة</p>
                                            <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400">{attendedFridayList.length}</p>
                                        </div>
                                    )}

                                    <div className="text-center">
                                        <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">تم الافتقاد</p>
                                        <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400">{visitedList.length}</p>
                                    </div>

                                    <div className="text-center">
                                        <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">لم يتم الافتقاد</p>
                                        <p className="text-3xl font-black text-rose-500 dark:text-rose-400">{notVisitedList.length}</p>
                                    </div>

                                    {/* Radial Progress Ring */}
                                    <div className="flex items-center gap-3 bg-white dark:bg-[#1e293b] px-5 py-3 rounded-2xl border border-indigo-100 dark:border-indigo-900/50 shadow-sm">
                                        <div className="relative flex items-center justify-center">
                                            <svg className="w-16 h-16 transform -rotate-90">
                                                <circle cx="32" cy="32" r="26" className="stroke-slate-100 dark:stroke-slate-800" strokeWidth="6" fill="transparent" />
                                                <circle cx="32" cy="32" r="26" className="stroke-indigo-600 dark:stroke-indigo-500 transition-all duration-500" strokeWidth="6" fill="transparent"
                                                    strokeDasharray={2 * Math.PI * 26}
                                                    strokeDashoffset={2 * Math.PI * 26 * (1 - complianceRate / 100)}
                                                />
                                            </svg>
                                            <span className="absolute text-sm font-black text-slate-700 dark:text-slate-300">{complianceRate}%</span>
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-slate-400 dark:text-slate-500">نسبة التغطية</p>
                                            <p className="text-sm font-black text-slate-700 dark:text-slate-300">نسبة الافتقاد</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Main Split Lists */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                {/* Visited List (Green Theme) */}
                                <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col">
                                    <div className="bg-emerald-50/40 dark:bg-emerald-950/20 p-5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                                        <h4 className="font-black text-emerald-800 dark:text-emerald-400 flex items-center gap-2">
                                            <CheckCircle size={20} className="text-emerald-600" /> تم الافتقاد
                                        </h4>
                                        <div className="flex items-center gap-2">
                                            {visitedList.length > 0 && (
                                                <button 
                                                    type="button"
                                                    onClick={() => handleExportExcel(visitedList, 'تم الافتقاد')}
                                                    className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer border-none bg-transparent"
                                                    title="تصدير القائمة إلى إكسيل"
                                                >
                                                    <FileSpreadsheet size={16} />
                                                </button>
                                            )}
                                            <span className="bg-emerald-100 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 px-3 py-1 rounded-full text-xs font-black">
                                                {visitedList.length} طالب
                                            </span>
                                        </div>
                                    </div>

                                    <div className="p-6 space-y-4 flex-grow max-h-[60vh] overflow-y-auto print:max-h-none print:overflow-visible">
                                        {visitedList.length === 0 ? (
                                            <p className="text-center text-slate-400 text-sm py-12">لا يوجد سجلات مطابقة لهذه الفترة</p>
                                        ) : (
                                            visitedList.map(st => {
                                                const record = selectedReportType === 'home' 
                                                    ? st.homeVisitations?.[`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`]
                                                    : st.phoneVisitations?.[selectedWeekKey];
                                                
                                                return (
                                                    <div key={st.id} className="p-4 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/20 dark:bg-slate-900/10 hover:border-emerald-300/40 dark:hover:border-emerald-900/30 hover:shadow-md hover:-translate-y-0.5 transition-all duration-300">
                                                        <div className="flex justify-between items-start mb-2">
                                                            <h5 className="font-black text-slate-800 dark:text-slate-200 text-base flex items-center gap-2">
                                                                <Link 
                                                                    to={getStudentProfileUrl(st.id)}
                                                                    className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors"
                                                                    title="انتقل إلى ملف المخدوم للتعديل"
                                                                >
                                                                    {st.name}
                                                                </Link>
                                                                {st.assignedClass && !selectedClass && (
                                                                    <span className="text-[10px] bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md border border-blue-100 dark:border-transparent font-medium">
                                                                        {st.assignedClass}
                                                                    </span>
                                                                )}
                                                            </h5>
                                                            <span className="font-mono text-xs bg-slate-100 dark:bg-slate-900 text-slate-500 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                                                                #{st.code}
                                                            </span>
                                                        </div>

                                                        {record && (
                                                            <div className="text-xs text-slate-500 dark:text-slate-400 font-bold space-y-1 mt-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                                                                {record.status === 'late_attended' && (
                                                                    <div className="mb-2">
                                                                        <span className="inline-block bg-amber-100 dark:bg-amber-955/30 text-amber-800 dark:text-amber-400 text-[10px] font-black px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
                                                                            افتقاد متأخر
                                                                        </span>
                                                                    </div>
                                                                )}
                                                                <p className="text-slate-500 dark:text-slate-200">
                                                                    {selectedReportType === 'home' ? 'الخدام المسؤولين: ' : 'الخادم المتصل: '}
                                                                    <span className="text-slate-700 dark:text-white font-black">
                                                                        {record.visitedBy ? record.visitedBy.join(' ، ') : (record.servantName || 'خادم غير معروف')}
                                                                    </span>
                                                                </p>
                                                                {selectedReportType === 'phone' && (() => {
                                                                    const assignedServant = getAssignedServantForStudent(st, selectedWeekKey);
                                                                    if (!assignedServant) return null;
                                                                    return (
                                                                        <p className="text-slate-500 dark:text-slate-400 text-[10px]">
                                                                            الخادم المكلف بالافتقاد: <span className="text-slate-700 dark:text-slate-200 font-bold">{assignedServant.name}</span>
                                                                        </p>
                                                                    );
                                                                })()}
                                                                {!record.visitedBy && record.partnerId && <p className="text-indigo-600 dark:text-indigo-400">بمشاركة خادم آخر</p>}
                                                                {record.timestamp && (
                                                                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                                                                        تاريخ التسجيل: {new Date(record.timestamp).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                                                    </p>
                                                                )}
                                                                {record.note && (
                                                                    <p className="text-slate-600 dark:text-slate-350 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-2 rounded-lg mt-2 font-medium italic">
                                                                        ملاحظة: {record.note}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>

                                {/* Not Visited List (Orange Warning Theme) */}
                                <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col">
                                    <div className="bg-orange-50/40 dark:bg-orange-950/20 p-5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                                        <h4 className="font-black text-orange-800 dark:text-orange-400 flex items-center gap-2">
                                            <AlertCircle size={20} className="text-orange-600" /> لم يتم الافتقاد
                                        </h4>
                                        <div className="flex items-center gap-2">
                                            {notVisitedList.length > 0 && (
                                                <button 
                                                    type="button"
                                                    onClick={() => handleExportExcel(notVisitedList, 'لم يتم الافتقاد')}
                                                    className="p-1 text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 transition-colors cursor-pointer border-none bg-transparent"
                                                    title="تصدير القائمة إلى إكسيل"
                                                >
                                                    <FileSpreadsheet size={16} />
                                                </button>
                                            )}
                                            <span className="bg-orange-100 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 px-3 py-1 rounded-full text-xs font-black">
                                                {notVisitedList.length} طالب
                                            </span>
                                        </div>
                                    </div>

                                    <div className="p-6 space-y-4 flex-grow max-h-[60vh] overflow-y-auto print:max-h-none print:overflow-visible">
                                        {notVisitedList.length === 0 ? (
                                            <div className="text-center py-12 space-y-2">
                                                <CheckCircle size={40} className="text-emerald-500 mx-auto" />
                                                <p className="text-emerald-600 dark:text-emerald-400 font-black text-base">رائع! جميع مخدومي الفصل تم افتقادهم في هذه الفترة</p>
                                            </div>
                                        ) : (
                                            notVisitedList.map(st => (
                                                <div key={st.id} className="relative p-4 border border-slate-100 dark:border-slate-800 rounded-2xl bg-slate-50/20 dark:bg-slate-900/10 hover:border-orange-300/40 dark:hover:border-orange-900/30 hover:shadow-md hover:-translate-y-0.5 transition-all duration-300">
                                                    <div className="flex items-center gap-2 mb-2 pr-0 pl-24">
                                                        <Link 
                                                            to={getStudentProfileUrl(st.id)}
                                                            className="font-black text-slate-800 dark:text-slate-200 text-base hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer transition-colors"
                                                            title="انتقل إلى ملف المخدوم للتعديل"
                                                        >
                                                            {st.name}
                                                        </Link>
                                                        {st.assignedClass && !selectedClass && (
                                                            <span className="text-[10px] bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md border border-blue-100 dark:border-transparent font-medium mr-2">
                                                                {st.assignedClass}
                                                            </span>
                                                        )}
                                                        <span className="font-mono text-xs bg-slate-100 dark:bg-slate-900 text-slate-500 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                                                            #{st.code}
                                                        </span>
                                                    </div>

                                                    <div className="absolute top-4 left-4 flex items-center gap-1.5 shrink-0">
                                                        {st.homeLocation ? (
                                                            <>
                                                                <a 
                                                                    href={`https://www.google.com/maps/dir/?api=1&destination=${st.homeLocation.latitude},${st.homeLocation.longitude}`}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="flex items-center gap-1 bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/40 px-2 py-0.5 rounded-lg text-[10px] font-black hover:bg-blue-100 dark:hover:bg-blue-900/60 shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                                                                    title="افتح الاتجاهات على خريطة جوجل"
                                                                >
                                                                    <MapPin size={10} className="fill-blue-600 dark:fill-blue-400" />
                                                                    <span>خريطة 🗺️</span>
                                                                </a>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setLocationModal({ show: true, student: st });
                                                                        setLocationInput(st.homeLocation ? `${st.homeLocation.latitude}, ${st.homeLocation.longitude}` : '');
                                                                    }}
                                                                    className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                                                                    title="تعديل الموقع الجغرافي"
                                                                >
                                                                    <MapPin size={10} />
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setLocationModal({ show: true, student: st });
                                                                    setLocationInput('');
                                                                }}
                                                                className="flex items-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 px-2 py-0.5 rounded-lg text-[10px] font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                                                                title="تحديد الموقع الجغرافي"
                                                            >
                                                                <MapPin size={10} />
                                                                <span>📍 تحديد الموقع</span>
                                                            </button>
                                                        )}
                                                    </div>

                                                    <div className="space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 mt-3 pt-2 border-t border-slate-150 dark:border-slate-800/50">
                                                        {/* Assigned servant info in phone reports */}
                                                        {selectedReportType === 'phone' && (() => {
                                                            const assignedServant = getAssignedServantForStudent(st, selectedWeekKey);
                                                            if (!assignedServant) return null;
                                                            const isMe = assignedServant.id === servant?.id;
                                                            return (
                                                                <div className="flex items-center gap-1.5 mb-1 px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 text-blue-700 dark:text-blue-300">
                                                                    <UserCheck size={12} className="shrink-0" />
                                                                    <span>الخادم المكلف بالافتقاد: <strong>{isMe ? `${assignedServant.name} (أنا)` : (assignedServant.name || 'خادم')}</strong></span>
                                                                </div>
                                                            );
                                                        })()}
                                                        {/* Missed weeks info in phone reports */}
                                                        {selectedReportType === 'phone' && (() => {
                                                            const weeks = getConsecutiveMissedWeeks(st);
                                                            if (weeks < 1) return null;
                                                            const color = weeks >= 4
                                                                ? 'bg-red-50 text-red-700 border-red-100 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/30'
                                                                : weeks >= 2
                                                                ? 'bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/30'
                                                                : 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/40 dark:text-slate-400 dark:border-slate-700';
                                                            const text = weeks === 1 ? 'أسبوع' : weeks === 2 ? 'أسبوعين' : `${weeks} أسابيع`;
                                                            return (
                                                                <div className={`flex items-center gap-1.5 mb-1 px-2 py-1 rounded-lg border ${color}`}>
                                                                    <AlertCircle size={12} className="shrink-0" />
                                                                    <span>غائب منذ <strong>{text}</strong></span>
                                                                </div>
                                                            );
                                                        })()}
                                                        {/* سبب غياب الجمعة السابقة في كشوف الافتقاد التليفوني */}
                                                        {selectedReportType === 'phone' && (() => {
                                                            const prevAbsence = getPreviousFridayAbsenceInfo(st, selectedWeekKey);
                                                            if (!prevAbsence) return null;
                                                            return (
                                                                <div className="flex items-center gap-1.5 mb-1 px-2 py-1 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 text-amber-800 dark:text-amber-300 text-xs">
                                                                    <FileText size={12} className="shrink-0" />
                                                                    <span>سبب غياب الجمعة الماضية: <strong>{prevAbsence.reason}</strong></span>
                                                                </div>
                                                            );
                                                        })()}
                                                        {/* ملاحظات آخر افتقاد منزلي في كشوف الافتقاد المنزلي */}
                                                        {selectedReportType === 'home' && (() => {
                                                            const lastHome = getLastHomeVisitationInfo(st);
                                                            if (!lastHome || lastHome.status === 'never_visited') return null;
                                                            return (
                                                                <div className="flex items-start gap-1.5 mb-1 px-2 py-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 text-amber-800 dark:text-amber-300 text-xs">
                                                                    <FileText size={12} className="shrink-0 mt-0.5" />
                                                                    <span className="leading-snug">آخر افتقاد ({lastHome.monthName}): <strong>{lastHome.status === 'has_note' ? lastHome.note : 'لم تُسجل ملاحظات'}</strong></span>
                                                                </div>
                                                            );
                                                        })()}
                                                        <div className="flex items-center gap-2">
                                                            <Phone size={13} className="text-slate-400 dark:text-slate-500" />
                                                            {(() => {
                                                                const contactOptions = getContactOptions(st);
                                                                if (contactOptions.length > 0) {
                                                                    return (
                                                                        <div className="flex flex-wrap gap-2">
                                                                            {contactOptions.map((opt, i) => {
                                                                                const labelColor = opt.type === 'father' ? 'text-blue-600 dark:text-blue-400' : opt.type === 'mother' ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-650 dark:text-indigo-400';
                                                                                return (
                                                                                    <a key={i} href={`tel:${opt.phone}`} className={`font-bold hover:underline ${labelColor}`} dir="ltr">
                                                                                        {opt.label}: {opt.phone}
                                                                                    </a>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    );
                                                                }
                                                                return <span className="text-slate-400 dark:text-slate-500">لا يوجد رقم تليفون مسجل</span>;
                                                            })()}
                                                        </div>
                                                        <div className="flex items-start gap-2 w-full">
                                                            <MapPin size={13} className="text-slate-400 dark:text-slate-500 mt-0.5 shrink-0" />
                                                            <span className="text-slate-700 dark:text-slate-300 break-words">{st.addresses?.[0] || 'لا يوجد عنوان مسجل'}</span>
                                                        </div>
                                                    </div>
                                                    <button 
                                                        onClick={() => setLateModal({
                                                            show: true,
                                                            studentId: st.id,
                                                            isPhone: selectedReportType === 'phone',
                                                            periodKey: selectedReportType === 'home' 
                                                                ? `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`
                                                                : selectedWeekKey
                                                        })}
                                                        className="w-full mt-4 py-2 bg-orange-100 dark:bg-orange-950/30 text-orange-700 dark:text-orange-400 rounded-xl text-xs font-bold hover:bg-orange-200 dark:hover:bg-orange-900/30 transition print:hidden"
                                                    >
                                                        إدراج افتقاد متأخر
                                                    </button>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Attended Section for Phone Report */}
                            {selectedReportType === 'phone' && attendedFridayList.length > 0 && (
                                <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-3xl p-6">
                                    <div className="flex justify-between items-center mb-4">
                                        <h4 className="font-black text-slate-700 dark:text-slate-300 flex items-center gap-2">
                                            <UserCheck size={18} className="text-slate-500" /> مخدومين حضروا يوم الجمعة ({attendedFridayList.length})
                                        </h4>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">لا يحتاجون لاتصال هاتفي</p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {attendedFridayList.map(st => (
                                            <Link 
                                                key={st.id} 
                                                to={getStudentProfileUrl(st.id)}
                                                className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-300 px-3 py-1.5 rounded-xl text-xs flex items-center gap-1 transition-colors"
                                                title="انتقل إلى ملف المخدوم للتعديل"
                                            >
                                                <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                                                {st.name}
                                            </Link>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Action Partner Modal */}
            {partnerModal.show && (
                <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 p-6 animate-in zoom-in-95 duration-200">
                        <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100 mb-4">{partnerModal.isPhone ? 'تأكيد التواصل الهاتفي' : 'تأكيد الافتقاد المنزلي'}</h3>
                        
                        {!partnerModal.isPhone && getServantsForCurrentStudent().length > 0 && (
                            <div className="mb-6">
                                <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-3">الخدام المشاركون في الزيارة: (اختياري)</label>
                                <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-2xl p-3 bg-slate-50 dark:bg-slate-900/50 space-y-2 text-right" dir="rtl">
                                    {getServantsForCurrentStudent().map(s => {
                                        const servantName = s.nameStr || s.name;
                                        const code = s.code || s.servantCode || '';
                                        const displayName = `${servantName}${code ? ` - ${code}` : ''}`;
                                        const isSelected = selectedServants.includes(s.id);
                                        return (
                                            <label 
                                                key={s.id} 
                                                className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all border ${
                                                    isSelected 
                                                        ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200' 
                                                        : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                <input 
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedServants([...selectedServants, s.id]);
                                                        } else {
                                                            setSelectedServants(selectedServants.filter(id => id !== s.id));
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                                />
                                                <span className="font-bold text-sm select-none">{displayName}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {!partnerModal.isPhone && getServantsForCurrentStudent().length === 0 && (
                            <p className="text-sm font-bold text-amber-800 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 p-4 rounded-xl mb-6">أنت الخادم الوحيد المسجل لهذا الفصل. سيتم تسجيل الافتقاد فردياً.</p>
                        )}
                        
                        {partnerModal.isPhone && (
                            <p className="text-sm font-bold text-blue-800 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 p-4 rounded-xl mb-6">سيتم تسجيل أنك تواصلت مع المخدوم اليوم بخصوص غياب الجمعة الموافق: {partnerModal.missedFriday}</p>
                        )}

                        {partnerModal.isPhone && (() => {
                            const modalStudent = students.find(s => s.id === partnerModal.studentId) || reportStudents.find(s => s.id === partnerModal.studentId);
                            const assigned = getAssignedServantForStudent(modalStudent, partnerModal.missedFriday);
                            if (!assigned || isGeneralAdmin) return null;
                            const isMe = assigned.id === servant?.id;
                            if (isMe) return null;
                            return (
                                <div className="mb-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-start gap-2.5 shadow-sm">
                                    <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-black text-amber-950 dark:text-amber-100 mb-0.5">تنبيه بشأن تكليف الافتقاد:</p>
                                        <p className="font-semibold text-amber-800 dark:text-amber-300 leading-relaxed">
                                            هذا المخدوم مكلف بالأساس لأستاذ <strong className="underline">{assigned.name}</strong>. هل تود بالتأكيد تسجيل الافتقاد بدلاً منه؟
                                        </p>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* تذكير بسبب غياب الجمعة السابقة إن وُجد */}
                        {partnerModal.isPhone && (() => {
                            const modalStudent = students.find(s => s.id === partnerModal.studentId) || reportStudents.find(s => s.id === partnerModal.studentId);
                            const prevAbsence = getPreviousFridayAbsenceInfo(modalStudent, partnerModal.missedFriday);
                            if (!prevAbsence) return null;
                            return (
                                <div className="mb-4 p-3 bg-amber-50/90 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 rounded-2xl text-xs">
                                    <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 mb-1">
                                        <FileText size={13} className="shrink-0" />
                                        سبب غياب الجمعة الماضية:
                                    </span>
                                    <p className="font-semibold text-slate-700 dark:text-slate-200 pr-4 leading-relaxed whitespace-pre-wrap">
                                        {prevAbsence.reason}
                                    </p>
                                </div>
                            );
                        })()}

                        {/* تذكير بملاحظات آخر افتقاد منزلي إن وُجد */}
                        {!partnerModal.isPhone && (() => {
                            const modalStudent = students.find(s => s.id === partnerModal.studentId) || reportStudents.find(s => s.id === partnerModal.studentId);
                            const lastHome = getLastHomeVisitationInfo(modalStudent);
                            if (!lastHome || lastHome.status === 'never_visited') return null;
                            return (
                                <div className="mb-4 p-3 bg-amber-50/90 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 rounded-2xl text-xs">
                                    <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 mb-1">
                                        <FileText size={13} className="shrink-0 text-amber-600 dark:text-amber-400" />
                                        ملاحظات آخر افتقاد منزلي ({lastHome.monthName}):
                                    </span>
                                    <p className="font-semibold text-slate-700 dark:text-slate-200 pr-4 leading-relaxed whitespace-pre-wrap">
                                        {lastHome.status === 'has_note' ? lastHome.note : 'لم تُسجل ملاحظات في الزيارة السابقة'}
                                    </p>
                                    {lastHome.visitedBy && (
                                        <span className="block mt-1 text-[11px] text-amber-700/80 dark:text-amber-400/80 pr-4">
                                            الخدام المشاركون: {lastHome.visitedBy}
                                        </span>
                                    )}
                                </div>
                            );
                        })()}

                        <div className="mb-6">
                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-1.5">
                                <FileText size={16} className={partnerModal.isPhone ? "text-blue-500" : "text-orange-500"} />
                                <span>{partnerModal.isPhone ? 'سبب الغياب / ملاحظات المكالمة:' : 'ملاحظات الافتقاد:'}</span>
                                <span className="text-xs font-normal text-slate-400 dark:text-slate-500">(اختياري)</span>
                            </label>

                            {/* أزرار سريعة لأسباب الغياب الشائعة للمكالمات */}
                            {partnerModal.isPhone && (
                                <div className="mb-2">
                                    <div className="flex flex-wrap gap-1.5">
                                        {['مرض / تعبان', 'سفر', 'ظروف أسرية', 'مذاكرة / امتحانات', 'كسل / نايم', 'لم يرد على الهاتف'].map(reason => (
                                            <button
                                                key={reason}
                                                type="button"
                                                onClick={() => setVisitationNote(prev => prev ? `${prev} - ${reason}` : reason)}
                                                className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 dark:bg-slate-800 dark:hover:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold transition active:scale-95 cursor-pointer"
                                            >
                                                + {reason}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <textarea
                                value={visitationNote}
                                onChange={(e) => setVisitationNote(e.target.value)}
                                placeholder={partnerModal.isPhone ? "اكتب سبب عدم الحضور (مثلاً: تعبان، مسافر...) أو أي ملاحظات للمتابعة..." : "اكتب ملاحظات الزيارة والاطمئنان على المخدوم..."}
                                rows={3}
                                className="w-full p-3.5 bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-medium text-sm text-slate-800 dark:text-slate-200 resize-none transition-all placeholder:text-slate-400"
                            />
                        </div>

                        <div className="flex gap-4">
                            <button onClick={() => { setPartnerModal({ show: false, studentId: null, isPhone: false, missedFriday: null }); setSelectedServants([]); setVisitationNote(''); }} className="flex-1 py-4 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700">إلغاء</button>
                            <button onClick={markVisitation} className={`flex-1 py-4 font-bold rounded-xl text-white shadow-md transition-colors ${partnerModal.isPhone ? 'bg-blue-600 hover:bg-blue-700' : 'bg-orange-500 hover:bg-orange-600'}`}>
                                تأكيد التسجيل
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit / Add Note Modal for Visited Students */}
            {editNoteModal.show && (
                <div className="fixed inset-0 z-[105] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 p-6 animate-in zoom-in-95 duration-200" dir="rtl">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <FileText size={20} className="text-blue-600 dark:text-blue-400" />
                                {editNoteModal.note ? 'تعديل الملاحظة' : 'إضافة ملاحظة'}
                            </h3>
                            <button
                                onClick={() => setEditNoteModal({ show: false, studentId: null, studentName: '', isPhone: false, periodKey: null, note: '' })}
                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3">
                            المخدوم: <span className="text-slate-800 dark:text-slate-200 font-black">{editNoteModal.studentName}</span>
                            <span className="mr-2 text-[11px] text-slate-400 font-normal">({editNoteModal.isPhone ? 'متابعة هاتفية' : 'افتقاد منزلي'})</span>
                        </p>
                        <textarea
                            value={editNoteModal.note}
                            onChange={(e) => setEditNoteModal(prev => ({ ...prev, note: e.target.value }))}
                            placeholder="اكتب ملاحظات الافتقاد أو المتابعة هنا..."
                            rows={4}
                            className="w-full p-3.5 bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 font-medium text-sm text-slate-800 dark:text-slate-200 resize-none transition-all placeholder:text-slate-400 mb-6"
                            autoFocus
                        />
                        <div className="flex gap-3">
                            <button
                                onClick={() => setEditNoteModal({ show: false, studentId: null, studentName: '', isPhone: false, periodKey: null, note: '' })}
                                className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                            >
                                إلغاء
                            </button>
                            <button
                                onClick={saveEditedNote}
                                className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md transition cursor-pointer"
                            >
                                حفظ الملاحظة
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Action Late Visitation Modal */}
            {(() => {
                if (!lateModal.show) return null;
                const student = students.find(s => s.id === lateModal.studentId) || reportStudents.find(s => s.id === lateModal.studentId);
                const contactOptions = getContactOptions(student);

                return (
                    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 p-6 animate-in zoom-in-95 duration-200" dir="rtl">
                            <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100 mb-4">تسجيل افتقاد متأخر</h3>
                            
                            <p className="text-sm font-bold text-amber-800 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 p-4 rounded-xl mb-4">
                                سيتم تسجيل هذا الافتقاد كـ (افتقاد متأخر) للفترة: {lateModal.periodKey} للمخدوم: {student?.name}
                            </p>

                            <div className="mb-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 p-4 rounded-2xl">
                                {contactOptions.length === 0 ? (
                                    <p className="text-sm font-bold text-slate-400 dark:text-slate-500 text-center py-2">لا يوجد أرقام هواتف مسجلة لهذا الطالب</p>
                                ) : contactOptions.length === 1 ? (
                                    <a 
                                        href={`tel:${contactOptions[0].phone}`} 
                                        className="inline-flex items-center justify-center gap-2 w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md transition-colors text-center"
                                    >
                                        <Phone size={16} /> اتصل الآن بالرقم ({contactOptions[0].label}: {contactOptions[0].phone})
                                    </a>
                                ) : (
                                    <div className="space-y-2">
                                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">اختر الرقم للاتصال:</p>
                                        <div className="grid grid-cols-1 gap-2">
                                            {contactOptions.map((opt, i) => {
                                                const bgClass = opt.type === 'father' ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-955/20 dark:text-blue-400 dark:border-transparent hover:bg-blue-105' : opt.type === 'mother' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-955/20 dark:text-rose-400 dark:border-transparent hover:bg-blue-105' : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 hover:bg-slate-200';
                                                return (
                                                    <a 
                                                        key={i} 
                                                        href={`tel:${opt.phone}`} 
                                                        className={`inline-flex items-center justify-between gap-2 py-2.5 px-4 rounded-xl font-bold transition-colors text-xs cursor-pointer ${bgClass}`}
                                                    >
                                                        <span>{opt.label}: {opt.phone}</span>
                                                        <Phone size={14} />
                                                    </a>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="mb-6">
                                <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">ملاحظات الافتقاد</label>
                                <textarea 
                                    className="w-full p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-700 dark:text-slate-200 h-28 resize-none"
                                    placeholder="اكتب ملاحظة الزيارة أو المكالمة هنا..."
                                    value={lateNote}
                                    onChange={(e) => setLateNote(e.target.value)}
                                />
                            </div>

                            <div className="flex gap-4">
                                <button onClick={() => {setLateModal({ show: false, studentId: null, isPhone: false, periodKey: null }); setLateNote('');}} className="flex-1 py-4 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700">إلغاء</button>
                                <button onClick={saveLateVisitation} className="flex-1 py-4 font-bold rounded-xl text-white shadow-md bg-amber-500 hover:bg-amber-600 transition-colors">
                                    تأكيد الحفظ
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Geolocation Modal */}
            {locationModal.show && locationModal.student && (
                <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 p-6 animate-in zoom-in-95 duration-200" dir="rtl">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <MapPin className="text-emerald-600 dark:text-emerald-400" size={22} />
                                تحديد الموقع الجغرافي
                            </h3>
                            <button
                                type="button"
                                onClick={() => {
                                    setLocationModal({ show: false, student: null });
                                    setLocationInput('');
                                }}
                                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <p className="text-sm font-bold text-slate-600 dark:text-slate-300 mb-4">
                            المخدوم: <span className="text-blue-600 dark:text-blue-400 font-black">{locationModal.student.name}</span>
                        </p>

                        {/* Option 1: Automatic GPS Capture */}
                        <div className="bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-2xl p-4 mb-4 text-center">
                            <h4 className="font-black text-emerald-900 dark:text-emerald-300 text-sm mb-1">خيار 1: تحديد موقعي الحالي تلقائيًا (GPS)</h4>
                            <p className="text-xs text-emerald-700 dark:text-emerald-400/80 mb-3">
                                يستحسن أن تكون متواجدًا عند منزل المخدوم أثناء ضغط هذا الزر
                            </p>
                            <button
                                type="button"
                                disabled={locationLoading}
                                onClick={() => handleSaveGpsLocation(locationModal.student)}
                                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all shadow-md hover:shadow-lg active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                                <MapPin size={16} />
                                {locationLoading ? 'جاري تحديد إحداثيات الـ GPS...' : '📍 التقاط وحفظ موقعي الحالي الآن'}
                            </button>
                        </div>

                        {/* Option 2: Manual Link / Coordinates */}
                        <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 mb-4">
                            <h4 className="font-black text-slate-800 dark:text-slate-200 text-sm mb-2">خيار 2: إدخال الإحداثيات أو رابط جوجل مابس يدويًا</h4>
                            <input
                                type="text"
                                value={locationInput}
                                onChange={(e) => setLocationInput(e.target.value)}
                                placeholder="مثال: 30.0444, 31.2357 أو رابط Google Maps"
                                className="w-full p-3 text-xs bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 font-mono mb-3"
                                dir="ltr"
                            />
                            <button
                                type="button"
                                disabled={locationLoading || !locationInput.trim()}
                                onClick={() => handleSaveManualLocation(locationModal.student)}
                                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow cursor-pointer disabled:opacity-50"
                            >
                                حفظ الإحداثيات اليدوية
                            </button>
                        </div>

                        {/* Option 3: Existing Location Info & Remove */}
                        {locationModal.student.homeLocation && (
                            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                                <a
                                    href={`https://www.google.com/maps/dir/?api=1&destination=${locationModal.student.homeLocation.latitude},${locationModal.student.homeLocation.longitude}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                                >
                                    معاينة الخريطة الحالية 🗺️
                                </a>
                                <button
                                    type="button"
                                    onClick={() => handleRemoveLocation(locationModal.student)}
                                    className="text-xs font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 hover:underline"
                                >
                                    حذف الموقع الجغرافي
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Modal: Confirm Re-create Distribution */}
            {recreateDistModal.show && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
                    <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4" dir="rtl">
                        <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
                            <div className="p-3 bg-amber-100 dark:bg-amber-950/40 rounded-2xl">
                                <RefreshCw size={24} />
                            </div>
                            <div>
                                <h3 className="font-black text-lg text-slate-900 dark:text-white">إعادة توزيع حصص الافتقاد</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">فصل: {recreateDistModal.className}</p>
                            </div>
                        </div>

                        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 leading-relaxed space-y-2 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                            <p>هل أنت متأكد من رغبتك في إعادة توزيع حصص الافتقاد التليفوني لهذا الفصل؟</p>
                            <ul className="list-disc pr-4 space-y-1 text-slate-500 dark:text-slate-400 text-[11px]">
                                <li>سيتم إعادة تقسيم المخدومين الغائبين بالتساوي على خدام الفصل الحاليين.</li>
                                <li>المكالمات التي تم تسجيلها بالفعل لن تتأثر إطلاقاً وستظل محفوظة باسم الخادم الذي اتصل.</li>
                            </ul>
                        </div>

                        <div className="flex gap-2.5 pt-2">
                            <button
                                type="button"
                                onClick={() => handleRecreateDistribution(recreateDistModal.className)}
                                className="flex-1 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm transition-all shadow-md cursor-pointer border-none"
                            >
                                تأكيد إعادة التوزيع
                            </button>
                            <button
                                type="button"
                                onClick={() => setRecreateDistModal({ show: false, className: '' })}
                                className="px-5 py-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-sm transition-all cursor-pointer border-none"
                            >
                                إلغاء
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Student Photo Lightbox & Crop Modal */}
            <StudentPhotoModal
                isOpen={!!photoModalStudent}
                student={photoModalStudent}
                onClose={() => setPhotoModalStudent(null)}
                onPhotoUpdated={handlePhotoUpdatedInVisitation}
                canEdit={true}
            />
            </div>
        </PullToRefresh>
    );
}
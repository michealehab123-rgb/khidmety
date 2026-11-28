import { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
    Plus,
    Search,
    UserPlus,
    X,
    CalendarDays,
    AlertCircle,
    AlertTriangle,
    CheckCircle,
    Camera,
    User,
    Award,
    FileSpreadsheet,
    Printer,
    Sparkles,
    Clock,
    Lock
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import NotificationSettings from '../components/NotificationSettings';
import BulkAttendanceModal from '../components/BulkAttendanceModal';
import LateAttendanceDateModal from '../components/LateAttendanceDateModal';
import StudentRow from '../components/dashboard/StudentRow';
import MasterAdminConsole from '../components/dashboard/MasterAdminConsole';
import PrintCardsTab from '../components/dashboard/PrintCardsTab';
import { exportStudentsToExcel } from '../utils/excelExport';
import { matchArabicText } from '../utils/arabicSearch';
import { isStoreVisibleForStudent } from '../utils/storeConfig';
import {
    normalizeArabic,
    sanitizeBirthDate,
    autoDetectMappings,
    calculateStreak,
    getBaseCodeForStage,
    getSafeClassId,
    filterStudentsForServant
} from '../utils/dashboardHelpers';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../constants';
import { logAuditEvent, AUDIT_CATEGORIES } from '../services/auditLogger';
import {
    collection,
    addDoc,
    updateDoc,
    doc,
    onSnapshot,
    increment,
    arrayUnion,
    arrayRemove,
    query,
    where,
    getDocs,
    serverTimestamp,
    db,
    setDoc,
    runTransaction,
    getDoc,
    writeBatch
} from '../firebase';
import { useAuth } from '../context/AuthContext';

export { MasterAdminConsole };

const TX_CHUNK_SIZE = 200;
const BATCH_OP_LIMIT = 400;

const isValidFridayStr = (val) => {
    if (!val) return false;
    const match = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const date = new Date(y, m - 1, d);
    return (
        !Number.isNaN(date.getTime()) &&
        date.getFullYear() === y &&
        date.getMonth() === m - 1 &&
        date.getDate() === d &&
        date.getDay() === 5
    );
};

const formatLocalDateLabel = (dateStr) => {
    const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dt = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : new Date(dateStr);
    if (Number.isNaN(dt.getTime())) return String(dateStr || '');
    return dt.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short' });
};

const computeNextCodeForStage = (stage, existingStudents) => {
    const existingStages = Array.from(new Set(existingStudents.map(s => s.schoolGrade).filter(Boolean)));
    const baseCode = getBaseCodeForStage(stage, existingStages);
    const stageNorm = normalizeArabic(stage);
    const existingCodes = existingStudents
        .filter(s => normalizeArabic(s.schoolGrade) === stageNorm)
        .map(s => Number(s.code))
        .filter(Boolean);
    let nextCode = baseCode;
    while (existingCodes.includes(nextCode)) {
        nextCode++;
    }
    return nextCode;
};

export default function ServantDashboard() {
    const {
        user,
        servant,
        isGeneralAdmin,
        isStageServant,
        isClassServant,
        isServant,
        loading,
        authorizedClasses,
        pageLocks
    } = useAuth();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const originalTitleRef = useRef(document.title);
    const toastTimeoutRef = useRef(null);

    const activeTab = searchParams.get('tab') || 'attendance';

    const myClasses = useMemo(() => authorizedClasses || [], [authorizedClasses]);

    const myStage = useMemo(() => {
        const rawStage = servant ? (servant.assignedStage || servant.grade || '') : '';
        if (rawStage.includes('ابتدائي') || rawStage.includes('ابتدائى')) return 'ابتدائي';
        if (rawStage.includes('اعدادي') || rawStage.includes('اعدادى')) return 'اعدادي';
        if (rawStage.includes('ثانوي') || rawStage.includes('ثانوى')) return 'ثانوي';
        if (myClasses.length > 0) {
            const matchedEntry = Object.entries(STAGE_CLASS_MAP).find(([, classes]) =>
                classes.some(c => myClasses.includes(c))
            );
            if (matchedEntry) return matchedEntry[0];
        }
        return '';
    }, [servant, myClasses]);

    const myClass = servant ? (servant.assignedClass || servant.assignment || '') : '';

    const getInitialClassFilter = () => {
        if (location.state?.prefilledClass !== undefined) {
            return location.state.prefilledClass === '' ? 'الكل' : location.state.prefilledClass;
        }
        const stored = localStorage.getItem('selectedClassFilter');
        return stored === '' ? 'الكل' : (stored || '');
    };

    const [isBulkAttendanceOpen, setIsBulkAttendanceOpen] = useState(false);
    const [bulkAttendanceLateMode, setBulkAttendanceLateMode] = useState(false);
    const [isLateDateModalOpen, setIsLateDateModalOpen] = useState(false);
    const [activeAttendanceDate, setActiveAttendanceDate] = useState(null);

    const [selectedStageTab1, setSelectedStageTab1] = useState('الكل');
    const [selectedClassTab1, setSelectedClassTab1] = useState(getInitialClassFilter);
    const [selectedStageTab2, setSelectedStageTab2] = useState('الكل');
    const [selectedClassTab2, setSelectedClassTab2] = useState(getInitialClassFilter);
    const [selectedStagePrint, setSelectedStagePrint] = useState('الكل');
    const [selectedClassPrint, setSelectedClassPrint] = useState(getInitialClassFilter);
    const [selectedStudentsPrint, setSelectedStudentsPrint] = useState([]);
    const [isPrintingBulk, setIsPrintingBulk] = useState(false);
    const [storeConfigs, setStoreConfigs] = useState([]);

    const [students, setStudents] = useState([]);
    const [studentsLoading, setStudentsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [isOnline, setIsOnline] = useState(navigator.onLine);
    const [showAddForm, setShowAddForm] = useState(false);
    const [isAdding, setIsAdding] = useState(false);

    const [bulkTargetStage, setBulkTargetStage] = useState('');
    const [bulkTargetClass, setBulkTargetClass] = useState('');
    const [excelHeaders, setExcelHeaders] = useState([]);
    const [excelRows, setExcelRows] = useState([]);
    const [mappingStep, setMappingStep] = useState('upload');
    const [fieldMappings, setFieldMappings] = useState({
        name: '',
        birthDate: '',
        fatherOfConfession: '',
        phone: '',
        addressColumns: [''],
        fatherPhone: '',
        motherPhone: ''
    });

    const [newStudent, setNewStudent] = useState({
        name: '',
        code: '',
        password: '',
        birthDate: '',
        addresses: [''],
        phones: [''],
        fatherOfConfession: '',
        schoolGrade: '',
        assignedClass: '',
        parentsContacts: []
    });

    const [addMode, setAddMode] = useState('single');
    const [bulkStudents, setBulkStudents] = useState([]);
    const [isParsing, setIsParsing] = useState(false);
    const [attendanceModalStudentId, setAttendanceModalStudentId] = useState(null);
    const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
    const [classShortcuts, setClassShortcuts] = useState({});
    const [attendanceConfigs, setAttendanceConfigs] = useState({});

    // Derived effective filters prevent scope leaks without calling setState inside useEffect
    const effectiveStageTab1 = (isStageServant || isClassServant) && myStage ? myStage : selectedStageTab1;
    const effectiveStageTab2 = (isStageServant || isClassServant) && myStage ? myStage : selectedStageTab2;
    const effectiveStagePrint = (isStageServant || isClassServant) && myStage ? myStage : selectedStagePrint;

    const resolveEffectiveClass = (rawVal) => {
        if (isGeneralAdmin || myClasses.length === 0) return rawVal || 'الكل';
        if (rawVal === 'الكل' && myClasses.length > 1) return 'الكل';
        if (rawVal && myClasses.includes(rawVal)) return rawVal;
        return myClasses.length > 1 ? 'الكل' : myClasses[0];
    };

    const effectiveClassTab1 = resolveEffectiveClass(selectedClassTab1);
    const effectiveClassTab2 = resolveEffectiveClass(selectedClassTab2);
    const effectiveClassPrint = resolveEffectiveClass(selectedClassPrint);
    const effectiveBulkTargetStage = (!isGeneralAdmin && myStage) ? myStage : bulkTargetStage;
    const effectiveBulkTargetClass = (!isGeneralAdmin && myClasses.length === 1) ? myClasses[0] : bulkTargetClass;

    const showToast = (message, type = 'success') => {
        if (toastTimeoutRef.current) {
            clearTimeout(toastTimeoutRef.current);
        }
        setToast({ show: true, message, type });
        toastTimeoutRef.current = setTimeout(() => {
            setToast(prev => ({ ...prev, show: false }));
            toastTimeoutRef.current = null;
        }, 4500);
    };

    useEffect(() => {
        return () => {
            if (toastTimeoutRef.current) {
                clearTimeout(toastTimeoutRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!servant) return;

        const singleClassId = (isClassServant && myClasses.length <= 1) ? getSafeClassId(myClass) : '';
        if (singleClassId) {
            const docRef = doc(db, 'class_shortcuts_config', singleClassId);
            const unsub = onSnapshot(docRef, (docSnap) => {
                if (docSnap.exists()) {
                    setClassShortcuts(prev => ({ ...prev, [singleClassId]: docSnap.data().buttons || [5, 10, 20] }));
                } else {
                    setClassShortcuts(prev => ({ ...prev, [singleClassId]: [5, 10, 20] }));
                }
            }, (err) => {
                console.error('Error fetching class shortcuts:', err);
            });
            return () => unsub();
        }

        const unsub = onSnapshot(collection(db, 'class_shortcuts_config'), (snapshot) => {
            const configMap = {};
            snapshot.docs.forEach(d => {
                if (d.exists()) configMap[d.id] = d.data().buttons || [];
            });
            setClassShortcuts(configMap);
        }, (err) => {
            console.error('Error fetching class shortcuts:', err);
        });
        return () => unsub();
    }, [servant, isClassServant, myClass, myClasses.length]);

    useEffect(() => {
        const unsub = onSnapshot(collection(db, 'attendance_config'), (snapshot) => {
            const configMap = {};
            snapshot.docs.forEach(d => {
                configMap[d.id] = d.data();
            });
            setAttendanceConfigs(configMap);
        }, (err) => {
            console.error('Error fetching attendance_config:', err);
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        const unsub = onSnapshot(collection(db, 'store_config'), (snapshot) => {
            setStoreConfigs(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
        }, (err) => {
            console.error('Error fetching store_config:', err);
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        const originalTitle = document.title;
        const handleBeforePrint = () => {
            if (activeTab === 'directory') {
                const today = new Date();
                const dateStr = `${today.getDate()}-${today.getMonth() + 1}-${today.getFullYear()}`;
                const stage = effectiveStageTab2 || 'الكل';
                const cls = effectiveClassTab2 || 'الكل';
                document.title = `كشف المخدومين - مرحلة ${stage} - فصل ${cls} - ${dateStr}`;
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
    }, [activeTab, effectiveStageTab2, effectiveClassTab2]);

    useEffect(() => {
        const handleAfterPrintBulk = () => {
            document.body.classList.remove('printing-bulk');
            setIsPrintingBulk(false);
            if (originalTitleRef.current) {
                document.title = originalTitleRef.current;
            }
        };
        window.addEventListener('afterprint', handleAfterPrintBulk);
        return () => window.removeEventListener('afterprint', handleAfterPrintBulk);
    }, []);

    useEffect(() => {
        if ((!servant && !isGeneralAdmin) || loading) return;

        const handleStatusChange = () => setIsOnline(navigator.onLine);
        window.addEventListener('online', handleStatusChange);
        window.addEventListener('offline', handleStatusChange);

        const unsub = onSnapshot(collection(db, 'students'), (snapshot) => {
            const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
            const visibleList = filterStudentsForServant(list, servant, authorizedClasses);
            setStudents(visibleList);
            setStudentsLoading(false);
        }, (error) => {
            console.error('Error fetching students:', error);
            setStudentsLoading(false);
        });

        return () => {
            window.removeEventListener('online', handleStatusChange);
            window.removeEventListener('offline', handleStatusChange);
            unsub();
        };
    }, [servant, isGeneralAdmin, loading, authorizedClasses]);

    const handleToggleAddForm = () => {
        const nextOpen = !showAddForm;
        setShowAddForm(nextOpen);
        if (nextOpen) {
            if ((isStageServant || isClassServant) && myStage) {
                const nextCode = computeNextCodeForStage(myStage, students);
                setBulkTargetStage(myStage);
                setBulkTargetClass(myClasses.length === 1 ? myClasses[0] : '');
                setNewStudent({
                    name: '',
                    code: String(nextCode),
                    password: String(nextCode),
                    birthDate: '',
                    addresses: [''],
                    phones: [''],
                    fatherOfConfession: '',
                    schoolGrade: myStage,
                    assignedClass: myClasses.length === 1 ? myClasses[0] : '',
                    parentsContacts: []
                });
            } else {
                setBulkTargetStage('');
                setBulkTargetClass('');
                setNewStudent({
                    name: '',
                    code: '',
                    password: '',
                    birthDate: '',
                    addresses: [''],
                    phones: [''],
                    fatherOfConfession: '',
                    schoolGrade: '',
                    assignedClass: '',
                    parentsContacts: []
                });
            }
            setBulkStudents([]);
            setExcelHeaders([]);
            setExcelRows([]);
            setMappingStep('upload');
            setFieldMappings({
                name: '',
                birthDate: '',
                fatherOfConfession: '',
                phone: '',
                addressColumns: [''],
                fatherPhone: '',
                motherPhone: ''
            });
        }
    };

    const handleStageChange = (stage) => {
        if ((isStageServant || isClassServant) && stage !== myStage) return;
        if (!stage) {
            setNewStudent(prev => ({ ...prev, schoolGrade: stage, assignedClass: '', code: '', password: '' }));
            return;
        }
        const nextCode = computeNextCodeForStage(stage, students);
        setNewStudent(prev => ({
            ...prev,
            schoolGrade: stage,
            assignedClass: (isStageServant || isClassServant) && myClasses.length === 1 ? myClasses[0] : '',
            code: String(nextCode),
            password: String(nextCode)
        }));
    };

    const getShortcutsForClass = (clsName) => {
        const key = getSafeClassId(clsName) || 'عام';
        const config = classShortcuts[key];
        return Array.isArray(config) && config.length > 0 ? config : [5, 10, 20];
    };

    const addShortcutForClass = async (clsName, value) => {
        const key = getSafeClassId(clsName) || 'عام';
        if (!key || typeof key !== 'string') return;
        const current = getShortcutsForClass(clsName);
        if (current.includes(value)) return;
        const updated = [...current, value].sort((a, b) => a - b);
        try {
            await setDoc(doc(db, 'class_shortcuts_config', key), { buttons: updated }, { merge: true });
        } catch (error) {
            console.error('Error adding shortcut:', error);
        }
    };

    const removeShortcutForClass = async (clsName, value) => {
        const key = getSafeClassId(clsName) || 'عام';
        if (!key || typeof key !== 'string') return;
        const current = getShortcutsForClass(clsName);
        const updated = current.filter(val => val !== value);
        try {
            await setDoc(doc(db, 'class_shortcuts_config', key), { buttons: updated }, { merge: true });
        } catch (error) {
            console.error('Error removing shortcut:', error);
        }
    };

    const handleBulkPrint = () => {
        originalTitleRef.current = document.title;
        const stageName = effectiveStagePrint === 'الكل' ? 'كل المراحل' : effectiveStagePrint;
        const className = effectiveClassPrint === 'الكل' ? 'كل الفصول' : effectiveClassPrint;
        const printDate = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'numeric', day: 'numeric' }).replace(/\//g, '-');
        document.title = `${stageName} - ${className} - ${printDate}`;

        setIsPrintingBulk(true);
        document.body.classList.add('printing-bulk');
        setTimeout(() => {
            window.print();
        }, 150);
    };

    const handleAddStudent = async (e) => {
        e.preventDefault();
        const finalStage = (isStageServant || isClassServant) ? myStage : newStudent.schoolGrade;
        const finalClass = ((isStageServant || isClassServant) && myClasses.length === 1) ? myClasses[0] : newStudent.assignedClass;

        if (!newStudent.name || !finalStage || isAdding) return;
        if (!finalClass) {
            showToast('يجب اختيار الفصل قبل إضافة المخدوم', 'error');
            return;
        }

        setIsAdding(true);
        try {
            const metadataRef = doc(db, 'metadata', 'students_keys');
            const metadataSnap = await getDoc(metadataRef);

            if (!metadataSnap.exists()) {
                const studentsSnap = await getDocs(collection(db, 'students'));
                const usedCodesByStage = {};
                studentsSnap.docs.forEach(d => {
                    const data = d.data();
                    const code = Number(data.code);
                    const st = data.schoolGrade || '';
                    if (code && st) {
                        if (!usedCodesByStage[st]) usedCodesByStage[st] = [];
                        if (!usedCodesByStage[st].includes(code)) usedCodesByStage[st].push(code);
                    }
                });
                await setDoc(metadataRef, { usedCodesByStage });
            }

            let transactionResultCode = '';
            await runTransaction(db, async (transaction) => {
                const metaSnap = await transaction.get(metadataRef);
                const metaData = metaSnap.data() || {};
                const usedCodesByStage = { ...(metaData.usedCodesByStage || {}) };

                const stageKey = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(finalStage)) || finalStage;
                const codesList = [...(usedCodesByStage[stageKey] || [])];
                const sortedCodes = codesList.map(Number).filter(Boolean).sort((a, b) => a - b);
                const baseCode = getBaseCodeForStage(finalStage, Object.keys(usedCodesByStage));

                let newCodeInt = baseCode;
                while (sortedCodes.includes(newCodeInt)) {
                    newCodeInt++;
                }
                const finalCode = String(newCodeInt);
                transactionResultCode = finalCode;

                const newStudentRef = doc(collection(db, 'students'));
                transaction.set(newStudentRef, {
                    name: newStudent.name,
                    code: finalCode,
                    birthDate: newStudent.birthDate,
                    addresses: newStudent.addresses.filter(a => a.trim() !== ''),
                    phones: newStudent.phones.filter(p => p.trim() !== ''),
                    parentsContacts: (newStudent.parentsContacts || []).filter(c => c.phone.trim() !== ''),
                    fatherOfConfession: newStudent.fatherOfConfession,
                    schoolGrade: finalStage,
                    assignedClass: finalClass,
                    points: 0,
                    attendance: [],
                    liturgyAttendance: [],
                    password: finalCode,
                    isPasswordChanged: false,
                    homeVisitations: {},
                    phoneVisitations: {},
                    createdAt: serverTimestamp(),
                    createdBy: servant?.name || user?.email || 'System',
                    addedViaBulk: false,
                    studentEditedBirthDate: false
                });

                codesList.push(newCodeInt);
                codesList.sort((a, b) => a - b);
                usedCodesByStage[stageKey] = codesList;
                transaction.set(metadataRef, { usedCodesByStage }, { merge: true });
            });

            logAuditEvent({
                action: 'إضافة مخدوم جديد',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم إضافة المخدوم "${newStudent.name}" بكود (${transactionResultCode}) في فصل "${finalClass}" (${finalStage})`,
                targetName: newStudent.name,
                performerName: servant?.name || user?.email || 'الخادم'
            });

            setNewStudent({ name: '', code: '', password: '', birthDate: '', addresses: [''], phones: [''], fatherOfConfession: '', schoolGrade: '', assignedClass: '', parentsContacts: [] });
            setShowAddForm(false);
            alert(`تم إضافة المخدوم بنجاح بكود: ${transactionResultCode} ✅`);
        } catch (error) {
            console.error('Error adding student:', error);
            alert('حدث خطأ أثناء الإضافة');
        } finally {
            setIsAdding(false);
        }
    };

    const handleExcelUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (!effectiveBulkTargetStage || !effectiveBulkTargetClass) {
            showToast('برجاء اختيار المرحلة والفصل المستهدفين أولاً ⚠️', 'warning');
            return;
        }

        setIsParsing(true);
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                if (jsonData.length <= 1) {
                    showToast('ملف إكسيل فارغ أو لا يحتوي على بيانات ⚠️', 'warning');
                    setIsParsing(false);
                    return;
                }

                const headers = jsonData[0].map(h => String(h || '').trim()).filter(Boolean);
                if (headers.length === 0) {
                    showToast('لم يتم العثور على عناوين أعمدة في الصف الأول ⚠️', 'error');
                    setIsParsing(false);
                    return;
                }

                setExcelHeaders(headers);
                setExcelRows(jsonData);
                setFieldMappings(autoDetectMappings(headers));
                setMappingStep('map');
                showToast('تم قراءة الملف بنجاح! يرجى ربط الأعمدة.', 'success');
            } catch (err) {
                console.error('Error reading excel file:', err);
                showToast('حدث خطأ أثناء قراءة ملف إكسيل ❌', 'error');
            } finally {
                setIsParsing(false);
            }
        };
        reader.readAsArrayBuffer(file);
    };

    const handleExtractData = () => {
        if (!fieldMappings.name) {
            showToast('برجاء اختيار عمود "الاسم" أولاً ⚠️', 'warning');
            return;
        }

        const nameIdx = excelHeaders.indexOf(fieldMappings.name);
        const birthDateIdx = fieldMappings.birthDate ? excelHeaders.indexOf(fieldMappings.birthDate) : -1;
        const fatherIdx = fieldMappings.fatherOfConfession ? excelHeaders.indexOf(fieldMappings.fatherOfConfession) : -1;
        const phoneIdx = fieldMappings.phone ? excelHeaders.indexOf(fieldMappings.phone) : -1;
        const fatherPhoneIdx = fieldMappings.fatherPhone ? excelHeaders.indexOf(fieldMappings.fatherPhone) : -1;
        const motherPhoneIdx = fieldMappings.motherPhone ? excelHeaders.indexOf(fieldMappings.motherPhone) : -1;
        const addressIndices = fieldMappings.addressColumns
            .map(colName => excelHeaders.indexOf(colName))
            .filter(idx => idx !== -1);

        const parseParentContact = (rawValue, defaultRelation, defaultName) => {
            if (!rawValue) return [];
            const formatted = rawValue.replace(/(01[0125]\d{8})/g, '|$1');
            const parts = formatted.split(/[|/\\_\n\r,و-]/);
            const results = [];

            parts.forEach(part => {
                const trimmedPart = part.trim();
                if (!trimmedPart) return;
                const phoneMatch = trimmedPart.match(/01[0125]\d{8}/);
                const cleanPhone = phoneMatch ? phoneMatch[0] : '';
                if (!cleanPhone) return;

                let relationship = defaultRelation;
                let name = defaultName;
                if (trimmedPart.includes('ام') || trimmedPart.includes('الأم') || trimmedPart.includes('الام')) {
                    relationship = 'mother';
                    name = 'أم';
                } else if (trimmedPart.includes('اب') || trimmedPart.includes('الأب') || trimmedPart.includes('الاب')) {
                    relationship = 'father';
                    name = 'أب';
                }

                results.push({ phone: cleanPhone, relation: relationship, name });
            });

            return results;
        };

        const parsedList = [];
        for (let i = 1; i < excelRows.length; i++) {
            const row = excelRows[i];
            if (!row || row.length === 0) continue;

            const name = row[nameIdx] ? String(row[nameIdx]).trim() : '';
            if (!name) continue;

            const birthDateRaw = birthDateIdx !== -1 && row[birthDateIdx] ? String(row[birthDateIdx]).trim() : '';
            const father = fatherIdx !== -1 && row[fatherIdx] ? String(row[fatherIdx]).trim() : '';
            const phoneRaw = phoneIdx !== -1 && row[phoneIdx] ? String(row[phoneIdx]).trim() : '';
            const fatherPhoneRaw = fatherPhoneIdx !== -1 && row[fatherPhoneIdx] ? String(row[fatherPhoneIdx]).trim() : '';
            const motherPhoneRaw = motherPhoneIdx !== -1 && row[motherPhoneIdx] ? String(row[motherPhoneIdx]).trim() : '';

            const addressParts = addressIndices.map(idx => row[idx] ? String(row[idx]).trim() : '').filter(Boolean);
            const address = addressParts.join(' - ');

            const phonesArray = phoneRaw.split(/[/\-_]/).map(p => p.trim()).filter(Boolean);
            const parentsContacts = [];
            const parsedPhones = [];

            phonesArray.forEach(p => {
                const parentOpts = parseParentContact(p, 'other', 'ولي أمر');
                if (parentOpts.length > 0 && (p.includes('اب') || p.includes('ام') || p.includes('الاب') || p.includes('الام') || p.includes('الأب') || p.includes('الأم'))) {
                    parentOpts.forEach(parentOpt => {
                        if (!parentsContacts.some(pc => pc.phone === parentOpt.phone)) {
                            parentsContacts.push(parentOpt);
                        }
                    });
                } else {
                    const phoneMatch = p.match(/01[0125]\d{8}/);
                    const clean = phoneMatch ? phoneMatch[0] : p.trim();
                    if (clean) parsedPhones.push(clean);
                }
            });

            parseParentContact(fatherPhoneRaw, 'father', 'أب').forEach(contact => {
                if (!parentsContacts.some(pc => pc.phone === contact.phone)) {
                    parentsContacts.push(contact);
                }
            });

            parseParentContact(motherPhoneRaw, 'mother', 'أم').forEach(contact => {
                if (!parentsContacts.some(pc => pc.phone === contact.phone)) {
                    parentsContacts.push(contact);
                }
            });

            const sanitizedBirthDate = sanitizeBirthDate(birthDateRaw, effectiveBulkTargetStage);

            let error = '';
            const validClassesForStage = STAGE_CLASS_MAP[effectiveBulkTargetStage] || [];
            const cleanClass = normalizeArabic(effectiveBulkTargetClass);
            const isValidClassForStage = validClassesForStage.map(normalizeArabic).includes(cleanClass);

            if (!isValidClassForStage) {
                error = `الفصل ${effectiveBulkTargetClass} غير تابع لمرحلة ${effectiveBulkTargetStage}`;
            } else if (!isGeneralAdmin) {
                const cleanAuthorizedClasses = (authorizedClasses || []).map(normalizeArabic);
                const isClassAuthorized = isStageServant || cleanAuthorizedClasses.includes(cleanClass);
                if (!isClassAuthorized) {
                    error = 'الفصل غير مصرح لك بالإضافة إليه';
                }
            }

            parsedList.push({
                name,
                birthDate: sanitizedBirthDate,
                fatherOfConfession: father,
                address,
                phones: parsedPhones,
                parentsContacts,
                schoolGrade: effectiveBulkTargetStage,
                assignedClass: effectiveBulkTargetClass,
                isValid: !error,
                errorMsg: error
            });
        }

        setBulkStudents(parsedList);
        setMappingStep('preview');
        showToast(`تم استخراج ${parsedList.length} مخدوم بنجاح. برجاء مراجعة البيانات قبل الحفظ.`, 'success');
    };

    const handleConfirmImport = async () => {
        const validStudents = bulkStudents.filter(s => s.isValid);
        if (validStudents.length === 0) {
            showToast('لا يوجد مخدومين صالحين للحفظ ⚠️', 'warning');
            return;
        }

        setIsAdding(true);
        try {
            const metadataRef = doc(db, 'metadata', 'students_keys');
            let successCount = 0;

            for (let i = 0; i < validStudents.length; i += TX_CHUNK_SIZE) {
                const chunk = validStudents.slice(i, i + TX_CHUNK_SIZE);

                await runTransaction(db, async (transaction) => {
                    const metaSnap = await transaction.get(metadataRef);
                    const metaData = metaSnap.data() || { usedCodesByStage: {} };
                    const usedCodesByStage = { ...(metaData.usedCodesByStage || {}) };
                    Object.keys(usedCodesByStage).forEach(k => {
                        usedCodesByStage[k] = Array.isArray(usedCodesByStage[k]) ? [...usedCodesByStage[k]] : [];
                    });

                    for (const student of chunk) {
                        const finalStage = student.schoolGrade;
                        const stageKey = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(finalStage)) || finalStage;
                        if (!usedCodesByStage[stageKey]) {
                            usedCodesByStage[stageKey] = [];
                        }
                        const codesList = usedCodesByStage[stageKey];
                        const sortedCodes = [...codesList].map(Number).filter(Boolean).sort((a, b) => a - b);
                        const baseCode = getBaseCodeForStage(finalStage, Object.keys(usedCodesByStage));

                        let newCodeInt = baseCode;
                        while (sortedCodes.includes(newCodeInt)) {
                            newCodeInt++;
                        }
                        const finalCode = String(newCodeInt);
                        codesList.push(newCodeInt);

                        const newStudentRef = doc(collection(db, 'students'));
                        const mergedAddresses = student.address ? [student.address.trim()] : [];

                        transaction.set(newStudentRef, {
                            name: student.name,
                            code: finalCode,
                            birthDate: student.birthDate,
                            fatherOfConfession: student.fatherOfConfession || '',
                            addresses: mergedAddresses,
                            phones: student.phones || [],
                            parentsContacts: student.parentsContacts || [],
                            schoolGrade: finalStage,
                            assignedClass: student.assignedClass,
                            points: 0,
                            attendance: [],
                            liturgyAttendance: [],
                            password: finalCode,
                            isPasswordChanged: false,
                            homeVisitations: {},
                            phoneVisitations: {},
                            createdAt: serverTimestamp(),
                            createdBy: servant?.name || user?.email || 'System',
                            addedViaBulk: true,
                            studentEditedBirthDate: false
                        });

                        successCount++;
                    }

                    transaction.set(metadataRef, { usedCodesByStage }, { merge: true });
                });
            }

            logAuditEvent({
                action: 'استيراد دفعة مخدومين',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم استيراد عدد (${successCount}) مخدوم لفصل "${effectiveBulkTargetClass}" (${effectiveBulkTargetStage})`,
                targetName: effectiveBulkTargetClass,
                performerName: servant?.name || user?.email || 'الخادم'
            });

            showToast(`تم استيراد وإضافة عدد (${successCount}) مخدوم(ة) بنجاح 🎉`, 'success');
            setBulkStudents([]);
            setAddMode('single');
            setShowAddForm(false);
        } catch (err) {
            console.error('Error importing bulk students:', err);
            showToast('حدث خطأ أثناء حفظ المخدومين جماعياً ❌', 'error');
        } finally {
            setIsAdding(false);
        }
    };

    const addPoints = async (id, amount) => {
        const student = students.find(s => s.id === id);
        if (!student) return;

        const isStudentAttendedToday = student.attendance?.some(dateStr => {
            const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
            const d = match
                ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
                : new Date(dateStr);
            const today = new Date();
            return d.getDate() === today.getDate() && d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear();
        });

        if (amount > 0) {
            const message = isStudentAttendedToday
                ? 'تنبيه: أنت الآن تضيف مكافأة إضافية (Bonus) لهذا الطالب بجانب صفات الحضور'
                : 'تنبيه: هذا المخدوم لم يتم تحضيره، هذه إضافة صفات منفصلة';

            if (!window.confirm(message + '\n\nهل تريد الاستمرار؟')) {
                return;
            }
        }

        try {
            const studentRef = doc(db, 'students', id);
            await updateDoc(studentRef, { points: increment(amount) });
            await addDoc(collection(db, 'pointsHistory'), {
                studentId: id,
                amount: Number(amount),
                points: Number(amount),
                reason: amount > 0 ? 'إضافة عامة من لوحة تحكم الخدمة' : 'خصم عام من لوحة تحكم الخدمة',
                createdAt: serverTimestamp()
            });
            logAuditEvent({
                action: amount > 0 ? 'إضافة بونص للمخدوم' : 'خصم نقاط من المخدوم',
                category: AUDIT_CATEGORIES.POINTS,
                details: `${amount > 0 ? 'إضافة' : 'خصم'} (${Math.abs(amount)}) نقطة للمخدوم "${student.name}"`,
                targetId: id,
                targetName: student.name,
                performerName: servant?.name || 'الخادم'
            });
            showToast(amount > 0 ? 'تم إضافة النقاط بنجاح ✅' : 'تم خصم النقاط بنجاح ✅', 'success');
        } catch (error) {
            console.error('Error updating points:', error);
            showToast('حدث خطأ أثناء تعديل النقاط ❌', 'error');
        }
    };

    const markAttendance = async (id, pointsToAdd = 5, targetDateOverride = null) => {
        const student = students.find(s => s.id === id);
        if (!student) return;

        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const targetDateStr = targetDateOverride || activeAttendanceDate || todayStr;

        if (!isValidFridayStr(targetDateStr)) {
            showToast('تسجيل الحضور متاح فقط يوم الجمعة ⚠️', 'warning');
            return;
        }

        const currentAttendance = student.attendance || [];
        if (currentAttendance.includes(targetDateStr)) {
            showToast('تم تسجيل حضور هذا المخدوم بالفعل لهذا اليوم ⚠️', 'warning');
            return;
        }

        const servantName = servant?.name || 'الخادم';
        const safeClassId = student.assignedClass ? getSafeClassId(student.assignedClass) : '';
        const consecutiveGiftEnabled = !!attendanceConfigs[safeClassId]?.consecutiveGiftEnabled;

        const newAttendance = [...currentAttendance, targetDateStr];
        const newPoints = (student.points || 0) + pointsToAdd;

        let newStreak = student.attendanceStreak || 0;
        let newGifts = student.pendingGifts || 0;

        if (consecutiveGiftEnabled) {
            const oldStreak = student.attendanceStreak || 0;
            newStreak = calculateStreak(newAttendance);
            if (newStreak > 0 && newStreak % 4 === 0 && newStreak > oldStreak) {
                newGifts = (student.pendingGifts || 0) + 1;
            }
        }

        setStudents(prev => prev.map(s => {
            if (s.id !== id) return s;
            const updated = {
                ...s,
                attendance: newAttendance,
                points: newPoints
            };
            if (consecutiveGiftEnabled) {
                updated.attendanceStreak = newStreak;
                updated.pendingGifts = newGifts;
            }
            return updated;
        }));

        try {
            const studentRef = doc(db, 'students', id);
            const attendanceDocId = `${student.id}_${targetDateStr}`;
            const attendanceRef = doc(db, 'attendance', attendanceDocId);

            await setDoc(attendanceRef, {
                studentId: student.id,
                date: targetDateStr,
                stage: student.schoolGrade || '',
                class: student.assignedClass || '',
                assignedClass: student.assignedClass || '',
                status: 'present',
                servantName,
                pointsAdded: pointsToAdd,
                updatedAt: new Date()
            }, { merge: true });

            const studentUpdates = {
                attendance: arrayUnion(targetDateStr)
            };
            if (pointsToAdd !== 0) {
                studentUpdates.points = increment(pointsToAdd);
            }
            if (consecutiveGiftEnabled) {
                studentUpdates.attendanceStreak = newStreak;
                studentUpdates.pendingGifts = newGifts;
            }

            await updateDoc(studentRef, studentUpdates);

            if (pointsToAdd > 0) {
                const historyRef = doc(collection(db, 'pointsHistory'));
                await setDoc(historyRef, {
                    studentId: student.id,
                    amount: Number(pointsToAdd),
                    points: Number(pointsToAdd),
                    reason: targetDateStr !== todayStr
                        ? `تسجيل حضور متأخر (${targetDateStr}) بواسطة (${servantName})`
                        : `حضور يوم الجمعة (${servantName})`,
                    attendanceDate: targetDateStr,
                    createdAt: new Date()
                });
            }

            logAuditEvent({
                action: 'تسجيل حضور مخدوم',
                category: AUDIT_CATEGORIES.ATTENDANCE,
                details: `تم تسجيل حضور "${student.name}" لتاريخ (${targetDateStr}) مع (${pointsToAdd}) نقطة`,
                targetId: id,
                targetName: student.name,
                performerName: servantName
            });

            showToast('تم تسجيل الحضور وإضافة النقاط بنجاح ✅', 'success');
        } catch (error) {
            console.error('Error marking attendance:', error);
            const isOffline = !navigator.onLine || error?.code === 'unavailable';
            if (isOffline) {
                showToast('تم تسجيل الحضور وإضافة النقاط (أوفلاين) 📶', 'success');
            } else {
                setStudents(prev => prev.map(s => (s.id === id ? student : s)));
                showToast(error.message || 'حدث خطأ أثناء تسجيل الحضور', 'error');
            }
        }
    };

    const markLiturgy = async (id, isChecked, targetDateOverride = null) => {
        const student = students.find(s => s.id === id);
        if (!student) return;

        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const targetDateStr = targetDateOverride || activeAttendanceDate || todayStr;

        if (!isValidFridayStr(targetDateStr)) {
            showToast('تسجيل حضور القداس متاح فقط يوم الجمعة ⚠️', 'warning');
            return;
        }

        const currentLiturgy = student.liturgyAttendance || [];
        let newLiturgy = currentLiturgy;
        if (isChecked) {
            if (!currentLiturgy.includes(targetDateStr)) {
                newLiturgy = [...currentLiturgy, targetDateStr];
            }
        } else {
            newLiturgy = currentLiturgy.filter(dateItem => dateItem !== targetDateStr);
        }

        setStudents(prev => prev.map(s => (s.id === id ? { ...s, liturgyAttendance: newLiturgy } : s)));

        try {
            const studentRef = doc(db, 'students', id);
            const attendanceDocId = `${id}_${targetDateStr}`;
            const attendanceRef = doc(db, 'attendance', attendanceDocId);
            const servantName = servant?.name || 'الخادم';

            updateDoc(studentRef, {
                liturgyAttendance: isChecked ? arrayUnion(targetDateStr) : arrayRemove(targetDateStr)
            }).catch(e => console.warn('Background liturgy updateDoc cached offline:', e));

            setDoc(attendanceRef, {
                studentId: id,
                date: targetDateStr,
                stage: student.schoolGrade || '',
                class: student.assignedClass || '',
                assignedClass: student.assignedClass || '',
                servantName,
                attendedLiturgy: isChecked,
                updatedAt: new Date()
            }, { merge: true }).catch(e => console.warn('Background liturgy setDoc cached offline:', e));

            logAuditEvent({
                action: isChecked ? 'تسجيل حضور القداس' : 'إلغاء حضور القداس',
                category: AUDIT_CATEGORIES.ATTENDANCE,
                details: `${isChecked ? 'تسجيل' : 'إلغاء'} حضور القداس للمخدوم "${student.name}" (${targetDateStr})`,
                targetId: id,
                targetName: student.name,
                performerName: servantName
            });

            showToast(isChecked ? 'تم تسجيل حضور القداس ✅' : 'تم إلغاء حضور القداس ⚪', 'info');
        } catch (error) {
            console.error('Error marking liturgy:', error);
            showToast(isChecked ? 'تم تسجيل حضور القداس (أوفلاين) 📶' : 'تم إلغاء حضور القداس (أوفلاين) 📶', 'info');
        }
    };

    const removeAttendance = async (id, dateStr) => {
        if (!window.confirm('هل أنت متأكد من مسح هذا الحضور؟')) return;
        try {
            const student = students.find(s => s.id === id);
            if (!student) return;

            const studentRef = doc(db, 'students', id);
            const safeClassId = getSafeClassId(student.assignedClass);
            const consecutiveGiftEnabled = !!attendanceConfigs[safeClassId]?.consecutiveGiftEnabled;
            const newAttendance = (student.attendance || []).filter(d => d !== dateStr);

            const attendanceDocId = `${id}_${dateStr}`;
            const attendanceRef = doc(db, 'attendance', attendanceDocId);
            const attendanceSnap = await getDoc(attendanceRef);

            const pointsAdded = attendanceSnap.exists() ? (attendanceSnap.data().pointsAdded || 0) : 0;

            let historyPointsAdded = 0;
            const historyDocsToDelete = [];
            const q = query(collection(db, 'pointsHistory'), where('studentId', '==', id));
            const querySnap = await getDocs(q);

            for (const docSnap of querySnap.docs) {
                const data = docSnap.data();
                const reason = data.reason || '';
                const attDate = data.attendanceDate || '';
                const createdAtDate = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(data.createdAt);
                const createdAtStr = `${createdAtDate.getFullYear()}-${String(createdAtDate.getMonth() + 1).padStart(2, '0')}-${String(createdAtDate.getDate()).padStart(2, '0')}`;

                const isMatch = attDate === dateStr || reason.includes(dateStr) || (reason.includes('حضور') && createdAtStr === dateStr);
                if (isMatch) {
                    const pts = Number(data.amount || data.points || 0);
                    if (pts > 0) historyPointsAdded += pts;
                    historyDocsToDelete.push(docSnap.ref);
                }
            }

            const totalPointsToDeduct = pointsAdded > 0 ? pointsAdded : historyPointsAdded;
            const newPoints = Math.max(0, (student.points || 0) - totalPointsToDeduct);

            const updates = {
                attendance: newAttendance,
                points: newPoints
            };
            if (student.liturgyAttendance) {
                updates.liturgyAttendance = student.liturgyAttendance.filter(d => d !== dateStr);
            }
            if (consecutiveGiftEnabled) {
                updates.attendanceStreak = calculateStreak(newAttendance);
            }

            setStudents(prev => prev.map(s => (s.id === id ? {
                ...s,
                attendance: newAttendance,
                liturgyAttendance: updates.liturgyAttendance || s.liturgyAttendance || [],
                points: newPoints,
                ...(consecutiveGiftEnabled ? { attendanceStreak: updates.attendanceStreak } : {})
            } : s)));

            await updateDoc(studentRef, updates);

            const refsToDelete = [];
            if (attendanceSnap.exists()) refsToDelete.push(attendanceRef);
            refsToDelete.push(...historyDocsToDelete);
            for (let i = 0; i < refsToDelete.length; i += BATCH_OP_LIMIT) {
                const batch = writeBatch(db);
                refsToDelete.slice(i, i + BATCH_OP_LIMIT).forEach(ref => batch.delete(ref));
                await batch.commit();
            }

            logAuditEvent({
                action: 'حذف سجل حضور',
                category: AUDIT_CATEGORIES.ATTENDANCE,
                details: `تم حذف حضور يوم (${dateStr}) للمخدوم "${student.name}" وخصم (${totalPointsToDeduct}) نقطة`,
                targetId: id,
                targetName: student.name,
                performerName: servant?.name || 'الخادم'
            });

            showToast(`تم مسح حضور يوم (${dateStr}) وخصم (${totalPointsToDeduct}) صفة بنجاح ✅`, 'success');
        } catch (error) {
            console.error('Error removing attendance:', error);
            showToast('حدث خطأ أثناء حذف الحضور ❌', 'error');
        }
    };

    const claimGift = async (studentId, currentPendingGifts) => {
        if (!currentPendingGifts || currentPendingGifts <= 0) return;
        if (!window.confirm('هل أنت متأكد من تسليم الهدية للمخدوم؟ سيتم خصم هدية واحدة.')) return;
        try {
            const studentRef = doc(db, 'students', studentId);
            await updateDoc(studentRef, { pendingGifts: Math.max(0, currentPendingGifts - 1) });
            logAuditEvent({
                action: 'تسليم هدية المواظبة',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم تسليم هدية للمخدوم (${studentId})`,
                targetId: studentId,
                performerName: servant?.name || 'الخادم'
            });
            alert('تم تسليم الهدية للمخدوم بنجاح 🎁');
        } catch (error) {
            console.error('Error claiming gift:', error);
        }
    };

    const handleDeleteStudent = async (id, name) => {
        if (!window.confirm(`هل أنت متأكد من حذف المخدوم "${name}" نهائياً؟`)) return;
        try {
            const metadataRef = doc(db, 'metadata', 'students_keys');
            const studentRef = doc(db, 'students', id);

            await runTransaction(db, async (transaction) => {
                const [studentSnap, metaSnap] = await Promise.all([
                    transaction.get(studentRef),
                    transaction.get(metadataRef)
                ]);
                if (!studentSnap.exists()) return;

                const studentData = studentSnap.data();
                const schoolGrade = studentData.schoolGrade || '';
                const codeToDelete = Number(studentData.code);

                transaction.delete(studentRef);

                if (schoolGrade && codeToDelete && metaSnap.exists()) {
                    const metaData = metaSnap.data();
                    const usedCodesByStage = { ...(metaData.usedCodesByStage || {}) };
                    const stageKey = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(schoolGrade)) || schoolGrade;

                    if (usedCodesByStage[stageKey]) {
                        usedCodesByStage[stageKey] = usedCodesByStage[stageKey]
                            .map(Number)
                            .filter(c => c !== codeToDelete)
                            .sort((a, b) => a - b);
                        transaction.set(metadataRef, { usedCodesByStage }, { merge: true });
                    }
                }
            });

            const [attSnap, histSnap] = await Promise.all([
                getDocs(query(collection(db, 'attendance'), where('studentId', '==', id))),
                getDocs(query(collection(db, 'pointsHistory'), where('studentId', '==', id)))
            ]);
            const orphanRefs = [...attSnap.docs.map(d => d.ref), ...histSnap.docs.map(d => d.ref)];
            for (let i = 0; i < orphanRefs.length; i += BATCH_OP_LIMIT) {
                const batch = writeBatch(db);
                orphanRefs.slice(i, i + BATCH_OP_LIMIT).forEach(ref => batch.delete(ref));
                await batch.commit();
            }

            logAuditEvent({
                action: 'حذف مخدوم',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم حذف المخدوم "${name}" وسجلاته من النظام`,
                targetId: id,
                targetName: name,
                performerName: servant?.name || 'الخادم'
            });

            alert('تم حذف المخدوم بنجاح');
        } catch (error) {
            console.error('Deletion Failed:', error);
            showToast('حدث خطأ أثناء حذف المخدوم ❌', 'error');
        }
    };

    const resetPassword = async (id, name, code) => {
        if (!window.confirm(`هل أنت متأكد من تصفير كلمة المرور للمخدوم "${name}" لتطابق الكود الخاص به؟`)) return;
        try {
            const studentDoc = await getDoc(doc(db, 'students', id));
            if (!studentDoc.exists()) {
                showToast('المخدوم غير موجود ⚠️', 'error');
                return;
            }
            const currentCode = studentDoc.data().code || code;

            await updateDoc(doc(db, 'students', id), {
                password: currentCode,
                isPasswordChanged: false,
                lastPasswordUpdate: serverTimestamp()
            });
            logAuditEvent({
                action: 'تصفير كلمة مرور مخدوم',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم تصفير كلمة مرور "${name}" لتطابق الكود (${currentCode})`,
                targetId: id,
                targetName: name,
                performerName: servant?.name || 'الخادم'
            });
            alert('تم التصفير بنجاح');
        } catch (error) {
            console.error('Error resetting password:', error);
        }
    };

    const filteredStudentsTab1 = students.filter(s => {
        if (searchTerm && searchTerm.trim()) {
            const combinedText = [s.name, s.code, s.phone, ...(s.phones || [])].filter(Boolean).join(' ');
            if (!matchArabicText(searchTerm, combinedText)) return false;
        }
        if (effectiveStageTab1 !== 'الكل' && normalizeArabic(s.schoolGrade || '') !== normalizeArabic(effectiveStageTab1)) return false;
        if (effectiveClassTab1 !== 'الكل' && normalizeArabic(s.assignedClass || '') !== normalizeArabic(effectiveClassTab1)) return false;
        return true;
    });

    const filteredStudentsTab2 = students.filter(s => {
        if (searchTerm && searchTerm.trim()) {
            const combinedText = [s.name, s.code, s.phone, ...(s.phones || [])].filter(Boolean).join(' ');
            if (!matchArabicText(searchTerm, combinedText)) return false;
        }
        if (effectiveStageTab2 !== 'الكل' && normalizeArabic(s.schoolGrade || '') !== normalizeArabic(effectiveStageTab2)) return false;
        if (effectiveClassTab2 !== 'الكل' && normalizeArabic(s.assignedClass || '') !== normalizeArabic(effectiveClassTab2)) return false;
        return true;
    });

    const filteredStudentsPrint = students.filter(s => {
        if (effectiveStagePrint !== 'الكل' && normalizeArabic(s.schoolGrade || '') !== normalizeArabic(effectiveStagePrint)) return false;
        if (effectiveClassPrint !== 'الكل' && normalizeArabic(s.assignedClass || '') !== normalizeArabic(effectiveClassPrint)) return false;
        return true;
    });

    const sortedStudentsPrint = [...filteredStudentsPrint].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
    const isAllPrintSelected = sortedStudentsPrint.length > 0 && sortedStudentsPrint.every(s => selectedStudentsPrint.includes(s.id));

    const handleToggleSelectAllPrint = () => {
        const ids = sortedStudentsPrint.map(s => s.id);
        if (isAllPrintSelected) {
            setSelectedStudentsPrint(prev => prev.filter(id => !ids.includes(id)));
        } else {
            setSelectedStudentsPrint(prev => Array.from(new Set([...prev, ...ids])));
        }
    };

    const handleToggleSelectStudentPrint = (id) => {
        setSelectedStudentsPrint(prev =>
            prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
        );
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600"></div>
                <p className="text-lg font-medium text-gray-600 dark:text-slate-400">جاري التحميل...</p>
            </div>
        );
    }

    if (!isGeneralAdmin && !isServant) {
        return <Navigate to="/admin/login" replace />;
    }

    const TAB_LOCK_KEYS = {
        attendance: 'tab_attendance',
        bonus: 'tab_bonus',
        directory: 'tab_directory',
        print_cards: 'tab_print_cards',
        late_attendance: 'tab_late_attendance',
        notifications: 'tab_notifications'
    };
    const activeTabLock = !isGeneralAdmin && TAB_LOCK_KEYS[activeTab] ? pageLocks?.[TAB_LOCK_KEYS[activeTab]] : null;
    const isCurrentTabLocked = Boolean(activeTabLock?.isLocked);
    const bulkActionLock = !isGeneralAdmin ? pageLocks?.action_bulk_attendance : null;
    const lateActionLock = !isGeneralAdmin ? pageLocks?.tab_late_attendance : null;

    if (activeTab === 'notifications') {
        if (isCurrentTabLocked) {
            return (
                <div className="max-w-lg mx-auto px-4 py-16 text-center" dir="rtl">
                    <div className="bg-white dark:bg-[#1e293b] border border-amber-200 dark:border-amber-800/50 rounded-3xl p-8 shadow-sm space-y-4">
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                            <Lock size={30} />
                        </div>
                        <h2 className="text-xl font-black text-slate-900 dark:text-white">قسم الإشعارات مغلق مؤقتاً</h2>
                        <p className="text-sm font-bold text-slate-500 dark:text-slate-400">
                            {activeTabLock?.message || 'تم إغلاق هذا القسم مؤقتاً من أمانة الخدمة.'}
                        </p>
                    </div>
                </div>
            );
        }
        return (
            <div className="max-w-6xl mx-auto px-4 py-8 min-h-[75vh]" dir="rtl">
                <NotificationSettings />
            </div>
        );
    }

    const classDropdownOptions = isGeneralAdmin ? (STAGE_CLASS_MAP[effectiveStageTab1] || []) : myClasses;
    const classDropdownOptionsTab2 = isGeneralAdmin ? (STAGE_CLASS_MAP[effectiveStageTab2] || []) : myClasses;

    return (
        <div className="max-w-6xl mx-auto px-4 py-8 min-h-[75vh]" dir="rtl">
            <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
                <div>
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors duration-300">
                            إدارة المخدومين
                        </h1>

                        {isOnline ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                متصل 🟢
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shadow-sm animate-pulse">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                أوفلاين (سيتم المزامنة لاحقاً) 🟡
                            </span>
                        )}
                    </div>

                    <p className="text-slate-500 dark:text-slate-400 transition-colors duration-300">
                        {activeTab === 'attendance'
                            ? 'تسجيل حضور الخدمة والقداس وإضافة الصفات'
                            : activeTab === 'late_attendance'
                            ? 'تسجيل حضور متأخر بأثر رجعي'
                            : activeTab === 'bonus'
                            ? 'إضافة نقاط بونص ومكافآت للمخدومين'
                            : activeTab === 'directory'
                            ? 'كشف بيانات المخدومين وطباعته'
                            : activeTab === 'print_cards'
                            ? 'طباعة كرنيهات المخدومين وتصديرها'
                            : 'إدارة مخدومين مدرسة الأحد'}
                    </p>
                </div>

                {(activeTab === 'attendance' || activeTab === 'late_attendance') && (
                    <Link
                        to="/servant/scanner"
                        className="flex items-center gap-2 bg-gradient-to-l from-blue-600 to-teal-500 hover:from-blue-700 hover:to-teal-600 text-white px-5 py-3 rounded-2xl font-black text-sm shadow-md hover:shadow-lg transition-all active:scale-95 cursor-pointer shrink-0"
                    >
                        <Camera size={18} />
                        <span>تحضير سريع بالـ QR 📸</span>
                    </Link>
                )}
            </header>

            <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-2xl mb-8 gap-1 w-full max-w-xl border border-slate-200/50 dark:border-slate-800">
                <button
                    onClick={() => setSearchParams({ tab: 'attendance' })}
                    className={`flex-1 py-3 px-2 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${activeTab === 'attendance' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                    تسجيل الحضور
                </button>
                <button
                    onClick={() => setSearchParams({ tab: 'bonus' })}
                    className={`flex-1 py-3 px-2 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${activeTab === 'bonus' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                    بونص
                </button>
                <button
                    onClick={() => setSearchParams({ tab: 'directory' })}
                    className={`flex-1 py-3 px-2 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${activeTab === 'directory' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                    كشوف المخدومين
                </button>
                <button
                    onClick={() => setSearchParams({ tab: 'print_cards' })}
                    className={`flex-1 py-3 px-2 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${activeTab === 'print_cards' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                    طباعة الكارنيهات 💳
                </button>
            </div>

            {isCurrentTabLocked && (
                <div className="max-w-xl mx-auto my-8 bg-white dark:bg-[#1e293b] border border-amber-200 dark:border-amber-800/50 rounded-3xl p-8 text-center shadow-sm space-y-4">
                    <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                        <Lock size={30} />
                    </div>
                    <h2 className="text-xl font-black text-slate-900 dark:text-white">عذراً، هذا القسم مغلق مؤقتاً</h2>
                    <p className="text-sm font-bold text-slate-500 dark:text-slate-400 leading-relaxed">
                        {activeTabLock?.message || 'القسم تحت التحديث حالياً بمعرفة أمانة الخدمة. يرجى المحاولة لاحقاً.'}
                    </p>
                </div>
            )}

            {!isCurrentTabLocked && activeTab === 'attendance' && (
                <>
                    {activeAttendanceDate && (
                        <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/50 rounded-2xl mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-xl">
                                    <Clock size={20} />
                                </div>
                                <div>
                                    <div className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                                        وضع تسجيل الحضور المتأخر نشط حالياً ⏳
                                    </div>
                                    <div className="text-sm font-black text-slate-800 dark:text-slate-100">
                                        الجمعة: {activeAttendanceDate}
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-center">
                                <button
                                    onClick={() => setIsLateDateModalOpen(true)}
                                    className="px-3.5 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold rounded-xl text-xs transition-colors cursor-pointer border border-amber-400/30"
                                >
                                    ✏️ تغيير الجمعة
                                </button>
                                <button
                                    onClick={() => setActiveAttendanceDate(null)}
                                    className="px-3.5 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                                >
                                    🔄 العودة لتاريخ اليوم
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 mb-8 items-stretch sm:items-center">
                        <div className="relative flex-1">
                            <input
                                type="text"
                                placeholder="بحث بالاسم أو الكود..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full p-4 pr-12 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold transition-colors duration-300"
                            />
                            <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                        </div>

                        <button
                            onClick={() => {
                                if (bulkActionLock?.isLocked) {
                                    alert(bulkActionLock.message || 'تسجيل الحضور دفعة واحدة متوقف مؤقتاً.');
                                    return;
                                }
                                setBulkAttendanceLateMode(!!activeAttendanceDate);
                                setIsBulkAttendanceOpen(true);
                            }}
                            className="flex items-center justify-center gap-2 py-4 px-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold rounded-xl text-sm shadow-md shadow-blue-500/20 transition-all cursor-pointer border-none whitespace-nowrap"
                        >
                            <Sparkles size={18} />
                            <span>تسجيل دفعة واحدة 🚀</span>
                        </button>

                        <button
                            onClick={() => {
                                if (lateActionLock?.isLocked) {
                                    alert(lateActionLock.message || 'تسجيل الحضور المتأخر متوقف مؤقتاً.');
                                    return;
                                }
                                setIsLateDateModalOpen(true);
                            }}
                            className="flex items-center justify-center gap-2 py-4 px-5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-sm shadow-md shadow-amber-500/20 transition-all cursor-pointer border-none whitespace-nowrap"
                        >
                            <Clock size={18} />
                            <span>تسجيل حضور متأخر ⏳</span>
                        </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 mb-8 items-center bg-white dark:bg-[#1e293b] p-4 rounded-xl border border-slate-200 dark:border-slate-800 transition-colors duration-300">
                        <span className="font-bold text-slate-600 dark:text-slate-400">تصفية حسب:</span>
                        <div className="flex gap-3 flex-wrap flex-1">
                            <select
                                value={effectiveStageTab1}
                                onChange={e => { setSelectedStageTab1(e.target.value); setSelectedClassTab1('الكل'); }}
                                className="w-full sm:w-44 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                                disabled={(isStageServant || isClassServant) && !!myStage}
                            >
                                <option value="الكل">كل المراحل</option>
                                {Object.keys(STAGE_CLASS_MAP).map(stage => (
                                    <option key={stage} value={stage}>{stage}</option>
                                ))}
                            </select>

                            <select
                                value={effectiveClassTab1}
                                onChange={e => setSelectedClassTab1(e.target.value)}
                                className="w-full sm:w-48 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                                disabled={effectiveStageTab1 === 'الكل' || ((isClassServant || isStageServant) && myClasses.length <= 1)}
                            >
                                {(isGeneralAdmin || myClasses.length > 1) && <option value="الكل">كل الفصول</option>}
                                {classDropdownOptions.map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {studentsLoading ? (
                        <div className="py-20 text-center space-y-4">
                            <div className="w-12 h-12 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mx-auto"></div>
                            <p className="text-xl font-bold text-slate-400 dark:text-slate-500">جاري تحميل قائمة المخدومين...</p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {filteredStudentsTab1.map(student => {
                                const safeClassId = getSafeClassId(student.assignedClass);
                                const consecutiveGiftEnabled = !!attendanceConfigs[safeClassId]?.consecutiveGiftEnabled;
                                return (
                                    <StudentRow
                                        key={student.id}
                                        student={student}
                                        addPoints={addPoints}
                                        markAttendance={markAttendance}
                                        markLiturgy={markLiturgy}
                                        deleteStudent={handleDeleteStudent}
                                        openAttendanceModal={setAttendanceModalStudentId}
                                        resetPassword={resetPassword}
                                        shortcuts={getShortcutsForClass(student.assignedClass)}
                                        addShortcut={(val) => addShortcutForClass(student.assignedClass, val)}
                                        removeShortcut={(val) => removeShortcutForClass(student.assignedClass, val)}
                                        consecutiveGiftEnabled={consecutiveGiftEnabled}
                                        claimGift={claimGift}
                                        isBonus={false}
                                        storeVisible={isStoreVisibleForStudent(student, storeConfigs)}
                                        activeAttendanceDate={activeAttendanceDate}
                                        profileBasePath="servant"
                                    />
                                );
                            })}
                            {filteredStudentsTab1.length === 0 && (
                                <div className="py-20 text-center bg-white dark:bg-[#1e293b] rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 transition-colors duration-300">
                                    <Search size={64} className="mx-auto text-slate-200 dark:text-slate-700 mb-4" />
                                    <p className="text-xl font-bold text-slate-400 dark:text-slate-500">لا يوجد مخدومين بهذا الاسم أو الكود في نطاق خدمتك المعزول</p>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {!isCurrentTabLocked && activeTab === 'late_attendance' && (
                <>
                    <div className="p-5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-2xl mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
                                <CalendarDays size={24} />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base">
                                    تسجيل حضور متأخر (أثر رجعي) ⏳
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    يتيح لك هذا الخيار إدخال وتسجيل حضور المخدومين لأي يوم سابق (مثل الجمعة الماضية) وتخصيص الصفات فوراً.
                                </p>
                            </div>
                        </div>

                        <button
                            onClick={() => {
                                if (bulkActionLock?.isLocked) {
                                    alert(bulkActionLock.message || 'تسجيل الحضور دفعة واحدة متوقف مؤقتاً.');
                                    return;
                                }
                                setBulkAttendanceLateMode(true);
                                setIsBulkAttendanceOpen(true);
                            }}
                            className="py-3 px-6 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-sm shadow-md shadow-amber-500/20 transition-all cursor-pointer border-none whitespace-nowrap flex items-center justify-center gap-2"
                        >
                            <Sparkles size={18} />
                            <span>فتح التسجيل الجماعي المتأخر 🚀</span>
                        </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 mb-8 items-stretch sm:items-center">
                        <div className="relative flex-1">
                            <input
                                type="text"
                                placeholder="بحث بالاسم أو الكود..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full p-4 pr-12 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold transition-colors duration-300"
                            />
                            <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                        </div>

                        <button
                            onClick={() => {
                                if (bulkActionLock?.isLocked) {
                                    alert(bulkActionLock.message || 'تسجيل الحضور دفعة واحدة متوقف مؤقتاً.');
                                    return;
                                }
                                setBulkAttendanceLateMode(true);
                                setIsBulkAttendanceOpen(true);
                            }}
                            className="flex items-center justify-center gap-2 py-4 px-6 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-sm shadow-md shadow-amber-500/20 transition-all cursor-pointer border-none whitespace-nowrap"
                        >
                            <Sparkles size={18} />
                            <span>تسجيل دفعة واحدة متأخر 🚀</span>
                        </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 mb-8 items-center bg-white dark:bg-[#1e293b] p-4 rounded-xl border border-slate-200 dark:border-slate-800 transition-colors duration-300">
                        <span className="font-bold text-slate-600 dark:text-slate-400">تصفية حسب:</span>
                        <div className="flex gap-3 flex-wrap flex-1">
                            <select
                                value={effectiveStageTab1}
                                onChange={e => { setSelectedStageTab1(e.target.value); setSelectedClassTab1('الكل'); }}
                                className="w-full sm:w-44 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                                disabled={(isStageServant || isClassServant) && !!myStage}
                            >
                                <option value="الكل">كل المراحل</option>
                                {Object.keys(STAGE_CLASS_MAP).map(stage => (
                                    <option key={stage} value={stage}>{stage}</option>
                                ))}
                            </select>

                            <select
                                value={effectiveClassTab1}
                                onChange={e => setSelectedClassTab1(e.target.value)}
                                className="w-full sm:w-48 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                                disabled={effectiveStageTab1 === 'الكل' || ((isClassServant || isStageServant) && myClasses.length <= 1)}
                            >
                                {(isGeneralAdmin || myClasses.length > 1) && <option value="الكل">كل الفصول</option>}
                                {classDropdownOptions.map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {studentsLoading ? (
                        <div className="py-20 text-center space-y-4">
                            <div className="w-12 h-12 border-4 border-slate-200 border-t-amber-600 rounded-full animate-spin mx-auto"></div>
                            <p className="text-xl font-bold text-slate-400 dark:text-slate-500">جاري تحميل قائمة المخدومين...</p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {filteredStudentsTab1.map(student => {
                                const safeClassId = getSafeClassId(student.assignedClass);
                                const consecutiveGiftEnabled = !!attendanceConfigs[safeClassId]?.consecutiveGiftEnabled;
                                return (
                                    <StudentRow
                                        key={student.id}
                                        student={student}
                                        addPoints={addPoints}
                                        markAttendance={markAttendance}
                                        markLiturgy={markLiturgy}
                                        deleteStudent={handleDeleteStudent}
                                        openAttendanceModal={setAttendanceModalStudentId}
                                        resetPassword={resetPassword}
                                        shortcuts={getShortcutsForClass(student.assignedClass)}
                                        addShortcut={(val) => addShortcutForClass(student.assignedClass, val)}
                                        removeShortcut={(val) => removeShortcutForClass(student.assignedClass, val)}
                                        consecutiveGiftEnabled={consecutiveGiftEnabled}
                                        claimGift={claimGift}
                                        isBonus={false}
                                        storeVisible={isStoreVisibleForStudent(student, storeConfigs)}
                                        activeAttendanceDate={activeAttendanceDate}
                                        profileBasePath="servant"
                                    />
                                );
                            })}
                            {filteredStudentsTab1.length === 0 && (
                                <div className="py-16 text-center text-slate-400">
                                    لا يوجد مخدومين يتطابقون مع خيارات البحث والتصفية.
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {!isCurrentTabLocked && activeTab === 'bonus' && (
                <>
                    <div className="relative mb-8">
                        <input
                            type="text"
                            placeholder="بحث بالاسم أو الكود..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full p-4 pr-12 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold transition-colors duration-300"
                        />
                        <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 mb-8 items-center bg-white dark:bg-[#1e293b] p-4 rounded-xl border border-slate-200 dark:border-slate-800 transition-colors duration-300">
                        <span className="font-bold text-slate-600 dark:text-slate-400">تصفية حسب:</span>
                        <div className="flex gap-3 flex-wrap flex-1">
                            <select
                                value={effectiveStageTab1}
                                onChange={e => { setSelectedStageTab1(e.target.value); setSelectedClassTab1('الكل'); }}
                                className="w-full sm:w-44 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                                disabled={(isStageServant || isClassServant) && !!myStage}
                            >
                                <option value="الكل">كل المراحل</option>
                                {Object.keys(STAGE_CLASS_MAP).map(stage => (
                                    <option key={stage} value={stage}>{stage}</option>
                                ))}
                            </select>

                            <select
                                value={effectiveClassTab1}
                                onChange={e => setSelectedClassTab1(e.target.value)}
                                className="w-full sm:w-48 p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                                disabled={effectiveStageTab1 === 'الكل' || ((isClassServant || isStageServant) && myClasses.length <= 1)}
                            >
                                {(isGeneralAdmin || myClasses.length > 1) && <option value="الكل">كل الفصول</option>}
                                {classDropdownOptions.map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {studentsLoading ? (
                        <div className="py-20 text-center space-y-4">
                            <div className="w-12 h-12 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mx-auto"></div>
                            <p className="text-xl font-bold text-slate-400 dark:text-slate-500">جاري تحميل قائمة المخدومين...</p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {filteredStudentsTab1.map(student => {
                                const safeClassId = getSafeClassId(student.assignedClass);
                                const consecutiveGiftEnabled = !!attendanceConfigs[safeClassId]?.consecutiveGiftEnabled;
                                return (
                                    <StudentRow
                                        key={student.id}
                                        student={student}
                                        addPoints={addPoints}
                                        markAttendance={markAttendance}
                                        markLiturgy={markLiturgy}
                                        deleteStudent={handleDeleteStudent}
                                        openAttendanceModal={setAttendanceModalStudentId}
                                        resetPassword={resetPassword}
                                        shortcuts={getShortcutsForClass(student.assignedClass)}
                                        addShortcut={(val) => addShortcutForClass(student.assignedClass, val)}
                                        removeShortcut={(val) => removeShortcutForClass(student.assignedClass, val)}
                                        consecutiveGiftEnabled={consecutiveGiftEnabled}
                                        claimGift={claimGift}
                                        isBonus={true}
                                        storeVisible={isStoreVisibleForStudent(student, storeConfigs)}
                                        profileBasePath="servant"
                                    />
                                );
                            })}
                            {filteredStudentsTab1.length === 0 && (
                                <div className="py-20 text-center bg-white dark:bg-[#1e293b] rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 transition-colors duration-300">
                                    <Search size={64} className="mx-auto text-slate-200 dark:text-slate-700 mb-4" />
                                    <p className="text-xl font-bold text-slate-400 dark:text-slate-500">لا يوجد مخدومين بهذا الاسم أو الكود في نطاقك</p>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {!isCurrentTabLocked && activeTab === 'directory' && (
                <div className="space-y-6 animate-in fade-in duration-300">
                    <div className="flex flex-col lg:flex-row gap-4 items-center justify-between print:hidden">
                        <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto flex-grow max-w-5xl">
                            <div className="relative w-full max-w-md">
                                <input
                                    type="text"
                                    placeholder="ابحث عن مخدوم بالاسم أو الكود..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="w-full p-3 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold transition-colors duration-300"
                                />
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                            </div>

                            <select
                                value={effectiveStageTab2}
                                onChange={e => { setSelectedStageTab2(e.target.value); setSelectedClassTab2('الكل'); }}
                                className="w-full sm:w-44 p-3 bg-white dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                                disabled={(isStageServant || isClassServant) && !!myStage}
                            >
                                <option value="الكل">كل المراحل</option>
                                {Object.keys(STAGE_CLASS_MAP).map(stage => (
                                    <option key={stage} value={stage}>{stage}</option>
                                ))}
                            </select>

                            <select
                                value={effectiveClassTab2}
                                onChange={e => setSelectedClassTab2(e.target.value)}
                                className="w-full sm:w-48 p-3 bg-white dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                                disabled={effectiveStageTab2 === 'الكل' || ((isClassServant || isStageServant) && myClasses.length <= 1)}
                            >
                                {(isGeneralAdmin || myClasses.length > 1) && <option value="الكل">كل الفصول</option>}
                                {classDropdownOptionsTab2.map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>

                            <button
                                onClick={handleToggleAddForm}
                                className={`px-5 py-3 font-bold rounded-xl shadow-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${showAddForm ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-lg' : 'bg-blue-600 hover:bg-blue-700 text-white shadow-lg'}`}
                            >
                                <UserPlus size={20} />
                                <span>{showAddForm ? 'إلغاء الإضافة' : 'إضافة مخدوم جديد'}</span>
                            </button>
                        </div>

                        <div className="flex items-center gap-3 whitespace-nowrap">
                            {filteredStudentsTab2.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => exportStudentsToExcel(filteredStudentsTab2, effectiveClassTab2)}
                                    className="px-4 py-2.5 bg-emerald-600 dark:bg-emerald-700 hover:bg-emerald-500 text-white font-bold rounded-xl shadow transition-all flex items-center gap-2 cursor-pointer border-none"
                                    title="تصدير كشف المخدومين لإكسيل"
                                >
                                    <FileSpreadsheet size={18} />
                                    <span>تصدير لإكسيل</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => window.print()}
                                className="px-4 py-2.5 bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-white font-bold rounded-xl shadow transition-all flex items-center gap-2 cursor-pointer border-none"
                            >
                                <Printer size={18} />
                                <span>طباعة الكشف</span>
                            </button>

                            <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                                إجمالي: {filteredStudentsTab2.length} مخدوم
                            </span>
                        </div>
                    </div>

                    <div className="hidden print:flex mb-6 border-b-2 border-slate-800 dark:border-slate-700 pb-3 justify-between items-center w-full">
                        <div>
                            <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-normal">
                                كشف المخدومين - مدرسة الأحد
                            </h2>
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-400">
                                {effectiveStageTab2 !== 'الكل' && `المرحلة: ${effectiveStageTab2}`}
                                {effectiveClassTab2 !== 'الكل' && ` - الفصل: ${effectiveClassTab2}`}
                            </p>
                        </div>
                        <div className="text-left">
                            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">العدد الإجمالي</div>
                            <div className="text-xl font-black text-slate-800 dark:text-slate-200">{filteredStudentsTab2.length} مخدوم</div>
                        </div>
                    </div>

                    {showAddForm && (
                        <div className="bg-white dark:bg-[#1e293b] p-6 rounded-xl border border-slate-200 dark:border-slate-800 mb-8 transition-colors duration-300">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                                <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100">إضافة مخدوم جديد</h2>

                                <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl gap-1 border border-slate-200/50 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAddMode('single');
                                            setBulkStudents([]);
                                        }}
                                        className={`py-2 px-4 rounded-lg font-bold text-xs transition-all cursor-pointer ${addMode === 'single' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                                    >
                                        إضافة فردية
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAddMode('bulk')}
                                        className={`py-2 px-4 rounded-lg font-bold text-xs transition-all cursor-pointer ${addMode === 'bulk' ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                                    >
                                        إضافة دفعة واحدة 📊
                                    </button>
                                </div>
                            </div>

                            {addMode === 'single' ? (
                                <form onSubmit={handleAddStudent}>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">الاسم</label>
                                            <input className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300" value={newStudent.name} onChange={e => setNewStudent({ ...newStudent, name: e.target.value })} required />
                                        </div>

                                        <div className="md:col-span-1">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">المرحلة الدراسية</label>
                                            <select
                                                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                                                value={newStudent.schoolGrade}
                                                onChange={e => handleStageChange(e.target.value)}
                                                disabled={(isStageServant || isClassServant) && !!myStage}
                                                required
                                            >
                                                <option value="">اختر المرحلة</option>
                                                <option value="ابتدائي">ابتدائي</option>
                                                <option value="اعدادي">اعدادي</option>
                                                <option value="ثانوي">ثانوي</option>
                                            </select>
                                        </div>

                                        <div className="md:col-span-1">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">الكود (تقديري تلقائي)</label>
                                            <input dir="ltr" className="w-full p-3 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg font-bold text-slate-400 dark:text-slate-500 cursor-not-allowed text-left" value={newStudent.code} disabled={true} required />
                                        </div>

                                        <div className="md:col-span-1">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">كلمة المرور (تقديري تلقائي)</label>
                                            <input dir="ltr" className="w-full p-3 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg font-bold text-slate-400 dark:text-slate-500 cursor-not-allowed text-left" value={newStudent.password} disabled={true} required />
                                        </div>

                                        <div className="md:col-span-1">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">الفصل (للتوزيع)</label>
                                            <select
                                                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
                                                value={newStudent.assignedClass}
                                                onChange={e => setNewStudent({ ...newStudent, assignedClass: e.target.value })}
                                                disabled={!newStudent.schoolGrade || ((isClassServant || isStageServant) && myClasses.length <= 1)}
                                                required
                                            >
                                                {!newStudent.schoolGrade ? (
                                                    <option value="" disabled>اختر المرحلة الدراسية أولاً</option>
                                                ) : (
                                                    <>
                                                        {(!(isClassServant || isStageServant) || myClasses.length > 1) && (
                                                            <option value="">اختر الفصل</option>
                                                        )}
                                                        {(isClassServant || isStageServant)
                                                            ? myClasses.map(cls => <option key={cls} value={cls}>{cls}</option>)
                                                            : (STAGE_CLASS_MAP[newStudent.schoolGrade] || []).map(cls => <option key={cls} value={cls}>{cls}</option>)}
                                                    </>
                                                )}
                                            </select>
                                        </div>

                                        <div className="md:col-span-2 space-y-4">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400">أرقام التليفون</label>
                                            {newStudent.phones.map((phone, idx) => (
                                                <div key={idx} className="flex gap-2 animate-in slide-in-from-right-2 duration-200">
                                                    <input
                                                        className="flex-1 p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300"
                                                        value={phone}
                                                        onChange={e => {
                                                            const newPhones = [...newStudent.phones];
                                                            newPhones[idx] = e.target.value;
                                                            setNewStudent({ ...newStudent, phones: newPhones });
                                                        }}
                                                        placeholder="012XXXXXXXX"
                                                    />
                                                    {idx === newStudent.phones.length - 1 ? (
                                                        <button type="button" onClick={() => setNewStudent({ ...newStudent, phones: [...newStudent.phones, ''] })} className="p-3 bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-lg"><Plus size={20} /></button>
                                                    ) : (
                                                        <button type="button" onClick={() => {
                                                            setNewStudent({ ...newStudent, phones: newStudent.phones.filter((_, i) => i !== idx) });
                                                        }} className="p-3 bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg"><X size={20} /></button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>

                                        <div className="md:col-span-2 space-y-4">
                                            <div className="flex justify-between items-center">
                                                <label className="block text-sm font-bold text-slate-600 dark:text-slate-400">أرقام أولياء الأمور (Parents Contacts)</label>
                                                <button
                                                    type="button"
                                                    onClick={() => setNewStudent({
                                                        ...newStudent,
                                                        parentsContacts: [...(newStudent.parentsContacts || []), { name: '', phone: '', relation: 'father' }]
                                                    })}
                                                    className="text-xs bg-blue-100 hover:bg-blue-200 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 font-bold px-3 py-1.5 rounded-lg border-none cursor-pointer flex items-center gap-1"
                                                >
                                                    <Plus size={14} />
                                                    <span>إضافة ولي أمر</span>
                                                </button>
                                            </div>

                                            {(newStudent.parentsContacts || []).map((contact, idx) => (
                                                <div key={idx} className="flex flex-col sm:flex-row gap-2 items-center bg-slate-50/50 dark:bg-[#0f172a]/20 p-3 rounded-xl border border-slate-200/50 dark:border-slate-800/60 animate-in slide-in-from-right-2 duration-200">
                                                    <select
                                                        value={contact.relation}
                                                        onChange={e => {
                                                            const updated = [...newStudent.parentsContacts];
                                                            updated[idx] = { ...updated[idx], relation: e.target.value };
                                                            setNewStudent({ ...newStudent, parentsContacts: updated });
                                                        }}
                                                        className="w-full sm:w-32 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300"
                                                    >
                                                        <option value="father">أب</option>
                                                        <option value="mother">أم</option>
                                                        <option value="other">غيره</option>
                                                    </select>
                                                    <input
                                                        type="text"
                                                        placeholder="الاسم"
                                                        value={contact.name}
                                                        onChange={e => {
                                                            const updated = [...newStudent.parentsContacts];
                                                            updated[idx] = { ...updated[idx], name: e.target.value };
                                                            setNewStudent({ ...newStudent, parentsContacts: updated });
                                                        }}
                                                        className="flex-1 w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300"
                                                    />
                                                    <input
                                                        type="tel"
                                                        placeholder="رقم الهاتف"
                                                        value={contact.phone}
                                                        onChange={e => {
                                                            const updated = [...newStudent.parentsContacts];
                                                            updated[idx] = { ...updated[idx], phone: e.target.value };
                                                            setNewStudent({ ...newStudent, parentsContacts: updated });
                                                        }}
                                                        dir="ltr"
                                                        className="flex-1 w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setNewStudent({ ...newStudent, parentsContacts: newStudent.parentsContacts.filter((_, i) => i !== idx) });
                                                        }}
                                                        className="p-3 bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg border-none cursor-pointer hover:bg-rose-200 dark:hover:bg-rose-900"
                                                    >
                                                        <X size={20} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="md:col-span-2 space-y-4">
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400">العناوين</label>
                                            {newStudent.addresses.map((address, idx) => (
                                                <div key={idx} className="flex gap-2 animate-in slide-in-from-right-2 duration-200">
                                                    <input
                                                        className="flex-1 p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300"
                                                        value={address}
                                                        onChange={e => {
                                                            const newAddresses = [...newStudent.addresses];
                                                            newAddresses[idx] = e.target.value;
                                                            setNewStudent({ ...newStudent, addresses: newAddresses });
                                                        }}
                                                        placeholder="المنطقة، الشارع، رقم الشقة..."
                                                    />
                                                    {idx === newStudent.addresses.length - 1 ? (
                                                        <button type="button" onClick={() => setNewStudent({ ...newStudent, addresses: [...newStudent.addresses, ''] })} className="p-3 bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-lg"><Plus size={20} /></button>
                                                    ) : (
                                                        <button type="button" onClick={() => {
                                                            setNewStudent({ ...newStudent, addresses: newStudent.addresses.filter((_, i) => i !== idx) });
                                                        }} className="p-3 bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg"><X size={20} /></button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">أب الاعتراف</label>
                                            <input className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 transition-colors duration-300" value={newStudent.fatherOfConfession} onChange={e => setNewStudent({ ...newStudent, fatherOfConfession: e.target.value })} placeholder="قدس أبونا..." />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-600 dark:text-slate-400 mb-2">تاريخ الميلاد</label>
                                            <input type="date" className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-900 dark:text-slate-100 text-right transition-colors duration-300" value={newStudent.birthDate} onChange={e => setNewStudent({ ...newStudent, birthDate: e.target.value })} />
                                        </div>

                                        <button type="submit" disabled={isAdding} className="md:col-span-2 bg-blue-600 dark:bg-blue-700 dark:hover:bg-blue-600 text-white py-4 rounded-lg font-bold hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 transition-all mt-2">
                                            {isAdding ? 'جاري الحفظ...' : 'حفظ البيانات'}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <div className="space-y-6">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 bg-slate-50/50 dark:bg-[#0f172a]/20 p-5 rounded-2xl border border-slate-200/50 dark:border-slate-800/60">
                                        <div className="space-y-2">
                                            <label className="block text-sm font-bold text-slate-700 dark:text-white">
                                                المرحلة المستهدفة 🏫 <span className="text-rose-500 font-bold">*</span>
                                            </label>
                                            <select
                                                value={effectiveBulkTargetStage}
                                                onChange={e => {
                                                    setBulkTargetStage(e.target.value);
                                                    setBulkTargetClass('');
                                                    setBulkStudents([]);
                                                    setMappingStep('upload');
                                                }}
                                                disabled={!isGeneralAdmin}
                                                className="w-full p-3 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70 disabled:cursor-not-allowed transition-all text-sm"
                                            >
                                                <option value="">اختر المرحلة</option>
                                                <option value="ابتدائي">ابتدائي</option>
                                                <option value="اعدادي">اعدادي</option>
                                                <option value="ثانوي">ثانوي</option>
                                            </select>
                                        </div>

                                        <div className="space-y-2">
                                            <label className="block text-sm font-bold text-slate-700 dark:text-white">
                                                الفصل المستهدف 🎯 <span className="text-rose-500 font-bold">*</span>
                                            </label>
                                            <select
                                                value={effectiveBulkTargetClass}
                                                onChange={e => {
                                                    setBulkTargetClass(e.target.value);
                                                    setBulkStudents([]);
                                                    setMappingStep('upload');
                                                }}
                                                disabled={!effectiveBulkTargetStage || (!isGeneralAdmin && myClasses.length <= 1)}
                                                className="w-full p-3 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70 disabled:cursor-not-allowed transition-all text-sm"
                                            >
                                                <option value="">اختر الفصل</option>
                                                {effectiveBulkTargetStage && (
                                                    !isGeneralAdmin ? (
                                                        myClasses.map(cls => (
                                                            <option key={cls} value={cls}>{cls}</option>
                                                        ))
                                                    ) : (
                                                        (STAGE_CLASS_MAP[effectiveBulkTargetStage] || []).map(cls => (
                                                            <option key={cls} value={cls}>{cls}</option>
                                                        ))
                                                    )
                                                )}
                                            </select>
                                        </div>
                                    </div>

                                    {mappingStep === 'upload' && (
                                        <div className="space-y-4 animate-in fade-in duration-300">
                                            <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                                                رفع وقراءة ملف إكسيل 📤
                                            </h3>
                                            <div className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors relative bg-slate-50/20 dark:bg-[#0f172a]/10 ${
                                                (!effectiveBulkTargetStage || !effectiveBulkTargetClass)
                                                    ? 'border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-50'
                                                    : 'border-slate-300 dark:border-slate-800 hover:border-blue-500 cursor-pointer'
                                            }`}>
                                                <input
                                                    type="file"
                                                    accept=".xlsx, .xls"
                                                    onChange={handleExcelUpload}
                                                    disabled={!effectiveBulkTargetStage || !effectiveBulkTargetClass}
                                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                                                />
                                                <div className="space-y-2 py-4">
                                                    <div className="text-4xl">📊</div>
                                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                                                        {!effectiveBulkTargetStage || !effectiveBulkTargetClass
                                                            ? 'الرجاء اختيار المرحلة والفصل لتفعيل الرفع ⚠️'
                                                            : (isParsing ? 'جاري قراءة وتحليل الملف...' : 'اضغط هنا أو اسحب ملف إكسيل لرفعه')}
                                                    </p>
                                                    <p className="text-xs text-slate-400">
                                                        الصيغ المتاحة: Excel (.xlsx, .xls) - يتم تقسيم الدفعات تلقائياً لكل 200 مخدوم
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {mappingStep === 'map' && (
                                        <div className="bg-slate-50 dark:bg-[#0f172a]/30 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6 animate-in fade-in duration-300">
                                            <div className="flex justify-between items-center pb-3 border-b border-slate-200 dark:border-slate-800">
                                                <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                                                    ربط أعمدة الإكسيل بالحقول ⚙️
                                                </h3>
                                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                                    تم العثور على {excelHeaders.length} أعمدة في الملف
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                <div className="space-y-4">
                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            اسم المخدوم <span className="text-rose-500 font-bold">*</span>
                                                        </label>
                                                        <select
                                                            value={fieldMappings.name}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, name: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود الاسم</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            تاريخ الميلاد (اختياري)
                                                        </label>
                                                        <select
                                                            value={fieldMappings.birthDate}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, birthDate: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود تاريخ الميلاد</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>
                                                </div>

                                                <div className="space-y-4">
                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            أب الاعتراف (اختياري)
                                                        </label>
                                                        <select
                                                            value={fieldMappings.fatherOfConfession}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, fatherOfConfession: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود أب الاعتراف</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            أرقام التليفون (اختياري)
                                                        </label>
                                                        <select
                                                            value={fieldMappings.phone}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, phone: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود رقم الهاتف</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            رقم تليفون الأب (اختياري)
                                                        </label>
                                                        <select
                                                            value={fieldMappings.fatherPhone}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, fatherPhone: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود رقم الأب</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                                            رقم تليفون الأم (اختياري)
                                                        </label>
                                                        <select
                                                            value={fieldMappings.motherPhone}
                                                            onChange={e => setFieldMappings({ ...fieldMappings, motherPhone: e.target.value })}
                                                            className="w-full p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                        >
                                                            <option value="">اختر عمود رقم الأم</option>
                                                            {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                        </select>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="bg-slate-100/60 dark:bg-[#0f172a]/40 p-4 rounded-xl border border-slate-200/60 dark:border-slate-800/80 space-y-3">
                                                <div className="flex justify-between items-center">
                                                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        العنوان بالتفصيل (العواميد المدمجة بالترتيب 🔗)
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={() => setFieldMappings({
                                                            ...fieldMappings,
                                                            addressColumns: [...fieldMappings.addressColumns, '']
                                                        })}
                                                        className="text-xs bg-blue-100 hover:bg-blue-200 text-blue-700 dark:bg-blue-950/30 dark:hover:bg-blue-950 dark:text-blue-400 font-bold px-3 py-1.5 rounded-lg border-none cursor-pointer flex items-center gap-1"
                                                    >
                                                        <Plus size={12} />
                                                        <span>إضافة عمود للدمج</span>
                                                    </button>
                                                </div>

                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">
                                                    يمكنك اختيار أكثر من عمود من الإكسيل لدمجهم معاً (مثل المنطقة واسم الشارع). سيتم دمجهم تلقائياً ويفصل بينهم شرطة ومسافات (-) بالترتيب الموضح أدناه.
                                                </p>

                                                <div className="space-y-2">
                                                    {fieldMappings.addressColumns.map((col, idx) => (
                                                        <div key={idx} className="flex gap-2 items-center animate-in slide-in-from-right-1 duration-150">
                                                            <span className="text-[10px] font-mono text-slate-400 font-bold w-4 text-center">
                                                                {idx + 1}
                                                            </span>
                                                            <select
                                                                value={col}
                                                                onChange={e => {
                                                                    const updated = [...fieldMappings.addressColumns];
                                                                    updated[idx] = e.target.value;
                                                                    setFieldMappings({ ...fieldMappings, addressColumns: updated });
                                                                }}
                                                                className="flex-1 p-2.5 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-semibold outline-none focus:ring-2 focus:ring-blue-500 text-xs"
                                                            >
                                                                <option value="">اختر عمود للدمج</option>
                                                                {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                                                            </select>
                                                            <button
                                                                type="button"
                                                                disabled={fieldMappings.addressColumns.length === 1}
                                                                onClick={() => {
                                                                    const updated = fieldMappings.addressColumns.filter((_, i) => i !== idx);
                                                                    setFieldMappings({ ...fieldMappings, addressColumns: updated });
                                                                }}
                                                                className="p-2.5 bg-rose-100 hover:bg-rose-200 text-rose-700 dark:bg-rose-950/30 dark:hover:bg-rose-950 dark:text-rose-400 rounded-xl border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                            >
                                                                <X size={16} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="flex gap-3 justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
                                                <button
                                                    type="button"
                                                    onClick={() => setMappingStep('upload')}
                                                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-all border-none cursor-pointer"
                                                >
                                                    الرجوع للرفع ⬅️
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleExtractData}
                                                    disabled={!fieldMappings.name}
                                                    className={`px-5 py-2.5 font-bold rounded-xl shadow text-xs transition-all border-none cursor-pointer text-white ${
                                                        fieldMappings.name
                                                            ? 'bg-blue-600 hover:bg-blue-700'
                                                            : 'bg-slate-300 dark:bg-slate-800 text-slate-400 cursor-not-allowed shadow-none'
                                                    }`}
                                                >
                                                    استخراج البيانات والمعاينة 📊
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {mappingStep === 'preview' && bulkStudents.length > 0 && (
                                        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800 animate-in fade-in duration-300">
                                            <div className="flex flex-wrap items-center justify-between gap-4">
                                                <div className="flex items-center gap-4 text-sm font-bold">
                                                    <span className="text-slate-600 dark:text-slate-400">
                                                        إجمالي المقروء: <strong className="text-blue-600 dark:text-blue-400">{bulkStudents.length}</strong>
                                                    </span>
                                                    <span className="text-emerald-600 dark:text-emerald-400">
                                                        جاهز للحفظ: <strong>{bulkStudents.filter(s => s.isValid).length}</strong>
                                                    </span>
                                                    <span className="text-rose-600 dark:text-rose-400 font-bold">
                                                        بها أخطاء: <strong>{bulkStudents.filter(s => !s.isValid).length}</strong>
                                                    </span>
                                                </div>

                                                <div className="flex gap-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => setMappingStep('map')}
                                                        className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold rounded-xl text-xs transition-all border-none cursor-pointer"
                                                    >
                                                        تعديل الربط ⚙️
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleConfirmImport}
                                                        disabled={isAdding || bulkStudents.filter(s => s.isValid).length === 0}
                                                        className={`px-5 py-2.5 font-bold rounded-xl shadow-md text-xs transition-all flex items-center gap-2 border-none cursor-pointer text-white ${
                                                            bulkStudents.filter(s => s.isValid).length > 0
                                                                ? 'bg-blue-600 hover:bg-blue-700 active:scale-95'
                                                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                                                        }`}
                                                    >
                                                        <Plus size={16} />
                                                        <span>
                                                            {isAdding ? 'جاري الحفظ...' : `تأكيد حفظ الدفعة (${bulkStudents.filter(s => s.isValid).length})`}
                                                        </span>
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="overflow-x-auto bg-slate-50 dark:bg-[#0f172a]/20 rounded-2xl border border-slate-100 dark:border-slate-800/80 max-h-[300px]">
                                                <table className="w-full text-right border-collapse text-xs">
                                                    <thead>
                                                        <tr className="bg-slate-100 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                                                            <th className="p-3 w-10 text-center">م</th>
                                                            <th className="p-3">الاسم</th>
                                                            <th className="p-3">العنوان بالتفصيل</th>
                                                            <th className="p-3">تاريخ الميلاد</th>
                                                            <th className="p-3">أب الاعتراف</th>
                                                            <th className="p-3">أرقام التليفون</th>
                                                            <th className="p-3 text-center">حالة التحقق</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {bulkStudents.map((student, idx) => (
                                                            <tr key={idx} className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-white dark:hover:bg-slate-800/30 transition-colors">
                                                                <td className="p-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                                                                <td className="p-3 font-bold text-slate-900 dark:text-white">{student.name}</td>
                                                                <td className="p-3 text-slate-600 dark:text-slate-400">{student.address || '—'}</td>
                                                                <td className="p-3 text-slate-600 dark:text-slate-400 font-mono">{student.birthDate || '—'}</td>
                                                                <td className="p-3 text-slate-600 dark:text-slate-400">{student.fatherOfConfession || '—'}</td>
                                                                <td className="p-3 text-slate-600 dark:text-slate-400 font-mono">
                                                                    {student.phones && student.phones.length > 0 ? student.phones.join(' / ') : '—'}
                                                                </td>
                                                                <td className="p-3 text-center">
                                                                    {student.isValid ? (
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/20 shadow-sm text-[10px]">
                                                                            جاهز ✅
                                                                        </span>
                                                                    ) : (
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/20 shadow-sm text-[10px]" title={student.errorMsg}>
                                                                            ⚠️ {student.errorMsg}
                                                                        </span>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="overflow-x-auto bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors duration-300">
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="bg-slate-100 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                                    <th className="p-3">كود المخدوم</th>
                                    <th className="p-3">اسم المخدوم</th>
                                    <th className="p-3">المرحلة</th>
                                    <th className="p-3">الفصل</th>
                                    <th className="p-3">أرقام التليفون</th>
                                    <th className="p-3">العناوين</th>
                                    <th className="p-3">عدد الصفات</th>
                                    <th className="p-3 text-center">اعتراف هذا الشهر</th>
                                    <th className="p-3 text-center">حضور القداس</th>
                                    <th className="p-3 text-center">حضور الخدمة</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredStudentsTab2.map(student => {
                                    const today = new Date();
                                    const monthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
                                    const hasConfessed = student.confessions?.[monthKey]?.status === true;
                                    return (
                                        <tr key={student.id} className="border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                            <td className="p-4 font-mono font-bold text-slate-500 dark:text-slate-400">#{student.code}</td>
                                            <td className="p-4 font-bold">
                                                <Link to={`/servant/student/${student.id}`} className="text-blue-500 hover:underline hover:text-blue-600 transition-colors">{student.name}</Link>
                                            </td>
                                            <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">{student.schoolGrade || '—'}</td>
                                            <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">{student.assignedClass || '—'}</td>
                                            <td className="p-4 text-sm font-medium text-slate-600 dark:text-slate-400">{student.phones && student.phones.filter(Boolean).length > 0 ? student.phones.filter(Boolean).join('، ') : '—'}</td>
                                            <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{student.addresses && student.addresses.filter(Boolean).length > 0 ? student.addresses.filter(Boolean).join('، ') : '—'}</td>
                                            <td className="p-4 text-sm text-slate-600 dark:text-slate-400">
                                                <div className="flex flex-col gap-1">
                                                    <div><span className="font-bold text-amber-600 dark:text-amber-400">الصفات:</span> {student.points || 0}</div>
                                                    {student.notes && <div className="text-slate-400 dark:text-slate-500 text-xs">{student.notes}</div>}
                                                </div>
                                            </td>
                                            <td className="p-4 text-center">
                                                <span className={`text-[11px] font-black px-2.5 py-1 rounded-full border ${
                                                    hasConfessed
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/80'
                                                    : 'bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/30'
                                                }`}>
                                                    {hasConfessed ? '✅ اعترف' : '❌ لم يعترف'}
                                                </span>
                                            </td>
                                            <td className="p-4 text-center font-bold text-purple-600 dark:text-purple-400">{student.liturgyAttendance ? student.liturgyAttendance.length : 0} قداس</td>
                                            <td className="p-4 text-center font-bold text-emerald-600 dark:text-emerald-400">{student.attendance ? student.attendance.length : 0} جمعة</td>
                                        </tr>
                                    );
                                })}
                                {filteredStudentsTab2.length === 0 && (
                                    <tr>
                                        <td colSpan="10" className="p-8 text-center text-slate-400 dark:text-slate-500 font-bold">لا توجد نتائج مطابقة للبحث في نطاق مرحلتك المعزولة</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {!isCurrentTabLocked && activeTab === 'print_cards' && (
                <PrintCardsTab
                    selectedStagePrint={effectiveStagePrint}
                    setSelectedStagePrint={setSelectedStagePrint}
                    selectedClassPrint={effectiveClassPrint}
                    setSelectedClassPrint={setSelectedClassPrint}
                    selectedStudentsPrint={selectedStudentsPrint}
                    setSelectedStudentsPrint={setSelectedStudentsPrint}
                    isGeneralAdmin={isGeneralAdmin}
                    allowedStages={(isStageServant || isClassServant) && myStage ? [myStage] : Object.keys(STAGE_CLASS_MAP)}
                    allowedClasses={isGeneralAdmin ? null : myClasses}
                    handleBulkPrint={handleBulkPrint}
                    isAllPrintSelected={isAllPrintSelected}
                    handleToggleSelectAllPrint={handleToggleSelectAllPrint}
                    sortedStudentsPrint={sortedStudentsPrint}
                    handleToggleSelectStudentPrint={handleToggleSelectStudentPrint}
                    profileBasePath="servant"
                />
            )}

            {attendanceModalStudentId && (
                <div className="fixed inset-0 z-[200] bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl p-6 md:p-8 border border-slate-100 dark:border-slate-800 animate-in zoom-in-95 duration-200 transition-colors duration-300">
                        <div className="flex justify-between items-start mb-6">
                            <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100">سجل الحضور</h3>
                            <button onClick={() => setAttendanceModalStudentId(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-slate-400 dark:text-slate-500"><X size={28} /></button>
                        </div>
                        {(() => {
                            const s = students.find(x => x.id === attendanceModalStudentId);
                            if (!s || !s.attendance || s.attendance.length === 0) return (
                                <div className="py-10 text-center space-y-3">
                                    <CalendarDays size={48} className="mx-auto text-slate-200 dark:text-slate-700" />
                                    <p className="text-slate-400 dark:text-slate-500 font-bold">لا يوجد سجل حضور حالياً</p>
                                </div>
                            );
                            return (
                                <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                                    {[...s.attendance].reverse().map((d, i) => (
                                        <div key={i} className="flex justify-between items-center p-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl group hover:border-blue-200 dark:hover:border-blue-500 transition-all">
                                            <span className="font-black text-slate-700 dark:text-slate-200">{formatLocalDateLabel(d)}</span>
                                            <button onClick={() => removeAttendance(attendanceModalStudentId, d)} className="text-rose-400 dark:text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 p-2 rounded-xl transition-all opacity-100 md:opacity-0 group-hover:opacity-100"><X size={20}/></button>
                                        </div>
                                    ))}
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}

            {toast.show && (
                <div className={`fixed bottom-5 left-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-xl shadow-2xl border transition-all duration-300 animate-in fade-in slide-in-from-bottom-5 ${
                    toast.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    : toast.type === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-950/90 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                }`}>
                    {toast.type === 'error' ? (
                        <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                    ) : toast.type === 'warning' ? (
                        <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                    ) : (
                        <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0" />
                    )}
                    <span className="font-bold text-sm leading-relaxed">{toast.message}</span>
                    <button onClick={() => setToast(prev => ({ ...prev, show: false }))} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 ml-2">
                        <X size={16} />
                    </button>
                </div>
            )}

            <div className="bulk-print-container hidden">
                {students.filter(s => selectedStudentsPrint.includes(s.id)).map(student => (
                    <div key={student.id} className="bulk-card-page">
                        <div
                            className="bulk-card-inner print-card-container aspect-[85/54] bg-gradient-to-b from-blue-900 via-slate-900 to-slate-950 text-white relative overflow-hidden flex flex-col justify-between"
                            dir="rtl"
                        >
                            <div className="absolute -top-[12cqw] -right-[12cqw] w-[32cqw] h-[32cqw] bg-blue-600/15 rounded-full blur-[4.8cqw] pointer-events-none"></div>
                            <div className="absolute -bottom-[12cqw] -left-[12cqw] w-[32cqw] h-[32cqw] bg-teal-500/15 rounded-full blur-[4.8cqw] pointer-events-none"></div>
                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[38cqw] h-[38cqw] bg-amber-500/5 rounded-full blur-[6cqw] pointer-events-none"></div>

                            <div className="text-center z-10 border-b border-white/10 pb-[2.5%] mb-[1%] relative">
                                <img
                                    src="/m.png"
                                    alt="logo"
                                    className="absolute right-[2cqw] top-[42%] -translate-y-1/2 w-[11cqw] h-[11cqw] object-contain pointer-events-none"
                                />
                                <h2 className="text-[3.2cqw] font-black tracking-wide bg-gradient-to-l from-amber-400 to-yellow-300 bg-clip-text text-transparent">
                                    كنيسة السيدة العذراء مريم
                                </h2>
                                <p className="text-[2cqw] font-bold text-slate-400 uppercase tracking-widest mt-[0.5%]">
                                    خدمة مدارس الأحد
                                </p>
                            </div>

                            <div className="flex flex-1 items-center justify-between my-[2%] z-10 gap-[4.8cqw]">
                                <div className="flex flex-col items-center justify-center text-center w-1/2 space-y-[2.4cqw]">
                                    <div className="relative">
                                        <div className="w-[16cqw] h-[16cqw] bg-slate-800 rounded-full flex items-center justify-center border-[0.4cqw] border-amber-500/40 shadow-inner overflow-hidden">
                                            {student.photoUrl ? (
                                                <img src={student.photoUrl} alt={student.name} className="w-full h-full object-cover" />
                                            ) : (
                                                <User className="w-[11cqw] h-[11cqw] text-amber-500" />
                                            )}
                                        </div>
                                        <div className="absolute -bottom-[0.5cqw] -right-[0.5cqw] bg-amber-500 text-slate-950 p-[1cqw] rounded-full shadow-md flex items-center justify-center">
                                            <Award className="w-[3cqw] h-[3cqw] stroke-[3]" />
                                        </div>
                                    </div>

                                    <div className="space-y-[0.8cqw] w-full">
                                        <h3 className="text-[3.6cqw] font-black tracking-tight text-white drop-shadow-md truncate max-w-full px-[1.5cqw]">
                                            {student.name}
                                        </h3>
                                        <div className="inline-flex items-center gap-[1.2cqw] bg-slate-800/80 px-[2cqw] py-[0.4cqw] rounded-full border border-white/5">
                                            <span className="text-[1.8cqw] font-bold text-slate-400">كود المخدوم:</span>
                                            <span className="text-[2.4cqw] font-black text-amber-400 font-mono">{student.code}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex flex-col items-center gap-[2cqw] w-1/2">
                                    <div className="flex gap-[1.6cqw] w-full justify-center">
                                        <div className="bg-white/5 rounded-[1.6cqw] p-[1.5cqw] border border-white/5 text-center flex-1 min-w-0">
                                            <span className="block text-[1.6cqw] font-bold text-slate-400">الفصل</span>
                                            <span className="text-[2.2cqw] font-black text-slate-200 block truncate">{student.assignedClass || 'غير محدد'}</span>
                                        </div>
                                        <div className="bg-white/5 rounded-[1.6cqw] p-[1.5cqw] border border-white/5 text-center flex-1 min-w-0">
                                            <span className="block text-[1.6cqw] font-bold text-slate-400">المرحلة</span>
                                            <span className="text-[2.2cqw] font-black text-slate-200 block truncate">{student.schoolGrade || 'غير محدد'}</span>
                                        </div>
                                    </div>

                                    <div className="bg-white p-[2cqw] rounded-[2cqw] shadow-lg border border-amber-500/20 flex items-center justify-center">
                                        <div className="w-[19cqw] h-[19cqw] flex items-center justify-center">
                                            <QRCodeSVG
                                                value={student.id}
                                                style={{ width: '100%', height: '100%' }}
                                                level="H"
                                                includeMargin={false}
                                                fgColor="#0f172a"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="text-center z-10 border-t border-white/10 pt-[1.6cqw] flex justify-between items-center text-[1.8cqw] font-semibold text-slate-400">
                                <span>كارنيه التحضير الذكي للأنشطة</span>
                                <span className="text-amber-500/80 font-black">2026 / 2027</span>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {isPrintingBulk && (
                <style>{`
                    @media print {
                        @page {
                            size: 8.5cm 5.4cm;
                            margin: 0;
                        }
                        body.printing-bulk #root,
                        body.printing-bulk #root *:not(.bulk-print-container):not(.bulk-print-container *) {
                            position: static !important;
                            transform: none !important;
                            margin: 0 !important;
                            padding: 0 !important;
                            height: 0 !important;
                            width: 0 !important;
                            overflow: visible !important;
                            box-shadow: none !important;
                            filter: none !important;
                            backdrop-filter: none !important;
                        }
                        body.printing-bulk {
                            width: 8.5cm !important;
                            height: 5.4cm !important;
                            overflow: hidden !important;
                            background-color: transparent !important;
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                            margin: 0 !important;
                            padding: 0 !important;
                        }
                        body.printing-bulk * {
                            visibility: hidden !important;
                        }
                        body.printing-bulk .bulk-print-container,
                        body.printing-bulk .bulk-print-container * {
                            visibility: visible !important;
                        }
                        body.printing-bulk .bulk-print-container {
                            display: block !important;
                            position: absolute !important;
                            left: 0 !important;
                            top: 0 !important;
                            width: 8.5cm !important;
                            height: auto !important;
                        }
                        body.printing-bulk .bulk-card-page {
                            display: block !important;
                            width: 8.5cm !important;
                            height: 5.4cm !important;
                            page-break-after: always !important;
                            break-after: page !important;
                            position: relative !important;
                            box-sizing: border-box !important;
                            margin: 0 !important;
                            padding: 0 !important;
                        }
                        body.printing-bulk .bulk-card-inner {
                            width: 8.5cm !important;
                            height: 5.4cm !important;
                            border-radius: 0.2cm !important;
                            border: 0.03cm solid rgba(245, 158, 11, 0.3) !important;
                            box-sizing: border-box !important;
                            background: linear-gradient(to bottom, #1e3a8a, #0f172a, #020617) !important;
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                            position: relative !important;
                            overflow: hidden !important;
                            padding: 4% !important;
                            display: flex !important;
                            flex-direction: column !important;
                            justify-content: space-between !important;
                            container-type: inline-size;
                            container-name: card;
                        }
                        body.printing-bulk .bulk-card-inner h2 {
                            background: none !important;
                            -webkit-background-clip: unset !important;
                            background-clip: unset !important;
                            -webkit-text-fill-color: #fbbf24 !important;
                            color: #fbbf24 !important;
                        }
                    }
                `}</style>
            )}

            <style>{`
                .bulk-print-container {
                    display: none;
                }
            `}</style>

            <LateAttendanceDateModal
                isOpen={isLateDateModalOpen}
                onClose={() => setIsLateDateModalOpen(false)}
                onSelectDate={(fridayDateStr) => {
                    setActiveAttendanceDate(fridayDateStr);
                }}
            />

            <BulkAttendanceModal
                isOpen={isBulkAttendanceOpen}
                onClose={() => setIsBulkAttendanceOpen(false)}
                isLateMode={bulkAttendanceLateMode}
                defaultDate={activeAttendanceDate}
                students={students}
                servant={servant}
                attendanceConfigs={attendanceConfigs}
                storeConfigs={storeConfigs}
                onSuccess={(updatedList) => {
                    setStudents(updatedList);
                }}
            />
        </div>
    );
}

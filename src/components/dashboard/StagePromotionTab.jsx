import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Trash2, Loader2, CheckSquare, Search, X } from 'lucide-react';
import { db, doc, runTransaction, writeBatch } from '../../firebase';
import { normalizeArabic, getBaseCodeForStage } from '../../utils/dashboardHelpers';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../../constants';
import { logAuditEvent, AUDIT_CATEGORIES } from '../../services/auditLogger';
import { matchArabicText } from '../../utils/arabicSearch';

export default function StagePromotionTab({
    students = [],
    selectedClassPromoteCurrent,
    setSelectedClassPromoteCurrent,
    selectedClassPromoteNew,
    setSelectedClassPromoteNew,
    selectedStudentsPromote = [],
    setSelectedStudentsPromote,
    showToast,
    invalidateStudents
}) {
    const [isPromoting, setIsPromoting] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');

    // Total students in the selected class (without search filter)
    const classTotalStudents = useMemo(() => {
        if (!selectedClassPromoteCurrent) return [];
        return students.filter(s => s.assignedClass === selectedClassPromoteCurrent);
    }, [students, selectedClassPromoteCurrent]);

    // Filter students belonging to the selected current class and matching search query
    const filteredStudents = useMemo(() => {
        if (!selectedClassPromoteCurrent) return [];
        return students.filter(s => {
            if (s.assignedClass !== selectedClassPromoteCurrent) return false;
            if (searchTerm.trim()) {
                const matchName = matchArabicText(searchTerm, s.name || '');
                const matchCode = String(s.code || '').includes(searchTerm.trim());
                return matchName || matchCode;
            }
            return true;
        });
    }, [students, selectedClassPromoteCurrent, searchTerm]);

    // Check if all filtered students are selected
    const isAllSelected = filteredStudents.length > 0 && filteredStudents.every(s => selectedStudentsPromote.includes(s.id));

    const handleToggleSelectAll = () => {
        if (isAllSelected) {
            const filteredIds = filteredStudents.map(s => s.id);
            setSelectedStudentsPromote(prev => prev.filter(id => !filteredIds.includes(id)));
        } else {
            const filteredIds = filteredStudents.map(s => s.id);
            setSelectedStudentsPromote(prev => {
                const union = new Set([...prev, ...filteredIds]);
                return Array.from(union);
            });
        }
    };

    const handleSelectAllClass = () => {
        const targetIds = (searchTerm.trim() ? filteredStudents : classTotalStudents).map(s => s.id);
        setSelectedStudentsPromote(prev => {
            const union = new Set([...prev, ...targetIds]);
            return Array.from(union);
        });
    };

    const handleDeselectAll = () => {
        setSelectedStudentsPromote([]);
    };

    const handleToggleSelectStudent = (id) => {
        setSelectedStudentsPromote(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const handlePromote = async () => {
        if (selectedStudentsPromote.length === 0) {
            showToast('برجاء تحديد مخدوم واحد على الأقل للترقية ⚠️', 'warning');
            return;
        }
        if (!selectedClassPromoteNew) {
            showToast('برجاء تحديد الفصل الجديد المستهدف 🎯', 'warning');
            return;
        }
        if (selectedClassPromoteCurrent === selectedClassPromoteNew) {
            showToast('لا يمكن الترقية لنفس الفصل الحالي ⚠️', 'warning');
            return;
        }

        const newStage = Object.keys(STAGE_CLASS_MAP).find(stage =>
            STAGE_CLASS_MAP[stage].some(c => normalizeArabic(c) === normalizeArabic(selectedClassPromoteNew))
        ) || "";

        const count = selectedStudentsPromote.length;
        const confirmMsg = `تأكيد نقل وتصعيد المخدومين:
--------------------------------
• الفصل الحالي: ${selectedClassPromoteCurrent}
• الفصل الجديد: ${selectedClassPromoteNew}
• المرحلة الجديدة: ${newStage || 'غير محددة'}
• عدد المخدومين: ${count} مخدوم(ة)

هل أنت متأكد من إتمام عملية النقل والتصعيد لجميع المخدومين المحددين؟`;

        if (window.confirm(confirmMsg)) {
            setIsPromoting(true);
            try {
                // Process in chunks of 80 students to ensure we never hit Firestore transaction operation limits (max 500)
                const CHUNK_SIZE = 80;
                const studentIdsToProcess = [...selectedStudentsPromote];

                for (let i = 0; i < studentIdsToProcess.length; i += CHUNK_SIZE) {
                    const chunkIds = studentIdsToProcess.slice(i, i + CHUNK_SIZE);

                    await runTransaction(db, async (transaction) => {
                        // ── 1. ALL READS FIRST (Firestore rule: all reads must precede all writes) ──
                        const metadataRef = doc(db, 'metadata', 'students_keys');
                        const metaSnap = await transaction.get(metadataRef);
                        let metaData = metaSnap.data() || { usedCodesByStage: {} };
                        const usedCodesByStage = metaData.usedCodesByStage || {};

                        const studentDocs = [];
                        for (const id of chunkIds) {
                            const studentRef = doc(db, 'students', id);
                            const studentSnap = await transaction.get(studentRef);
                            if (studentSnap.exists()) {
                                studentDocs.push({
                                    id,
                                    ref: studentRef,
                                    data: studentSnap.data()
                                });
                            }
                        }

                        // ── 2. IN-MEMORY COMPUTATION ONLY (No reads, no writes) ──
                        const stageCodesSets = {};
                        const getCodesSet = (stageKey) => {
                            if (!stageCodesSets[stageKey]) {
                                if (!usedCodesByStage[stageKey]) {
                                    usedCodesByStage[stageKey] = [];
                                }
                                stageCodesSets[stageKey] = new Set(usedCodesByStage[stageKey].map(Number).filter(Boolean));
                            }
                            return stageCodesSets[stageKey];
                        };

                        const pendingUpdates = [];

                        for (const { ref, data } of studentDocs) {
                            const oldStage = data.schoolGrade || Object.keys(STAGE_CLASS_MAP).find(stage =>
                                STAGE_CLASS_MAP[stage].some(c => normalizeArabic(c) === normalizeArabic(data.assignedClass))
                            ) || "";
                            const oldCode = data.code;
                            const isStageChanged = Boolean(newStage && normalizeArabic(oldStage) !== normalizeArabic(newStage));

                            let finalCode = oldCode;

                            if (isStageChanged) {
                                const stageKeyNew = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(newStage)) || newStage;
                                const newCodesSet = getCodesSet(stageKeyNew);
                                const baseCodeNew = getBaseCodeForStage(newStage, Object.keys(usedCodesByStage));

                                let newCodeInt = baseCodeNew;
                                while (newCodesSet.has(newCodeInt)) {
                                    newCodeInt++;
                                }
                                finalCode = String(newCodeInt);
                                newCodesSet.add(newCodeInt);
                                usedCodesByStage[stageKeyNew].push(newCodeInt);

                                if (oldCode && oldStage) {
                                    const stageKeyOld = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(oldStage));
                                    if (stageKeyOld && usedCodesByStage[stageKeyOld]) {
                                        const oldCodeInt = Number(oldCode);
                                        usedCodesByStage[stageKeyOld] = usedCodesByStage[stageKeyOld].filter(c => Number(c) !== oldCodeInt);
                                        if (stageCodesSets[stageKeyOld]) {
                                            stageCodesSets[stageKeyOld].delete(oldCodeInt);
                                        }
                                    }
                                }
                            }

                            pendingUpdates.push({
                                ref,
                                payload: {
                                    assignedClass: selectedClassPromoteNew,
                                    schoolGrade: newStage || data.schoolGrade || '',
                                    code: finalCode,
                                    updatedAt: new Date()
                                }
                            });
                        }

                        // ── 3. ALL WRITES AFTER ALL READS ──
                        for (const update of pendingUpdates) {
                            transaction.update(update.ref, update.payload);
                        }
                        transaction.set(metadataRef, { usedCodesByStage });
                    });
                }

                if (invalidateStudents) await invalidateStudents();

                logAuditEvent({
                    action: 'تصعيد ونقل طلاب',
                    category: AUDIT_CATEGORIES.STUDENTS,
                    details: `تم تصعيد ونقل عدد (${count}) مخدوم من فصل "${selectedClassPromoteCurrent}" إلى فصل "${selectedClassPromoteNew}" (مرحلة ${newStage})`,
                    targetName: selectedClassPromoteNew
                });

                showToast(`تم تصعيد ونقل عدد (${count}) مخدوم(ة) بنجاح 🎉`, 'success');
                setSelectedStudentsPromote([]);
            } catch (err) {
                console.error("Error promoting students:", err);
                showToast('حدث خطأ أثناء عملية النقل الجماعي ❌', 'error');
            } finally {
                setIsPromoting(false);
            }
        }
    };

    const handleDelete = async () => {
        if (selectedStudentsPromote.length === 0) {
            showToast('برجاء تحديد مخدوم واحد على الأقل للحذف ⚠️', 'warning');
            return;
        }

        const count = selectedStudentsPromote.length;
        const confirmMsg = `⚠️⚠️⚠️ تحذير أمني شديد الخطورة ⚠️⚠️⚠️
--------------------------------
أنت على وشك حذف عدد (${count}) مخدوم(ة) نهائياً من النظام!
هذا الإجراء مخصص فقط للمخدومين المتخرجين (مثل الصف الثالث الثانوي) الذين ترغب في إزالتهم تماماً.

• لن تتمكن من استرجاع بيانات هؤلاء المخدومين أو سجلات حضورهم ونقاطهم بعد الحذف.
• هل أنت متأكد تماماً وبشكل قاطع من حذفهم نهائياً؟`;

        if (window.confirm(confirmMsg)) {
            setIsDeleting(true);
            try {
                const CHUNK_SIZE = 400;
                for (let i = 0; i < selectedStudentsPromote.length; i += CHUNK_SIZE) {
                    const chunkIds = selectedStudentsPromote.slice(i, i + CHUNK_SIZE);
                    const batch = writeBatch(db);
                    chunkIds.forEach(id => {
                        const studentRef = doc(db, 'students', id);
                        batch.delete(studentRef);
                    });
                    await batch.commit();
                }

                if (invalidateStudents) await invalidateStudents();

                logAuditEvent({
                    action: 'حذف جماعي للطلاب',
                    category: AUDIT_CATEGORIES.STUDENTS,
                    details: `تم حذف عدد (${count}) مخدوم نهائياً من فصل "${selectedClassPromoteCurrent}"`,
                    targetName: selectedClassPromoteCurrent
                });

                showToast(`تم حذف عدد (${count}) مخدوم(ة) بنجاح من النظام 🗑️`, 'success');
                setSelectedStudentsPromote([]);
            } catch (err) {
                console.error("Error deleting students:", err);
                showToast('حدث خطأ أثناء عملية الحذف الجماعي ❌', 'error');
            } finally {
                setIsDeleting(false);
            }
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="bg-gradient-to-l from-blue-500/10 via-indigo-500/5 to-transparent border border-blue-500/20 rounded-3xl p-6 transition-all duration-300">
                <h2 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-2 mb-2">
                    إدارة المراحل وتصعيد المخدومين 🚀
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">
                    تتيح لك هذه الأداة ترقية أو تصعيد المخدومين بشكل جماعي دفعة واحدة من فصل إلى آخر عند بدء العام الدراسي الجديد. كما تتيح إمكانية الحذف النهائي الجماعي للمخدومين المتخرجين من مرحلة الثانوي بالكامل للحفاظ على نظافة قاعدة البيانات.
                </p>
            </div>

            <div className="bg-white dark:bg-[#1e293b] p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <label className="block text-sm font-black text-slate-700 dark:text-slate-300">
                            اختر الفصل الحالي (مصدر الطلاب) 🏫
                        </label>
                        <select
                            value={selectedClassPromoteCurrent}
                            onChange={e => {
                                setSelectedClassPromoteCurrent(e.target.value);
                                setSelectedStudentsPromote([]);
                                setSearchTerm('');
                            }}
                            disabled={isPromoting || isDeleting}
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors disabled:opacity-50"
                        >
                            <option value="" className="text-slate-800 dark:text-white bg-white dark:bg-[#0f172a]">-- اختر الفصل الحالي --</option>
                            {Object.entries(STAGE_CLASS_MAP).map(([stage, classes]) => (
                                <optgroup key={stage} label={stage} className="bg-white dark:bg-[#0f172a] font-bold text-blue-600 dark:text-blue-400">
                                    {classes.map(cls => (
                                        <option key={cls} value={cls} className="text-slate-800 dark:text-white bg-white dark:bg-[#0f172a]">
                                            {cls}
                                        </option>
                                    ))}
                                </optgroup>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="block text-sm font-black text-slate-700 dark:text-slate-300">
                            اختر الفصل الجديد (الوجهة المستهدفة) 🎯
                        </label>
                        <select
                            value={selectedClassPromoteNew}
                            onChange={e => setSelectedClassPromoteNew(e.target.value)}
                            disabled={isPromoting || isDeleting}
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors disabled:opacity-50"
                        >
                            <option value="" className="text-slate-800 dark:text-white bg-white dark:bg-[#0f172a]">-- اختر الفصل الجديد --</option>
                            {Object.entries(STAGE_CLASS_MAP).map(([stage, classes]) => (
                                <optgroup key={stage} label={stage} className="bg-white dark:bg-[#0f172a] font-bold text-blue-600 dark:text-blue-400">
                                    {classes.map(cls => (
                                        <option key={cls} value={cls} className="text-slate-800 dark:text-white bg-white dark:bg-[#0f172a]">
                                            {cls}
                                        </option>
                                    ))}
                                </optgroup>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                        type="button"
                        onClick={handlePromote}
                        disabled={isPromoting || isDeleting || !selectedClassPromoteCurrent || !selectedClassPromoteNew || selectedStudentsPromote.length === 0}
                        className={`flex items-center gap-2 px-6 py-3 font-black rounded-xl shadow-md transition-all border-none text-white ${
                            !isPromoting && !isDeleting && selectedClassPromoteCurrent && selectedClassPromoteNew && selectedStudentsPromote.length > 0
                                ? 'bg-gradient-to-l from-blue-600 to-indigo-500 hover:from-blue-700 hover:to-indigo-600 active:scale-95 hover:shadow-lg cursor-pointer'
                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                        }`}
                    >
                        {isPromoting ? (
                            <>
                                <Loader2 size={18} className="animate-spin" />
                                <span>جاري نقل وتصعيد الدفعة...</span>
                            </>
                        ) : (
                            <>
                                <ArrowLeftRight size={18} />
                                <span>نقل وتصعيد دفعة ({selectedStudentsPromote.length}) مخدوم</span>
                            </>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={isPromoting || isDeleting || !selectedClassPromoteCurrent || selectedStudentsPromote.length === 0}
                        className={`flex items-center gap-2 px-6 py-3 font-black rounded-xl shadow-md transition-all border-none text-white ${
                            !isPromoting && !isDeleting && selectedClassPromoteCurrent && selectedStudentsPromote.length > 0
                                ? 'bg-red-500 hover:bg-red-600 active:scale-95 hover:shadow-lg cursor-pointer'
                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                        }`}
                    >
                        {isDeleting ? (
                            <>
                                <Loader2 size={18} className="animate-spin" />
                                <span>جاري حذف المحددين...</span>
                            </>
                        ) : (
                            <>
                                <Trash2 size={18} />
                                <span>حذف المحددين من السيستم ({selectedStudentsPromote.length}) 🗑️</span>
                            </>
                        )}
                    </button>
                </div>
            </div>

            {selectedClassPromoteCurrent ? (
                <div className="space-y-4">
                    {/* Search by Name or Code */}
                    <div className="relative">
                        <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={18} />
                        <input
                            type="text"
                            placeholder="بحث باسم المخدوم أو الكود في هذا الفصل..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            disabled={isPromoting || isDeleting}
                            className="w-full py-3.5 pr-11 pl-10 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors text-sm shadow-sm"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                                title="مسح البحث"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                        <div className="text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400">
                            {searchTerm ? (
                                <>
                                    تم العثور على <span className="text-blue-600 dark:text-blue-400 font-black">{filteredStudents.length}</span> من إجمالي <span className="text-slate-700 dark:text-slate-200 font-black">{classTotalStudents.length}</span> مخدوم(ة)
                                    {' • '}تم تحديد <span className="text-indigo-600 dark:text-indigo-400 font-black">{selectedStudentsPromote.length}</span>
                                </>
                            ) : (
                                <>
                                    تم تحديد <span className="text-blue-600 dark:text-blue-400 font-black">{selectedStudentsPromote.length}</span> من إجمالي <span className="text-slate-700 dark:text-slate-200 font-black">{classTotalStudents.length}</span> مخدوم(ة) في الفصل
                                </>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleSelectAllClass}
                                disabled={isPromoting || isDeleting || filteredStudents.length === 0 || isAllSelected}
                                className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg font-bold transition-all ${
                                    filteredStudents.length > 0 && !isAllSelected
                                        ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer'
                                        : 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800 text-slate-400'
                                }`}
                            >
                                <CheckSquare size={14} />
                                <span>
                                    {searchTerm
                                        ? `تحديد نتائج البحث (${filteredStudents.length})`
                                        : `تحديد جميع طلاب الفصل (${classTotalStudents.length})`}
                                </span>
                            </button>
                            {selectedStudentsPromote.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleDeselectAll}
                                    disabled={isPromoting || isDeleting}
                                    className="text-xs px-3 py-1.5 rounded-lg font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-all"
                                >
                                    إلغاء التحديد
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="overflow-x-auto bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors duration-300">
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="bg-slate-100 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                                    <th className="p-4 w-14 text-center">
                                        <input
                                            type="checkbox"
                                            checked={isAllSelected}
                                            onChange={handleToggleSelectAll}
                                            disabled={isPromoting || isDeleting || filteredStudents.length === 0}
                                            className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer"
                                            title="تحديد أو إلغاء تحديد الكل"
                                        />
                                    </th>
                                    <th className="p-4">كود المخدوم</th>
                                    <th className="p-4">الاسم</th>
                                    <th className="p-4">المرحلة</th>
                                    <th className="p-4">الفصل</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredStudents.map(student => {
                                    const isSelected = selectedStudentsPromote.includes(student.id);
                                    return (
                                        <tr key={student.id} className="border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                            <td className="p-4 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => handleToggleSelectStudent(student.id)}
                                                    disabled={isPromoting || isDeleting}
                                                    className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer"
                                                />
                                            </td>
                                            <td className="p-4 font-mono font-bold text-slate-500 dark:text-slate-400">
                                                #{student.code}
                                            </td>
                                            <td className="p-4 font-bold">
                                                <Link to={`/admin/student/${student.id}`} className="text-blue-500 hover:underline hover:text-blue-600 transition-colors">
                                                    {student.name}
                                                </Link>
                                            </td>
                                            <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">
                                                {student.schoolGrade || '—'}
                                            </td>
                                            <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">
                                                {student.assignedClass || '—'}
                                            </td>
                                        </tr>
                                    );
                                })}
                                {filteredStudents.length === 0 && (
                                    <tr>
                                        <td colSpan="5" className="p-10 text-center text-slate-400 dark:text-slate-500 font-bold">
                                            {searchTerm ? (
                                                <span>⚠️ لا توجد أي نتائج مطابقة للبحث "{searchTerm}" في هذا الفصل.</span>
                                            ) : (
                                                <span>⚠️ لا يوجد أي مخدومين مسجلين في هذا الفصل حالياً.</span>
                                            )}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className="bg-slate-50 dark:bg-[#0f172a]/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-12 text-center text-slate-400 dark:text-slate-500 font-bold space-y-2">
                    <div className="text-3xl">🏫</div>
                    <p>برجاء تحديد "الفصل الحالي" من القائمة المنسدلة بالأعلى لعرض قائمة المخدومين والبدء في تصعيدهم أو حذفهم.</p>
                </div>
            )}
        </div>
    );
}

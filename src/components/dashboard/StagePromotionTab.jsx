import { Link } from 'react-router-dom';
import { ArrowLeftRight, Trash2 } from 'lucide-react';
import { db, doc, collection, getDocs, query, where, runTransaction, writeBatch } from '../../firebase';
import { normalizeArabic, getBaseCodeForStage } from '../../utils/dashboardHelpers';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../../constants';
import { logAuditEvent, AUDIT_CATEGORIES } from '../../services/auditLogger';

const TX_CHUNK_SIZE = 200;
const IN_QUERY_LIMIT = 30;
const BATCH_OP_LIMIT = 400;

export default function StagePromotionTab({
    students = [],
    selectedClassPromoteCurrent,
    setSelectedClassPromoteCurrent,
    selectedClassPromoteNew,
    setSelectedClassPromoteNew,
    selectedStudentsPromote,
    setSelectedStudentsPromote,
    showToast,
    invalidateStudents
}) {
    const filteredStudents = selectedClassPromoteCurrent
        ? students.filter(s => normalizeArabic(s.assignedClass) === normalizeArabic(selectedClassPromoteCurrent))
        : [];

    const isAllSelected = filteredStudents.length > 0 && filteredStudents.every(s => selectedStudentsPromote.includes(s.id));

    const handleToggleSelectAll = () => {
        if (isAllSelected) {
            const filteredIds = filteredStudents.map(s => s.id);
            setSelectedStudentsPromote(prev => prev.filter(id => !filteredIds.includes(id)));
        } else {
            const filteredIds = filteredStudents.map(s => s.id);
            setSelectedStudentsPromote(prev => Array.from(new Set([...prev, ...filteredIds])));
        }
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
            STAGE_CLASS_MAP[stage].includes(selectedClassPromoteNew)
        ) || '';

        const count = selectedStudentsPromote.length;
        const confirmMsg = `تأكيد نقل وتصعيد المخدومين:
--------------------------------
• الفصل الحالي: ${selectedClassPromoteCurrent}
• الفصل الجديد: ${selectedClassPromoteNew}
• المرحلة الجديدة: ${newStage || 'غير محددة'}
• عدد المخدومين: ${count} مخدوم(ة)

هل أنت متأكد من إتمام عملية النقل والتصعيد لجميع المخدومين المحددين؟`;

        if (!window.confirm(confirmMsg)) return;

        try {
            const metadataRef = doc(db, 'metadata', 'students_keys');

            for (let i = 0; i < selectedStudentsPromote.length; i += TX_CHUNK_SIZE) {
                const chunkIds = selectedStudentsPromote.slice(i, i + TX_CHUNK_SIZE);

                await runTransaction(db, async (transaction) => {
                    // All reads MUST execute before any write
                    const metaSnap = await transaction.get(metadataRef);
                    const studentSnaps = await Promise.all(
                        chunkIds.map(id => transaction.get(doc(db, 'students', id)))
                    );

                    const metaData = metaSnap.data() || { usedCodesByStage: {} };
                    const usedCodesByStage = { ...(metaData.usedCodesByStage || {}) };
                    Object.keys(usedCodesByStage).forEach(k => {
                        usedCodesByStage[k] = Array.isArray(usedCodesByStage[k]) ? [...usedCodesByStage[k]] : [];
                    });

                    for (const studentSnap of studentSnaps) {
                        if (!studentSnap.exists()) continue;
                        const studentData = studentSnap.data();

                        const oldStage = studentData.schoolGrade;
                        const oldCode = studentData.code;
                        const isStageChanged = normalizeArabic(oldStage) !== normalizeArabic(newStage);

                        let finalCode = oldCode;

                        if (isStageChanged) {
                            const stageKeyNew = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(newStage)) || newStage;
                            if (!usedCodesByStage[stageKeyNew]) {
                                usedCodesByStage[stageKeyNew] = [];
                            }
                            const codesListNew = usedCodesByStage[stageKeyNew];
                            const sortedCodesNew = [...codesListNew].map(Number).filter(Boolean).sort((a, b) => a - b);
                            const baseCodeNew = getBaseCodeForStage(newStage, Object.keys(usedCodesByStage));

                            let newCodeInt = baseCodeNew;
                            while (sortedCodesNew.includes(newCodeInt)) {
                                newCodeInt++;
                            }
                            finalCode = String(newCodeInt);
                            codesListNew.push(newCodeInt);

                            if (oldCode && oldStage) {
                                const stageKeyOld = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(oldStage));
                                if (stageKeyOld && usedCodesByStage[stageKeyOld]) {
                                    const oldCodeInt = Number(oldCode);
                                    usedCodesByStage[stageKeyOld] = usedCodesByStage[stageKeyOld].filter(c => Number(c) !== oldCodeInt);
                                }
                            }
                        }

                        transaction.update(studentSnap.ref, {
                            assignedClass: selectedClassPromoteNew,
                            schoolGrade: newStage,
                            code: finalCode,
                            updatedAt: new Date()
                        });
                    }

                    transaction.set(metadataRef, { usedCodesByStage }, { merge: true });
                });
            }

            if (invalidateStudents) await invalidateStudents();
            logAuditEvent({
                action: 'تصعيد ونقل طلاب',
                category: AUDIT_CATEGORIES.STUDENTS,
                details: `تم تصعيد عدد (${count}) مخدوم من فصل "${selectedClassPromoteCurrent}" إلى فصل "${selectedClassPromoteNew}" (مرحلة ${newStage})`,
                targetName: selectedClassPromoteNew
            });
            showToast(`تم تصعيد ونقل عدد (${count}) مخدوم(ة) بنجاح 🎉`, 'success');
            setSelectedStudentsPromote([]);
        } catch (err) {
            console.error('Error promoting students:', err);
            showToast('حدث خطأ أثناء عملية النقل الجماعي ❌', 'error');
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

        if (!window.confirm(confirmMsg)) return;

        try {
            const metadataRef = doc(db, 'metadata', 'students_keys');

            // 1. Delete students and free codes from metadata/students_keys (reads before writes)
            for (let i = 0; i < selectedStudentsPromote.length; i += TX_CHUNK_SIZE) {
                const chunkIds = selectedStudentsPromote.slice(i, i + TX_CHUNK_SIZE);

                await runTransaction(db, async (transaction) => {
                    const metaSnap = await transaction.get(metadataRef);
                    const studentSnaps = await Promise.all(
                        chunkIds.map(id => transaction.get(doc(db, 'students', id)))
                    );

                    const metaData = metaSnap.exists() ? (metaSnap.data() || {}) : {};
                    const usedCodesByStage = { ...(metaData.usedCodesByStage || {}) };
                    Object.keys(usedCodesByStage).forEach(k => {
                        usedCodesByStage[k] = Array.isArray(usedCodesByStage[k]) ? [...usedCodesByStage[k]] : [];
                    });

                    for (const studentSnap of studentSnaps) {
                        if (!studentSnap.exists()) continue;
                        const studentData = studentSnap.data();
                        const schoolGrade = studentData.schoolGrade || '';
                        const codeToDelete = Number(studentData.code);

                        if (schoolGrade && codeToDelete) {
                            const stageKey = Object.keys(usedCodesByStage).find(k => normalizeArabic(k) === normalizeArabic(schoolGrade)) || schoolGrade;
                            if (usedCodesByStage[stageKey]) {
                                usedCodesByStage[stageKey] = usedCodesByStage[stageKey]
                                    .map(Number)
                                    .filter(c => c !== codeToDelete)
                                    .sort((a, b) => a - b);
                            }
                        }

                        transaction.delete(studentSnap.ref);
                    }

                    if (metaSnap.exists()) {
                        transaction.set(metadataRef, { usedCodesByStage }, { merge: true });
                    }
                });
            }

            // 2. Clean up orphaned attendance and pointsHistory documents in chunked batches
            const orphanRefs = [];
            for (let i = 0; i < selectedStudentsPromote.length; i += IN_QUERY_LIMIT) {
                const idGroup = selectedStudentsPromote.slice(i, i + IN_QUERY_LIMIT);
                const [attSnap, histSnap] = await Promise.all([
                    getDocs(query(collection(db, 'attendance'), where('studentId', 'in', idGroup))),
                    getDocs(query(collection(db, 'pointsHistory'), where('studentId', 'in', idGroup)))
                ]);
                attSnap.docs.forEach(d => orphanRefs.push(d.ref));
                histSnap.docs.forEach(d => orphanRefs.push(d.ref));
            }

            for (let i = 0; i < orphanRefs.length; i += BATCH_OP_LIMIT) {
                const batch = writeBatch(db);
                orphanRefs.slice(i, i + BATCH_OP_LIMIT).forEach(ref => batch.delete(ref));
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
            console.error('Error deleting students:', err);
            showToast('حدث خطأ أثناء عملية الحذف الجماعي ❌', 'error');
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="bg-gradient-to-l from-blue-500/10 via-indigo-500/5 to-transparent border border-blue-500/20 rounded-3xl p-6 transition-all duration-300">
                <h2 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-2 mb-2">
                    إدارة المراحل وتصعيد المخدومين 🚀
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">
                    تتيح لك هذه الأداة ترقية أو تصعيد المخدومين بشكل جماعي من فصل إلى آخر عند بدء العام الدراسي الجديد. كما تتيح إمكانية الحذف النهائي الجماعي للمخدومين المتخرجين من مرحلة الثانوي بالكامل للحفاظ على نظافة قاعدة البيانات.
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
                            }}
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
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
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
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
                        disabled={!selectedClassPromoteCurrent || !selectedClassPromoteNew || selectedStudentsPromote.length === 0}
                        className={`flex items-center gap-2 px-6 py-3 font-black rounded-xl shadow-md transition-all border-none cursor-pointer text-white ${
                            selectedClassPromoteCurrent && selectedClassPromoteNew && selectedStudentsPromote.length > 0
                                ? 'bg-gradient-to-l from-blue-600 to-indigo-500 hover:from-blue-700 hover:to-indigo-600 active:scale-95 hover:shadow-lg'
                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                        }`}
                    >
                        <ArrowLeftRight size={18} />
                        <span>نقل وتصعيد ({selectedStudentsPromote.length}) مخدوم</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={!selectedClassPromoteCurrent || selectedStudentsPromote.length === 0}
                        className={`flex items-center gap-2 px-6 py-3 font-black rounded-xl shadow-md transition-all border-none cursor-pointer text-white ${
                            selectedClassPromoteCurrent && selectedStudentsPromote.length > 0
                                ? 'bg-red-500 hover:bg-red-600 active:scale-95 hover:shadow-lg'
                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                        }`}
                    >
                        <Trash2 size={18} />
                        <span>حذف المحددين من السيستم ({selectedStudentsPromote.length}) 🗑️</span>
                    </button>
                </div>
            </div>

            {selectedClassPromoteCurrent ? (
                <div className="overflow-x-auto bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors duration-300">
                    <table className="w-full text-right border-collapse">
                        <thead>
                            <tr className="bg-slate-100 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                                <th className="p-4 w-14 text-center">
                                    <input
                                        type="checkbox"
                                        checked={isAllSelected}
                                        onChange={handleToggleSelectAll}
                                        className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer"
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
                                        ⚠️ لا يوجد أي مخدومين مسجلين في هذا الفصل حالياً.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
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

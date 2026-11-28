/**
 * StudentRow.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * مكون عرض صف المخدوم — مشترك بين AdminDashboard و ServantDashboard
 * يعرض بيانات المخدوم مع أدوات تسجيل الحضور والنقاط والاختصارات
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Key, Trash2, X, User, ZoomIn, Plus } from 'lucide-react';
import { getEffectiveStreak } from '../../utils/dashboardHelpers';
import StudentPhotoModal from '../StudentPhotoModal';

/**
 * @param {Object}   student              - بيانات المخدوم
 * @param {Function} addPoints            - دالة إضافة/خصم النقاط
 * @param {Function} markAttendance       - دالة تسجيل الحضور
 * @param {Function} markLiturgy          - دالة تسجيل حضور القداس
 * @param {Function} deleteStudent        - دالة حذف المخدوم
 * @param {Function} openAttendanceModal  - دالة فتح مودال السجل
 * @param {Function} resetPassword        - دالة إعادة تعيين كلمة المرور
 * @param {Array}    shortcuts            - قيم الاختصارات المخصصة
 * @param {Function} addShortcut          - دالة إضافة اختصار
 * @param {Function} removeShortcut       - دالة حذف اختصار
 * @param {boolean}  consecutiveGiftEnabled - هل نظام الهدايا المتتالية مفعل
 * @param {Function} claimGift            - دالة استلام الهدية
 * @param {boolean}  isBonus              - هل هذا عرض بونص
 * @param {boolean}  storeVisible         - هل المتجر مرئي (تحكم إدخال النقاط)
 * @param {string|null} activeAttendanceDate - تاريخ الحضور النشط (null = اليوم)
 * @param {string}   profileBasePath      - المسار الأساسي لصفحة الملف الشخصي (admin أو servant)
 */
export default function StudentRow({
    student,
    addPoints,
    markAttendance,
    markLiturgy,
    deleteStudent,
    openAttendanceModal,
    resetPassword,
    shortcuts,
    addShortcut,
    removeShortcut,
    consecutiveGiftEnabled,
    claimGift,
    isBonus = false,
    storeVisible = true,
    activeAttendanceDate = null,
    profileBasePath = 'admin',
}) {
    const [amount, setAmount] = useState(0);
    const [showAddShortcut, setShowAddShortcut] = useState(false);
    const [newShortcut, setNewShortcut] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isSubmittingLiturgy, setIsSubmittingLiturgy] = useState(false);
    const [isMutatingBonus, setIsMutatingBonus] = useState(false);
    const [attendancePointsInput, setAttendancePointsInput] = useState('');
    const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const targetDateStr = activeAttendanceDate || todayStr;

    const isPointsValid = !storeVisible || /^\d+$/.test(attendancePointsInput);
    const effectiveStreak = getEffectiveStreak(student);

    const handleAdd = () => {
        if (amount > 0) {
            addPoints(student.id, amount);
            setAmount(0);
        }
    };

    const handleSubtract = () => {
        if (amount > 0) {
            addPoints(student.id, -amount);
            setAmount(0);
        }
    };

    const addNewShortcut = () => {
        const val = parseInt(newShortcut);
        if (val > 0 && !shortcuts.includes(val)) {
            addShortcut(val);
            setNewShortcut('');
            setShowAddShortcut(false);
        }
    };

    const handleMark = async () => {
        if (isSubmitting) return;
        if (!isPointsValid) return;
        setIsSubmitting(true);
        try {
            const points = (!storeVisible || attendancePointsInput === '') ? 0 : Number(attendancePointsInput);
            await markAttendance(student.id, points, targetDateStr);
            setAttendancePointsInput('');
        } catch (error) {
            console.error('Error marking attendance:', error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const [y, m, d] = targetDateStr.split('-').map(Number);
    const isFriday = new Date(y, m - 1, d).getDay() === 5;
    const isAttendedToday = Array.isArray(student.attendance) && student.attendance.includes(targetDateStr);

    // حساب حالة الاعتراف للشهر الحالي
    const currentMonthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
    const hasConfessedThisMonth = student.confessions?.[currentMonthKey]?.status === true;

    return (
        <div className={`bg-white dark:bg-[#1e293b] p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 mb-4 transition-colors duration-300 ${isAttendedToday && !isBonus ? 'attended-today dark:bg-[#1e293b]/70' : ''}`}>
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex-1 flex items-start gap-4">
                    {/* Student Photo */}
                    <button
                        type="button"
                        onClick={() => setIsPhotoModalOpen(true)}
                        className="relative shrink-0 group cursor-pointer focus:outline-none mt-1"
                        title="اضغط لعرض وتعديل صورة المخدوم"
                    >
                        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-sm flex items-center justify-center transition-all duration-200 group-hover:scale-105 group-hover:border-blue-500 group-hover:shadow-md">
                            {student.photoUrl ? (
                                <img
                                    src={student.photoUrl}
                                    alt={student.name}
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <User className="w-7 h-7 sm:w-8 sm:h-8 text-slate-400 dark:text-slate-500 group-hover:text-blue-500 transition-colors" />
                            )}
                            <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 rounded-2xl transition-opacity flex items-center justify-center text-white">
                                <ZoomIn size={18} />
                            </div>
                        </div>
                        {!student.photoUrl && (
                            <span className="absolute -bottom-1 -left-1 bg-amber-500 text-white p-0.5 rounded-full shadow-xs" title="لا توجد صورة">
                                <Plus size={10} />
                            </span>
                        )}
                    </button>

                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-2">
                            <Link
                                to={`/${profileBasePath}/student/${student.id}`}
                                className="text-xl font-bold text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                            >
                                {student.name}
                            </Link>
                            <span className="text-slate-400 dark:text-slate-555 font-mono text-sm">#{student.code}</span>
                        </div>

                        <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-555 dark:text-slate-400 mb-4">
                            <div className="flex flex-wrap gap-4">
                                <div className="flex items-center gap-1">
                                    <span className="text-blue-600 dark:text-blue-400 font-bold">صفات:</span>
                                    <span className="text-slate-800 dark:text-slate-200">{student.points || 0}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">حضور:</span>
                                    <span className="text-slate-800 dark:text-slate-200">{student.attendance ? student.attendance.length : 0}</span>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-4 items-center">
                                <div className="flex items-center gap-1">
                                    <span className="text-purple-600 dark:text-purple-400 font-bold">حضور القداس:</span>
                                    <span className="text-slate-800 dark:text-slate-200">{student.liturgyAttendance ? student.liturgyAttendance.length : 0}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <span className="text-amber-600 dark:text-amber-400 font-bold">اعتراف الشهر:</span>
                                    <span>{hasConfessedThisMonth ? '✅' : '❌'}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-slate-400 dark:text-slate-555">{student.schoolGrade}</span>
                                    {student.assignedClass && (
                                        <span className="text-xs text-slate-500 dark:text-white font-bold">
                                            فصل: {student.assignedClass}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0 w-full md:w-auto">
                    <div className="flex flex-wrap gap-2 items-center justify-end w-full">
                        {!isBonus && consecutiveGiftEnabled && (effectiveStreak > 0 || (student.pendingGifts || 0) > 0) && (
                            <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg self-center">
                                {effectiveStreak > 0 && (
                                    <span className="text-xs font-bold text-orange-500 flex items-center gap-0.5" dir="ltr">
                                        🔥 {effectiveStreak}
                                    </span>
                                )}
                                {(student.pendingGifts || 0) > 0 && (
                                    <button
                                        onClick={() => claimGift(student.id, student.pendingGifts, student.consecutiveGiftsClaimed || 0)}
                                        className="bg-amber-500/20 text-amber-500 hover:bg-amber-500/40 px-2 py-0.5 rounded text-xs font-bold transition-colors shrink-0 flex items-center gap-0.5"
                                    >
                                        🎁 إستلام ({student.pendingGifts})
                                    </button>
                                )}
                            </div>
                        )}
                        {!isBonus && (
                            <button onClick={() => openAttendanceModal(student.id)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 font-bold">
                                السجل
                            </button>
                        )}
                        {!isBonus && (
                            <button onClick={() => resetPassword(student.id, student.name, student.code)} className="p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-955/30 rounded-lg" title="تصفير الباسورد">
                                <Key size={18} />
                            </button>
                        )}
                        {!isBonus && (
                            <button onClick={() => deleteStudent(student.id, student.name)} className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-955/30 rounded-lg" title="حذف">
                                <Trash2 size={18} />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2.5 p-2 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                    <span className="text-sm font-black text-slate-700 dark:text-slate-300 select-none px-1">
                        {isBonus ? 'نقاط البونص:' : 'نقاط الحضور:'}
                    </span>
                    <input
                        type="number"
                        value={attendancePointsInput}
                        onChange={(e) => setAttendancePointsInput(e.target.value)}
                        className={`w-20 text-center bg-transparent border-none outline-none focus:outline-none focus:ring-0 font-black text-lg ${
                            !isPointsValid && attendancePointsInput !== ''
                            ? 'text-white bg-rose-50 dark:bg-rose-950/20 border border-rose-300 dark:border-rose-800 rounded-lg'
                            : 'text-slate-900 dark:text-white'
                        }`}
                        placeholder="النقاط"
                        min="0"
                    />
                </div>

                <div className="flex flex-wrap gap-1.5 items-center">
                    {shortcuts.map(val => (
                        <div key={val} className="flex items-center bg-purple-50 dark:bg-purple-950/30 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800 rounded-lg overflow-hidden text-xs">
                            <button type="button" onClick={() => setAttendancePointsInput(String(val))} className="pl-2.5 pr-1.5 py-1 font-black bg-transparent transition-all hover:bg-purple-100/50 dark:hover:bg-purple-900/30">
                                {val}+
                            </button>
                            <button type="button" onClick={() => removeShortcut(val)} className="pr-2 pl-1 py-1 text-slate-400 hover:text-rose-500 transition-colors bg-transparent border-none">
                                <X size={12} />
                            </button>
                        </div>
                    ))}
                    <button type="button" onClick={() => setShowAddShortcut(true)} className="px-2 py-1 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800 border-dashed rounded-lg text-xs hover:bg-purple-50 dark:hover:bg-purple-955/20 font-bold">+</button>
                </div>

                {isBonus && (
                    <div className="mr-auto flex gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                if (isMutatingBonus) return;
                                if (isPointsValid && Number(attendancePointsInput) > 0) {
                                    if (!window.confirm(`هل أنت متأكد أنك تريد خصم ${attendancePointsInput} صفة بونص للمخدوم؟`)) return;
                                    setIsMutatingBonus(true);
                                    try {
                                        addPoints(student.id, -Number(attendancePointsInput));
                                        setAttendancePointsInput('');
                                    } catch (error) {
                                        console.error(error);
                                    } finally {
                                        setIsMutatingBonus(false);
                                    }
                                }
                            }}
                            disabled={isMutatingBonus || !isPointsValid || Number(attendancePointsInput) <= 0}
                            className={`px-6 py-2 rounded-lg font-bold transition-all ${
                                isPointsValid && Number(attendancePointsInput) > 0 && !isMutatingBonus
                                ? 'bg-rose-500 text-white hover:bg-rose-600 shadow-sm'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-555 cursor-not-allowed'
                            }`}
                        >
                            خصم بونص
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (isMutatingBonus) return;
                                if (isPointsValid && Number(attendancePointsInput) > 0) {
                                    setIsMutatingBonus(true);
                                    try {
                                        addPoints(student.id, Number(attendancePointsInput));
                                        setAttendancePointsInput('');
                                    } catch (error) {
                                        console.error(error);
                                    } finally {
                                        setIsMutatingBonus(false);
                                    }
                                }
                            }}
                            disabled={isMutatingBonus || !isPointsValid || Number(attendancePointsInput) <= 0}
                            className={`px-6 py-2 rounded-lg font-bold transition-all ${
                                isPointsValid && Number(attendancePointsInput) > 0 && !isMutatingBonus
                                ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-555 cursor-not-allowed'
                            }`}
                        >
                            إضافة بونص
                        </button>
                    </div>
                )}

                {!isBonus && (
                    <div className="mr-auto flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            disabled={!isFriday || isSubmittingLiturgy}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (isSubmittingLiturgy || !isFriday) return;
                                setIsSubmittingLiturgy(true);
                                const isCurrentlyChecked = !!student.liturgyAttendance?.includes(targetDateStr);
                                markLiturgy(student.id, !isCurrentlyChecked, targetDateStr).finally(() => setIsSubmittingLiturgy(false));
                            }}
                            className={`flex items-center gap-2 cursor-pointer font-extrabold text-sm px-4 py-2.5 rounded-xl border shadow-sm transition-all select-none active:scale-95 ${
                                !!student.liturgyAttendance?.includes(targetDateStr)
                                ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300'
                                : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                        >
                            <div className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                                !!student.liturgyAttendance?.includes(targetDateStr)
                                ? 'bg-purple-600 border-purple-600 text-white'
                                : 'border-slate-400 bg-white dark:bg-[#1e293b]'
                            }`}>
                                {!!student.liturgyAttendance?.includes(targetDateStr) && (
                                    <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 20 20">
                                        <path d="M0 11l2-2 5 5L18 3l2 2L7 18z"/>
                                    </svg>
                                )}
                            </div>
                            <span className="font-bold">حضور القداس ⛪</span>
                        </button>
                        <button
                            onClick={handleMark}
                            disabled={isAttendedToday || !isFriday || isSubmitting || !isPointsValid}
                            className={`px-8 py-3 rounded-xl font-black text-base transition-all active:scale-95 ${
                                isAttendedToday
                                ? 'bg-slate-150 dark:bg-slate-800 text-slate-400 dark:text-slate-555 cursor-not-allowed pointer-events-none'
                                : (isFriday && !isSubmitting && isPointsValid ? 'bg-emerald-500 text-white shadow-md' : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-555 cursor-not-allowed')
                            }`}
                        >
                            {isSubmitting ? 'جاري التسجيل...' : (isAttendedToday ? 'تم التحضير' : (isFriday ? 'تسجيل حضور' : 'متاح الجمعة فقط'))}
                        </button>
                    </div>
                )}
            </div>

            {showAddShortcut && (
                <div className="mt-3 flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
                    <input
                        type="number"
                        value={newShortcut}
                        onChange={e => setNewShortcut(e.target.value)}
                        className="w-20 px-2 py-1 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-sm"
                        placeholder="القيمة..."
                    />
                    <button onClick={addNewShortcut} className="bg-indigo-600 dark:bg-indigo-700 hover:bg-indigo-700 dark:hover:bg-indigo-600 text-white px-3 py-1 rounded-lg text-xs font-bold">إضافة اختصار</button>
                    <button onClick={() => setShowAddShortcut(false)} className="text-slate-400 dark:text-slate-555 hover:text-slate-655 dark:hover:text-slate-400"><X size={16}/></button>
                </div>
            )}

            {/* Student Photo Modal */}
            <StudentPhotoModal
                isOpen={isPhotoModalOpen}
                student={student}
                onClose={() => setIsPhotoModalOpen(false)}
                canEdit={true}
            />
        </div>
    );
}

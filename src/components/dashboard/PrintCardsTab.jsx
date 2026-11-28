import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../../constants';

export default function PrintCardsTab({
    selectedStagePrint,
    setSelectedStagePrint,
    selectedClassPrint,
    setSelectedClassPrint,
    selectedStudentsPrint,
    setSelectedStudentsPrint,
    isGeneralAdmin = false,
    allowedStages = [],
    allowedClasses = null,
    handleBulkPrint,
    isAllPrintSelected,
    handleToggleSelectAllPrint,
    sortedStudentsPrint = [],
    handleToggleSelectStudentPrint,
    profileBasePath = 'admin'
}) {
    const classOptions = Array.isArray(allowedClasses)
        ? allowedClasses
        : (STAGE_CLASS_MAP[selectedStagePrint] || []);

    const isClassRestrictedSingle = Array.isArray(allowedClasses) && allowedClasses.length <= 1;

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex flex-col lg:flex-row gap-4 items-center justify-between">
                <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto flex-grow max-w-5xl">
                    <select
                        value={selectedStagePrint}
                        onChange={e => {
                            setSelectedStagePrint(e.target.value);
                            setSelectedClassPrint('الكل');
                            setSelectedStudentsPrint([]);
                        }}
                        disabled={!isGeneralAdmin && allowedStages.length <= 1}
                        className="w-full sm:w-44 p-3 bg-white dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-300 disabled:opacity-75 disabled:cursor-not-allowed"
                    >
                        <option value="الكل">كل المراحل</option>
                        {Object.keys(STAGE_CLASS_MAP).map(stage => (
                            <option key={stage} value={stage}>{stage}</option>
                        ))}
                    </select>

                    <select
                        value={selectedClassPrint}
                        onChange={e => {
                            setSelectedClassPrint(e.target.value);
                            setSelectedStudentsPrint([]);
                        }}
                        className="w-full sm:w-48 p-3 bg-white dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 transition-colors duration-300"
                        disabled={selectedStagePrint === 'الكل' || isClassRestrictedSingle}
                    >
                        {(!Array.isArray(allowedClasses) || allowedClasses.length > 1) && (
                            <option value="الكل">{selectedStagePrint === 'الكل' ? 'كل الفصول' : 'كل فصول المرحلة'}</option>
                        )}
                        {classOptions.map(cls => (
                            <option key={cls} value={cls}>{cls}</option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-3 whitespace-nowrap">
                    <button
                        type="button"
                        onClick={handleBulkPrint}
                        disabled={selectedStudentsPrint.length === 0}
                        className={`px-5 py-3 font-bold rounded-xl shadow-lg transition-all flex items-center gap-2 border-none cursor-pointer text-white ${
                            selectedStudentsPrint.length > 0
                                ? 'bg-blue-600 hover:bg-blue-700 hover:shadow-xl active:scale-95'
                                : 'bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none'
                        }`}
                    >
                        <Printer size={18} />
                        <span>طباعة الكارنيهات المحددة ({selectedStudentsPrint.length})</span>
                    </button>
                </div>
            </div>

            <div className="overflow-x-auto bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors duration-300">
                <table className="w-full text-right border-collapse">
                    <thead>
                        <tr className="bg-slate-100 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                            <th className="p-3 w-12 text-center">
                                <input
                                    type="checkbox"
                                    checked={isAllPrintSelected}
                                    onChange={handleToggleSelectAllPrint}
                                    className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer"
                                />
                            </th>
                            <th className="p-3">كود المخدوم</th>
                            <th className="p-3">اسم المخدوم</th>
                            <th className="p-3">المرحلة</th>
                            <th className="p-3">الفصل</th>
                            <th className="p-3 text-center">حالة الصورة الشخصية</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedStudentsPrint.map(student => {
                            const isSelected = selectedStudentsPrint.includes(student.id);
                            return (
                                <tr key={student.id} className="border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                    <td className="p-4 text-center">
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={() => handleToggleSelectStudentPrint(student.id)}
                                            className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer"
                                        />
                                    </td>
                                    <td className="p-4 font-mono font-bold text-slate-500 dark:text-slate-400">#{student.code}</td>
                                    <td className="p-4 font-bold">
                                        <Link to={`/${profileBasePath}/student/${student.id}`} className="text-blue-500 hover:underline hover:text-blue-600 transition-colors">{student.name}</Link>
                                    </td>
                                    <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">{student.schoolGrade || '—'}</td>
                                    <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">{student.assignedClass || '—'}</td>
                                    <td className="p-4 text-center">
                                        {student.photoUrl ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                                لديه صورة شخصية ✅
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                                بدون صورة 📷
                                            </span>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                        {sortedStudentsPrint.length === 0 && (
                            <tr>
                                <td colSpan="6" className="p-8 text-center text-slate-400 dark:text-slate-500 font-bold">لا توجد نتائج مطابقة للبحث في نطاق مرحلتك المصرحة</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

import React from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, Bus, MapPin, Calendar, Clock } from 'lucide-react';

export default function BusPrintManifest({
    isOpen,
    onClose,
    event,
    bus,
    passengers = [],
    churchName = 'كنيسة السيدة العذراء مريم ببنها'
}) {
    if (!isOpen || !event || !bus) return null;

    const handlePrint = () => {
        window.print();
    };

    const modalContent = (
        <div className="bus-manifest-print-portal fixed inset-0 bg-black/75 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-y-auto" dir="rtl">
            <style>{`
                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 10mm;
                    }
                    body > *:not(.bus-manifest-print-portal) {
                        display: none !important;
                    }
                    .bus-manifest-print-portal {
                        position: static !important;
                        inset: auto !important;
                        background: white !important;
                        padding: 0 !important;
                        overflow: visible !important;
                        display: block !important;
                    }
                    .bus-manifest-sheet {
                        max-height: none !important;
                        max-width: none !important;
                        width: 100% !important;
                        overflow: visible !important;
                        box-shadow: none !important;
                        border-radius: 0 !important;
                    }
                    .bus-manifest-scroll {
                        overflow: visible !important;
                        max-height: none !important;
                        padding: 0 !important;
                    }
                }
            `}</style>
            {/* Modal Container */}
            <div className="bus-manifest-sheet bg-white text-slate-900 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
                {/* Modal Toolbar (Hidden during print) */}
                <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between print:hidden shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-blue-600/30 rounded-xl text-blue-400">
                            <Bus size={20} />
                        </div>
                        <div>
                            <h3 className="text-base font-bold">معاينة كشف صعود الباص للطباعة</h3>
                            <p className="text-xs text-slate-400 font-medium">جاهز للطباعة بحجم A4 رسمي</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            onClick={handlePrint}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                        >
                            <Printer size={16} />
                            <span>طباعة الآن (Ctrl + P)</span>
                        </button>
                        <button
                            onClick={onClose}
                            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* Printable Content Area */}
                <div className="bus-manifest-scroll flex-1 overflow-y-auto p-6 sm:p-8 print:p-0 print:overflow-visible bg-white print-content">
                    {/* Header */}
                    <div className="border-b-2 border-slate-800 pb-4 mb-4 text-center">
                        <div className="flex items-center justify-between mb-2">
                            <div className="text-right">
                                <h1 className="text-lg font-black text-slate-900">{churchName}</h1>
                                <p className="text-xs font-bold text-slate-600">خدمة مدارس الأحد • قطاع الرحلات والأنشطة</p>
                            </div>
                            <div className="text-center px-4 py-1.5 bg-slate-100 border border-slate-300 rounded-lg">
                                <span className="text-xs font-extrabold text-slate-800">كشف صعود وتفويج رسمي</span>
                            </div>
                            <div className="text-left text-xs font-bold text-slate-600" dir="ltr">
                                {new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })}
                            </div>
                        </div>

                        <h2 className="text-2xl font-black text-slate-900 mt-2 mb-1">
                            {event.title || 'رحلة / فعالية'}
                        </h2>
                        <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-bold text-slate-700 mt-2">
                            {event.destination && (
                                <span className="flex items-center gap-1">
                                    <MapPin size={13} className="text-red-500" />
                                    الوجهة: {event.destination}
                                </span>
                            )}
                            {event.startDate && (
                                <span className="flex items-center gap-1">
                                    <Calendar size={13} className="text-blue-500" />
                                    التاريخ: {event.startDate}
                                </span>
                            )}
                            {event.gatheringTime && (
                                <span className="flex items-center gap-1">
                                    <Clock size={13} className="text-amber-500" />
                                    التجمع: {event.gatheringTime} {event.gatheringLocation ? `(${event.gatheringLocation})` : ''}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Bus Info Banner */}
                    <div className="bg-slate-50 border border-slate-300 rounded-xl p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-lg">
                                🚌
                            </div>
                            <div>
                                <h4 className="text-base font-black text-slate-900">{bus.name || 'الباص'}</h4>
                                <p className="text-xs font-semibold text-slate-600">
                                    الخادم المشرف: <span className="font-bold text-slate-900">{bus.supervisorName || 'لم يُحدد'}</span>
                                    {bus.supervisorPhone && <span className="mr-2 text-slate-800" dir="ltr">({bus.supervisorPhone})</span>}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-4 text-xs font-bold">
                            <div className="bg-white px-3 py-1.5 rounded-lg border border-slate-300">
                                عدد الركاب بالكشف: <span className="text-blue-600 font-extrabold text-sm">{passengers.length}</span>
                            </div>
                            <div className="bg-white px-3 py-1.5 rounded-lg border border-slate-300">
                                سعة الباص: <span className="text-slate-800 font-extrabold text-sm">{bus.capacity || 50}</span> راكب
                            </div>
                        </div>
                    </div>

                    {/* Passengers Table */}
                    <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse border border-slate-300 text-xs">
                            <thead>
                                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
                                    <th className="p-2 border border-slate-300 w-8 text-center">#</th>
                                    <th className="p-2 border border-slate-300 w-16 text-center">الكود</th>
                                    <th className="p-2 border border-slate-300">اسم المخدوم</th>
                                    <th className="p-2 border border-slate-300 w-28">المرحلة / الفصل</th>
                                    <th className="p-2 border border-slate-300 w-44">أرقام طوارئ ولي الأمر</th>
                                    <th className="p-2 border border-slate-300 w-20 text-center">حالة السداد</th>
                                    <th className="p-2 border border-slate-300 w-14 text-center">الصعود</th>
                                    <th className="p-2 border border-slate-300 w-28">ملاحظات</th>
                                </tr>
                            </thead>
                            <tbody>
                                {passengers.length === 0 ? (
                                    <tr>
                                        <td colSpan="8" className="p-6 text-center text-slate-400 font-bold">
                                            لا يوجد ركاب مسجلين في هذا الباص حتى الآن
                                        </td>
                                    </tr>
                                ) : (
                                    passengers.map((p, idx) => {
                                        const phoneList = p.parentPhone || p.studentPhone || p.phone || '';
                                        const paymentLabel = 
                                            p.paymentStatus === 'paid' ? 'خالص' :
                                            p.paymentStatus === 'deposit' ? `عربون (${p.paidAmount || 0})` :
                                            p.paymentStatus === 'points' ? 'نقاط' : 'غير مسدد';

                                        return (
                                            <tr key={p.id || idx} className="border-b border-slate-200 hover:bg-slate-50">
                                                <td className="p-2 border border-slate-300 text-center font-bold text-slate-600">
                                                    {idx + 1}
                                                </td>
                                                <td className="p-2 border border-slate-300 text-center font-mono font-bold text-slate-700">
                                                    {p.studentCode || p.code || '—'}
                                                </td>
                                                <td className="p-2 border border-slate-300 font-extrabold text-slate-900">
                                                    {p.studentName || p.name || '—'}
                                                </td>
                                                <td className="p-2 border border-slate-300 text-slate-700 font-medium">
                                                    {p.studentClass || p.assignedClass || p.studentStage || '—'}
                                                </td>
                                                <td className="p-2 border border-slate-300 text-slate-800 font-bold" dir="ltr">
                                                    {phoneList || '—'}
                                                </td>
                                                <td className="p-2 border border-slate-300 text-center font-bold">
                                                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                                                        p.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800 font-black' :
                                                        p.paymentStatus === 'deposit' ? 'bg-amber-100 text-amber-800' :
                                                        p.paymentStatus === 'points' ? 'bg-purple-100 text-purple-800' :
                                                        'bg-red-100 text-red-800'
                                                    }`}>
                                                        {paymentLabel}
                                                    </span>
                                                </td>
                                                <td className="p-2 border border-slate-300 text-center">
                                                    <div className="w-5 h-5 mx-auto border-2 border-slate-400 rounded flex items-center justify-center">
                                                        {p.attended ? '✓' : ''}
                                                    </div>
                                                </td>
                                                <td className="p-2 border border-slate-300 text-slate-500 text-[11px]">
                                                    {p.notes || ''}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Footer / Signatures */}
                    <div className="mt-8 pt-4 border-t border-slate-300 flex items-end justify-between text-xs font-bold text-slate-700">
                        <div>
                            <p>إجمالي الحضور الفعلي بالباص: _________________</p>
                            <p className="mt-2">توقيع خادم الإشراف: _________________</p>
                        </div>
                        <div className="text-left">
                            <p>اعتماد أمانة الخدمة: _________________</p>
                            <p className="mt-2 text-[10px] text-slate-500 font-normal">تم استخراج الكشف إلكترونياً عبر تطبيق خدمتي</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}

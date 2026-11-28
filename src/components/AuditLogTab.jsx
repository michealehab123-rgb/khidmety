/**
 * AuditLogTab.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * لوحة سجل تدقيق الأنشطة والعمليات الحساسة
 * • عرض حي ومفصل لجميع السجلات من collection 'audit_logs'
 * • فلاتر حسب التصنيف، التاريخ، والبحث بالاسم
 * • تصدير تقرير شامل إلى ملف Excel
 */

import { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  orderBy, 
  limit, 
  onSnapshot, 
  db 
} from '../firebase';
import { useAuth } from '../context/AuthContext';
import { 
  ShieldCheck, 
  Search, 
  FileSpreadsheet, 
  Activity, 
  Star, 
  Clock, 
  ShoppingBag, 
  Users, 
  UserCheck,
  Settings, 
  Lock, 
  RefreshCw
} from 'lucide-react';
import { exportToExcelGeneric } from '../utils/excelExport';
import { matchArabicText } from '../utils/arabicSearch';
import { AUDIT_CATEGORIES } from '../services/auditLogger';

const CATEGORY_MAP = {
  all: { label: 'جميع العمليات', icon: Activity, color: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200' },
  [AUDIT_CATEGORIES.POINTS]: { label: 'النقاط والبونص', icon: Star, color: 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800/40' },
  [AUDIT_CATEGORIES.ATTENDANCE]: { label: 'الغياب والحضور', icon: Clock, color: 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800/40' },
  [AUDIT_CATEGORIES.STORE]: { label: 'المتجر والمنتجات', icon: ShoppingBag, color: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/40' },
  [AUDIT_CATEGORIES.STUDENTS]: { label: 'شؤون المخدومين', icon: Users, color: 'bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800/40' },
  [AUDIT_CATEGORIES.SERVANTS]: { label: 'شؤون الخدام', icon: UserCheck, color: 'bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800/40' },
  [AUDIT_CATEGORIES.SETTINGS]: { label: 'الإعدادات والأمان', icon: Settings, color: 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/40' },
  [AUDIT_CATEGORIES.SECURITY]: { label: 'الأمان والدخول', icon: Lock, color: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/40' },
};

export default function AuditLogTab() {
  const { isGeneralAdmin } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(Boolean(isGeneralAdmin));
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [dateFilter, setDateFilter] = useState('all'); // 'today' | 'week' | 'month' | 'all'
  const [limitCount, setLimitCount] = useState(150);

  useEffect(() => {
    if (!isGeneralAdmin) return undefined;

    const q = query(
      collection(db, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(limitCount)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(doc => {
        const data = doc.data();
        let dateObj = new Date();
        if (data.createdAt?.toDate) {
          dateObj = data.createdAt.toDate();
        } else if (data.clientTimestamp) {
          dateObj = new Date(data.clientTimestamp);
        }

        return {
          id: doc.id,
          ...data,
          dateObj,
          formattedDate: dateObj.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }),
          formattedTime: dateObj.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true })
        };
      });

      setLogs(list);
      setLoading(false);
    }, (error) => {
      console.error('[AuditLogTab] Error fetching logs:', error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [limitCount, isGeneralAdmin]);

  // Filtering Logic
  const filteredLogs = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - (7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = startOfToday - (30 * 24 * 60 * 60 * 1000);

    return logs.filter(log => {
      // 1. Category Filter
      if (selectedCategory !== 'all' && log.category !== selectedCategory) {
        return false;
      }

      // 2. Date Filter
      const logTime = log.dateObj.getTime();
      if (dateFilter === 'today' && logTime < startOfToday) return false;
      if (dateFilter === 'week' && logTime < sevenDaysAgo) return false;
      if (dateFilter === 'month' && logTime < thirtyDaysAgo) return false;

      // 3. Search Term
      if (searchTerm && searchTerm.trim()) {
        const combinedText = [
          log.action,
          log.details,
          log.targetName,
          log.performerName,
          log.performerRole
        ].filter(Boolean).join(' ');

        if (!matchArabicText(searchTerm, combinedText)) return false;
      }

      return true;
    });
  }, [logs, selectedCategory, dateFilter, searchTerm]);

  // Quick Stats
  const stats = useMemo(() => {
    const todayCount = logs.filter(l => {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return l.dateObj.getTime() >= startOfToday;
    }).length;

    const pointsCount = logs.filter(l => l.category === AUDIT_CATEGORIES.POINTS).length;
    const attendanceCount = logs.filter(l => l.category === AUDIT_CATEGORIES.ATTENDANCE).length;

    return {
      total: logs.length,
      today: todayCount,
      points: pointsCount,
      attendance: attendanceCount
    };
  }, [logs]);

  // Export to Excel
  const handleExportExcel = () => {
    if (filteredLogs.length === 0) {
      alert('لا توجد سجلات لتصديرها وفقاً للفلاتر الحالية.');
      return;
    }

    const headers = [
      '#',
      'العملية',
      'التصنيف',
      'الخادم الفاعل',
      'الصفة / الدور',
      'المستهدف (طالب / عنصر)',
      'تفاصيل العملية',
      'التاريخ',
      'الوقت'
    ];

    const rows = filteredLogs.map((log, idx) => [
      idx + 1,
      log.action || 'غير محدد',
      CATEGORY_MAP[log.category]?.label || log.category || 'عام',
      log.performerName || 'غير معروف',
      log.performerRole || 'مسؤول',
      log.targetName || '-',
      log.details || '-',
      log.formattedDate || '',
      log.formattedTime || ''
    ]);

    exportToExcelGeneric(
      headers,
      rows,
      'سجل التدقيق',
      `سجل_تدقيق_الأنشطة_${new Date().toISOString().split('T')[0]}`
    );
  };

  if (!isGeneralAdmin) return null;

  return (
    <div className="space-y-6">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-[#1e293b] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h3 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-2">
            <ShieldCheck className="text-indigo-600 dark:text-indigo-400" size={24} />
            <span>سجل تدقيق العمليات والأنشطة (Audit Log)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
            متابعة دقيقة لكل التعديلات الحساسة (رصد الحضور المتأخر، تعديل النقاط، حذف المنتجات، وتصعيد المراحل).
          </p>
        </div>

        <button
          onClick={handleExportExcel}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-xs shadow-sm transition active:scale-95 cursor-pointer"
        >
          <FileSpreadsheet size={16} />
          <span>تصدير السجل إلى Excel</span>
        </button>
      </div>

      {/* Quick Stat Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <p className="text-xs font-bold text-slate-400">إجمالي السجلات المحملة</p>
          <p className="text-2xl font-black text-slate-800 dark:text-white mt-1">{stats.total}</p>
        </div>
        <div className="p-4 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-2xl border border-indigo-200 dark:border-indigo-900/40 shadow-sm">
          <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400">عمليات اليوم</p>
          <p className="text-2xl font-black text-indigo-700 dark:text-indigo-300 mt-1">{stats.today}</p>
        </div>
        <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200 dark:border-amber-900/40 shadow-sm">
          <p className="text-xs font-bold text-amber-600 dark:text-amber-400">حركات النقاط والبونص</p>
          <p className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-1">{stats.points}</p>
        </div>
        <div className="p-4 bg-blue-50/50 dark:bg-blue-950/20 rounded-2xl border border-blue-200 dark:border-blue-900/40 shadow-sm">
          <p className="text-xs font-bold text-blue-600 dark:text-blue-400">سجلات الحضور والغياب</p>
          <p className="text-2xl font-black text-blue-700 dark:text-blue-300 mt-1">{stats.attendance}</p>
        </div>
      </div>

      {/* Controls & Search Filter */}
      <div className="p-4 bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          {/* Search Box */}
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث باسم الخادم، المخدوم، أو نص العملية..."
              className="w-full pl-4 pr-10 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 transition"
            />
          </div>

          {/* Date Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
            <button
              onClick={() => setDateFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${dateFilter === 'all' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            >
              الكل
            </button>
            <button
              onClick={() => setDateFilter('today')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${dateFilter === 'today' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            >
              اليوم
            </button>
            <button
              onClick={() => setDateFilter('week')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${dateFilter === 'week' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            >
              آخر 7 أيام
            </button>
            <button
              onClick={() => setDateFilter('month')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${dateFilter === 'month' ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            >
              هذا الشهر
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {Object.entries(CATEGORY_MAP).map(([key, cat]) => {
            const Icon = cat.icon;
            const isSelected = selectedCategory === key;
            return (
              <button
                key={key}
                onClick={() => setSelectedCategory(key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition border cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <Icon size={14} />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Logs Table / List */}
      <div className="bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center">
            <RefreshCw className="animate-spin text-indigo-600 dark:text-indigo-400 mx-auto mb-3" size={32} />
            <p className="text-sm font-bold text-slate-500 dark:text-slate-400">جاري تحميل سجل العمليات...</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-16 text-center text-slate-400 dark:text-slate-500">
            <ShieldCheck className="mx-auto mb-3 opacity-40" size={48} />
            <p className="text-base font-black">لا توجد عمليات مسجلة مطابقة للبحث أو الفلتر المحدد</p>
            <p className="text-xs mt-1">ستظهر هنا أي عمليات حساسة تتم داخل النظام في الوقت الفعلي.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredLogs.map((log) => {
              const catInfo = CATEGORY_MAP[log.category] || CATEGORY_MAP.all;
              const Icon = catInfo.icon || Activity;

              return (
                <div key={log.id} className="p-4 sm:p-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
                    {/* Action & Category Badge */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black border ${catInfo.color}`}>
                        <Icon size={13} />
                        <span>{log.action}</span>
                      </span>

                      {log.targetName && (
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                          المستهدف: <strong className="text-indigo-600 dark:text-indigo-400">{log.targetName}</strong>
                        </span>
                      )}
                    </div>

                    {/* Timestamp */}
                    <div className="flex items-center gap-2 text-[11px] font-bold text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      <span>{log.formattedDate}</span>
                      <span>•</span>
                      <span>{log.formattedTime}</span>
                    </div>
                  </div>

                  {/* Details Description */}
                  {log.details && (
                    <div className="bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800/80 text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed mb-2.5">
                      {log.details}
                    </div>
                  )}

                  {/* Performer Info */}
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">بواسطة:</span>
                      <span className="font-black text-slate-800 dark:text-slate-200">{log.performerName}</span>
                      {log.performerRole && (
                        <span className="text-[10px] font-black bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded-md border border-indigo-200/60 dark:border-indigo-800/40">
                          {log.performerRole}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Load More Footer */}
        {logs.length >= limitCount && (
          <div className="p-4 text-center border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20">
            <button
              onClick={() => {
                setLoading(true);
                setLimitCount(prev => prev + 150);
              }}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              تحميل المزيد من السجلات القديمة...
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

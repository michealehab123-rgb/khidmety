import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Building2, 
  Lock, 
  Trash2, 
  ShieldAlert, 
  SlidersHorizontal,
  Sparkles,
  History,
  Loader2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AdvancedSettingsTab from '../components/AdvancedSettingsTab';
import AuditLogTab from '../components/AuditLogTab';

export default function AdminSettings() {
  const { isGeneralAdmin, loading } = useAuth();
  const navigate = useNavigate();
  // Active Navigation Tab: 'general' | 'audit' | 'locks' | 'cleanup' | 'danger'
  const [activeTab, setActiveTab] = useState('general');

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3" dir="rtl">
        <Loader2 size={28} className="animate-spin text-blue-600" />
        <p className="text-sm font-bold text-slate-500 dark:text-slate-400">جاري التحقق من الصلاحيات...</p>
      </div>
    );
  }

  if (!isGeneralAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center" dir="rtl">
        <div className="bg-white dark:bg-[#1e293b] border border-rose-200 dark:border-rose-900/40 rounded-3xl p-8 shadow-sm space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">غير مصرح بالوصول لإعدادات المنصة العامة</h2>
          <p className="text-sm font-bold text-slate-500 dark:text-slate-400">
            هذه اللوحة مخصصة للأمين العام فقط لحماية بيانات المنصة والصفحات.
          </p>
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-black rounded-xl shadow transition cursor-pointer"
          >
            العودة إلى لوحة التحكم
          </button>
        </div>
      </div>
    );
  }

  const TABS = [
    {
      id: 'general',
      label: 'الهوية والبيانات',
      icon: Building2,
      color: 'blue',
      description: 'اسم الكنيسة، مدرسة الأحد، السنة الدراسية والشعار'
    },
    {
      id: 'audit',
      label: 'سجل تدقيق الأنشطة',
      icon: History,
      color: 'indigo',
      description: 'متابعة وتدقيق العمليات الحساسة (تعديل النقاط، الحضور المتأخر، حذف منتجات، وغيرها)'
    },
    {
      id: 'locks',
      label: 'قفل وحظر الصفحات',
      icon: Lock,
      color: 'amber',
      description: 'حظر مؤقت لصفحات الخدام والمخدومين للصيانة'
    },
    {
      id: 'cleanup',
      label: 'تصفير السجلات والقطاعات',
      icon: Trash2,
      color: 'rose',
      description: 'مسح جزئي لحضور، افتقاد، إشعارات، نقاط أو قطاع محدد'
    },
    {
      id: 'danger',
      label: 'ضبط المصنع الكلي',
      icon: ShieldAlert,
      color: 'red',
      description: 'إعادة تعيين كامل قاعدة البيانات للمنصة إلى نقطة الصفر'
    }
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 min-h-[80vh]" dir="rtl">
      
      {/* ── Top Header Banner ── */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 dark:from-[#0b0f19] dark:via-[#151b2e] dark:to-[#0b0f19] text-white p-6 sm:p-8 rounded-3xl shadow-xl mb-8 border border-indigo-500/20 relative overflow-hidden">
        {/* Ambient Glows */}
        <div className="absolute top-0 right-0 w-72 h-72 bg-blue-500/10 rounded-full blur-3xl -z-0 pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-72 h-72 bg-rose-500/10 rounded-full blur-3xl -z-0 pointer-events-none"></div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-black text-blue-300 backdrop-blur-md">
              <SlidersHorizontal size={13} className="text-blue-400" />
              <span>لوحة الإدارة والتحكم الشاملة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2.5">
              <span>الإعدادات والتحكم وإدارة البيانات</span>
              <span className="text-xl">⚙️</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 font-bold max-w-2xl leading-relaxed">
              إدارة الهوية العامة للمنصة، التحكم في صيانة الصفحات، استرجاع المحذوفات، وضبط وتصفير السجلات بأمان تام.
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-3 bg-white/5 border border-white/10 p-3 rounded-2xl backdrop-blur-sm self-start md:self-auto shrink-0">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl">
              <Sparkles size={20} />
            </div>
            <div className="text-right text-xs">
              <div className="font-black text-white">نظام التراجع التلقائي</div>
              <div className="text-slate-400 font-bold text-[11px]">متاح ومراقب في كل الصفحات لـ 24 ساعة</div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Segmented Navigation Tabs ── */}
      <div className="mb-8">
        <div className="bg-slate-100 dark:bg-[#1e293b]/70 p-2 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 shadow-sm">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            let activeStyles = 'bg-white dark:bg-[#0f172a] text-blue-600 dark:text-blue-400 shadow-md border border-slate-200/80 dark:border-slate-700/80';
            if (isActive && tab.color === 'indigo') {
              activeStyles = 'bg-white dark:bg-[#0f172a] text-indigo-600 dark:text-indigo-400 shadow-md border border-indigo-500/30';
            } else if (isActive && tab.color === 'amber') {
              activeStyles = 'bg-white dark:bg-[#0f172a] text-amber-600 dark:text-amber-400 shadow-md border border-amber-500/30';
            } else if (isActive && tab.color === 'rose') {
              activeStyles = 'bg-white dark:bg-[#0f172a] text-rose-600 dark:text-rose-400 shadow-md border border-rose-500/30';
            } else if (isActive && tab.color === 'red') {
              activeStyles = 'bg-rose-600 text-white shadow-md shadow-rose-600/20 border border-transparent';
            }

            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-3 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 text-center transition-all cursor-pointer select-none border-none ${
                  isActive
                    ? activeStyles
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon size={17} className={`shrink-0 ${isActive && tab.color === 'red' ? 'text-white' : ''}`} />
                <span className="whitespace-normal leading-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Active Content ── */}
      <div className="transition-all duration-300">
        {activeTab === 'audit' ? (
          <AuditLogTab />
        ) : (
          <AdvancedSettingsTab activeTab={activeTab} />
        )}
      </div>

    </div>
  );
}

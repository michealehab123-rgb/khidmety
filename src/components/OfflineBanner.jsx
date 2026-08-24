import React, { useState, useEffect } from 'react';
import { WifiOff, CheckCircle2 } from 'lucide-react';

export default function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [showBackOnlineNotice, setShowBackOnlineNotice] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setShowBackOnlineNotice(true);
      const timer = setTimeout(() => setShowBackOnlineNotice(false), 3500);
      return () => clearTimeout(timer);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setShowBackOnlineNotice(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline && !showBackOnlineNotice) return null;

  return (
    <div 
      dir="rtl"
      className={`fixed top-2 left-3 right-3 z-[9999] mx-auto max-w-md p-3 rounded-2xl shadow-xl backdrop-blur-md transition-all duration-300 transform flex items-center justify-between gap-3 text-xs font-bold ${
        isOnline 
          ? 'bg-emerald-600/95 text-white border border-emerald-400/40' 
          : 'bg-amber-600/95 dark:bg-amber-700/95 text-white border border-amber-400/40'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <div className="p-1.5 rounded-xl bg-white/20 shrink-0">
          {isOnline ? <CheckCircle2 size={16} /> : <WifiOff size={16} className="animate-pulse" />}
        </div>
        <div className="space-y-0.5 leading-tight">
          <p className="font-black text-sm">
            {isOnline ? 'تم استعادة الاتصال بالإنترنت! ⚡' : 'وضع العمل بدون إنترنت (أوفلاين) 📶'}
          </p>
          <p className="text-[11px] text-white/90">
            {isOnline 
              ? 'تتم مزامنة البيانات تلقائياً مع السيرفر الآن.' 
              : 'جميع وظائف التطبيق تعمل محلياً ويتم الحفظ على الهاتف.'}
          </p>
        </div>
      </div>
    </div>
  );
}

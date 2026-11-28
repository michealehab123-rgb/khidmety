import React, { useState, useEffect, useRef } from 'react';
import { WifiOff, CheckCircle2 } from 'lucide-react';

export default function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [showBanner, setShowBanner] = useState(false);
  const [showBackOnlineNotice, setShowBackOnlineNotice] = useState(false);
  const hideTimerRef = useRef(null);

  useEffect(() => {
    const handleOnline = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setIsOnline(true);
      setShowBanner(true);
      setShowBackOnlineNotice(true);
      hideTimerRef.current = setTimeout(() => {
        setShowBanner(false);
        setShowBackOnlineNotice(false);
      }, 3500);
    };

    const handleOffline = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setIsOnline(false);
      setShowBackOnlineNotice(false);
      setShowBanner(true);
      hideTimerRef.current = setTimeout(() => {
        setShowBanner(false);
      }, 5000);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!showBanner) return null;

  return (
    <div 
      className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-50 rounded-2xl p-3.5 shadow-2xl border backdrop-blur-md transition-all duration-300 flex items-center gap-3 animate-in slide-in-from-bottom-5 ${
        isOnline
          ? 'bg-emerald-600/95 border-emerald-400 text-white'
          : 'bg-amber-950/95 border-amber-500/80 text-amber-100'
      }`}
      dir="rtl"
    >
      {isOnline && showBackOnlineNotice ? (
        <>
          <div className="bg-white/20 p-2 rounded-xl shrink-0">
            <CheckCircle2 size={20} className="text-white animate-pulse" />
          </div>
          <div className="flex-1 text-xs font-bold leading-relaxed">
            تم استعادة الاتصال بالإنترنت 🌐✅
            <br />
            <span className="font-normal opacity-90 text-[11px]">جاري مزامنة أي عمليات محفوظة محلياً...</span>
          </div>
        </>
      ) : (
        <>
          <div className="bg-amber-500/20 p-2 rounded-xl shrink-0 text-amber-400">
            <WifiOff size={20} className="animate-pulse" />
          </div>
          <div className="flex-1 text-xs font-bold leading-relaxed">
            أنت تعمل الآن في وضع الأوفلاين 📡
            <br />
            <span className="font-normal opacity-85 text-[11px]">البيانات متاحة وتُحفظ أي تعديلات للمزامنة فور عودة الإنترنت.</span>
          </div>
        </>
      )}
    </div>
  );
}

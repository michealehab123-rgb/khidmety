import { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { db, doc, getDoc } from '../firebase';
import { getLastFridayDate, isActivityCheckWindowOpen } from '../utils/dateHelpers';

const PUBLIC_AUTH_PATHS = ['/login', '/admin/login', '/parent/login', '/servant/register'];

/**
 * useServantActivityCheck
 * ─────────────────────────────────────────────────────────────────────────────
 * فحص حالة توثيق نشاط الخادم للجمعة الماضية ("أنا رايح فين؟").
 * - يفحص ما إذا كان المستخدم خادماً غير معفى (ليس أدمن عام ولا طالب ولا ولي أمر، وليس معلقاً/محذوفاً/موقوفاً).
 * - يتأكد من تفعيل نافذة الفحص (من فجر السبت وحتى نهاية الخميس).
 * - يتحقق من وجود مستند التوثيق في مجموعة servantActivityLogs بالمعرف:
 *   {servantId}_{lastFridayDate}
 * - في حال عدم وجود المستند، يحدد isPendingCheck = true لتفعيل القفل الإجباري.
 */
export function useServantActivityCheck() {
  const { servant, user, isGeneralAdmin, isStudent, isParent, loading: authLoading } = useAuth();
  const { pathname } = useLocation();
  const [isPendingCheck, setIsPendingCheck] = useState(false);
  const [checking, setChecking] = useState(true);
  const [lastFridayDate, setLastFridayDate] = useState(() => getLastFridayDate());

  const checkActivity = useCallback(async () => {
    // 1. انتظار انتهاء تحميل حالة المصادقة
    if (authLoading || servant === undefined) {
      return;
    }

    // عدم تفعيل القفل على صفحات تسجيل الدخول أو التسجيل
    if (PUBLIC_AUTH_PATHS.includes(pathname)) {
      setIsPendingCheck(false);
      setChecking(false);
      return;
    }

    // دعم معلمة الاختبار السريع في الرابط: ?testServantGuard=true
    const isTestMode = typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('testServantGuard') === 'true';

    // 2. فحص الاستثناءات:
    // - الأدمن العام، المخدومون، وأولياء الأمور مستثنون
    // - الحسابات المعلقة أو المرفوضة أو المحذوفة أو الموقوفة مستثناة
    // - الخادم الذي تم تعطيل المتابعة الذاتية له (allowSelfFollowUp === false) مستثنى
    const isInactiveServant = !servant
      || servant.isDeleted === true
      || servant.isActive === false
      || ['pending', 'rejected', 'deleted'].includes(servant.status);

    if (!isTestMode) {
      if (isGeneralAdmin || isStudent || isParent || isInactiveServant || servant.allowSelfFollowUp === false) {
        setIsPendingCheck(false);
        setChecking(false);
        return;
      }

      // 3. فحص نافذة التفعيل (من السبت إلى الخميس؛ يوم الجمعة معطل لأن الخدمة جارية)
      if (!isActivityCheckWindowOpen()) {
        setIsPendingCheck(false);
        setChecking(false);
        return;
      }
    }

    const friday = getLastFridayDate();
    setLastFridayDate(friday);

    const servantId = String(servant?.id || servant?.code || servant?.servantCode || user?.uid || '');
    if (!servantId && !isTestMode) {
      setIsPendingCheck(false);
      setChecking(false);
      return;
    }

    const docId = `${servantId}_${friday}`;

    // التحقق أولاً من الكاش المحلي لتسريع الاستجابة وتقليل القراءات
    const cacheKey = `servant_activity_logged_${docId}`;
    if (!isTestMode && localStorage.getItem(cacheKey) === 'true') {
      setIsPendingCheck(false);
      setChecking(false);
      return;
    }

    try {
      setChecking(true);
      const docRef = doc(db, 'servantActivityLogs', docId);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        localStorage.setItem(cacheKey, 'true');
        setIsPendingCheck(false);
      } else {
        setIsPendingCheck(true);
      }
    } catch (err) {
      console.error('[useServantActivityCheck] Error fetching activity log:', err);
      // في حالة انقطاع الاتصال نعتمد على الكاش إن وجد
      if (localStorage.getItem(cacheKey) === 'true') {
        setIsPendingCheck(false);
      } else {
        setIsPendingCheck(true);
      }
    } finally {
      setChecking(false);
    }
  }, [authLoading, servant, user, isGeneralAdmin, isStudent, isParent, pathname]);

  useEffect(() => {
    checkActivity();
  }, [checkActivity]);

  return {
    isPendingCheck,
    setIsPendingCheck,
    checking,
    lastFridayDate,
    recheck: checkActivity,
    servant
  };
}

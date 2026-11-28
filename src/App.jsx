import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AppUpdateProvider } from './context/AppUpdateContext';
import { CartProvider } from './context/CartContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Navbar from './components/Navbar';
import OfflineBanner from './components/OfflineBanner';
import MobileNativeBridge from './components/MobileNativeBridge';
import ErrorBoundary from './components/ErrorBoundary';
import { initOfflineQueueListener } from './services/offlineQueue';
import ServantActivityGuardModal from './components/modals/ServantActivityGuardModal';

// ── دالة ذكية لتحميل الصفحات الكسولة مع إعادة المحاولة التلقائية والتحديث عند انقطاع الاتصال أو تحديث السيرفر ──
function lazyWithRetry(componentImport) {
  return lazy(async () => {
    const pageHasBeenForceRefreshed = sessionStorage.getItem('page-has-force-refreshed') === 'true';
    try {
      const component = await componentImport();
      sessionStorage.setItem('page-has-force-refreshed', 'false');
      return component;
    } catch (error) {
      console.warn('[lazyWithRetry] Error importing page chunk:', error);
      if (!pageHasBeenForceRefreshed) {
        sessionStorage.setItem('page-has-force-refreshed', 'true');
        window.location.reload();
        return { default: () => null };
      }
      throw error;
    }
  });
}

// ── Auth Pages (صغيرة الحجم ويُحتاج إليها مبكراً، تُحمَّل مباشرة) ───────────
import StudentLogin from './pages/StudentLogin';
import AdminLogin from './pages/AdminLogin';
import ParentLogin from './pages/ParentLogin';
import ServantRegister from './pages/ServantRegister';

// ── Parent Portal ────────────────────────────────────────────────────────────
const ParentDashboard = lazyWithRetry(() => import('./pages/ParentDashboard'));

// ── Student Portal ───────────────────────────────────────────────────────────
const StudentDashboard = lazyWithRetry(() => import('./pages/StudentDashboard'));
const StudentVirtues   = lazyWithRetry(() => import('./pages/StudentVirtues'));
const StudentStore     = lazyWithRetry(() => import('./pages/StudentStore'));
const StudentProduct   = lazyWithRetry(() => import('./pages/StudentProduct'));
const Cart             = lazyWithRetry(() => import('./pages/Cart'));

// ── Servant Portal ───────────────────────────────────────────────────────────
const ServantDashboard     = lazyWithRetry(() => import('./pages/ServantDashboard'));
const ServantProfile       = lazyWithRetry(() => import('./pages/ServantProfile'));
const ServantFollowUpReport = lazyWithRetry(() => import('./pages/ServantFollowUpReport'));
const AdminAttendance      = lazyWithRetry(() => import('./pages/AdminAttendance'));
const Visitation           = lazyWithRetry(() => import('./pages/Visitation'));
const AdminOrders          = lazyWithRetry(() => import('./pages/AdminOrders'));
const AdminStudentProfile  = lazyWithRetry(() => import('./pages/AdminStudentProfile'));
const QrScannerPage        = lazyWithRetry(() => import('./pages/QrScannerPage'));
const SendReports          = lazyWithRetry(() => import('./pages/SendReports'));
const AiDashboard          = lazyWithRetry(() => import('./pages/AiDashboard'));

// ── General Admin Portal ─────────────────────────────────────────────────────
const AdminDashboard     = lazyWithRetry(() => import('./pages/AdminDashboard'));
const AdminStore         = lazyWithRetry(() => import('./pages/AdminStore'));
const AdminServants      = lazyWithRetry(() => import('./pages/AdminServants'));
const AdminServantProfile = lazyWithRetry(() => import('./pages/AdminServantProfile'));
const AdminGifts         = lazyWithRetry(() => import('./pages/AdminGifts'));
const AdminSettings      = lazyWithRetry(() => import('./pages/AdminSettings'));

// ── Shared / Legacy Tool Pages ────────────────────────────────────────────────
const MyClass       = lazyWithRetry(() => import('./pages/MyClass'));
const ClassServants = lazyWithRetry(() => import('./pages/ClassServants'));
const MassReadings  = lazyWithRetry(() => import('./pages/MassReadings'));
const Events        = lazyWithRetry(() => import('./pages/Events'));

// ── استيرادات الفايربيز الخاصة بالإشعارات ────────────────────────────────────────
import { isSupported as isMessagingSupported, getMessaging, getToken } from 'firebase/messaging';
import { db, doc, updateDoc, deleteField, getDoc } from './firebase';

// ── Loading Spinner أثناء تحميل الصفحة الكسولة ───────────────────────────────
function PageLoader() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 dark:border-blue-400"></div>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400 font-bold">جاري التحميل...</p>
    </div>
  );
}

function RootRedirect() {
  const { isGeneralAdmin, isStageServant, isClassServant, isServant, isStudent, isParent, loading, servant } = useAuth();
  const navigate = useNavigate();

  // الـ Logic بتاع التوجيه للوحات التحكم
  useEffect(() => {
    if (loading || servant === undefined) return;

    const isRemembered = localStorage.getItem('rememberMe') === 'true' || localStorage.getItem('remember_me') === 'true';
    const hasActiveSession = isRemembered || sessionStorage.getItem('tempSessionActive') === 'true';
    if (hasActiveSession) {
      if (isGeneralAdmin) {
        navigate('/admin', { replace: true });
        return;
      } else if (isStageServant || isClassServant || isServant) {
        navigate('/servant', { replace: true });
        return;
      } else if (isStudent) {
        navigate('/student/dashboard', { replace: true });
        return;
      } else if (isParent) {
        navigate('/parent/dashboard', { replace: true });
        return;
      }
    }
    
    navigate('/login', { replace: true });
  }, [isGeneralAdmin, isStageServant, isClassServant, isServant, isStudent, isParent, loading, servant, navigate]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 dark:border-blue-400"></div>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400 font-bold">جاري تحميل الجلسة...</p>
    </div>
  );
}

// ── كود تفعيل الإشعارات بداخل الـ Main Layout ليبقى نشطاً ──
function NotificationTracker() {
  const { 
    loading, 
    user,
    servant, 
    student, 
    isGeneralAdmin, 
    isStageServant, 
    isClassServant, 
    isServant, 
    isStudent,
    isParent
  } = useAuth();

  const lastRegisteredUserId = useRef(null);
  const [onlineTick, setOnlineTick] = useState(0);

  useEffect(() => {
    const handleOnline = () => setOnlineTick((t) => t + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  useEffect(() => {
    const pending = localStorage.getItem('pendingTokenRemoval');
    if (pending) {
      try {
        const { collectionName, currentUserId, token } = JSON.parse(pending);
        if (collectionName && currentUserId && token) {
          console.log('[FCM Cleanup] Processing pending token removal from previous session...');
          const userRef = doc(db, collectionName, currentUserId);
          getDoc(userRef)
            .then((snap) => {
              if (snap.exists() && snap.data().fcmToken === token) {
                updateDoc(userRef, { 
                  fcmToken: deleteField(),
                  fcmTokens: deleteField() // تنظيف الحقل القديم أيضاً بالمرة
                })
                .then(() => console.log('[FCM Cleanup ✅] Pending token removed successfully.'))
                .catch((e) => console.warn('[FCM Cleanup ❌] Failed to remove pending token:', e));
              } else {
                console.log('[FCM Cleanup] Token in database does not match pending token, skipping removal.');
              }
            })
            .catch((e) => console.warn('[FCM Cleanup ❌] Failed to fetch user doc for cleanup:', e));
        }
      } catch (e) {
        console.warn('[FCM Cleanup] Failed to parse pending removal data:', e);
      }
      localStorage.removeItem('pendingTokenRemoval');
    }
  }, []); // runs once on mount

  useEffect(() => {
    if (!navigator.onLine) {
      console.log('[FCM Tracker] Device is offline, skipping notification registration.');
      return;
    }

    if (loading || servant === undefined || isParent) {
      return;
    }

    let collectionName = '';
    let currentUserId = null;

    if (isStudent && student?.id) {
      collectionName = 'students';
      currentUserId = student.id;
    } else if ((isGeneralAdmin || isStageServant || isClassServant || isServant) && (servant?.id || user?.uid)) {
      collectionName = 'servants';
      currentUserId = servant?.id || user?.uid;
    }

    if (!currentUserId || !collectionName) {
      lastRegisteredUserId.current = null;
      return;
    }

    // تحقق من خيار "تذكرني" - لا نسجل توكن الإشعارات إلا إذا تم تفعيل تذكرني
    const isRemembered = localStorage.getItem('rememberMe') === 'true' || localStorage.getItem('remember_me') === 'true';
    if (!isRemembered) {
      console.log('[FCM Tracker] rememberMe is false/null. Skipping token registration.');
      return;
    }

    if (lastRegisteredUserId.current === currentUserId) {
      return;
    }

    isMessagingSupported().then((supported) => {
      if (!supported) {
        console.log('[FCM Tracker] Messaging not supported in this browser context.');
        return;
      }
      try {
        const messaging = getMessaging();
        console.log('[FCM Tracker] Requesting notification permission...');

        Notification.requestPermission().then((permission) => {
          console.log('[FCM Tracker] Notification permission result:', permission);
          if (permission === 'granted') {
            if ('serviceWorker' in navigator) {
              navigator.serviceWorker.ready
                .then((registration) => {
                  const activeWorker = registration.active || registration.waiting || registration.installing;
                  const swUrl = activeWorker?.scriptURL || '';
                  if (!swUrl.includes('sw.js') && !swUrl.includes('firebase-messaging-sw')) {
                    console.warn('[FCM Tracker] Active SW is not sw.js, trying to register it...');
                    return navigator.serviceWorker.register('/sw.js', { scope: '/' })
                      .then(() => navigator.serviceWorker.ready);
                  }
                  return registration;
                })
                .then((registration) => {
                  return getToken(messaging, { 
                    vapidKey: 'BDnkjGySbQVnoSQXpcJB5YafONwklqK5edNUoEuyTJqOdYz2PvQby40zDrT5303ukwxwa_sIBDUqLZ43LUE6L-g',
                    serviceWorkerRegistration: registration
                  });
                })
                .then((currentToken) => {
                  if (currentToken) {
                    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://server-ochre-one-17.vercel.app';
                    fetch(`${backendUrl}/api/register-token`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        userId: currentUserId,
                        collectionName,
                        token: currentToken
                      })
                    })
                    .then(res => res.json())
                    .then((data) => {
                      if (data.success) {
                        console.log(`[FCM ✅] Token registered via server for: ${collectionName}/${currentUserId}`);
                        lastRegisteredUserId.current = currentUserId;
                      } else {
                        console.error(`[FCM ❌] Token registration error:`, data.error);
                      }
                    })
                    .catch((err) => console.error('[FCM ❌] Token registration request failed:', err));
                  } else {
                    console.warn('[FCM Tracker] getToken() returned null - check VAPID key and SW registration.');
                  }
                })
                .catch((err) => {
                  console.error('[FCM ❌] Token retrieval failed:', err.code, err.message);
                });
            } else {
              console.warn('[FCM Tracker] Service Worker not supported in this browser.');
            }
          }
        });
      } catch (error) {
        console.error('[FCM Error] Initialization failed:', error);
      }
    }).catch(() => {});
  }, [loading, user, servant, student, isGeneralAdmin, isStageServant, isClassServant, isServant, isStudent, isParent, onlineTick]);

  return null;
}

function MainErrorBoundary({ children }) {
  const location = useLocation();
  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>;
}

function AutoSyncListener() {
  useEffect(() => {
    const unsub = initOfflineQueueListener();
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppUpdateProvider>
        <BrowserRouter>
          <AuthProvider>
            <MobileNativeBridge />
            <OfflineBanner />
            <AutoSyncListener />
            <NotificationTracker />
            <ServantActivityGuardModal />
            <CartProvider>
              <div className="min-h-screen bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-50 font-sans transition-colors duration-300">
                <Navbar />
                <main className="container mx-auto pb-10">
                  <MainErrorBoundary>
                    <Suspense fallback={<PageLoader />}>
                      <Routes>

                        {/* ── Splash ─────────────────────────────────────────────── */}
                        <Route path="/" element={<RootRedirect />} />

                        {/* ── Auth Pages ─────────────────────────────────────────── */}
                        <Route path="/login"        element={<StudentLogin />} />
                        <Route path="/admin/login"  element={<AdminLogin />} />
                        <Route path="/parent/login" element={<ParentLogin />} />
                        <Route path="/servant/register" element={<ServantRegister />} />
                        <Route path="/admin-dashboard" element={<Navigate to="/admin" replace />} />
                        <Route path="/servant-dashboard" element={<Navigate to="/servant" replace />} />

                        {/* PARENT PORTAL */}
                        <Route path="/parent/dashboard" element={<ProtectedRoute><ParentDashboard /></ProtectedRoute>} />
                        <Route path="/parent/events"    element={<ProtectedRoute><Events /></ProtectedRoute>} />
                        <Route path="/parent"           element={<Navigate to="/parent/dashboard" replace />} />

                        {/* STUDENT PORTAL */}
                        <Route path="/student/dashboard"   element={<ProtectedRoute><StudentDashboard /></ProtectedRoute>} />
                        <Route path="/student/virtues"     element={<ProtectedRoute><StudentVirtues /></ProtectedRoute>} />
                        <Route path="/student/events"      element={<ProtectedRoute><Events /></ProtectedRoute>} />
                        <Route path="/student/store"       element={<ProtectedRoute><StudentStore /></ProtectedRoute>} />
                        <Route path="/student/product/:id" element={<ProtectedRoute><StudentProduct /></ProtectedRoute>} />
                        <Route path="/student/cart"        element={<ProtectedRoute><Cart /></ProtectedRoute>} />
                        <Route path="/student"             element={<Navigate to="/student/dashboard" replace />} />

                        {/* SERVANT PORTAL */}
                        <Route path="/servant/dashboard"  element={<ProtectedRoute><ServantDashboard /></ProtectedRoute>} />
                        <Route path="/servant/profile"    element={<ProtectedRoute><ServantProfile /></ProtectedRoute>} />
                        <Route path="/servant/reports"    element={<ProtectedRoute><ServantFollowUpReport /></ProtectedRoute>} />
                        <Route path="/servant/events"     element={<ProtectedRoute><Events /></ProtectedRoute>} />
                        <Route path="/servant/attendance" element={<ProtectedRoute><AdminAttendance /></ProtectedRoute>} />
                        <Route path="/servant/visitation" element={<ProtectedRoute><Visitation /></ProtectedRoute>} />
                        <Route path="/servant/orders"     element={<ProtectedRoute><AdminOrders /></ProtectedRoute>} />
                        <Route path="/servant/student/:id" element={<ProtectedRoute><AdminStudentProfile /></ProtectedRoute>} />
                        <Route path="/servant/scanner"     element={<ProtectedRoute><QrScannerPage /></ProtectedRoute>} />
                        <Route path="/servant/send-reports" element={<ProtectedRoute><SendReports /></ProtectedRoute>} />
                        <Route path="/servant/ai"           element={<ProtectedRoute><AiDashboard /></ProtectedRoute>} />
                        <Route path="/servant"             element={<Navigate to="/servant/profile" replace />} />

                        {/* Shared routes */}
                        <Route path="/admin/store"  element={<ProtectedRoute><AdminStore /></ProtectedRoute>} />
                        <Route path="/admin/orders" element={<ProtectedRoute><AdminOrders /></ProtectedRoute>} />
                        <Route path="/admin/gifts"  element={<ProtectedRoute><AdminGifts /></ProtectedRoute>} />
                        <Route path="/servant/gifts" element={<ProtectedRoute><AdminGifts /></ProtectedRoute>} />
                        <Route path="/events"       element={<ProtectedRoute><Events /></ProtectedRoute>} />

                        {/* GENERAL ADMIN PORTAL */}
                        <Route path="/admin"                element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
                        <Route path="/admin/events"         element={<ProtectedRoute><Events /></ProtectedRoute>} />
                        <Route path="/admin/settings"       element={<ProtectedRoute><AdminSettings /></ProtectedRoute>} />
                        <Route path="/admin/servants"       element={<ProtectedRoute><AdminServants /></ProtectedRoute>} />
                        <Route path="/admin/servant/:id"    element={<ProtectedRoute><AdminServantProfile /></ProtectedRoute>} />
                        <Route path="/admin/attendance"     element={<ProtectedRoute><AdminAttendance /></ProtectedRoute>} />
                        <Route path="/admin/visitation"     element={<ProtectedRoute><Visitation /></ProtectedRoute>} />
                        <Route path="/admin/student/:id"    element={<ProtectedRoute><AdminStudentProfile /></ProtectedRoute>} />
                        <Route path="/admin/scanner"        element={<ProtectedRoute><QrScannerPage /></ProtectedRoute>} />
                        <Route path="/admin/ai"             element={<ProtectedRoute><AiDashboard /></ProtectedRoute>} />

                        {/* Shared Tool Routes */}
                        <Route path="/my-class"       element={<ProtectedRoute><MyClass /></ProtectedRoute>} />
                        <Route path="/class-servants" element={<ProtectedRoute><ClassServants /></ProtectedRoute>} />
                        <Route path="/mass-readings"  element={<ProtectedRoute><MassReadings /></ProtectedRoute>} />

                        {/* Catch-all */}
                        <Route path="/server/*" element={<Navigate to="/admin" replace />} />
                        <Route path="*" element={<Navigate to="/" replace />} />

                      </Routes>
                    </Suspense>
                  </MainErrorBoundary>
                </main>
              </div>
            </CartProvider>
          </AuthProvider>
        </BrowserRouter>
      </AppUpdateProvider>
    </QueryClientProvider>
  );
}

export default App;
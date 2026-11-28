import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldCheck, Sun, Moon } from 'lucide-react';
import { doc, getDoc, db, collection, query, where, getDocs } from '../firebase';
import { normalizeArabic, convertArabicNumerals } from '../utils/dashboardHelpers';

const buildPhoneVariants = (raw) => {
  const digits = convertArabicNumerals(String(raw || '')).replace(/\D/g, '');
  if (digits.length < 10) return [];
  let local = digits;
  if (local.startsWith('0020') && local.length === 14) {
    local = '0' + local.substring(4);
  } else if (local.startsWith('20') && local.length === 12) {
    local = '0' + local.substring(2);
  } else if (local.length === 10 && local.startsWith('1')) {
    local = '0' + local;
  }
  const withoutLeadingZero = local.startsWith('0') ? local.substring(1) : local;
  return [...new Set([raw.trim(), digits, local, withoutLeadingZero, `2${local}`, `+2${local}`])];
};

const AdminLogin = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const { login, logout, loginServantByCode, isGeneralAdmin, isStageServant, isClassServant, isServant, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Smart Auto-Redirect: only auto-redirect if session is explicitly remembered & not adding new account
  useEffect(() => {
    if (authLoading) return;
    const isAddingAccount = location.search.includes('addAccount=true');
    if (isAddingAccount) return;

    const isRemembered = localStorage.getItem('rememberMe') === 'true';
    if (isRemembered) {
      if (isGeneralAdmin) {
        navigate('/admin', { replace: true });
      } else if (isStageServant || isClassServant || isServant) {
        navigate('/servant', { replace: true });
      }
    }
  }, [isGeneralAdmin, isStageServant, isClassServant, isServant, authLoading, navigate, location]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const rawInput = convertArabicNumerals(email.trim());
    const cleanInput = rawInput.toLowerCase();
    const codeCandidate = cleanInput.includes('@') ? cleanInput.split('@')[0] : cleanInput;
    const rawPassword = convertArabicNumerals(password.trim());

    // Offline Fallback Check for Servants/Admins:
    if (!navigator.onLine) {
      try {
        const saved = localStorage.getItem('savedAccounts');
        if (saved) {
          const list = JSON.parse(saved);
          const match = list.find(a =>
            (a.email && a.email.toLowerCase() === cleanInput) ||
            (String(a.code || '') === codeCandidate || String(a.id || '') === codeCandidate || String(a.id || '') === rawInput) ||
            (a.phone && String(a.phone) === rawInput)
          );

          if (match) {
            const savedPass = convertArabicNumerals(String(match.password || match.code || match.servantCode || '').trim());
            const isValidOfflinePass = Boolean(savedPass) && (savedPass === rawPassword || (Boolean(match.password) && match.password === password));
            if (isValidOfflinePass) {
              await loginServantByCode(match, rememberMe);
              navigate(match.type === 'admin' ? '/admin' : '/servant', { replace: true });
              return;
            } else {
              setError('كلمة المرور غير صحيحة.');
              setLoading(false);
              return;
            }
          }
        }
      } catch (offlineErr) {
        console.warn("Offline admin auth check failed:", offlineErr);
      }
      setError('لا يوجد اتصال بالإنترنت ولم يتم العثور على هذا الحساب محفوظاً على الجهاز.');
      setLoading(false);
      return;
    }

    try {
      // ── 1. محاولة البحث المستهدف في سجل الخدام والأمناء في Firestore أولاً ──
      let servantDoc = null;

      try {
        // فحص بالـ ID المباشر
        if (rawInput) {
          const docById = await getDoc(doc(db, 'servants', rawInput));
          if (docById.exists()) {
            servantDoc = docById;
          } else if (codeCandidate && codeCandidate !== rawInput) {
            const docByCode = await getDoc(doc(db, 'servants', codeCandidate));
            if (docByCode.exists()) servantDoc = docByCode;
          }
        }

        // استعلامات مفهرسة بديلة بدون تحميل الجدول بالكامل
        if (!servantDoc && codeCandidate) {
          const numCandidate = Number(codeCandidate);
          const codeValues = [...new Set([
            rawInput,
            codeCandidate,
            ...(Number.isFinite(numCandidate) ? [numCandidate] : [])
          ].filter(v => v !== ''))];

          if (codeValues.length > 0) {
            const byCodeSnap = await getDocs(query(collection(db, 'servants'), where('code', 'in', codeValues)));
            if (!byCodeSnap.empty) {
              servantDoc = byCodeSnap.docs[0];
            } else {
              const byServantCodeSnap = await getDocs(query(collection(db, 'servants'), where('servantCode', 'in', codeValues)));
              if (!byServantCodeSnap.empty) {
                servantDoc = byServantCodeSnap.docs[0];
              }
            }
          }
        }

        if (!servantDoc && cleanInput) {
          const emailValues = [...new Set([
            cleanInput,
            ...(codeCandidate ? [`${codeCandidate}@church.com`] : []),
            ...(rawInput && !rawInput.includes('@') ? [`${rawInput}@church.com`] : [])
          ].filter(Boolean))];

          if (emailValues.length > 0) {
            const byEmailSnap = await getDocs(query(collection(db, 'servants'), where('email', 'in', emailValues)));
            if (!byEmailSnap.empty) {
              servantDoc = byEmailSnap.docs[0];
            }
          }
        }

        if (!servantDoc) {
          const phoneVariants = buildPhoneVariants(rawInput);
          if (phoneVariants.length > 0) {
            const byPhoneSnap = await getDocs(query(collection(db, 'servants'), where('phone', 'in', phoneVariants)));
            if (!byPhoneSnap.empty) {
              servantDoc = byPhoneSnap.docs[0];
            }
          }
        }
      } catch (fsErr) {
        console.warn("Servant lookup in Firestore:", fsErr);
      }

      // إذا وُجد حساب خادم/أمين في قاعدة بيانات الخدام
      if (servantDoc && servantDoc.exists()) {
        const servantData = { id: servantDoc.id, ...servantDoc.data() };
        const roleNorm = normalizeArabic(servantData.role);
        const isGeneralAdminUser = servantDoc.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                                   servantData.isGeneralAdmin === true ||
                                   roleNorm === 'امين عام' ||
                                   roleNorm === 'خادم عام' ||
                                   roleNorm === 'عام' ||
                                   roleNorm === 'admin';

        // التحقق من كلمة المرور المخزنة في Firestore (أو الانتقال إلى Firebase Auth إذا كان الحساب بدون كلمة سر كود)
        const servantPassword = convertArabicNumerals(String(servantData.password || servantData.code || servantData.servantCode || '').trim());

        if (!servantPassword) {
          if (!cleanInput.includes('@')) {
            setError('هذا الحساب يتطلب تسجيل الدخول بالبريد الإلكتروني وكلمة المرور.');
            setLoading(false);
            return;
          }
          // Fall through to Path 2 (Firebase Auth email/password verification)
        } else {
          if (!isGeneralAdminUser && (servantData.status !== 'approved' || servantData.isActive === false)) {
            if (servantData.status === 'pending') {
              setError('هذا الحساب قيد المراجعة والقبول. يرجى الانتظار لحين التفعيل من المسؤول.');
            } else {
              setError('هذا الحساب غير مفعل أو تم إيقافه. يرجى التواصل مع المسؤول.');
            }
            setLoading(false);
            return;
          }

          if (servantPassword !== rawPassword && servantData.password !== password) {
            setError('كلمة المرور غير صحيحة. يرجى التأكد وإعادة المحاولة.');
            setLoading(false);
            return;
          }

          await logout(false);
          await loginServantByCode(servantData, rememberMe);

          if (isGeneralAdminUser) {
            navigate('/admin', { replace: true });
          } else {
            navigate('/servant', { replace: true });
          }
          return;
        }
      }

      // ── 2. إذا لم يكن مسجلاً بكلمة سر كود، وكانت صيغة الإدخال بريد إلكتروني → فحص Firebase Auth (الأدمن العام) ──
      if (cleanInput.includes('@')) {
        try {
          await logout(false);
          const userCredential = await login(cleanInput, password, rememberMe);
          const uid = userCredential.user.uid;

          let userDoc = await getDoc(doc(db, 'servants', uid));
          if (!userDoc.exists()) {
            userDoc = await getDoc(doc(db, 'users', uid));
          }

          if (userDoc.exists()) {
            const userData = userDoc.data();
            const roleNorm = normalizeArabic(userData?.role);
            const isGeneralAdminUser = userData?.isGeneralAdmin === true || 
                                       roleNorm === 'امين عام' || 
                                       roleNorm === 'خادم عام' || 
                                       roleNorm === 'عام' || 
                                       roleNorm === 'admin' ||
                                       cleanInput === 'michealehab123@gmail.com';

            if (!isGeneralAdminUser && (userData.status !== 'approved' || userData.isActive === false)) {
              await logout(false);
              if (userData.status === 'pending') {
                setError('هذا الحساب قيد المراجعة. يرجى الانتظار لحين التفعيل من المسؤول.');
              } else {
                setError('هذا الحساب غير مفعل أو تم إيقافه. يرجى التواصل مع المسؤول.');
              }
              setLoading(false);
              return;
            }

            if (isGeneralAdminUser) {
              navigate('/admin', { replace: true });
            } else {
              navigate('/servant', { replace: true });
            }
          } else {
            navigate('/admin', { replace: true });
          }
          return;
        } catch (authErr) {
          console.error('Firebase Auth error:', authErr);
          if (authErr.code === 'auth/invalid-credential' || authErr.code === 'auth/wrong-password') {
            setError('كلمة المرور أو البريد الإلكتروني غير صحيح. برجاء التأكد من كتابة كلمة المرور بالشكل الصحيح أو استخدام كود الخادم.');
          } else if (authErr.code === 'auth/user-not-found') {
            setError('هذا الحساب غير مسجل. يرجى التأكد من الكود أو البريد الإلكتروني.');
          } else if (authErr.code === 'auth/too-many-requests') {
            setError('تم إيقاف المحاولات مؤقتاً بسبب كثرة المحاولات الخاطئة. برجاء الانتظار قليلاً.');
          } else {
            setError('تعذر تسجيل الدخول. يرجى التأكد من صحة البيانات.');
          }
          setLoading(false);
          return;
        }
      }

      setError('كود الخادم أو البريد الإلكتروني غير مسجل بالسيستم.');
    } catch (err) {
      console.error('Login Error:', err);
      setError('حدث خطأ أثناء تسجيل الدخول. يرجى المحاولة مجدداً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0f172a] dark:text-slate-50 transition-colors duration-300 flex items-center justify-center p-4 relative" dir="rtl">
      
      {/* Theme Toggle Button */}
      <button
        type="button"
        onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        className="absolute top-4 right-4 p-2.5 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all duration-300 flex items-center justify-center border border-slate-200 dark:border-slate-800"
        aria-label="Toggle Theme"
      >
        {theme === 'light' ? (
          <Moon size={20} className="transition-transform duration-500 rotate-0" />
        ) : (
          <Sun size={20} className="transition-transform duration-500 rotate-180 text-amber-500" />
        )}
      </button>

      <div className="w-full max-w-md bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
        <div className="text-center mb-8">
          <div className="bg-blue-600/10 dark:bg-blue-500/10 w-16 h-16 rounded-xl flex items-center justify-center mx-auto mb-4 shadow-md">
            <ShieldCheck size={32} className="text-blue-600 dark:text-blue-400" />
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">لوحة التحكم</h1>
          <p className="text-slate-500 dark:text-slate-400 font-bold">تسجيل دخول المشرفين والخدام</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="dark:text-slate-300 text-base font-medium mb-1.5 block mr-1">البريد الإلكتروني أو كود الخادم</label>
            <input
              type="text"
              dir="ltr"
              className="bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl py-3 px-4 text-base w-full outline-none focus:border-blue-500 transition-all font-bold text-right"
              placeholder="كود الخادم أو البريد الإلكتروني (مثال: 4001)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="dark:text-slate-300 text-base font-medium mb-1.5 block mr-1">كلمة المرور</label>
            <input
              type="password"
              className="bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-blue-500 rounded-xl py-3 px-4 text-base w-full outline-none focus:border-blue-500 transition-all font-bold"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {/* Remember Me Checkbox */}
          <div className="flex items-center gap-2 mr-1">
            <input
              type="checkbox"
              id="rememberMe"
              className="w-4 h-4 text-blue-600 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded focus:ring-blue-500 dark:focus:ring-blue-600 focus:ring-2 accent-blue-600 dark:accent-blue-500 cursor-pointer"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <label htmlFor="rememberMe" className="text-sm font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              تذكرني
            </label>
          </div>

          {location.search.includes('addAccount=true') && (
            <div className="p-3 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-xl text-xs font-bold flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-500 shrink-0" />
              <span>إضافة حساب خادم/أمين جديد: يرجى تفعيل "تذكرني" للحفظ 📱</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 rounded-lg text-sm font-bold border border-rose-100 dark:border-rose-900/30">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="bg-blue-600 hover:bg-blue-500 dark:bg-blue-500 dark:hover:bg-blue-400 text-white font-bold rounded-xl py-3 text-lg transition-all shadow-md w-full disabled:opacity-50"
          >
            {loading ? 'جاري الدخول...' : 'دخول المشرفين'}
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 text-center flex flex-col gap-3">
            <Link to="/servant/register" className="text-blue-600 dark:text-blue-400 font-black hover:underline text-base">خادم جديد؟ سجل هنا</Link>
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 pt-1">
                <Link to={location.search.includes('addAccount=true') ? "/parent/login?addAccount=true" : "/parent/login"} className="hover:text-blue-500 dark:hover:text-blue-300 transition-colors">
                    بوابة ولي الأمر
                </Link>
                <span>•</span>
                <Link to={location.search.includes('addAccount=true') ? "/login?addAccount=true" : "/login"} className="underline hover:text-blue-500 dark:hover:text-blue-300 transition-colors">
                    دخول المخدومين
                </Link>
            </div>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;

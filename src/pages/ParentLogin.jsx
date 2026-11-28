import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { collection, getDocs, doc, onSnapshot, db } from '../firebase';
import { Users, Lock, Smartphone, ArrowRight, AlertCircle, Sun, Moon, HelpCircle, X, MessageSquare, CheckCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { convertArabicNumerals } from '../utils/dashboardHelpers';

export default function ParentLogin() {
    const [phone, setPhone] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [rememberMe, setRememberMe] = useState(true);
    
    // Modal "نسيت كلمة السر / التسجيل لأول مرة"
    const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
    const [forgotPhone, setForgotPhone] = useState('');
    const [forgotError, setForgotError] = useState('');

    const [botConfig, setBotConfig] = useState(null);

    const navigate = useNavigate();
    const location = useLocation();
    const { logout, setParentSession, isParent, appSettings, loading: authLoading } = useAuth();
    const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');

    // Realtime listener to bot configuration
    useEffect(() => {
        const unsub = onSnapshot(doc(db, 'settings', 'bot_parent_auth'), (snap) => {
            if (snap.exists()) {
                setBotConfig(snap.data());
            }
        }, (err) => {
            console.warn("Could not fetch bot_parent_auth settings:", err);
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        const root = window.document.documentElement;
        if (theme === 'dark') {
            root.classList.add('dark');
        } else {
            root.classList.remove('dark');
        }
        localStorage.setItem('theme', theme);
    }, [theme]);

    // Smart Auto-Redirect: if session is remembered & user is parent, navigate to parent dashboard
    useEffect(() => {
        if (authLoading) return;
        const isAddingAccount = location.search.includes('addAccount=true');
        if (isAddingAccount) return;

        const isRemembered = localStorage.getItem('rememberMe') === 'true';
        if (isRemembered && isParent) {
            navigate('/parent/dashboard', { replace: true });
        }
    }, [isParent, authLoading, navigate, location]);

    // تنظيف وتوحيد رقم الهاتف (مع دعم الأرقام العربية)
    const cleanPhoneNumber = (rawPhone) => {
        if (!rawPhone) return '';
        let digits = convertArabicNumerals(String(rawPhone)).replace(/\D/g, '');
        if (digits.startsWith('0020') && digits.length === 14) {
            digits = '0' + digits.substring(4);
        } else if (digits.startsWith('20') && digits.length === 12) {
            digits = '0' + digits.substring(2);
        } else if (digits.length === 10 && digits.startsWith('1')) {
            digits = '0' + digits;
        }
        return digits;
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        const cleanedPhone = cleanPhoneNumber(phone);
        const trimmedPassword = password.trim();
        const normalizedPassword = convertArabicNumerals(trimmedPassword);

        if (!cleanedPhone || cleanedPhone.length < 9) {
            setError('يرجى إدخال رقم هاتف صحيح.');
            setLoading(false);
            return;
        }

        if (!trimmedPassword) {
            setError('يرجى إدخال كلمة السر.');
            setLoading(false);
            return;
        }

        try {
            // 1. Offline Fallback Check (without destroying active session until verified):
            if (!navigator.onLine) {
                try {
                    const saved = localStorage.getItem('savedAccounts');
                    if (saved) {
                        const list = JSON.parse(saved);
                        const match = list.find(a =>
                            (a.type === 'parent') &&
                            (cleanPhoneNumber(a.phone || a.code || a.id) === cleanedPhone)
                        );
                        if (match) {
                            const savedPass = match.password ? String(match.password).trim() : '';
                            const isValidOffline = Boolean(savedPass) && (
                                savedPass === trimmedPassword ||
                                convertArabicNumerals(savedPass) === normalizedPassword
                            );
                            if (isValidOffline) {
                                await logout(false);
                                await setParentSession(cleanedPhone, savedPass, rememberMe, match.children || []);
                                navigate('/parent/dashboard', { replace: true });
                                return;
                            } else {
                                setError('كلمة السر غير صحيحة.');
                                setLoading(false);
                                return;
                            }
                        }
                    }
                } catch (offlineErr) {
                    console.warn("Offline parent auth check failed:", offlineErr);
                }
                setError('لا يوجد اتصال بالإنترنت ولم يتم العثور على هذا الحساب محفوظاً على الجهاز.');
                setLoading(false);
                return;
            }

            // 2. Query Firestore for students linked to this parent phone
            const studentsRef = collection(db, 'students');
            
            const phoneVariations = [
                cleanedPhone,
                cleanedPhone.startsWith('0') ? cleanedPhone.substring(1) : '0' + cleanedPhone,
                '2' + cleanedPhone,
                '+2' + cleanedPhone
            ];

            const studentsSnap = await getDocs(studentsRef);
            const matchedStudents = [];

            studentsSnap.forEach((docSnap) => {
                const data = docSnap.data();
                const studentId = docSnap.id;
                
                // 1. Check for explicit parent phone(s) first
                const explicitParentPhones = [];
                if (data.parentPhone && String(data.parentPhone).trim()) {
                    const p = cleanPhoneNumber(data.parentPhone);
                    if (p) explicitParentPhones.push(p);
                }
                if (Array.isArray(data.parentsContacts)) {
                    data.parentsContacts.forEach(c => {
                        if (c && c.phone && String(c.phone).trim()) {
                            const p = cleanPhoneNumber(c.phone);
                            if (p) explicitParentPhones.push(p);
                        }
                    });
                }

                // If explicit parent phone(s) exist, ONLY allow login via those parent phone(s)
                let allowedParentPhones = [];
                if (explicitParentPhones.length > 0) {
                    allowedParentPhones = explicitParentPhones;
                } else {
                    // Fallback: If no explicit parent phone registered, allow student's personal phone
                    if (data.phone && String(data.phone).trim()) {
                        const p = cleanPhoneNumber(data.phone);
                        if (p) allowedParentPhones.push(p);
                    }
                    if (Array.isArray(data.phones)) {
                        data.phones.forEach(p => {
                            if (p && String(p).trim()) {
                                const cp = cleanPhoneNumber(p);
                                if (cp) allowedParentPhones.push(cp);
                            }
                        });
                    }
                }

                const isMatch = allowedParentPhones.some(p => phoneVariations.includes(p));
                if (isMatch) {
                    matchedStudents.push({ id: studentId, ...data });
                }
            });

            if (matchedStudents.length === 0) {
                setError('رقم الهاتف غير مسجل لأي مخدوم. يرجى مراجعة خادم الفصل لتحديث رقم الهاتف في الكشوفات.');
                setLoading(false);
                return;
            }

            // Check if any matched student has matching parentPassword
            let isValidPassword = false;
            let matchedStoredPassword = null;
            let hasExistingParentPassword = false;

            for (const st of matchedStudents) {
                if (st.parentPassword && String(st.parentPassword).trim()) {
                    hasExistingParentPassword = true;
                    const storedPass = String(st.parentPassword).trim();
                    if (storedPass === trimmedPassword || convertArabicNumerals(storedPass) === normalizedPassword) {
                        isValidPassword = true;
                        matchedStoredPassword = storedPass;
                        break;
                    }
                }
            }

            // Prevent unauthenticated zero-credential PIN initialization; require activation via WhatsApp Bot / Servant
            if (!hasExistingParentPassword) {
                setError('لم يتم تفعيل كلمة سر لهذا الرقم بعد. اضغط على «نسيت كلمة السر؟» بالأسفل لاستلامها وتفعيل حسابك فوراً عبر واتساب الخدمة.');
                setLoading(false);
                return;
            }

            if (isValidPassword) {
                await logout(false);
                await setParentSession(cleanedPhone, matchedStoredPassword, rememberMe, matchedStudents);
                navigate('/parent/dashboard', { replace: true });
            } else {
                setError('كلمة السر غير صحيحة. يمكنك الضغط على «نسيت كلمة السر؟» للحصول عليها عبر واتساب الخدمة.');
            }
        } catch (err) {
            console.error("Parent Login Error:", err);
            setError('حدث خطأ أثناء تسجيل الدخول، يرجى التأكد من اتصال الإنترنت والمحاولة مرة أخرى.');
        } finally {
            setLoading(false);
        }
    };

    // معالجة فتح واتساب لاستعادة أو تفعيل كلمة السر عبر البوت
    const handleProceedWhatsAppRecovery = (e) => {
        e.preventDefault();
        setForgotError('');

        const cleanedTargetPhone = cleanPhoneNumber(forgotPhone || phone);
        if (!cleanedTargetPhone || cleanedTargetPhone.length < 9) {
            setForgotError('يرجى كتابة رقم الهاتف المسجل بشكل صحيح.');
            return;
        }

        // Strictly use the dedicated Bot phone number (not general church numbers)
        const botWhatsApp = (botConfig?.botPhoneNumber && botConfig.botPhoneNumber.trim())
            || (appSettings?.botPhone && appSettings.botPhone.trim())
            || '01282200234';

        let cleanBotPhone = convertArabicNumerals(botWhatsApp).replace(/\D/g, '');
        if (cleanBotPhone.startsWith('01') && cleanBotPhone.length === 11) {
            cleanBotPhone = '20' + cleanBotPhone.substring(1);
        } else if (cleanBotPhone.length === 10 && cleanBotPhone.startsWith('1')) {
            cleanBotPhone = '20' + cleanBotPhone;
        } else if (!cleanBotPhone) {
            cleanBotPhone = '201282200234';
        }

        const message = `سلام ونعمة\nأرغب في الحصول على كلمة سر ولي الأمر الخاصة بي على تطبيق خدمتي.\nرقم الهاتف المسجل: ${cleanedTargetPhone}`;
        const url = `https://api.whatsapp.com/send?phone=${cleanBotPhone}&text=${encodeURIComponent(message)}`;
        window.open(url, '_blank');
        setIsForgotModalOpen(false);
    };

    const openForgotModal = () => {
        setForgotPhone(phone || '');
        setForgotError('');
        setIsForgotModalOpen(true);
    };

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0f172a] dark:text-slate-100 transition-colors duration-300 flex items-center justify-center p-4 relative" dir="rtl">
            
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

            <div className="w-full max-w-md bg-white dark:bg-[#1e293b] p-7 sm:p-8 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                
                {/* Header Card */}
                <div className="text-center mb-6">
                    <div className="bg-gradient-to-tr from-blue-600 to-indigo-600 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-blue-500/20 text-white">
                        <Users size={30} />
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-full text-xs font-black mb-2">
                        <span>بوابة ولي الأمر</span>
                    </div>
                    <h1 className="text-2xl font-black text-slate-900 dark:text-white">متابعة الأبناء والخدمة</h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-bold mt-1">
                        سجل الدخول برقم الهاتف وكلمة السر
                    </p>
                </div>

                {/* ── Notice Card: First time login or forgot password ── */}
                <div className="mb-5 p-3.5 bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 rounded-2xl text-xs sm:text-sm text-blue-950 dark:text-blue-200 font-bold leading-relaxed space-y-1">
                    <div className="flex items-center gap-1.5 text-blue-700 dark:text-blue-300 font-black">
                        <HelpCircle size={16} className="shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>تسجيل الدخول لأول مرة أو استعادة كلمة السر</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 text-xs font-medium pr-5">
                        إذا كنت تسجل لأول مرة أو نسيت كلمة السر، اضغط على «<button type="button" onClick={openForgotModal} className="text-blue-600 dark:text-blue-400 font-black underline hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer">نسيت كلمة السر؟</button>» بالأسفل لاستلامها وتفعيل حسابك فوراً.
                    </p>
                </div>

                {/* Form */}
                <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                        <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5 mr-1 flex items-center gap-1.5">
                            <Smartphone size={16} className="text-blue-500" />
                            <span>رقم هاتف ولي الأمر</span>
                        </label>
                        <input
                            type="tel"
                            dir="ltr"
                            inputMode="numeric"
                            className="w-full p-3.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl font-bold outline-none text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-base text-right"
                            placeholder="مثال: 01012345678"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            required
                        />
                    </div>

                    <div>
                        <div className="flex items-center justify-between mb-1.5 mr-1">
                            <label className="text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                <Lock size={16} className="text-blue-500" />
                                <span>كلمة السر</span>
                            </label>
                        </div>
                        <input
                            type="password"
                            dir="ltr"
                            className="w-full p-3.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl font-bold outline-none text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-base text-right"
                            placeholder="أدخل كلمة السر"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>

                    {/* Remember Me Checkbox & Forgot Password Link */}
                    <div className="flex items-center justify-between mr-1 pt-1">
                        <div className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="rememberMeParent"
                                className="w-4 h-4 text-blue-600 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded focus:ring-blue-500 focus:ring-2 accent-blue-600 cursor-pointer"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                            />
                            <label htmlFor="rememberMeParent" className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                                تذكرني للتبديل السريع
                            </label>
                        </div>

                        <button
                            type="button"
                            onClick={openForgotModal}
                            className="text-xs font-black text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                            نسيت كلمة السر؟
                        </button>
                    </div>

                    {location.search.includes('addAccount=true') && (
                        <div className="p-3 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-2xl text-xs font-bold">
                            إضافة حساب ولي أمر جديد للتبديل السريع
                        </div>
                    )}

                    {error && (
                        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 rounded-2xl text-xs sm:text-sm font-bold border border-rose-200 dark:border-rose-900/30 flex items-start gap-2 animate-in fade-in duration-200">
                            <AlertCircle size={18} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    <button 
                        type="submit" 
                        disabled={loading}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-2xl font-black text-base shadow-lg shadow-blue-500/25 transition-all duration-200 active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer mt-2"
                    >
                        {loading ? (
                            <>
                                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                <span>جاري التحقق والدخول...</span>
                            </>
                        ) : (
                            <>
                                <span>دخول ولي الأمر</span>
                                <ArrowRight size={18} />
                            </>
                        )}
                    </button>
                </form>

                {/* Switch Login Portals */}
                <div className="mt-8 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                    <Link to={location.search.includes('addAccount=true') ? "/login?addAccount=true" : "/login"} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        دخول المخدومين
                    </Link>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <Link to={location.search.includes('addAccount=true') ? "/admin/login?addAccount=true" : "/admin/login"} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        دخول المشرفين والخدام
                    </Link>
                </div>
            </div>

            {/* ── Modal: نسيت كلمة السر / استعادة وتفعيل الحساب ── */}
            {isForgotModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" dir="rtl">
                    <div className="w-full max-w-md bg-white dark:bg-[#1e293b] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-slate-800 dark:text-slate-100 animate-in zoom-in-95 duration-200">
                        
                        {/* Modal Header */}
                        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2.5 bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-2xl">
                                    <HelpCircle size={22} />
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-slate-900 dark:text-white">استعادة أو تفعيل كلمة السر</h3>
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">التواصل المباشر مع خدمة الكنيسة</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsForgotModalOpen(false)}
                                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Explanation Steps */}
                        <div className="bg-slate-50 dark:bg-[#0f172a] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                            <div className="flex items-start gap-2">
                                <CheckCircle size={16} className="text-blue-500 shrink-0 mt-0.5" />
                                <span>اكتب رقم هاتفك المسجل لدى كشوفات الكنيسة.</span>
                            </div>
                            <div className="flex items-start gap-2">
                                <CheckCircle size={16} className="text-blue-500 shrink-0 mt-0.5" />
                                <span>اضغط على زر «متابعة عبر واتساب» لفتح محادثة واتساب الخدمة برسالة جاهزة.</span>
                            </div>
                            <div className="flex items-start gap-2">
                                <CheckCircle size={16} className="text-blue-500 shrink-0 mt-0.5" />
                                <span>سيقوم الخادم بإرسال كلمة السر الخاصة بك لتسجيل الدخول فوراً.</span>
                            </div>
                        </div>

                        {/* Phone Form */}
                        <form onSubmit={handleProceedWhatsAppRecovery} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 mr-1 flex items-center gap-1.5">
                                    <Smartphone size={14} className="text-blue-500" />
                                    <span>رقم هاتف ولي الأمر</span>
                                </label>
                                <input
                                    type="tel"
                                    dir="ltr"
                                    inputMode="numeric"
                                    className="w-full p-3.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl font-bold outline-none text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-base text-right"
                                    placeholder="مثال: 01012345678"
                                    value={forgotPhone}
                                    onChange={(e) => setForgotPhone(e.target.value)}
                                    required
                                    autoFocus
                                />
                            </div>

                            {forgotError && (
                                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 rounded-2xl text-xs font-bold border border-rose-200 dark:border-rose-900/30 flex items-center gap-2 animate-in fade-in duration-150">
                                    <AlertCircle size={16} className="shrink-0" />
                                    <span>{forgotError}</span>
                                </div>
                            )}

                            <div className="pt-2 flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIsForgotModalOpen(false)}
                                    className="w-1/3 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-2xl transition-all cursor-pointer"
                                >
                                    إلغاء
                                </button>
                                <button
                                    type="submit"
                                    className="w-2/3 py-3 bg-[#25D366] hover:bg-[#20bd5a] text-white font-black text-xs sm:text-sm rounded-2xl shadow-lg transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <MessageSquare size={16} />
                                    <span>متابعة عبر واتساب</span>
                                </button>
                            </div>
                        </form>

                    </div>
                </div>
            )}

        </div>
    );
}

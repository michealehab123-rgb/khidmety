import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { collection, query, where, getDocs, updateDoc, doc, getDoc, db } from '../firebase';
import { Star, Sun, Moon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { convertArabicNumerals, normalizeArabic } from '../utils/dashboardHelpers';

export default function StudentLogin() {
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [rememberMe, setRememberMe] = useState(true);
    const navigate = useNavigate();
    const { logout, setStudentSession, isStudent, loading: authLoading } = useAuth();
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

    const location = useLocation();

    // Smart Auto-Redirect: only auto-redirect if session is explicitly remembered & not adding new account
    useEffect(() => {
        if (authLoading) return;
        const isAddingAccount = location.search.includes('addAccount=true');
        if (isAddingAccount) return;

        const isRemembered = localStorage.getItem('rememberMe') === 'true';
        if (isRemembered && isStudent) {
            navigate('/student/dashboard', { replace: true });
        }
    }, [isStudent, authLoading, navigate, location]);

    const handleLogin = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        try {
            const trimmedCode = convertArabicNumerals(code.trim());
            const normalizedPass = convertArabicNumerals(password.trim());

            if (!trimmedCode) {
                setError('برجاء كتابة كود المخدوم.');
                setLoading(false);
                return;
            }

            // Offline Fallback Check (without destroying active session until verified):
            if (!navigator.onLine) {
                try {
                    const saved = localStorage.getItem('savedAccounts');
                    if (saved) {
                        const list = JSON.parse(saved);
                        const match = list.find(a => (String(a.code) === trimmedCode || String(a.id) === trimmedCode) && a.type === 'student');
                        if (match) {
                            const matchPassNorm = match.password ? convertArabicNumerals(String(match.password).trim()) : '';
                            const isOfflineValid = match.password
                                ? (match.password === password || matchPassNorm === normalizedPass)
                                : (trimmedCode === normalizedPass);

                            if (isOfflineValid) {
                                await logout(false);
                                await setStudentSession(match.id, match.lastPasswordUpdate || 0, rememberMe);
                                navigate('/student/dashboard');
                                return;
                            } else {
                                setError('كلمة المرور غير صحيحة 🔒');
                                setLoading(false);
                                return;
                            }
                        }
                    }
                } catch (offlineErr) {
                    console.warn("Offline auth check failed:", offlineErr);
                }
                setError('لا يوجد اتصال بالإنترنت ولم يتم العثور على هذا الحساب محفوظاً على الجهاز 🌐');
                setLoading(false);
                return;
            }

            // Build safe code candidates (guarding against NaN in Firestore 'in' queries)
            const numCode = Number(trimmedCode);
            const codeCandidates = Number.isFinite(numCode)
                ? [...new Set([trimmedCode, numCode])]
                : [trimmedCode];

            // Strictly query the 'students' collection
            const userRef = collection(db, 'students');
            const q = query(userRef, where('code', 'in', codeCandidates));
            const querySnapshot = await getDocs(q);

            if (querySnapshot.empty) {
                // Check if this is a servant trying to log in
                let servantDoc = await getDoc(doc(db, 'servants', trimmedCode));
                let isServantAccount = servantDoc.exists();

                if (!isServantAccount) {
                    const servantQ = query(
                        collection(db, 'servants'),
                        where('code', 'in', codeCandidates)
                    );
                    const servantSnapshot = await getDocs(servantQ);
                    isServantAccount = !servantSnapshot.empty;
                }

                if (isServantAccount) {
                    setError("عذراً، هذه الصفحة مخصصة للمخدومين فقط. يرجى تسجيل الدخول من بوابة المشرفين والخدام.");
                } else {
                    setError("الكود غير صحيح، تأكد من الكود المطبوع على الكارنيه 🔎");
                }
            } else {
                const userDoc = querySnapshot.docs[0];
                const data = userDoc.data();

                // Extra guard: if this document somehow has a servant/admin role field
                const roleNorm = normalizeArabic(data?.role || '');
                if (
                    roleNorm.includes('فصل') ||
                    roleNorm.includes('مرحله') ||
                    roleNorm.includes('عام') ||
                    roleNorm.includes('خادم')
                ) {
                    setError("عذراً، هذه الصفحة مخصصة للمخدومين فقط. يرجى تسجيل الدخول من بوابة المشرفين والخدام.");
                    setLoading(false);
                    return;
                }

                let isValid = false;
                if (data.password !== undefined && data.password !== null && String(data.password) !== '') {
                    const storedPassNorm = convertArabicNumerals(String(data.password).trim());
                    isValid = String(data.password) === password || storedPassNorm === normalizedPass;
                } else {
                    isValid = trimmedCode === normalizedPass;
                    if (isValid) {
                        try {
                            await updateDoc(doc(db, 'students', userDoc.id), {
                                password: trimmedCode,
                                isPasswordChanged: false
                            });
                        } catch (migrateErr) {
                            console.error("Failed to migrate password", migrateErr);
                        }
                    }
                }

                if (isValid) {
                    const lastUpdate = data.lastPasswordUpdate ?
                        (data.lastPasswordUpdate.toMillis ? data.lastPasswordUpdate.toMillis() : data.lastPasswordUpdate)
                        : 0;
                    await logout(false);
                    await setStudentSession(userDoc.id, lastUpdate, rememberMe);
                    navigate('/student/dashboard');
                } else {
                    setError('كلمة المرور غير صحيحة، حاول مرة أخرى 🔒');
                }
            }
        } catch (err) {
            console.error("Login Error:", err);
            setError('حدث خطأ في الاتصال، تأكد من الإنترنت 🌐');
        } finally {
            setLoading(false);
        }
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

            <div className="w-full max-w-md bg-white dark:bg-[#1e293b] p-8 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                <div className="text-center mb-8">
                    <div className="bg-amber-100 dark:bg-amber-500/10 w-16 h-16 rounded-xl flex items-center justify-center mx-auto mb-4 shadow-sm">
                        <Star size={32} className="text-amber-500 fill-amber-500" />
                    </div>
                    <h1 className="text-2xl font-bold text-slate-800 dark:text-white">مدارس الأحد</h1>
                    <p className="text-slate-500 dark:text-slate-400 font-bold">تسجيل دخول المخدومين</p>
                </div>

                <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                        <label className="block text-base font-medium text-slate-500 dark:text-slate-300 mb-1 mr-1">كود المخدوم</label>
                        <input
                            type="text"
                            dir="ltr"
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-base text-right"
                            placeholder="مثلاً: 100234"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            required
                        />
                    </div>

                    <div>
                        <label className="block text-base font-medium text-slate-500 dark:text-slate-300 mb-1 mr-1">كلمة المرور</label>
                        <input
                            type="password"
                            className="w-full p-3 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl font-bold outline-none text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-base"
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
                            className="w-4 h-4 text-blue-600 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded focus:ring-blue-500 dark:focus:ring-blue-500/20 focus:ring-2 accent-blue-600 dark:accent-blue-500 cursor-pointer"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                        />
                        <label htmlFor="rememberMe" className="text-sm font-medium text-slate-500 dark:text-slate-300 cursor-pointer select-none">
                            تذكرني
                        </label>
                    </div>

                    {location.search.includes('addAccount=true') && (
                        <div className="p-3 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-xl text-xs font-bold flex items-center gap-2">
                            <Star size={16} className="text-amber-400 shrink-0" />
                            <span>إضافة حساب جديد: اختر "تذكرني" لحفظ الحساب للتبديل 📱</span>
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
                        className="w-full bg-blue-600 hover:bg-blue-500 dark:bg-blue-500 dark:hover:bg-blue-400 text-white py-3 rounded-xl font-semibold text-lg shadow-md transition-colors disabled:opacity-50"
                    >
                        {loading ? 'جاري الدخول...' : 'دخول المخدوم'}
                    </button>
                </form>

                <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-400 dark:text-slate-500">
                    <Link to={location.search.includes('addAccount=true') ? "/parent/login?addAccount=true" : "/parent/login"} className="hover:text-blue-500 dark:hover:text-blue-400 transition-colors">
                        بوابة ولي الأمر
                    </Link>
                    <span>•</span>
                    <Link to={location.search.includes('addAccount=true') ? "/admin/login?addAccount=true" : "/admin/login"} className="underline hover:text-blue-500 dark:hover:text-blue-400 transition-colors">
                        دخول المشرفين والخدام
                    </Link>
                </div>
            </div>
        </div>
    );
}

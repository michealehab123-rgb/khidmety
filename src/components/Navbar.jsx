import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { 
    LogOut, ShoppingCart, Sun, Moon, ShoppingBag, Menu, X, Bell, User, 
    Home, Users, ClipboardCheck, HeartHandshake, Store, PackageCheck, 
    ShieldCheck, BarChart3, BookOpen, Settings, ChevronLeft, Sparkles,
    Share2, Globe, Phone, MapPin, Copy, Check, Bus
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useAppUpdate } from '../context/AppUpdateContext';
import SyncButton from './SyncButton';
import NotificationModal from './NotificationModal';
import AccountMenuDropdown from './AccountMenuDropdown';
import AvatarViewerModal from './AvatarViewerModal';
import { db, collection, query, orderBy, onSnapshot } from '../firebase';

export default function Navbar() {
    const location = useLocation();
    const navigate = useNavigate();
    const cartContext = useCart();
    const getCartCount = cartContext ? cartContext.getCartCount : () => 0;
    const { isGeneralAdmin, isServant, isStudent, isParent, servant, student, parent, logout, loading, storeVisible, currentAccount, savedAccounts, appSettings } = useAuth();
    const { hasUpdate } = useAppUpdate();
    const [isOpen, setIsOpen] = useState(false);
    const [isBellModalOpen, setIsBellModalOpen] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const [showTooltip, setShowTooltip] = useState(false);

    // Multi-account menu & Avatar viewer state
    const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
    const [isAvatarViewerOpen, setIsAvatarViewerOpen] = useState(false);
    const [isPhoneModalOpen, setIsPhoneModalOpen] = useState(false);
    const [copiedPhoneId, setCopiedPhoneId] = useState(null);
    const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
    const [copiedWhatsAppId, setCopiedWhatsAppId] = useState(null);

    useEffect(() => {
        if (unreadCount > 0 || hasUpdate) {
            const t = setTimeout(() => setShowTooltip(true), 1500);
            return () => clearTimeout(t);
        } else {
            setShowTooltip(false);
        }
    }, [unreadCount, hasUpdate]);

    useEffect(() => {
        const currentUserId = servant?.id || student?.id || parent?.id;
        if (!currentUserId && !isGeneralAdmin) {
            setUnreadCount(0);
            return;
        }

        const q = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const lastRead = parseInt(localStorage.getItem(`lastReadNotifications_${currentUserId || 'admin'}`) || '0', 10);
            
            const now = new Date();
            const incoming = snapshot.docs.filter(docSnap => {
                const data = docSnap.data();
                if (!data.createdAt) return false;

                const createdAtTime = data.createdAt.toMillis ? data.createdAt.toMillis() : 0;
                const publishAtTime = data.publishAt?.toMillis ? data.publishAt.toMillis() : 0;
                const isScheduledForFuture = publishAtTime > createdAtTime + 1000;
                if (isScheduledForFuture && publishAtTime > now.getTime()) {
                    return false;
                }

                if (isStudent && student) {
                    return (data.recipientType === 'students' || data.recipientType === 'both') && (data.recipientIds?.includes(student.id));
                } else if (isServant && servant) {
                    return (data.recipientType === 'servants' || data.recipientType === 'both') && (data.recipientIds?.includes(servant.id));
                } else if (isGeneralAdmin) {
                    return false;
                }
                return false;
            });

            const unread = incoming.filter(msg => {
                const createdTime = msg.data().createdAt?.toMillis ? msg.data().createdAt.toMillis() : 0;
                return createdTime > lastRead;
            });

            setUnreadCount(unread.length);
        }, (error) => {
            console.error("Error listening to notifications badge:", error);
        });

        return () => unsubscribe();
    }, [servant, student, parent, isGeneralAdmin, isServant, isStudent, isParent]);

    const normalizeArabic = (str) => {
        if (!str) return '';
        return str
            .replace(/[أإآا]/g, 'ا')
            .replace(/[ىي]/g, 'ي')
            .replace(/[ةه]/g, 'ه')
            .trim();
    };
    const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
    const isStageAdmin = roleNorm.includes('مرحله');
    const isGenAdmin = isGeneralAdmin && !isStageAdmin;
    const isClassServant = isServant && !isStageAdmin;

    const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');

    useEffect(() => {
        const root = window.document.documentElement;
        root.classList.toggle('dark', theme === 'dark');
        localStorage.setItem('theme', theme);
    }, [theme]);

    useEffect(() => {
        setIsOpen(false);
    }, [location]);

    const toggleTheme = () => setTheme(t => t === 'light' ? 'dark' : 'light');

    const cleanPath = location.pathname.toLowerCase().trim().replace(/\/$/, '');
    if (loading || ['/login', '/admin/login', '/parent/login', '/servant/register', ''].includes(cleanPath)) {
        return null;
    }

    const isStudentsManagementTab = (search) => {
        const params = new URLSearchParams(search);
        const tab = params.get('tab');
        return ['attendance', 'bonus', 'directory', 'print_cards', 'stage_promotion', 'late_attendance'].includes(tab);
    };

    const isNotificationsTab = (search) => {
        const params = new URLSearchParams(search);
        return params.get('tab') === 'notifications';
    };

    const isOverviewTab = (search) => {
        const params = new URLSearchParams(search);
        const tab = params.get('tab');
        return !tab || tab === 'master_console';
    };

    const isActive = (path, searchCheck = null) => {
        if (searchCheck) {
            return location.pathname === path && searchCheck(location.search);
        }
        return location.pathname === path;
    };

    const getNavItems = () => {
        if (isParent) {
            return [
                { to: '/parent/dashboard', title: 'لوحة متابعة الأبناء', icon: Users, active: isActive('/parent/dashboard') },
                { to: '/parent/events', title: 'الفعاليات والرحلات', icon: Bus, active: isActive('/parent/events') },
            ];
        }

        if (isStudent && !isGeneralAdmin && !isServant) {
            const items = [
                { to: '/student/dashboard', title: 'البروفايل', icon: User, active: isActive('/student/dashboard') },
                { to: '/student/events', title: 'الفعاليات والرحلات', icon: Bus, active: isActive('/student/events') },
            ];
            if (storeVisible !== false) {
                items.push({ to: '/student/store', title: 'معرض الصفات', icon: Store, active: isActive('/student/store') });
            }
            return items;
        }

        if (isGenAdmin) {
            return [
                { to: '/admin', title: 'الرئيسية', icon: Home, active: isActive('/admin', isOverviewTab) },
                { to: '/admin?tab=attendance', title: 'إدارة المخدومين', icon: Users, active: isActive('/admin', isStudentsManagementTab) },
                { to: '/admin/attendance', title: 'كشوف حضور المخدومين', icon: ClipboardCheck, active: isActive('/admin/attendance') },
                { to: '/admin/visitation', title: 'الافتقاد والمتابعة', icon: HeartHandshake, active: isActive('/admin/visitation') },
                { to: '/admin/store', title: 'إدارة معرض الصفات', icon: Store, active: isActive('/admin/store') },
                { to: '/admin/orders', title: 'طلبات معرض الصفات', icon: PackageCheck, active: isActive('/admin/orders') },
                { to: '/mass-readings', title: 'قراءات القداس', icon: BookOpen, active: isActive('/mass-readings') },
                { to: '/admin/events', title: 'الفعاليات والرحلات', icon: Bus, active: isActive('/admin/events') },
                { to: '/admin/servants', title: 'إدارة خدام مدارس الأحد', icon: ShieldCheck, active: isActive('/admin/servants') },
                { to: '/admin?tab=notifications', title: 'إدارة الإشعارات', icon: Bell, active: isActive('/admin', isNotificationsTab) },
                { to: '/servant/send-reports', title: 'إرسال التقارير', icon: BarChart3, active: isActive('/servant/send-reports') },
                { to: '/admin/ai', title: 'الذكاء الاصطناعي', icon: Sparkles, active: isActive('/admin/ai') || isActive('/servant/ai') },
                { to: '/admin/settings', title: 'الإعدادات والتحكم', icon: Settings, active: isActive('/admin/settings') },
            ];
        }

        if (isStageAdmin) {
            const overviewPath = isGeneralAdmin ? '/admin' : '/servant/profile';
            const eventsPath = isGeneralAdmin ? '/admin/events' : '/servant/events';
            const idaraPath = isGeneralAdmin ? '/admin?tab=attendance' : '/servant/dashboard?tab=attendance';
            const notificationsPath = isGeneralAdmin ? '/admin?tab=notifications' : '/servant/dashboard?tab=notifications';
            const attendancePath = isGeneralAdmin ? '/admin/attendance' : '/servant/attendance';
            const visitationPath = isGeneralAdmin ? '/admin/visitation' : '/servant/visitation';

            const items = [
                { to: overviewPath, title: 'الرئيسية', icon: Home, active: isGeneralAdmin ? isActive('/admin', isOverviewTab) : isActive('/servant/profile') },
                { to: idaraPath, title: 'إدارة المخدومين', icon: Users, active: isGeneralAdmin ? isActive('/admin', isStudentsManagementTab) : isActive('/servant/dashboard', s => isStudentsManagementTab(s) || !s.includes('tab=')) },
                { to: attendancePath, title: 'كشوف حضور المخدومين', icon: ClipboardCheck, active: isActive(attendancePath) },
                { to: visitationPath, title: 'الافتقاد والمتابعة', icon: HeartHandshake, active: isActive(visitationPath) },
                { to: '/admin/store', title: 'إدارة معرض الصفات', icon: Store, active: isActive('/admin/store') },
                { to: '/admin/orders', title: 'طلبات معرض الصفات', icon: PackageCheck, active: isActive('/admin/orders') },
                { to: '/mass-readings', title: 'قراءات القداس', icon: BookOpen, active: isActive('/mass-readings') },
                { to: eventsPath, title: 'الفعاليات والرحلات', icon: Bus, active: isActive(eventsPath) },
                { to: '/admin/servants', title: 'إدارة خدام مدارس الأحد', icon: ShieldCheck, active: isActive('/admin/servants') },
                { to: notificationsPath, title: 'إدارة الإشعارات', icon: Bell, active: isGeneralAdmin ? isActive('/admin', isNotificationsTab) : isActive('/servant/dashboard', isNotificationsTab) },
                { to: '/servant/send-reports', title: 'إرسال التقارير', icon: BarChart3, active: isActive('/servant/send-reports') },
                { to: '/servant/ai', title: 'الذكاء الاصطناعي', icon: Sparkles, active: isActive('/servant/ai') },
            ];
            if (isGeneralAdmin) {
                items.push({ to: '/admin/settings', title: 'الإعدادات والتحكم', icon: Settings, active: isActive('/admin/settings') });
            }
            return items;
        }

        if (isClassServant) {
            const hasAssignedClasses = (Array.isArray(servant?.myClasses) && servant.myClasses.length > 0) || Boolean(servant?.assignedClass) || Boolean(servant?.assignment);
            const isOpeningOnly = Boolean(servant?.openingService) && !hasAssignedClasses;
            const classItems = [
                { to: '/servant/profile', title: 'الرئيسية', icon: Home, active: isActive('/servant/profile') },
                { to: '/servant/dashboard?tab=attendance', title: 'إدارة المخدومين', icon: Users, active: isActive('/servant/dashboard', s => isStudentsManagementTab(s) || !s.includes('tab=')) },
                { to: '/servant/attendance', title: 'كشوف حضور المخدومين', icon: ClipboardCheck, active: isActive('/servant/attendance') },
                { to: '/servant/visitation', title: 'الافتقاد والمتابعة', icon: HeartHandshake, active: isActive('/servant/visitation') },
                { to: '/admin/store', title: 'إدارة معرض الصفات', icon: Store, active: isActive('/admin/store') },
                { to: '/servant/orders', title: 'طلبات معرض الصفات', icon: PackageCheck, active: isActive('/servant/orders') },
                { to: '/mass-readings', title: 'قراءات القداس', icon: BookOpen, active: isActive('/mass-readings') },
                { to: '/servant/events', title: 'الفعاليات والرحلات', icon: Bus, active: isActive('/servant/events') },
                { to: '/servant/dashboard?tab=notifications', title: 'إدارة الإشعارات', icon: Bell, active: isActive('/servant/dashboard', isNotificationsTab) },
                { to: '/servant/send-reports', title: 'إرسال التقارير', icon: BarChart3, active: isActive('/servant/send-reports') },
                { to: '/servant/ai', title: 'الذكاء الاصطناعي', icon: Sparkles, active: isActive('/servant/ai') },
            ];
            if (isOpeningOnly) {
                const hiddenForOpening = ['/servant/dashboard?tab=attendance', '/servant/attendance', '/servant/visitation', '/admin/store', '/servant/orders', '/servant/dashboard?tab=notifications'];
                return classItems.filter(item => !hiddenForOpening.includes(item.to));
            }
            return classItems;
        }

        return [];
    };


    const navItems = getNavItems();

    return (
        <>
            <nav
                className="bg-white dark:bg-[#1e293b] border-b border-slate-100 dark:border-slate-800 px-4 py-2.5 shadow-sm flex justify-between items-center sticky top-0 z-50 transition-colors duration-300 print:hidden"
                dir="rtl"
            >
                {/* ── Logo & Hamburger ─────────────────────────────────── */}
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                    <button
                        onClick={() => setIsOpen(!isOpen)}
                        className="p-2.5 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-50 dark:bg-slate-800/80 hover:bg-blue-50/80 dark:hover:bg-blue-950/50 rounded-xl transition-all duration-300 border border-slate-200/80 dark:border-slate-700/80 hover:border-blue-300 dark:hover:border-blue-700/80 cursor-pointer flex items-center justify-center shadow-xs active:scale-95 group"
                        aria-label="Toggle Menu"
                        title="القائمة الرئيسية"
                    >
                        <Menu size={22} className="transition-transform duration-300 group-hover:scale-110" />
                    </button>

                    <span className="text-xl sm:text-2xl font-black bg-gradient-to-l from-blue-600 via-indigo-500 to-teal-400 bg-clip-text text-transparent select-none tracking-tight">
                        خدمتي
                    </span>
                </div>

                {/* ── Right side: Cart / Sync / Bell / Theme / Profile ────────────────────────── */}
                <div className="flex items-center gap-3">
                    {/* Cart (students only, hidden when store is disabled) */}
                    {isStudent && storeVisible !== false && (
                        <Link
                            to="/student/cart"
                            className="relative p-2 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                            <ShoppingCart size={22} />
                            {getCartCount() > 0 && (
                                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-white dark:border-[#1e293b]">
                                    {getCartCount()}
                                </span>
                            )}
                        </Link>
                    )}

                    {/* Sync Button */}
                    {!isStudent && <SyncButton />}

                    {/* Notification Bell */}
                    {!isGeneralAdmin && (
                        <div className="relative">
                            <button
                                onClick={() => {
                                    setIsBellModalOpen(true);
                                    const currentUserId = servant?.id || student?.id;
                                    localStorage.setItem(`lastReadNotifications_${currentUserId || 'admin'}`, Date.now().toString());
                                    setUnreadCount(0);
                                    setShowTooltip(false);
                                }}
                                className="relative p-2.5 text-slate-500 hover:text-[#271e48] dark:hover:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-all duration-300 flex items-center justify-center border border-transparent hover:border-slate-200 dark:hover:border-slate-700 cursor-pointer"
                                aria-label="Notifications"
                            >
                                <Bell size={18} />
                                {(unreadCount > 0 || hasUpdate) && (
                                    <span className="absolute top-1.5 right-1.5 bg-red-500 w-2.5 h-2.5 rounded-full border border-white dark:border-[#1e293b] animate-pulse"></span>
                                )}
                            </button>

                            {/* Tooltip bubble pointing from the bell */}
                            {showTooltip && (unreadCount > 0 || hasUpdate) && (
                                <div className="absolute right-[-70px] top-12 z-50 w-64 bg-white/95 dark:bg-indigo-950/60 dark:backdrop-blur-md text-slate-700 dark:text-indigo-100 p-3 rounded-xl shadow-xl border border-slate-200/80 dark:border-indigo-500/30 flex items-center gap-2 animate-bounce-subtle text-xs font-bold transition-all duration-300" dir="rtl">
                                    <div className="absolute -top-1.5 right-[86px] w-3 h-3 bg-white/95 dark:bg-indigo-950/60 border-l border-t border-slate-200/80 dark:border-indigo-500/30 transform rotate-45"></div>
                                    <div className="flex-1 text-right leading-relaxed">
                                        {hasUpdate 
                                            ? 'توجد نسخة جديدة متوفرة من التطبيق بمركز الإشعارات! 🚀'
                                            : 'لديك رسائل وتنبيهات غير مقروءة في مركز الإشعارات 🔔'}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Theme toggle */}
                    <button
                        onClick={toggleTheme}
                        className="p-2.5 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-all duration-300 flex items-center justify-center border border-transparent hover:border-slate-200 dark:hover:border-slate-700 cursor-pointer"
                        aria-label="Toggle Theme"
                    >
                        {theme === 'light'
                            ? <Moon size={18} className="transition-transform duration-500" />
                            : <Sun size={18} className="transition-transform duration-500 rotate-180 text-amber-400" />
                        }
                    </button>

                    {/* Profile Avatar & Account Switcher */}
                    <div className="relative">
                        <button
                            onClick={() => setIsAccountMenuOpen(!isAccountMenuOpen)}
                            className="p-0.5 rounded-full hover:scale-105 active:scale-95 transition-transform border-2 border-blue-500 shadow-sm group cursor-pointer"
                            aria-label="Account Menu"
                        >
                            <div className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden bg-gradient-to-tr from-blue-500 to-indigo-600 flex items-center justify-center">
                                {currentAccount?.photoUrl ? (
                                    <img
                                        src={currentAccount.photoUrl}
                                        alt={currentAccount.name}
                                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                                    />
                                ) : (
                                    <User size={20} className="text-white" />
                                )}
                                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white dark:border-[#1e293b]"></span>
                            </div>
                        </button>

                        <AccountMenuDropdown
                            isOpen={isAccountMenuOpen}
                            onClose={() => setIsAccountMenuOpen(false)}
                            onOpenAvatarViewer={() => setIsAvatarViewerOpen(true)}
                        />
                    </div>
                </div>
            </nav>

            {/* Avatar Viewer & Editor Modal */}
            <AvatarViewerModal
                isOpen={isAvatarViewerOpen}
                onClose={() => setIsAvatarViewerOpen(false)}
                currentPhotoUrl={currentAccount?.photoUrl}
                userName={currentAccount?.name}
                userRole={currentAccount?.role}
            />

            {/* ── Side Drawer Menu (RTL) ───────────────────────────────────────────── */}
            {isOpen && (
                <div dir="rtl" className="relative z-50">
                    {/* Backdrop */}
                    <div
                        className="fixed inset-0 bg-slate-950/40 dark:bg-black/65 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsOpen(false)}
                    />

                    {/* Side Drawer Panel */}
                    <div className="fixed top-0 bottom-0 right-0 w-full max-w-xs sm:max-w-sm bg-white dark:bg-[#1e293b] shadow-2xl z-50 flex flex-col border-l border-slate-200/80 dark:border-slate-800/80">
                        {/* Drawer Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/40">
                            <div className="flex flex-col gap-0.5 min-w-0">
                                <h2 className="text-xl font-black bg-gradient-to-l from-blue-600 via-indigo-500 to-teal-400 bg-clip-text text-transparent tracking-tight">
                                    خدمتي
                                </h2>
                                {currentAccount?.name && (
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate max-w-[210px]">
                                        مرحباً، {currentAccount.name}
                                    </span>
                                )}
                                {appSettings?.churchName && (
                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
                                        {appSettings.churchName}
                                    </span>
                                )}
                            </div>

                            <button
                                onClick={() => setIsOpen(false)}
                                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-all duration-200 cursor-pointer active:scale-90 shrink-0"
                                aria-label="إغلاق القائمة"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Navigation Links List */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-1.5 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700">
                            <div className="px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                الصفحات والتنقل
                            </div>

                            {navItems.map((item) => {
                                const Icon = item.icon;
                                const isItemActive = item.active;

                                return (
                                    <Link
                                        key={item.to}
                                        to={item.to}
                                        onClick={() => setIsOpen(false)}
                                        className={`group relative flex items-center justify-between p-3.5 rounded-2xl transition-all duration-200 transform active:scale-[0.98] ${
                                            isItemActive
                                                ? 'bg-gradient-to-l from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/25 font-black'
                                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/90 dark:hover:bg-slate-800/80 hover:translate-x-[-3px] font-bold'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3.5">
                                            <div className={`p-2.5 rounded-xl flex items-center justify-center transition-all duration-300 group-hover:scale-110 ${
                                                isItemActive
                                                    ? 'bg-white/20 text-white backdrop-blur-md shadow-inner'
                                                    : 'bg-slate-100 dark:bg-slate-800/90 text-blue-600 dark:text-blue-400 group-hover:bg-blue-500 group-hover:text-white dark:group-hover:bg-blue-600'
                                            }`}>
                                                <Icon size={19} />
                                            </div>
                                            <span className="text-sm sm:text-base tracking-tight leading-tight">{item.title}</span>
                                        </div>

                                        <ChevronLeft size={17} className={`transition-all duration-300 ${
                                            isItemActive 
                                                ? 'opacity-100 translate-x-0 text-white' 
                                                : 'opacity-0 translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 text-slate-400'
                                        }`} />
                                    </Link>
                                );
                            })}
                        </div>

                        {/* ── Unified Compact Drawer Footer & Social Links ── */}
                        {(() => {
                            const social = appSettings?.socialLinks || {};
                            const phoneList = Array.isArray(social.phoneNumbers) ? social.phoneNumbers.filter(p => Boolean(p.number)) : [];
                            
                            let whatsappList = Array.isArray(social.whatsappLinks) ? social.whatsappLinks.filter(w => Boolean(w.url)) : [];
                            if (whatsappList.length === 0 && social.whatsapp?.trim()) {
                                whatsappList = [{ id: 'default', title: 'واتساب الكنيسة', url: social.whatsapp.trim() }];
                            }

                            const hasAnySocial = Boolean(
                                social.facebook?.trim() || 
                                social.youtube?.trim() || 
                                social.instagram?.trim() || 
                                social.website?.trim() ||
                                social.mapsUrl?.trim() ||
                                phoneList.length > 0 ||
                                whatsappList.length > 0
                            );

                            const formatWhatsAppUrl = (val) => {
                                if (!val) return '';
                                if (val.startsWith('http://') || val.startsWith('https://')) return val;
                                const cleanDigits = val.replace(/[^0-9]/g, '');
                                return `https://wa.me/${cleanDigits}`;
                            };

                            const handlePhoneClick = () => {
                                if (phoneList.length === 1) {
                                    window.open(`tel:${phoneList[0].number}`, '_self');
                                } else if (phoneList.length > 1) {
                                    setIsPhoneModalOpen(true);
                                }
                            };

                            const handleWhatsAppClick = () => {
                                if (whatsappList.length === 1) {
                                    window.open(formatWhatsAppUrl(whatsappList[0].url), '_blank', 'noopener,noreferrer');
                                } else if (whatsappList.length > 1) {
                                    setIsWhatsAppModalOpen(true);
                                }
                            };

                            return (
                                <div className="px-3.5 py-2.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                                    {/* Top Info Row */}
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
                                            <span className="text-[11px] font-black text-slate-700 dark:text-slate-300">
                                                لينكات التواصل
                                            </span>
                                        </div>
                                        <span className="shrink-0 bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-lg text-[10px] font-black border border-blue-500/20">
                                            تطبيق خدمتي : إصدار 2.0
                                        </span>
                                    </div>

                                        {/* Social Action Icons Row */}
                                        {hasAnySocial && (
                                            <div className="flex flex-wrap items-center justify-center gap-1.5 shrink-0 pt-0.5">
                                                {/* Phone Button */}
                                                {phoneList.length > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={handlePhoneClick}
                                                        title={phoneList.length > 1 ? 'أرقام هواتف الكنيسة' : `اتصال: ${phoneList[0].title || phoneList[0].number}`}
                                                        className="w-8 h-8 rounded-lg bg-emerald-500/10 hover:bg-emerald-600 text-emerald-600 hover:text-white border border-emerald-500/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <Phone size={14} />
                                                    </button>
                                                )}

                                                {/* WhatsApp Button */}
                                                {whatsappList.length > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={handleWhatsAppClick}
                                                        title={whatsappList.length > 1 ? 'روابط وقنوات الواتساب' : `واتساب: ${whatsappList[0].title}`}
                                                        className="w-8 h-8 rounded-lg bg-[#25D366]/10 hover:bg-[#25D366] text-[#25D366] hover:text-white border border-[#25D366]/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                                                            <path d="M17.472 14.382c-.301-.15-1.78-.879-2.056-.98-.276-.1-.477-.15-.678.15-.2.3-.778.98-.954 1.18-.175.2-.351.225-.652.075-.3-.15-1.267-.467-2.414-1.49-1.147-1.023-1.921-2.288-2.146-2.673-.226-.386-.024-.595.126-.744.135-.135.3-.351.451-.527.151-.175.2-.3.301-.5.1-.2.05-.375-.025-.525-.075-.15-.678-1.636-.93-2.242-.244-.59-.493-.51-.678-.52l-.578-.01c-.2 0-.525.075-.8.375-.276.3-1.055 1.03-1.055 2.515s1.08 2.918 1.23 3.12c.15.2 2.126 3.247 5.151 4.555.72.311 1.282.497 1.72.637.724.23 1.383.198 1.904.12.58-.087 1.78-.727 2.03-1.43.25-.703.25-1.306.175-1.43-.075-.125-.276-.2-.577-.35zm-5.466 7.618h-.005c-3.109 0-6.155-.836-8.814-2.417l-.632-.375-6.544 1.716 1.746-6.38-.411-.654C-3.702 11.233-4.57 7.954-4.57 4.567c0-9.034 7.35-16.383 16.387-16.383 4.377 0 8.492 1.705 11.587 4.801 3.095 3.096 4.799 7.213 4.798 11.59 0 9.036-7.35 16.387-16.39 16.387zM12.006 2C6.488 2 2 6.488 2 12.006c0 1.97.574 3.896 1.66 5.545l.254.384-1.096 4.004 4.098-1.074.372.221c1.585.94 3.407 1.435 5.274 1.435h.004c5.518 0 10.006-4.488 10.006-10.006C22.012 6.488 17.524 2 12.006 2z"/>
                                                        </svg>
                                                    </button>
                                                )}

                                                {/* Google Maps Location */}
                                                {social.mapsUrl?.trim() && (
                                                    <a
                                                        href={social.mapsUrl.trim()}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="موقع الكنيسة الجغرافي (Google Maps)"
                                                        className="w-8 h-8 rounded-lg bg-amber-500/10 hover:bg-amber-600 text-amber-600 hover:text-white border border-amber-500/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <MapPin size={14} />
                                                    </a>
                                                )}

                                                {/* Facebook */}
                                                {social.facebook?.trim() && (
                                                    <a
                                                        href={social.facebook.trim()}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="فيسبوك"
                                                        className="w-8 h-8 rounded-lg bg-[#1877F2]/10 hover:bg-[#1877F2] text-[#1877F2] hover:text-white border border-[#1877F2]/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                                                            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                                                        </svg>
                                                    </a>
                                                )}

                                                {/* YouTube */}
                                                {social.youtube?.trim() && (
                                                    <a
                                                        href={social.youtube.trim()}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="يوتيوب"
                                                        className="w-8 h-8 rounded-lg bg-[#FF0000]/10 hover:bg-[#FF0000] text-[#FF0000] hover:text-white border border-[#FF0000]/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                                                            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                                                        </svg>
                                                    </a>
                                                )}

                                                {/* Instagram */}
                                                {social.instagram?.trim() && (
                                                    <a
                                                        href={social.instagram.trim()}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="إنستجرام"
                                                        className="w-8 h-8 rounded-lg bg-pink-500/10 hover:bg-gradient-to-tr hover:from-amber-500 hover:via-pink-500 hover:to-purple-600 text-pink-600 hover:text-white border border-pink-500/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                                                            <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                                                        </svg>
                                                    </a>
                                                )}

                                                {/* Website */}
                                                {social.website?.trim() && (
                                                    <a
                                                        href={social.website.trim()}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="الموقع الإلكتروني"
                                                        className="w-8 h-8 rounded-lg bg-teal-500/10 hover:bg-teal-600 text-teal-600 hover:text-white border border-teal-500/20 transition-all duration-150 hover:scale-105 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <Globe size={14} />
                                                    </a>
                                                )}
                                            </div>
                                        )}
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}

            {/* ── Multiple Phone Numbers Selector Modal ── */}
            {isPhoneModalOpen && (
                <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4" dir="rtl">
                    <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-sm shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-200">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="p-2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
                                    <Phone size={18} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white">أرقام هواتف الكنيسة 📞</h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">اختر الرقم المراد الاتصال به</p>
                                </div>
                            </div>

                            <button
                                onClick={() => setIsPhoneModalOpen(false)}
                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Phone Numbers List */}
                        <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                            {((appSettings?.socialLinks?.phoneNumbers || []).filter(p => Boolean(p.number))).map((item, idx) => (
                                <div 
                                    key={item.id || idx}
                                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 transition-all hover:border-emerald-500/30"
                                >
                                    <div className="space-y-0.5 flex-1 min-w-0">
                                        <div className="text-xs font-black text-slate-800 dark:text-white truncate">
                                            {item.title || 'هاتف الكنيسة'}
                                        </div>
                                        <div className="text-xs font-bold text-slate-500 dark:text-slate-400" dir="ltr">
                                            {item.number}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {/* Copy button */}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                navigator.clipboard.writeText(item.number);
                                                setCopiedPhoneId(item.id || idx);
                                                setTimeout(() => setCopiedPhoneId(null), 2000);
                                            }}
                                            title="نسخ الرقم"
                                            className="p-2 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl transition-all cursor-pointer"
                                        >
                                            {copiedPhoneId === (item.id || idx) ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                                        </button>

                                        {/* Direct Call button */}
                                        <a
                                            href={`tel:${item.number}`}
                                            className="flex items-center gap-1.5 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer"
                                        >
                                            <Phone size={13} />
                                            <span>اتصال</span>
                                        </a>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Modal Footer */}
                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={() => setIsPhoneModalOpen(false)}
                                className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer border-none"
                            >
                                إغلاق
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Multiple WhatsApp Links Selector Modal ── */}
            {isWhatsAppModalOpen && (
                <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4" dir="rtl">
                    <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-sm shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-200">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="p-2 bg-[#25D366]/10 text-[#25D366] rounded-xl">
                                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                                        <path d="M17.472 14.382c-.301-.15-1.78-.879-2.056-.98-.276-.1-.477-.15-.678.15-.2.3-.778.98-.954 1.18-.175.2-.351.225-.652.075-.3-.15-1.267-.467-2.414-1.49-1.147-1.023-1.921-2.288-2.146-2.673-.226-.386-.024-.595.126-.744.135-.135.3-.351.451-.527.151-.175.2-.3.301-.5.1-.2.05-.375-.025-.525-.075-.15-.678-1.636-.93-2.242-.244-.59-.493-.51-.678-.52l-.578-.01c-.2 0-.525.075-.8.375-.276.3-1.055 1.03-1.055 2.515s1.08 2.918 1.23 3.12c.15.2 2.126 3.247 5.151 4.555.72.311 1.282.497 1.72.637.724.23 1.383.198 1.904.12.58-.087 1.78-.727 2.03-1.43.25-.703.25-1.306.175-1.43-.075-.125-.276-.2-.577-.35zm-5.466 7.618h-.005c-3.109 0-6.155-.836-8.814-2.417l-.632-.375-6.544 1.716 1.746-6.38-.411-.654C-3.702 11.233-4.57 7.954-4.57 4.567c0-9.034 7.35-16.383 16.387-16.383 4.377 0 8.492 1.705 11.587 4.801 3.095 3.096 4.799 7.213 4.798 11.59 0 9.036-7.35 16.387-16.39 16.387zM12.006 2C6.488 2 2 6.488 2 12.006c0 1.97.574 3.896 1.66 5.545l.254.384-1.096 4.004 4.098-1.074.372.221c1.585.94 3.407 1.435 5.274 1.435h.004c5.518 0 10.006-4.488 10.006-10.006C22.012 6.488 17.524 2 12.006 2z"/>
                                    </svg>
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white">قنوات وجروبات الواتساب 💬</h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">اختر القناة أو الجروب المراد فتحه</p>
                                </div>
                            </div>

                            <button
                                onClick={() => setIsWhatsAppModalOpen(false)}
                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* WhatsApp Links List */}
                        <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                            {(() => {
                                const social = appSettings?.socialLinks || {};
                                let wList = Array.isArray(social.whatsappLinks) ? social.whatsappLinks.filter(w => Boolean(w.url)) : [];
                                if (wList.length === 0 && social.whatsapp?.trim()) {
                                    wList = [{ id: 'default', title: 'واتساب الكنيسة', url: social.whatsapp.trim() }];
                                }

                                const formatWhatsAppUrl = (val) => {
                                    if (!val) return '';
                                    if (val.startsWith('http://') || val.startsWith('https://')) return val;
                                    const cleanDigits = val.replace(/[^0-9]/g, '');
                                    return `https://wa.me/${cleanDigits}`;
                                };

                                return wList.map((item, idx) => (
                                    <div 
                                        key={item.id || idx}
                                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 transition-all hover:border-emerald-500/30"
                                    >
                                        <div className="space-y-0.5 flex-1 min-w-0">
                                            <div className="text-xs font-black text-slate-800 dark:text-white truncate">
                                                {item.title || 'واتساب الكنيسة'}
                                            </div>
                                            <div className="text-[11px] font-bold text-slate-400 dark:text-slate-500 truncate" dir="ltr">
                                                {item.url}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {/* Copy button */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(item.url);
                                                    setCopiedWhatsAppId(item.id || idx);
                                                    setTimeout(() => setCopiedWhatsAppId(null), 2000);
                                                }}
                                                title="نسخ الرابط"
                                                className="p-2 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl transition-all cursor-pointer"
                                            >
                                                {copiedWhatsAppId === (item.id || idx) ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                                            </button>

                                            {/* Open WhatsApp button */}
                                            <a
                                                href={formatWhatsAppUrl(item.url)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="flex items-center gap-1.5 py-2 px-3 bg-[#25D366] hover:bg-[#20bd5a] text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer"
                                            >
                                                <span>فتح</span>
                                            </a>
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>

                        {/* Modal Footer */}
                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={() => setIsWhatsAppModalOpen(false)}
                                className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer border-none"
                            >
                                إغلاق
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <NotificationModal isOpen={isBellModalOpen} onClose={() => setIsBellModalOpen(false)} />
        </>
    );
}


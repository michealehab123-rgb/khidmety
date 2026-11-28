import React, { useState, useEffect, useMemo } from 'react';
import {
  Lock,
  Unlock,
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  Loader2,
  Users,
  BookOpen,
  ShoppingBag,
  QrCode,
  HeartHandshake,
  Send,
  Eye,
  Sparkles,
  RefreshCw,
  Clock,
  Settings2,
  X,
  Sliders,
  Bell,
  Search,
  LayoutGrid,
  Bus
} from 'lucide-react';
import { db, doc, setDoc, deleteField, onSnapshot } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { logAuditEvent, AUDIT_CATEGORIES } from '../services/auditLogger';

// ── التصنيف الكامل والمنظم لصفحات وأقسام التطبيق القابلة للقفل ──
const PAGE_CATEGORIES = [
  {
    id: 'students_management_sub',
    title: 'إدارة المخدومين والتحضير (الأقسام الـ 7) 👥',
    desc: 'التحكم الدقيق في أقسام وتبويبات إدارة المخدومين ورصد الدرجات والكارنيهات',
    pages: [
      { 
        path: 'tab_attendance', 
        name: '1. تسجيل الحضور الأسبوعي والقداس', 
        menuName: 'إدارة المخدومين → تسجيل الحضور 📋',
        targetAudience: 'خدام الفصول وأمناء الخدمة 👨‍🏫',
        location: 'إدارة المخدومين → تبويب تسجيل الحضور',
        icon: CheckCircle, 
        desc: 'صفحة رصد حضور وغياب القداس والخدمة الأسبوعية ومنح الصفات والنقاط.',
        lockImpact: 'يمنع الخدام من رصد أو تعديل حضور الطلاب الأسبوعي.'
      },
      { 
        path: 'tab_bonus', 
        name: '2. بونص ونقاط المخدومين', 
        menuName: 'إدارة المخدومين → بونص 🌟',
        targetAudience: 'خدام الفصول وأمناء المراحل 👨‍🏫',
        location: 'إدارة المخدومين → تبويب بونص',
        icon: Sparkles, 
        desc: 'منح بونص ونقاط إضافية للطلاب المتميزين في الأنشطة والمسابقات وحفظ الألحان.',
        lockImpact: 'يوقف إضافة وتوزيع البونص والنقاط الإضافية مؤقتاً.'
      },
      { 
        path: 'tab_directory', 
        name: '3. كشوف الحضور / دليل المخدومين', 
        menuName: 'إدارة المخدومين → كشوف الحضور 📄',
        targetAudience: 'خدام الفصول 👨‍🏫',
        location: 'إدارة المخدومين → تبويب كشوف الحضور',
        icon: Users, 
        desc: 'كشف أسماء الطلاب المسجلين بالفصل مع بيانات التواصل وأرقام الهواتف.',
        lockImpact: 'يحجب كشوفات وبيانات مخدومي الفصل.'
      },
      { 
        path: 'tab_print_cards', 
        name: '4. طباعة الكارنيهات وأكواد QR', 
        menuName: 'إدارة المخدومين → طباعة الكارنيهات 💳',
        targetAudience: 'مسؤولي النظام وأمناء الخدمة 👨‍🏫',
        location: 'إدارة المخدومين → تبويب طباعة الكارنيهات',
        icon: Settings2, 
        desc: 'توليد وطباعة بطاقات الهوية الرقمية (ID Cards) والباركود للطلاب.',
        lockImpact: 'يوقف طباعة وتوليد كارنيهات الطلاب مؤقتاً.'
      },
      { 
        path: 'action_bulk_attendance', 
        name: '5. تسجيل الحضور دفعة واحدة (الجماعي)', 
        menuName: 'إدارة المخدومين → تسجيل دفعة واحدة 👥',
        targetAudience: 'خدام الفصول وأمناء المراحل 👨‍🏫',
        location: 'إدارة المخدومين → زر تسجيل دفعة واحدة',
        icon: Users, 
        desc: 'تحضير مجموعة طلاب أو الفصل بالكامل بنقرة واحدة سريعة.',
        lockImpact: 'يوقف التحضير الجماعي بنقرة واحدة.'
      },
      { 
        path: 'tab_late_attendance', 
        name: '6. تسجيل حضور متأخر', 
        menuName: 'إدارة المخدومين → حضور متأخر ⏰',
        targetAudience: 'خدام الفصول وأمناء الخدمة 👨‍🏫',
        location: 'إدارة المخدومين → تبويب حضور متأخر',
        icon: Clock, 
        desc: 'رصد الحضور للطلاب الذين حضروا بعد الميعاد المحدد للخدمة.',
        lockImpact: 'يمنع تسجيل الحضور المتأخر خارج المواعيد.'
      },
      { 
        path: '/servant/scanner', 
        aliasPaths: ['/admin/scanner'],
        name: '7. ماسح الـ QR لحضور الطلاب', 
        menuName: 'ماسح الـ QR 📷',
        targetAudience: 'خدام الاستقبال ورصد الأبواب 👨‍🏫',
        location: 'القائمة الجانبية ☰ → ماسح الـ QR',
        icon: QrCode, 
        desc: 'كاميرا مسح باركود QR من كروت المخدومين لرصد الحضور الذكي بالباب.',
        lockImpact: 'يوقف تشغيل كاميرا المسح وتسجيل الحضور بالـ QR.'
      },
    ]
  },
  {
    id: 'servants_main',
    title: 'الرئيسية والافتقاد ومتابعة الخدام 👨‍🏫',
    desc: 'لوحة الخادم، سجلات الافتقاد، ومتابعة خدام مدارس الأحد',
    pages: [
      { 
        path: '/servant/dashboard', 
        name: 'لوحة تحكم الخادم الرئيسية', 
        menuName: 'الرئيسية 🏠',
        targetAudience: 'خدام الفصول وأمناء الخدمة 👨‍🏫',
        location: 'الصفحة الأولى عند تسجيل دخول الخادم',
        icon: BookOpen, 
        desc: 'الشاشة الرئيسية للخادم لعرض ملخص حضور فصله والإحصائيات وأزرار الوصول السريع.',
        lockImpact: 'يحجب لوحة تحكم الخادم الرئيسية وتظهر له رسالة التحديث.'
      },
      { 
        path: '/admin/attendance', 
        aliasPaths: ['/servant/attendance'],
        name: 'كشوف حضور المخدومين (العامة)', 
        menuName: 'كشوف الحضور 📊',
        targetAudience: 'أمناء المراحل والخادم العام 👨‍🏫',
        location: 'القائمة الجانبية ☰ → كشوف الحضور والغياب',
        icon: CheckCircle, 
        desc: 'لوحة الكشوف وسجلات حضور وغياب مدارس الأحد لجميع المراحل والفصول.',
        lockImpact: 'يمنع تصفح تقارير وكشوف الحضور العامة.'
      },
      { 
        path: '/servant/visitation', 
        aliasPaths: ['/admin/visitation'],
        name: 'لوحة الافتقاد والمتابعة', 
        menuName: 'الافتقاد والمتابعة 📞',
        targetAudience: 'خدام الفصول وأمناء الافتقاد 👨‍🏫',
        location: 'القائمة الجانبية ☰ → الافتقاد والمتابعة',
        icon: HeartHandshake, 
        desc: 'سجل رصد ومتابعة الطلاب الغائبين وتوثيق الاتصالات التليفونية والزيارات المنزلية.',
        lockImpact: 'يوقف تسجيل وتعديل سجلات الافتقاد مؤقتاً.'
      },
      { 
        path: '/admin/servants', 
        name: 'إدارة خدام مدارس الأحد', 
        menuName: 'إدارة الخدام 👨‍🏫',
        targetAudience: 'الأمين العام وأمناء المراحل 👨‍🏫',
        location: 'القائمة الجانبية ☰ → خدام مدارس الأحد',
        icon: Users, 
        desc: 'سجلات حضور اجتماع الخدمة، وتحضير الدروس، وتوزيع الفصول بين الخدام.',
        lockImpact: 'يحجب صفحة إدارة ومتابعة خدام مدارس الأحد.'
      },
    ]
  },
  {
    id: 'store_section',
    title: 'معرض الصفات والجوائز 🎁',
    desc: 'إدارة كتالوج المنتجات واستقبال وتسليم طلبات الجوائز',
    pages: [
      { 
        path: '/admin/store', 
        name: 'إدارة معرض الصفات (الكتالوج)', 
        menuName: 'إدارة المعرض 🎁',
        targetAudience: 'مسؤولي المعرض وأمناء الخدمة 🎁',
        location: 'القائمة الجانبية ☰ → إدارة المعرض',
        icon: ShoppingBag, 
        desc: 'إضافة وتعديل المنتجات وأسعارها بالنقاط ورصيد المخزن المتاح.',
        lockImpact: 'يمنع تعديل منتجات المعرض أو إضافة هدايا جديدة.'
      },
      { 
        path: '/servant/orders', 
        aliasPaths: ['/admin/orders'],
        name: 'طلبات معرض الصفات (التسليم)', 
        menuName: 'طلبات المعرض 📦',
        targetAudience: 'مسؤولي المعرض وأمناء الخدمة 🎁',
        location: 'القائمة الجانبية ☰ → طلبات المعرض',
        icon: ShoppingBag, 
        desc: 'لوحة مراجعة طلبات استبدال النقاط المقدمة من الطلاب وتسليم الجوائز وخصم النقاط.',
        lockImpact: 'يمنع تسليم الهدايا أو مراجعة الطلبات أثناء فترة الجرد.'
      },
      { 
        path: '/servant/gifts', 
        aliasPaths: ['/admin/gifts'],
        name: 'جوائز المواظبة وأعياد الميلاد', 
        menuName: 'الجوائز والهدايا 🎂',
        targetAudience: 'خدام الفصول وأمناء المراحل 🎁',
        location: 'القائمة الجانبية ☰ → الجوائز والهدايا',
        icon: Sparkles, 
        desc: 'رصد وتسليم هدايا المواظبة المتتالية (الاستريك) وأعياد الميلاد للمخدومين.',
        lockImpact: 'يوقف تسليم جوائز المواظبة وأعياد الميلاد مؤقتاً.'
      },
    ]
  },
  {
    id: 'readings_reports',
    title: 'الطقوس والإشعارات والتقارير 📖',
    desc: 'قراءات القداس، إرسال التقارير، وإدارة الإشعارات والتنبيهات',
    pages: [
      { 
        path: '/mass-readings', 
        name: 'قراءات القداس (القطمارس)', 
        menuName: 'قراءات القداس 📖',
        targetAudience: 'جميع الخدام والمخدومين ⛪',
        location: 'القائمة الجانبية ☰ → قراءات القداس',
        icon: BookOpen, 
        desc: 'عرض قراءات قداس اليوم (البولس، الكاثوليكون، الإبركسيس، والسنكسار والإنجيل).',
        lockImpact: 'يحجب صفحة قراءات القداس مؤقتاً.'
      },
      { 
        path: '/events', 
        aliasPaths: ['/student/events', '/parent/events', '/servant/events', '/admin/events'],
        name: 'الفعاليات والرحلات', 
        menuName: 'الفعاليات والرحلات 🚌',
        targetAudience: 'الخدام والمخدومين وأولياء الأمور 🎒',
        location: 'القائمة الجانبية ☰ → الفعاليات والرحلات',
        icon: Bus, 
        desc: 'إدارة الرحلات والفعاليات وتسجيل وحجز المشتركين والمتابعة الحية للباصات.',
        lockImpact: 'يحجب صفحة الفعاليات والرحلات مؤقتاً لجميع البوابات.'
      },
      { 
        path: '/servant/ai', 
        aliasPaths: ['/admin/ai'],
        name: 'المساعد الذكي وبوت الواتساب (AI)', 
        menuName: 'المساعد الذكي 🤖',
        targetAudience: 'الأمناء والخدام المصرح لهم 🤖',
        location: 'القائمة الجانبية ☰ → المساعد الذكي',
        icon: Sparkles, 
        desc: 'لوحة إدارة قاعدة المعرفة والردود التلقائية لبوت الخدمة.',
        lockImpact: 'يحجب لوحة تحكم المساعد الذكي وبوت الواتساب مؤقتاً.'
      },
      { 
        path: 'tab_notifications', 
        name: 'إدارة الإشعارات والتنبيهات', 
        menuName: 'إدارة الإشعارات 🔔',
        targetAudience: 'أمناء المراحل والخادم العام 👨‍🏫',
        location: 'لوحة التحكم → تبويب الإشعارات',
        icon: Bell, 
        desc: 'إرسال وتجهيز إشعارات وتنبيهات الهواتف للخدام والمخدومين وأولياء الأمور.',
        lockImpact: 'يوقف إرسال الإشعارات وتنبيهات الهواتف مؤقتاً.'
      },
      { 
        path: '/servant/send-reports', 
        name: 'إرسال التقارير والرسائل', 
        menuName: 'إرسال التقارير 📤',
        targetAudience: 'أمناء المراحل والخدام المصرح لهم 📊',
        location: 'القائمة الجانبية ☰ → إرسال التقارير',
        icon: Send, 
        desc: 'إرسال تقارير الحضور والغياب وكروت المتابعة عبر الواتساب والرسائل لأولياء الأمور.',
        lockImpact: 'يوقف إرسال التقارير الآلية ورسائل الواتساب لأولياء الأمور.'
      },
    ]
  },
  {
    id: 'students_app',
    title: 'قطاع تطبيق الطلاب والمخدومين 👦',
    desc: 'صفحات تصفح المخدومين ومعرض الهدايا وسلة الشراء',
    pages: [
      { 
        path: '/student/dashboard', 
        name: 'الرئيسية ولوحة تحكم الطالب', 
        menuName: 'الرئيسية 🏠',
        targetAudience: 'المخدومين والطلاب وأولياء الأمور 👦',
        location: 'القائمة الرئيسية لحساب المخدوم',
        icon: Users, 
        desc: 'الصفحة الرئيسية التي يدخل عليها المخدوم لمتابعة رصيد نقاطه، أوسمته وصفاته، والأنشطة.',
        lockImpact: 'يمنع الطالب من رؤية رصيد نقاطه وسجلاته وتظهر له رسالة الصيانة.'
      },
      { 
        path: '/student/store', 
        aliasPaths: ['/student/product'],
        name: 'معرض الهدايا والجوائز (الطلاب)', 
        menuName: 'معرض الهدايا 🎁',
        targetAudience: 'المخدومين والطلاب 👦',
        location: 'القائمة الجانبية ☰ → معرض الهدايا',
        icon: ShoppingBag, 
        desc: 'كتالوج الهدايا والجوائز حيث يتصفح المخدوم المنتجات المتاحة للشراء بنقاطه.',
        lockImpact: 'يمنع المخدومين من تصفح الجوائز أو شراء الهدايا مؤقتاً لحين فتح المعرض.'
      },
      { 
        path: '/student/virtues', 
        name: 'لوحة الشرف ومعرض الصفات (الطلاب)', 
        menuName: 'معرض الصفات 🏅',
        targetAudience: 'المخدومين والطلاب 👦',
        location: 'لوحة المخدوم ← معرض الصفات',
        icon: Sparkles, 
        desc: 'عرض أوسمة وصفات المخدوم المكتسبة ورصيد النقاط.',
        lockImpact: 'يحجب صفحة معرض الصفات ولوحة الشرف للمخدومين مؤقتاً.'
      },
      { 
        path: '/student/cart', 
        name: 'سلة مشتريات الهدايا (الطلاب)', 
        menuName: 'سلة المشتريات 🛒',
        targetAudience: 'المخدومين والطلاب 👦',
        location: 'معرض الهدايا → زر السلة 🛒',
        icon: ShoppingBag, 
        desc: 'سلة الشراء التي يراجع فيها المخدوم الجوائز التي اختارها ويقوم بتأكيد الطلب.',
        lockImpact: 'يمنع إتمام أو إرسال أي طلبات شراء هدايا جديدة من الطلاب.'
      },
      { 
        path: '/parent/dashboard', 
        name: 'بوابة ولي الأمر الذكية', 
        menuName: 'بوابة ولي الأمر 👨‍👩‍👧‍👦',
        targetAudience: 'أولياء الأمور 👨‍👩‍👧‍👦',
        location: 'الحساب الرئيسي لولي الأمر',
        icon: Users, 
        desc: 'متابعة أولياء الأمور لحضور ونقاط ورحلات الأبناء والتواصل مع الخدام.',
        lockImpact: 'يحجب بوابة ولي الأمر مؤقتاً لحين انتهاء الصيانة.'
      },
    ]
  }
];

// Flat list for quick lookups
const ALL_LOCKABLE_PAGES = PAGE_CATEGORIES.flatMap(cat => cat.pages);

// ── قوالب رسائل القفل السريعة ──
const MESSAGE_PRESETS = [
  { label: '🛠️ تحديث وتطوير', text: 'الصفحة تحت التحديث الدوري وتطوير البيانات حالياً. سنعود للعمل قريباً جداً.' },
  { label: '🎁 إغلاق المعرض', text: 'معرض الهدايا مغلق مؤقتاً لحين استلام شحنة الجوائز الجديدة وفتح الطلبات يوم الخدمة.' },
  { label: '⏳ إيقاف رصد الحضور', text: 'تم إغلاق تسجيل الحضور مؤقتاً لمراجعة الكشوف ورصد درجات الفترة.' },
  { label: '📊 جرد السجلات', text: 'جاري جرد وتجهيز البيانات والطلبات بمعرفة أمانة الخدمة.' },
  { label: '📋 عطلة وإجازة رسمية', text: 'هذه الصفحة متوقفة مؤقتاً بمناسبة العطلة الرسمية، وكل عام وأنتم بخير.' },
];

export default function PageLocksSettingsTab() {
  const { isGeneralAdmin, servant, user } = useAuth();

  // Local Page Locks state (Firestore settings/page_locks)
  const [pageLocks, setPageLocks] = useState({});
  const [loading, setLoading] = useState(Boolean(isGeneralAdmin));
  const [actionLoading, setActionLoading] = useState(false);
  const [msg, setMsg] = useState(null);

  // Modal State for locking or editing message
  const [activeModalPage, setActiveModalPage] = useState(null); // { path, name, isMaintenance?: boolean }
  const [customMessage, setCustomMessage] = useState('');

  // Live Preview Modal State
  const [previewLockInfo, setPreviewLockInfo] = useState(null);

  // ── Listen to settings/page_locks in Realtime ──
  useEffect(() => {
    if (!isGeneralAdmin) return undefined;
    const docRef = doc(db, 'settings', 'page_locks');
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setPageLocks(docSnap.data() || {});
      } else {
        setPageLocks({});
      }
      setLoading(false);
    }, (err) => {
      console.error('Error fetching page locks:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [isGeneralAdmin]);

  // ── Stats Computations ──
  const isMaintenanceActive = Boolean(pageLocks.maintenance_mode?.isLocked);
  const totalPagesCount = ALL_LOCKABLE_PAGES.length;
  const lockedPagesCount = ALL_LOCKABLE_PAGES.filter(p => {
    const lock = pageLocks[p.path.replace(/\//g, '_')];
    return Boolean(lock?.isLocked);
  }).length;
  const openPagesCount = totalPagesCount - lockedPagesCount;

  // ── Open Lock Modal ──
  const handleOpenLockModal = (page, isMaintenance = false) => {
    if (!isGeneralAdmin) return;
    if (isMaintenance) {
      setActiveModalPage({ path: '__MAINTENANCE__', name: 'وضع الصيانة الشامل للمنصة 🚨', isMaintenance: true });
      setCustomMessage(pageLocks.maintenance_mode?.message || MESSAGE_PRESETS[0].text);
    } else {
      const key = page.path.replace(/\//g, '_');
      const existing = pageLocks[key];
      setActiveModalPage(page);
      setCustomMessage(existing?.message || MESSAGE_PRESETS[0].text);
    }
  };

  // ── Confirm Lock Save ──
  const handleSaveLock = async () => {
    if (!isGeneralAdmin || !activeModalPage || actionLoading) return;
    setActionLoading(true);
    setMsg(null);

    const performerMeta = {
      performerName: servant?.name || user?.email || 'الأمين العام',
      performerId: servant?.id || user?.uid || 'admin',
      performerRole: 'أمين عام'
    };

    try {
      const nowIso = new Date().toISOString();
      if (activeModalPage.isMaintenance) {
        const msgText = customMessage.trim() || 'المنصة في وضع الصيانة والتحديث المؤقت.';
        // Toggle Global Maintenance Mode
        await setDoc(doc(db, 'settings', 'page_locks'), {
          maintenance_mode: {
            isLocked: true,
            message: msgText,
            updatedAt: nowIso,
          }
        }, { merge: true });

        logAuditEvent({
          action: 'تفعيل وضع الصيانة الشامل للمنصة',
          category: AUDIT_CATEGORIES.SETTINGS,
          details: `الرسالة: ${msgText}`,
          ...performerMeta
        });

        setMsg({ type: 'success', text: 'تم تفعيل وضع الصيانة الشامل بنجاح! جميع صفحات التطبيق محجوبة للخدام والمخدومين. 🚨' });
      } else {
        // Single Page Lock (including all portal alias routes)
        const key = activeModalPage.path.replace(/\//g, '_');
        const msgText = customMessage.trim() || 'الصفحة مغلقة مؤقتاً للتحديث.';
        const updates = {
          [key]: {
            isLocked: true,
            path: activeModalPage.path,
            pageName: activeModalPage.name,
            message: msgText,
            updatedAt: nowIso,
          }
        };

        (activeModalPage.aliasPaths || []).forEach(aliasPath => {
          updates[aliasPath.replace(/\//g, '_')] = {
            isLocked: true,
            isAlias: true,
            parentPath: activeModalPage.path,
            path: aliasPath,
            pageName: activeModalPage.name,
            message: msgText,
            updatedAt: nowIso,
          };
        });

        await setDoc(doc(db, 'settings', 'page_locks'), updates, { merge: true });

        logAuditEvent({
          action: `قفل صفحة/قسم: ${activeModalPage.name}`,
          category: AUDIT_CATEGORIES.SETTINGS,
          details: `المسار: ${activeModalPage.path} | الرسالة: ${msgText}`,
          targetName: activeModalPage.name,
          ...performerMeta
        });

        setMsg({ type: 'success', text: `تم قفل صفحة "${activeModalPage.name}" بنجاح وتحديث شاشة الحجب. 🔒` });
      }

      setActiveModalPage(null);
    } catch (err) {
      console.error('Error saving lock:', err);
      setMsg({ type: 'error', text: `فشل القفل: ${err.message}` });
    } finally {
      setActionLoading(false);
    }
  };

  // ── Unlock / Open Page ──
  const handleUnlock = async (path, isMaintenance = false, pageName = '') => {
    if (!isGeneralAdmin || actionLoading) return;
    setActionLoading(true);
    setMsg(null);

    const performerMeta = {
      performerName: servant?.name || user?.email || 'الأمين العام',
      performerId: servant?.id || user?.uid || 'admin',
      performerRole: 'أمين عام'
    };

    try {
      if (isMaintenance) {
        await setDoc(doc(db, 'settings', 'page_locks'), {
          maintenance_mode: deleteField()
        }, { merge: true });

        logAuditEvent({
          action: 'إيقاف وضع الصيانة الشامل للمنصة',
          category: AUDIT_CATEGORIES.SETTINGS,
          details: 'إعادة فتح التطبيق بالكامل للخدام والمخدومين',
          ...performerMeta
        });

        setMsg({ type: 'success', text: 'تم إيقاف وضع الصيانة الشامل! التطبيق متاح الآن بشكل طبيعي. 🔓✨' });
      } else {
        const key = path.replace(/\//g, '_');
        const pageDef = ALL_LOCKABLE_PAGES.find(p => p.path === path);
        const updates = { [key]: deleteField() };
        (pageDef?.aliasPaths || []).forEach(aliasPath => {
          updates[aliasPath.replace(/\//g, '_')] = deleteField();
        });

        await setDoc(doc(db, 'settings', 'page_locks'), updates, { merge: true });

        logAuditEvent({
          action: `فتح صفحة/قسم: ${pageName || path}`,
          category: AUDIT_CATEGORIES.SETTINGS,
          details: `تم إلغاء الحجب عن المسار: ${path}`,
          targetName: pageName || path,
          ...performerMeta
        });

        setMsg({ type: 'success', text: `تم فتح صفحة "${pageName || path}" وإلغاء الحجب بنجاح! 🔓✨` });
      }
    } catch (err) {
      console.error('Error unlocking:', err);
      setMsg({ type: 'error', text: `فشل فتح الصفحة: ${err.message}` });
    } finally {
      setActionLoading(false);
    }
  };

  const [activeCategoryFilter, setActiveCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // ── Filtered Categories ──
  const filteredCategories = useMemo(() => {
    return PAGE_CATEGORIES.filter(cat => {
      if (activeCategoryFilter !== 'all' && cat.id !== activeCategoryFilter) {
        return false;
      }
      return true;
    }).map(cat => {
      if (!searchQuery.trim()) return cat;
      const query = searchQuery.trim().toLowerCase();
      const matchedPages = cat.pages.filter(p => 
        p.name?.toLowerCase().includes(query) ||
        p.menuName?.toLowerCase().includes(query) ||
        p.desc?.toLowerCase().includes(query) ||
        p.path?.toLowerCase().includes(query) ||
        p.targetAudience?.toLowerCase().includes(query)
      );
      return { ...cat, pages: matchedPages };
    }).filter(cat => cat.pages.length > 0);
  }, [activeCategoryFilter, searchQuery]);

  // Category Tabs metadata with dynamic counts
  const CATEGORY_TABS = useMemo(() => {
    return [
      { id: 'all', label: 'الكل (جميع الأقسام)', icon: LayoutGrid, count: totalPagesCount },
      ...PAGE_CATEGORIES.map(cat => {
        const lockedInCat = cat.pages.filter(p => {
          const k = p.path.replace(/\//g, '_');
          return Boolean(pageLocks[k]?.isLocked);
        }).length;
        return {
          id: cat.id,
          label: cat.title.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim(),
          count: cat.pages.length,
          lockedCount: lockedInCat,
        };
      })
    ];
  }, [totalPagesCount, pageLocks]);

  if (!isGeneralAdmin) return null;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
        <Loader2 size={22} className="animate-spin text-blue-500" />
        <span className="text-sm font-bold">جاري تحميل إعدادات قفل الصفحات...</span>
      </div>
    );
  }

  return (
    <div className="space-y-7 animate-in fade-in slide-in-from-bottom-3 duration-300" dir="rtl">

      {/* ── 1. Top Global Maintenance Mode Banner ── */}
      <div className={`p-6 rounded-3xl border transition-all duration-300 shadow-sm ${
        isMaintenanceActive
          ? 'bg-rose-500/10 border-rose-500/30 text-rose-900 dark:text-rose-200'
          : 'bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-[#1e293b] dark:to-[#0f172a]/60 border-slate-200 dark:border-slate-800'
      }`}>
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className={`p-3 rounded-2xl shrink-0 ${
              isMaintenanceActive 
                ? 'bg-rose-500 text-white animate-pulse' 
                : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
            }`}>
              <ShieldAlert size={26} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  وضع الصيانة الشامل للطوارئ (Emergency Maintenance)
                </h3>
                {isMaintenanceActive && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white animate-bounce">
                    مفعل حالياً 🚨
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-1 leading-relaxed">
                قفل التطبيق بالكامل بضغطة واحدة وعرض شاشة الصيانة لجميع الخدام والمخدومين (مع بقاء الأدمن العام قادراً على العمل).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-center shrink-0">
            {isMaintenanceActive ? (
              <button
                type="button"
                onClick={() => handleUnlock('__MAINTENANCE__', true)}
                disabled={actionLoading}
                className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow-md hover:shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-50 border-none"
              >
                <Unlock size={15} />
                <span>إلغاء وضع الصيانة الشامل 🔓</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenLockModal(null, true)}
                disabled={actionLoading}
                className="flex items-center gap-2 px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl shadow-md hover:shadow-rose-500/20 transition-all cursor-pointer disabled:opacity-50 border-none"
              >
                <Lock size={15} />
                <span>تفعيل وضع الصيانة الشامل 🚨</span>
              </button>
            )}
          </div>
        </div>

        {isMaintenanceActive && pageLocks.maintenance_mode?.message && (
          <div className="mt-4 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-3 text-xs font-bold text-rose-700 dark:text-rose-300">
            <span>الرسالة المعروضة حالياً: <strong>"{pageLocks.maintenance_mode.message}"</strong></span>
            <button
              type="button"
              onClick={() => handleOpenLockModal(null, true)}
              className="text-[11px] underline hover:opacity-80 cursor-pointer shrink-0 font-black"
            >
              تعديل الرسالة ✏️
            </button>
          </div>
        )}
      </div>

      {/* ── 2. Overview Stats Bar ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
          <span className="text-[11px] font-black text-slate-400 dark:text-slate-500">إجمالي صفحات وأقسام المنصة</span>
          <div className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <span>{totalPagesCount}</span>
            <span className="text-xs font-bold text-slate-400">قسم / صفحة</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
          <span className="text-[11px] font-black text-emerald-600 dark:text-emerald-400">الصفحات النشطة والمفتوحة</span>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <span>{openPagesCount}</span>
            <span className="text-xs font-bold opacity-80">متاحة 🟢</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
          <span className="text-[11px] font-black text-amber-600 dark:text-amber-400">الصفحات المغلقة والمحظورة</span>
          <div className="text-xl font-black text-amber-600 dark:text-amber-400 flex items-center gap-2">
            <span>{lockedPagesCount}</span>
            <span className="text-xs font-bold opacity-80">محظورة 🔒</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
          <span className="text-[11px] font-black text-blue-600 dark:text-blue-400">حالة الصيانة العامة</span>
          <div className="text-base font-black text-slate-900 dark:text-white flex items-center gap-1.5 pt-0.5">
            {isMaintenanceActive ? (
              <span className="text-rose-500 font-black text-sm">مفعلة 🚨</span>
            ) : (
              <span className="text-emerald-500 font-black text-sm">طبيعية ✓</span>
            )}
          </div>
        </div>
      </div>

      {/* ── Alert Message ── */}
      {msg && (
        <div className={`p-4 rounded-2xl border flex items-start gap-3 text-xs font-bold transition-all ${
          msg.type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
            : 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400'
        }`}>
          <div className="mt-0.5 shrink-0">
            {msg.type === 'success' ? <CheckCircle size={17} /> : <AlertTriangle size={17} />}
          </div>
          <span className="flex-1 leading-relaxed">{msg.text}</span>
          <button
            onClick={() => setMsg(null)}
            className="text-xs opacity-60 hover:opacity-100 cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── 3. Horizontal Sector Navigation Tabs (خانات الأقسام جنب بعض) ── */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Section Title */}
          <div>
            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
              <span>خريطة الأقسام والصفحات القابلة للقفل</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold border border-blue-500/20">
                {filteredCategories.reduce((acc, c) => acc + c.pages.length, 0)} صفحة
              </span>
            </h3>
            <p className="text-xs text-slate-400 dark:text-slate-500 font-bold mt-0.5">
              اختر خانة القطاع المراد إدارته أو استخدم البحث السريع
            </p>
          </div>

          {/* Quick Search Input */}
          <div className="relative min-w-[240px]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث عن صفحة أو مسار..."
              className="w-full bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-2xl py-2 px-9 text-xs font-bold outline-none focus:border-blue-500 transition-colors"
            />
            <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-black cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Segmented Tabs Pills */}
        <div className="bg-slate-100 dark:bg-[#0f172a]/70 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5 shadow-inner">
          {CATEGORY_TABS.map(tab => {
            const isActive = activeCategoryFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategoryFilter(tab.id)}
                className={`py-2.5 px-3.5 rounded-xl font-black text-xs transition-all cursor-pointer flex items-center gap-2 border-none select-none ${
                  isActive
                    ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-md shadow-slate-200/50 dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <span>{tab.label}</span>
                {tab.lockedCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500 text-white">
                    🔒 {tab.lockedCount}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── 4. Categorized Pages Grid ── */}
      {filteredCategories.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl space-y-2">
          <p className="text-sm font-black text-slate-700 dark:text-slate-300">
            لم يتم العثور على أي صفحات مطابقة للبحث "{searchQuery}"
          </p>
          <button
            onClick={() => { setSearchQuery(''); setActiveCategoryFilter('all'); }}
            className="text-xs text-blue-600 dark:text-blue-400 font-black underline cursor-pointer"
          >
            إعادة تعيين الفلاتر وعرض الكل
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredCategories.map(category => (
            <div 
              key={category.id}
              className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4"
            >
              {/* Category Header */}
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-3">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    {category.title}
                  </h3>
                  <p className="text-xs text-slate-400 dark:text-slate-500 font-bold mt-0.5">
                    {category.desc}
                  </p>
                </div>
              </div>

            {/* Pages Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {category.pages.map(page => {
                const key = page.path.replace(/\//g, '_');
                const lockInfo = pageLocks[key];
                const isLocked = Boolean(lockInfo?.isLocked);
                const IconComponent = page.icon;

                return (
                  <div
                    key={page.path}
                    className={`p-4.5 rounded-3xl border transition-all duration-200 flex flex-col justify-between space-y-3.5 shadow-sm ${
                      isLocked
                        ? 'bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/35 ring-1 ring-amber-500/20'
                        : 'bg-slate-50/70 dark:bg-[#0f172a]/50 border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {/* Top Section: Icon + Visible Name + Menu Badge + Status */}
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`p-2.5 rounded-2xl shrink-0 ${
                            isLocked 
                              ? 'bg-amber-500 text-white shadow-md shadow-amber-500/20' 
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                          }`}>
                            <IconComponent size={20} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                              {page.name}
                            </h4>
                            <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate block" dir="ltr">
                              {page.path}
                            </span>
                          </div>
                        </div>

                        {/* Status Badge */}
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          isLocked
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                        }`}>
                          {isLocked ? 'محظورة 🔒' : 'مفتوحة 🟢'}
                        </span>
                      </div>

                      {/* Audience & Location Badges */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="px-2 py-0.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-black border border-blue-500/20">
                          🎯 {page.targetAudience}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                          📍 الاسم بالقائمة: {page.menuName}
                        </span>
                      </div>
                    </div>

                    {/* Page Description / Lock Impact / Current Lock Message */}
                    <div className="space-y-2 text-xs">
                      {/* Description */}
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 font-bold leading-relaxed">
                        {page.desc}
                      </p>

                      {/* Lock Status / Impact Note */}
                      {isLocked ? (
                        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1">
                          <div className="text-[10px] font-black text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <span>💬 رسالة الحظر المعروضة:</span>
                          </div>
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                            "{lockInfo.message}"
                          </p>
                        </div>
                      ) : (
                        <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/60 text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-start gap-1">
                          <span className="shrink-0 text-amber-500">💡</span>
                          <span><strong>تأثير القفل:</strong> {page.lockImpact}</span>
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-2.5 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2">
                      {/* Live Preview Button */}
                      <button
                        type="button"
                        onClick={() => setPreviewLockInfo({
                          name: page.name,
                          menuName: page.menuName,
                          targetAudience: page.targetAudience,
                          message: isLocked ? lockInfo.message : 'الصفحة تحت الإنشاء وتحديث البيانات حالياً. يرجى المحاولة لاحقاً.'
                        })}
                        title="معاينة شاشة الحظر"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-bold text-[11px] transition-all cursor-pointer"
                      >
                        <Eye size={13} />
                        <span>معاينة</span>
                      </button>

                      {/* Main Action: Lock or Unlock */}
                      {isLocked ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenLockModal(page)}
                            className="px-2.5 py-1.5 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[11px] rounded-xl transition-all cursor-pointer"
                          >
                            تعديل الرسالة ✏️
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUnlock(page.path, false, page.name)}
                            disabled={actionLoading}
                            className="flex items-center gap-1 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] rounded-xl shadow-sm transition-all cursor-pointer border-none"
                          >
                            <Unlock size={12} />
                            <span>فتح 🔓</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenLockModal(page)}
                          disabled={actionLoading}
                          className="flex items-center gap-1 px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-black text-[11px] rounded-xl shadow-sm hover:shadow-amber-600/20 transition-all cursor-pointer border-none"
                        >
                          <Lock size={12} />
                          <span>قفل وحظر 🔒</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* ── Modal: Lock Page & Customize Message ── */}
      {activeModalPage && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className={`p-2.5 rounded-2xl ${
                  activeModalPage.isMaintenance 
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400' 
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                }`}>
                  <Lock size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    {activeModalPage.isMaintenance ? 'تفعيل وضع الصيانة الشامل 🚨' : `قفل صفحة: ${activeModalPage.name}`}
                  </h3>
                  {!activeModalPage.isMaintenance && (
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[11px] text-blue-600 dark:text-blue-400 font-black">
                        الجمهور: {activeModalPage.targetAudience}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => setActiveModalPage(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Explanatory Box */}
            {!activeModalPage.isMaintenance && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="font-black text-slate-800 dark:text-slate-200">
                  📌 {activeModalPage.desc}
                </div>
                <div className="text-[11px] text-amber-600 dark:text-amber-400 font-bold">
                  ⚠️ <strong>تأثير القفل:</strong> {activeModalPage.lockImpact}
                </div>
              </div>
            )}

            {/* Quick Message Presets */}
            <div className="space-y-2">
              <label className="block text-xs font-black text-slate-600 dark:text-slate-300">
                ⚡ اختر قالب رسالة جاهز أو اكتب رسالتك:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MESSAGE_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCustomMessage(preset.text)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-500/10 hover:text-blue-600 dark:hover:text-blue-400 border border-slate-200 dark:border-slate-700 font-bold text-[11px] transition-all cursor-pointer active:scale-95"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Message Textarea */}
            <div className="space-y-1.5">
              <label className="block text-xs font-black text-slate-700 dark:text-slate-300">
                نص رسالة الحظر (التي ستظهر للمستخدمين على شاشة القفل):
              </label>
              <textarea
                value={customMessage}
                onChange={e => setCustomMessage(e.target.value)}
                rows={3}
                placeholder="اكتب رسالة توضيحية لسبب القفل..."
                className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-2xl p-3.5 outline-none focus:border-amber-500 text-xs font-bold resize-none leading-relaxed transition-colors"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveModalPage(null)}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer border-none"
              >
                إلغاء
              </button>

              <button
                type="button"
                onClick={handleSaveLock}
                disabled={actionLoading}
                className={`flex items-center gap-2 px-6 py-2.5 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 border-none ${
                  activeModalPage.isMaintenance 
                    ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/20' 
                    : 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/20'
                }`}
              >
                {actionLoading ? (
                  <><Loader2 size={14} className="animate-spin" /><span>جاري الحفظ...</span></>
                ) : (
                  <><Lock size={14} /><span>تأكيد القفل والحجب ✓</span></>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Live Screen Preview ── */}
      {previewLockInfo && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm z-[110] flex items-center justify-center p-4" dir="rtl">
          <div className="w-full max-w-md bg-white dark:bg-[#1e293b] p-7 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-5 animate-in zoom-in-95 duration-200 relative">
            <button
              onClick={() => setPreviewLockInfo(null)}
              className="absolute top-4 left-4 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="space-y-1">
              <span className="inline-block px-3 py-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-black rounded-full border border-blue-500/20">
                معاينة حية لشاشة الحظر 👁️
              </span>
              {previewLockInfo.targetAudience && (
                <div className="text-[10px] font-bold text-slate-400">
                  {previewLockInfo.targetAudience}
                </div>
              )}
            </div>

            <div className="bg-amber-100 dark:bg-amber-500/10 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto text-amber-500 animate-pulse">
              <Lock size={32} />
            </div>

            <div className="space-y-2">
              <h4 className="text-base font-black text-slate-900 dark:text-white">
                عذراً، صفحة "{previewLockInfo.name}" غير متاحة مؤقتاً
              </h4>
              <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800">
                <p className="text-slate-600 dark:text-slate-300 font-bold leading-relaxed text-xs">
                  {previewLockInfo.message}
                </p>
              </div>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                يتم الآن إجراء بعض التحسينات لتقديم تجربة خدمة أفضل. شكراً لتفهمكم! 🛠️✨
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPreviewLockInfo(null)}
                className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer border-none"
              >
                إغلاق المعاينة
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

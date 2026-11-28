import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { doc, onSnapshot, updateDoc, db, deleteField, collection, query, where, setDoc, addDoc, serverTimestamp, increment } from '../firebase';
import { getEffectiveStreak, getStreakMilestoneInfo, getStreakCycleProgress } from '../utils/dashboardHelpers';
import { 
    Gift, 
    Star, 
    Calendar, 
    Save, 
    Lock, 
    Plus, 
    User, 
    Award, 
    Smartphone, 
    MapPin, 
    X, 
    QrCode, 
    Camera, 
    CheckCircle, 
    CheckCircle2,
    XCircle, 
    BookOpen,
    Bus,
    Radio,
    PhoneCall,
    ExternalLink,
    Clock,
    Users2,
    Shield,
    Users,
    MessageSquare,
    ChevronLeft
} from 'lucide-react';
import StudentCard from '../components/StudentCard';
import StudentPhotoModal from '../components/StudentPhotoModal';
import PullToRefresh from '../components/PullToRefresh';

const TRIP_STAGES = [
    { key: 'gathering', label: 'التجمع بالكنيسة', icon: '⛪', desc: 'تجمع المخدومين والخدام بفناء الكنيسة' },
    { key: 'on_the_way', label: 'الباصات في الطريق', icon: '🚌💨', desc: 'تحركت الباصات وبدأت الرحلة بسلام' },
    { key: 'arrived', label: 'الوصول للمكان', icon: '📍', desc: 'وصلنا بسلام وبدء تنفيذ البرنامج' },
    { key: 'activities_lunch', label: 'الأنشطة والغداء', icon: '🍽️🎉', desc: 'وقت الترفيه والوجبات والفقرات' },
    { key: 'returning', label: 'في طريق العودة', icon: '🚍', desc: 'انطلاق الباصات في طريق الرجوع للكنيسة' },
    { key: 'completed', label: 'الوصول بسلامة الله', icon: '✅', desc: 'وصل المخدومون للكنيسة بسلامة الله' }
];

const MiniVirtueBadge = ({ title, points, color }) => (
    <div className="flex flex-col items-center p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 transition-all hover:shadow-sm">
        <div className={`w-10 h-10 rounded-xl ${color} text-white flex items-center justify-center mb-2 shadow-sm`}>
            <Award size={20} />
        </div>
        <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 mb-1">{title}</span>
        <span className="text-lg font-black text-slate-800 dark:text-slate-200">{points}</span>
    </div>
);

const getSafeClassId = (className) => {
    if (!className) return '';
    return className.replace(/\//g, '-');
};

const compressImage = (file, maxWidth = 400, maxHeight = 400) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                } else {
                    if (height > maxHeight) {
                        width = Math.round((width * maxHeight) / height);
                        height = maxHeight;
                    }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                // Compress to jpeg format at 0.85 quality for crisp resolution
                const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                resolve(dataUrl);
            };
            img.onerror = (err) => reject(err);
        };
        reader.onerror = (err) => reject(err);
    });
};

export default function StudentDashboard() {
    const [student, setStudent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isBirthday, setIsBirthday] = useState(false);
    const [formData, setFormData] = useState({ 
        name: '', 
        addresses: [''], 
        phones: [''], 
        fatherOfConfession: '',
        birthDate: ''
    });
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const isInit = useRef(false);
    const [consecutiveGiftEnabled, setConsecutiveGiftEnabled] = useState(false);
    const [streakConfig, setStreakConfig] = useState({});
    const effectiveStreak = useMemo(() => getEffectiveStreak(student), [student]);
    const [showCardModal, setShowCardModal] = useState(false);
    const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
    const navigate = useNavigate();
    const { storeVisible } = useAuth();
    const [gettingLocation, setGettingLocation] = useState(false);
    const [isMutatingConfession, setIsMutatingConfession] = useState(false);

    // ── Events & Live Trip Tracking States ──
    const [eventsList, setEventsList] = useState([]);
    const [allRegistrations, setAllRegistrations] = useState([]);
    const [studentRegistrations, setStudentRegistrations] = useState([]);
    const [allEventSquads, setAllEventSquads] = useState([]);

    // ── Booking Modal States ──
    const [selectedEventToBook, setSelectedEventToBook] = useState(null);
    const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
    const [bookingForm, setBookingForm] = useState({
        paymentType: 'cash', // 'cash' | 'points'
        parentConsent: true,
        emergencyPhone: '',
        notes: ''
    });
    const [bookingSubmitting, setBookingSubmitting] = useState(false);

    // ── Listen to Events, Squads, and Registrations ──
    useEffect(() => {
        const unsubEvents = onSnapshot(collection(db, 'events'), (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setEventsList(list);
        });

        const unsubSquads = onSnapshot(collection(db, 'event_squads'), (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setAllEventSquads(list);
        });

        const unsubAllRegs = onSnapshot(collection(db, 'event_registrations'), (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setAllRegistrations(list);
        });

        return () => {
            unsubEvents();
            unsubSquads();
            unsubAllRegs();
        };
    }, []);

    useEffect(() => {
        if (!student?.id) {
            setStudentRegistrations([]);
            return;
        }

        const q = query(
            collection(db, 'event_registrations'),
            where('studentId', '==', student.id)
        );

        const unsub = onSnapshot(q, (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setStudentRegistrations(list);
        });

        return () => unsub();
    }, [student?.id]);

    // Compute active trips for this student
    const activeStudentTrips = useMemo(() => {
        if (!student || studentRegistrations.length === 0) return [];

        return studentRegistrations
            .filter(r => r.status !== 'cancelled')
            .map(reg => {
                const eventObj = eventsList.find(e => e.id === reg.eventId) || null;
                if (!eventObj) return null;

                // Find bus details
                const busObj = eventObj.buses?.find(b => b.id === reg.busId) || null;

                // Find squad details
                const squadObj = allEventSquads.find(
                    sq => sq.eventId === reg.eventId && (sq.studentIds || []).includes(student.id)
                ) || null;

                return {
                    registration: reg,
                    event: eventObj,
                    bus: busObj,
                    squad: squadObj
                };
            }).filter(Boolean);
    }, [student, studentRegistrations, eventsList, allEventSquads]);

    // Compute upcoming available events that student can book
    const availableEventsToBook = useMemo(() => {
        if (!student) return [];
        const registeredEventIds = new Set(
            studentRegistrations.filter(r => r.status !== 'cancelled').map(r => r.eventId)
        );
        const studentStage = student.assignedStage || student.schoolGrade || '';
        const studentClass = student.assignedClass || '';

        return eventsList.filter(e => {
            if (e.status !== 'upcoming' && e.status !== 'active') return false;
            if (registeredEventIds.has(e.id)) return false; // already booked

            // Check target stages if specified
            if (e.targetStages && e.targetStages.length > 0 && studentStage) {
                const matchStage = e.targetStages.some(stg => 
                    studentStage.includes(stg) || stg.includes(studentStage)
                );
                if (!matchStage) return false;
            }

            // Check target classes if specified
            if (e.targetClasses && e.targetClasses.length > 0 && studentClass) {
                const matchClass = e.targetClasses.some(cls =>
                    studentClass.includes(cls) || cls.includes(studentClass)
                );
                if (!matchClass) return false;
            }

            return true;
        });
    }, [student, studentRegistrations, eventsList]);

    // ── Open Booking Modal Handler ──
    const handleOpenBookingModal = (ev) => {
        const defaultPhone = (student?.phones && student.phones.find(Boolean)) || student?.phone || '';
        setSelectedEventToBook(ev);
        setBookingForm({
            paymentType: 'cash',
            parentConsent: true,
            emergencyPhone: defaultPhone,
            notes: ''
        });
        setIsBookingModalOpen(true);
    };

    // ── Confirm Booking Submission Handler ──
    const handleConfirmBooking = async (e) => {
        e.preventDefault();
        if (!selectedEventToBook || !student) return;

        if (!bookingForm.parentConsent) {
            alert('يرجى تأكيد موافقة ولي الأمر على الاشتراك بالرحلة.');
            return;
        }

        const isPoints = bookingForm.paymentType === 'points';
        const currentPoints = student.points || 0;
        const pointsRequired = Number(selectedEventToBook.pricePoints) || 0;

        if (isPoints && currentPoints < pointsRequired) {
            alert(`رصيد نقاطك (${currentPoints}) غير كافٍ للاستبدال بالنقاط (${pointsRequired} نقطة).`);
            return;
        }

        const eventConfirmedCount = allRegistrations.filter(r => r.eventId === selectedEventToBook.id && r.status !== 'waitlist').length;
        const eventWaitlistCount = allRegistrations.filter(r => r.eventId === selectedEventToBook.id && r.status === 'waitlist').length;
        const isWaitlist = eventConfirmedCount >= (selectedEventToBook.capacity || 100);

        try {
            setBookingSubmitting(true);
            const defaultBus = selectedEventToBook.buses?.[0]?.id || 'bus_1';
            const busObj = selectedEventToBook.buses?.find(b => b.id === defaultBus);

            const regDocId = `${selectedEventToBook.id}_${student.id}`;
            const payload = {
                eventId: selectedEventToBook.id,
                eventTitle: selectedEventToBook.title,
                studentId: student.id,
                studentName: student.name || '',
                studentCode: student.code || '',
                studentStage: student.schoolGrade || student.assignedStage || '',
                studentClass: student.assignedClass || '',
                studentPhone: (student.phones && student.phones.find(Boolean)) || student.phone || '',
                parentPhone: bookingForm.emergencyPhone || (student.phones && student.phones.find(Boolean)) || student.phone || '',
                status: 'pending_parent_approval',
                approvalStatus: 'pending_parent_approval',
                paymentStatus: 'unpaid',
                paymentType: isPoints ? 'points' : 'cash',
                paidAmount: 0,
                remainingAmount: Number(selectedEventToBook.priceCash) || 0,
                pointsUsed: 0,
                parentConsent: 'pending_parent_approval',
                consentType: 'student_request',
                consentTimestamp: new Date().toISOString(),
                busId: null,
                busName: 'بانتظار موافقة ولي الأمر',
                notes: bookingForm.notes || '',
                attended: false,
                registeredAt: new Date().toISOString(),
                bookedBy: 'student_portal',
                registeredBy: {
                    id: student.id,
                    name: student.name || 'مخدوم',
                    role: 'student'
                }
            };

            await setDoc(doc(db, 'event_registrations', regDocId), payload);

            setIsBookingModalOpen(false);
            setSelectedEventToBook(null);

            alert(`تم إرسال طلب الاشتراك لولي أمرك بنجاح يا ${student.name.split(' ')[0]} 📨✨\nسيتم إشعار ولي أمرك لاعتماد الطلب والموافقة عليه.`);
        } catch (err) {
            console.error("Error submitting trip request:", err);
            alert("فشل إرسال طلب الاشتراك: " + err.message);
        } finally {
            setBookingSubmitting(false);
        }
    };

    useEffect(() => {
        const studentId = localStorage.getItem('studentId');
        if (!studentId) {
            navigate('/login');
            return;
        }

        const unsub = onSnapshot(doc(db, 'students', studentId), (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                setStudent({ id: docSnap.id, ...data });
                if (!isInit.current) {
                    setFormData({
                        name: data.name || '',
                        addresses: (data.addresses && data.addresses.length > 0) ? data.addresses : (data.address ? [data.address] : ['']),
                        phones: (data.phones && data.phones.length > 0) ? data.phones : (data.phone ? [data.phone] : ['']),
                        fatherOfConfession: data.fatherOfConfession || '',
                        birthDate: data.birthDate || ''
                    });
                    isInit.current = true;
                }
                checkBirthday(data.birthDate);
            } else {
                navigate('/login');
            }
            setLoading(false);
        }, (error) => {
            console.error("Error fetching student:", error);
            setLoading(false);
        });

        return () => unsub();
    }, [navigate]);

    useEffect(() => {
        if (!student || !student.assignedClass) {
            setConsecutiveGiftEnabled(false);
            return;
        }
        const safeClassId = getSafeClassId(student.assignedClass);
        if (!safeClassId) {
            setConsecutiveGiftEnabled(false);
            return;
        }
        const docRef = doc(db, 'attendance_config', safeClassId);
        const unsub = onSnapshot(docRef, (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                setConsecutiveGiftEnabled(!!data.consecutiveGiftEnabled);
                setStreakConfig(data);
            } else {
                setConsecutiveGiftEnabled(false);
                setStreakConfig({});
            }
        }, (error) => {
            console.error("Error fetching class config:", error);
            setConsecutiveGiftEnabled(false);
        });
        return () => unsub();
    }, [student?.assignedClass]);

    const checkBirthday = (dateString) => {
        if (!dateString) return;
        const today = new Date();
        const birthDate = new Date(dateString);
        if (today.getDate() === birthDate.getDate() && today.getMonth() === birthDate.getMonth()) {
            setIsBirthday(true);
        }
    };

    const handleUpdateInfo = async () => {
        try {
            const finalData = {
                addresses: formData.addresses.filter(a => a.trim() !== ''),
                phones: formData.phones.filter(p => p.trim() !== ''),
                fatherOfConfession: formData.fatherOfConfession
            };

            // Only allow saving birthDate if editable
            const canEditBirthDate = student?.addedViaBulk === true && student?.studentEditedBirthDate !== true;
            if (canEditBirthDate && formData.birthDate && formData.birthDate !== student.birthDate) {
                const selectedDate = new Date(formData.birthDate);
                const today = new Date();
                if (selectedDate > today) {
                    alert('تاريخ الميلاد لا يمكن أن يكون في المستقبل');
                    return;
                }
                finalData.birthDate = formData.birthDate;
                finalData.studentEditedBirthDate = true;
            }

            // Name is read-only and cannot be changed by the student

            await updateDoc(doc(db, 'students', student.id), finalData);
            alert('تم تحديث بياناتك بنجاح');
        } catch (error) {
            console.error("Error updating info:", error);
            alert('حدث خطأ أثناء التحديث');
        }
    };

    const handleGetLocation = () => {
        if (!navigator.geolocation) {
            alert("عذراً، متصفحك لا يدعم ميزة تحديد الموقع الجغرافي.");
            return;
        }

        setGettingLocation(true);
        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                try {
                    await updateDoc(doc(db, 'students', student.id), {
                        homeLocation: {
                            latitude,
                            longitude,
                            updatedAt: new Date().toISOString()
                        }
                    });
                    alert("📍 تم تحديد موقع المنزل وحفظه بنجاح!");
                } catch (error) {
                    console.error("Error saving location:", error);
                    alert("حدث خطأ أثناء حفظ الموقع، يرجى المحاولة مرة أخرى.");
                } finally {
                    setGettingLocation(false);
                }
            },
            (error) => {
                console.error("Geolocation error:", error);
                let message = "حدث خطأ أثناء تحديد الموقع.";
                if (error.code === error.PERMISSION_DENIED) {
                    message = "يرجى السماح بصلاحية الوصول للموقع الجغرافي لتحديد منزلك.";
                } else if (error.code === error.POSITION_UNAVAILABLE) {
                    message = "معلومات الموقع الجغرافي غير متوفرة حالياً.";
                } else if (error.code === error.TIMEOUT) {
                    message = "انتهت مهلة طلب الحصول على الموقع.";
                }
                alert(message);
                setGettingLocation(false);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            }
        );
    };

    const handleUpdatePassword = async () => {
        if (!newPassword || !confirmPassword) {
            alert('الرجاء إدخال كلمة المرور وتأكيدها');
            return;
        }
        if (newPassword !== confirmPassword) {
            alert('كلمتا المرور غير متطابقتين');
            return;
        }

        try {
            await updateDoc(doc(db, 'students', student.id), {
                password: newPassword,
                isPasswordChanged: true
            });
            alert('تم تغيير كلمة المرور بنجاح');
            setNewPassword('');
            setConfirmPassword('');
        } catch (error) {
            console.error("Error updating password:", error);
            alert('حدث خطأ أثناء تغيير كلمة المرور');
        }
    };

    const handleToggleConfession = async () => {
        if (isMutatingConfession) return;
        setIsMutatingConfession(true);

        const today = new Date();
        const monthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
        const isCurrentlyConfessed = student?.confessions?.[monthKey]?.status === true;

        try {
            if (!isCurrentlyConfessed) {
                await updateDoc(doc(db, 'students', student.id), {
                    [`confessions.${monthKey}`]: {
                        status: true,
                        date: new Date().toISOString(),
                        markedBy: 'المخدوم نفسه'
                    }
                });
                alert('تم تسجيل اعترافك لهذا الشهر بنجاح! ⛪🎉');
            } else {
                if (window.confirm('هل أنت متأكد من إلغاء تسجيل اعترافك لهذا الشهر؟')) {
                    await updateDoc(doc(db, 'students', student.id), {
                        [`confessions.${monthKey}`]: deleteField()
                    });
                    alert('تم إلغاء تسجيل الاعتراف.');
                }
            }
        } catch (error) {
            console.error("Error toggling confession:", error);
            alert('حدث خطأ أثناء تعديل حالة الاعتراف.');
        } finally {
            setIsMutatingConfession(false);
        }
    };

    const handlePhotoUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            alert('الرجاء اختيار ملف صورة صالح');
            return;
        }

        try {
            const base64Str = await compressImage(file, 400, 400);
            await updateDoc(doc(db, 'students', student.id), {
                photoUrl: base64Str
            });
            alert('تم تحديث صورتك الشخصية بنجاح 🥳');
        } catch (error) {
            console.error("Error uploading photo:", error);
            alert('حدث خطأ أثناء رفع الصورة');
        }
    };


    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600"></div>
                <p className="text-lg font-black text-slate-400">جاري فتح لوحة التحكم...</p>
            </div>
        );
    }
    
    if (!student) return null;

    const virtues = student.virtues || {};

    const handlePullRefresh = async () => {
        await new Promise(r => setTimeout(r, 600));
    };

    return (
        <PullToRefresh onRefresh={handlePullRefresh}>
            <div className="max-w-5xl mx-auto px-4 py-8" dir="rtl">
            <header className="mb-10 text-center md:text-right flex flex-col md:flex-row justify-between items-center gap-4">
                <div>
                    <h1 className="text-4xl font-black text-slate-800 dark:text-white">أهلاً، {student.name.split(' ')[0]} 👋</h1>
                    <p className="text-slate-500 dark:text-slate-400 font-bold">إليك نظرة سريعة على تقدمك</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3 items-center">
                    <button 
                        onClick={() => setShowCardModal(true)}
                        className="flex items-center gap-2 bg-gradient-to-l from-blue-600 to-teal-500 hover:from-blue-700 hover:to-teal-600 text-white px-5 py-2.5 rounded-2xl font-black text-sm shadow-lg transition-all active:scale-95 cursor-pointer"
                    >
                        <QrCode size={16} />
                        <span>عرض الكارنيه (QR) 💳</span>
                    </button>
                    <div className="bg-blue-600 text-white px-6 py-2.5 rounded-2xl font-black text-sm shadow-lg">
                        كود المخدوم: {student.code}
                    </div>
                </div>
            </header>

            {/* ── Top Metrics Grid (Points, Streak, Gifts, Monthly Confession) ── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
                {/* 1. Points Card */}
                {storeVisible !== false && (
                    <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 flex items-center justify-between group hover:border-amber-400 dark:hover:border-amber-500/40 transition-all">
                        <div className="space-y-1">
                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                رصيد الصفات والنقاط
                            </span>
                            <span className="text-3xl font-black text-amber-500 dark:text-amber-400">
                                {student.points || 0} <span className="text-xs font-bold text-slate-400">صفة</span>
                            </span>
                            <Link to="/student/store" className="text-[11px] font-black text-amber-600 dark:text-amber-400 hover:underline block">
                                معرض الصفات ←
                            </Link>
                        </div>
                        <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                            <Star size={24} className="fill-amber-500" />
                        </div>
                    </div>
                )}

                {/* 2. Streak Card (مربع الاستريك الخاص به مطابق لصفحة ولي الأمر) */}
                <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 flex items-center justify-between group hover:border-orange-400 dark:hover:border-orange-500/40 transition-all">
                    <div className="space-y-1">
                        <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                            المواظبة المتتالية (استريك)
                        </span>
                        <span className="text-3xl font-black text-orange-500 dark:text-orange-400">
                            🔥 {effectiveStreak} <span className="text-xs font-bold text-slate-400">أسابيع</span>
                        </span>
                        <span className="text-[11px] font-bold text-slate-400 block">
                            الاستمرار بدون انقطاع
                        </span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                        <Award size={24} />
                    </div>
                </div>

                {/* 3. Gifts Ready Card */}
                {consecutiveGiftEnabled && (() => {
                    const nextMilestone = getStreakMilestoneInfo((student.consecutiveGiftsClaimed || 0) + 1, streakConfig);
                    const cycleProgress = getStreakCycleProgress(effectiveStreak, streakConfig);
                    return (
                        <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 flex items-center justify-between group hover:border-emerald-400 dark:hover:border-emerald-500/40 transition-all">
                            <div className="space-y-1">
                                <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                    جوائز الاستريك الجاهزة
                                </span>
                                <span className="text-3xl font-black text-emerald-600 dark:text-emerald-400">
                                    🎁 {student.pendingGifts || 0} <span className="text-xs font-bold text-slate-400">({nextMilestone.points} صفة)</span>
                                </span>
                                <span className="text-[11px] font-bold text-slate-400 block">
                                    {(student.pendingGifts || 0) > 0 
                                        ? `مستحقة للاستلام: مكافأة الـ ${nextMilestone.cycleLabel} (+${nextMilestone.points} صفة)! 🎉` 
                                        : (student.consecutiveGiftsClaimed || 0) > 0 && effectiveStreak > 0 && effectiveStreak % 4 === 0 
                                            ? 'تم استلام المكافأة وإضافة الصفات بنجاح! 🎁👏' 
                                            : `مرحلة الـ ${cycleProgress.targetLabel}: متبقي ${4 - (effectiveStreak % 4 || 4)} أسابيع (+${cycleProgress.targetPoints} صفة)`}
                                </span>
                            </div>
                            <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                                <Gift size={24} />
                            </div>
                        </div>
                    );
                })()}

                {/* 4. Monthly Confession Card (الاعتراف في الشهر) */}
                {(() => {
                    const today = new Date();
                    const monthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
                    const isConfessed = student?.confessions?.[monthKey]?.status === true;
                    return (
                        <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 flex items-center justify-between group hover:border-purple-400 dark:hover:border-purple-500/40 transition-all">
                            <div className="space-y-1">
                                <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                    الاعتراف في الشهر
                                </span>
                                <span className={`text-lg font-black ${isConfessed ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400'}`}>
                                    {isConfessed ? 'معترف هذا الشهر ✅' : 'لم يسجل بعد ⚪'}
                                </span>
                                <span className="text-[11px] font-bold text-slate-400 block truncate max-w-[140px]">
                                    أب الاعتراف: {student.fatherOfConfession || 'غير محدد'}
                                </span>
                            </div>
                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform ${
                                isConfessed
                                    ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                            }`}>
                                <BookOpen size={24} />
                            </div>
                        </div>
                    );
                })()}
            </div>

            {isBirthday && (
                <div className="bg-gradient-to-r from-amber-400 to-orange-500 p-1 rounded-3xl mb-10 shadow-xl overflow-hidden animate-in zoom-in duration-500">
                    <div className="bg-white/95 dark:bg-[#1e293b]/95 backdrop-blur-sm p-8 rounded-[22px] text-center relative">
                        <div className="absolute top-0 left-0 w-full h-full opacity-10 pointer-events-none">
                            <Gift className="absolute top-4 left-4 rotate-12" size={48} />
                            <Star className="absolute bottom-4 right-4 -rotate-12 text-amber-500" size={32} />
                        </div>
                        <Gift size={64} className="mx-auto mb-4 text-amber-500 animate-bounce" />
                        <h2 className="text-3xl font-black text-slate-800 dark:text-white mb-2">عيد ميلاد سعيد! 🎉</h2>
                        <p className="text-slate-600 dark:text-slate-300 font-bold text-lg">كل سنة وأنت طيب ومنور الكنيسة يا {student.name.split(' ')[0]}!</p>
                    </div>
                </div>
            )}

            {/* ── Trips & Events Section (الرحلات والفعاليات) ── */}
            {(activeStudentTrips.length > 0 || availableEventsToBook.length > 0) && (
                <div className="mb-10 space-y-6">
                    {/* Active Trips Card */}
                    {activeStudentTrips.length > 0 && (
                        <div className="space-y-4">
                            {activeStudentTrips.map(({ registration, event, bus, squad }) => {
                                const currentStageKey = event.currentTripStage || 'gathering';
                                const currentIdx = TRIP_STAGES.findIndex(s => s.key === currentStageKey);
                                const today = new Date().toISOString().split('T')[0];
                                const isTripDay = (today >= (event.startDate || '') && today <= (event.endDate || event.startDate || '')) || event.status === 'active';
                                const dateDisplay = event.isMultiDay && event.endDate && event.endDate !== event.startDate
                                    ? `من ${event.startDate} إلى ${event.endDate}`
                                    : event.startDate;

                                return (
                                    <div
                                        key={event.id}
                                        className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white border border-indigo-500/30 shadow-xl space-y-6 relative overflow-hidden"
                                    >
                                        {/* Trip Header */}
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                                                    <Bus size={24} className="text-emerald-400 animate-pulse" />
                                                </div>
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <h3 className="text-lg font-black tracking-tight text-white">
                                                            {event.title}
                                                        </h3>
                                                        {registration.status === 'pending_parent_approval' ? (
                                                            <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded-full text-[10px] font-black animate-pulse">
                                                                ⏳ بانتظار موافقة ولي الأمر
                                                            </span>
                                                        ) : registration.status === 'waitlist' ? (
                                                            <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded-full text-[10px] font-black animate-pulse">
                                                                ⏳ في قائمة الانتظار (الدور رقم #{registration.waitlistOrder || '—'})
                                                            </span>
                                                        ) : (
                                                            <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-full text-[10px] font-black animate-pulse">
                                                                {event.status === 'active' ? 'متابعة حية للرحلة 🚀' : 'حجز مؤكد بالرحلة 🎒'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-indigo-200 font-bold mt-0.5">
                                                        الوجهة: {event.destination} • تاريخ الرحلة: {dateDisplay}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => navigate(`/student/events?eventId=${event.id}`)}
                                                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1 shadow-md transition cursor-pointer"
                                                >
                                                    <span>عرض التفاصيل الكاملة</span>
                                                    <ChevronLeft size={15} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Timeline (Active on Trip Day) */}
                                        {isTripDay ? (
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between text-xs font-black text-indigo-200">
                                                    <div className="flex items-center gap-2">
                                                        <Radio size={16} className="text-emerald-400 animate-ping" />
                                                        <span>خط سير الرحلة:</span>
                                                    </div>
                                                    <span className="text-emerald-400 font-bold text-[11px]">
                                                        المرحلة: {TRIP_STAGES[currentIdx]?.label || 'التجمع'}
                                                    </span>
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                                                    {TRIP_STAGES.map((stage, sIdx) => {
                                                        const isPassed = sIdx < currentIdx;
                                                        const isCurrent = sIdx === currentIdx;

                                                        return (
                                                            <div
                                                                key={stage.key}
                                                                className={`p-3 rounded-2xl text-right transition-all border ${
                                                                    isCurrent
                                                                        ? 'bg-gradient-to-b from-blue-600 to-indigo-700 border-white/40 shadow-lg scale-102 ring-2 ring-blue-400'
                                                                        : isPassed
                                                                        ? 'bg-white/10 border-white/15 opacity-80'
                                                                        : 'bg-white/5 border-white/5 opacity-40'
                                                                }`}
                                                            >
                                                                <div className="flex items-center justify-between mb-1">
                                                                    <span className="text-lg">{stage.icon}</span>
                                                                    {isCurrent && (
                                                                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                                                                    )}
                                                                </div>
                                                                <div className="text-xs font-black leading-tight">
                                                                    {stage.label}
                                                                </div>
                                                                <div className="text-[10px] text-white/70 font-medium mt-0.5">
                                                                    {isCurrent ? '📍 نحن هنا' : isPassed ? 'تمت ✅' : 'قادمة ⏳'}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center text-lg shrink-0">
                                                    📅
                                                </div>
                                                <div>
                                                    <div className="text-xs font-black text-white">
                                                        موعد انطلاق الرحلة: {dateDisplay}
                                                    </div>
                                                    <div className="text-[11px] text-indigo-200/80 font-medium">
                                                        سيبدأ البث المباشر ومتابعة خط سير الرحلة وموقعها على الخريطة لحظة بلحظة يوم انطلاق الرحلة بإذن ربنا.
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Live Broadcast & Maps on Trip Day */}
                                        {isTripDay && (event.liveStatusNote || event.liveLocationUrl) && (
                                            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                                                {event.liveStatusNote && (
                                                    <div className="text-xs font-black text-white flex items-center gap-2">
                                                        <MessageSquare size={16} className="text-amber-300 shrink-0" />
                                                        <span>{event.liveStatusNote}</span>
                                                    </div>
                                                )}

                                                {event.liveLocationUrl && (
                                                    <a
                                                        href={event.liveLocationUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs rounded-xl flex items-center gap-2 shadow-md transition"
                                                    >
                                                        <MapPin size={16} />
                                                        <span>فتح موقع الباص المباشر على الخريطة 📍</span>
                                                        <ExternalLink size={13} />
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        {/* Bus Details & Squad Leaders */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                                            {/* Bus Details */}
                                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 space-y-2">
                                                <div className="flex items-center gap-2 text-xs font-black text-indigo-300">
                                                    <Bus size={16} />
                                                    <span>بيانات الباص:</span>
                                                </div>
                                                {registration.status === 'waitlist' ? (
                                                    <div className="text-xs font-bold text-amber-300">
                                                        ⏳ سيتم تخصيص الباص تلقائياً فور تأكيد الحجز
                                                    </div>
                                                ) : (
                                                    <>
                                                        <div className="text-sm font-black text-white">
                                                            {bus?.name || registration.busName || 'سيتم تحديد الباص قريباً'}
                                                        </div>
                                                        {bus?.supervisorName && (
                                                            <div className="flex items-center justify-between text-xs text-slate-200 pt-1">
                                                                <span>مشرف الباص: <b>{bus.supervisorName}</b></span>
                                                                {bus.supervisorPhone && (
                                                                    <a
                                                                        href={`tel:${bus.supervisorPhone}`}
                                                                        className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/40 text-emerald-300 border border-emerald-500/40 rounded-lg font-black text-xs inline-flex items-center gap-1"
                                                                    >
                                                                        <PhoneCall size={12} />
                                                                        <span>اتصال</span>
                                                                    </a>
                                                                )}
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>

                                            {/* Squad Mentors */}
                                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <div className="flex items-center gap-2 text-xs font-black text-purple-300">
                                                        <Users2 size={16} />
                                                        <span>الخدام المشرفون عليك:</span>
                                                    </div>
                                                    {squad?.name && (
                                                        <span className="text-[11px] font-black px-2 py-0.5 bg-purple-500/30 text-purple-200 rounded-lg">
                                                            {squad.name}
                                                        </span>
                                                    )}
                                                </div>

                                                {(!squad?.supervisors || squad.supervisors.length === 0) ? (
                                                    <p className="text-xs text-indigo-200/70 font-medium">
                                                        سيتم إعلان الخدام المشرفين قريباً.
                                                    </p>
                                                ) : (
                                                    <div className="space-y-2">
                                                        {squad.supervisors.map(srv => (
                                                            <div
                                                                key={srv.id}
                                                                className="p-2.5 bg-white/10 rounded-xl flex items-center justify-between gap-2"
                                                            >
                                                                <div className="flex items-center gap-2.5 min-w-0">
                                                                    <div className="w-8 h-8 rounded-full bg-purple-600 text-white flex items-center justify-center text-xs font-black shrink-0 overflow-hidden">
                                                                        {srv.photoUrl ? (
                                                                            <img src={srv.photoUrl} alt={srv.name} className="w-full h-full object-cover" />
                                                                        ) : (
                                                                            (srv.name || 'خ')[0]
                                                                        )}
                                                                    </div>
                                                                    <div className="min-w-0">
                                                                        <div className="text-xs font-black text-white truncate">
                                                                            {srv.name}
                                                                        </div>
                                                                        <div className="text-[10px] text-purple-200 truncate">
                                                                            {srv.role || 'خادم مشرف'}
                                                                        </div>
                                                                    </div>
                                                                </div>

                                                                {srv.phone && (
                                                                    <a
                                                                        href={`tel:${srv.phone}`}
                                                                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black flex items-center gap-1 shadow-md transition"
                                                                        title={`اتصال بـ ${srv.name}`}
                                                                    >
                                                                        <PhoneCall size={13} />
                                                                        <span>اتصال</span>
                                                                    </a>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {/* Available Trips to Book */}
                    {availableEventsToBook.length > 0 && (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl">🎒</span>
                                    <h3 className="text-lg font-black text-slate-800 dark:text-white">
                                        الرحلات والفعاليات المتاحة للحجز ({availableEventsToBook.length})
                                    </h3>
                                </div>
                                <span className="text-xs font-bold text-slate-400">
                                    اشترك الآن بنقاطك أو نقداً 🚌
                                </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {availableEventsToBook.map((ev) => {
                                    const confirmedCount = allRegistrations.filter(r => r.eventId === ev.id && r.status !== 'waitlist').length;
                                    const isFull = confirmedCount >= (ev.capacity || 100);
                                    const remainingSeats = Math.max((ev.capacity || 100) - confirmedCount, 0);

                                    return (
                                        <div
                                            key={ev.id}
                                            className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-100 dark:border-slate-800 p-5 shadow-sm space-y-4 hover:shadow-md transition-all flex flex-col justify-between"
                                        >
                                            <div className="space-y-3">
                                                {ev.posterUrl && (
                                                    <div className="w-full h-40 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 shadow-inner">
                                                        <img src={ev.posterUrl} alt={ev.title} className="w-full h-full object-cover" />
                                                    </div>
                                                )}

                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <h4 className="text-base font-black text-slate-900 dark:text-white">
                                                            {ev.title}
                                                        </h4>
                                                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                                            <span className="flex items-center gap-1">
                                                                <MapPin size={13} className="text-red-500" />
                                                                {ev.destination || 'وجهة الرحلة'}
                                                            </span>
                                                            <span>•</span>
                                                            <span className="flex items-center gap-1">
                                                                <Calendar size={13} className="text-blue-500" />
                                                                {ev.startDate}
                                                            </span>
                                                        </p>
                                                    </div>

                                                    <div className="flex flex-col items-end gap-1 shrink-0">
                                                        <span className="px-2.5 py-1 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-black">
                                                            {ev.priceCash} ج
                                                        </span>
                                                        {ev.allowPointsPayment && (
                                                            <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-lg text-[10px] font-black">
                                                                🌟 {ev.pricePoints} نقطة
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300 font-bold bg-slate-50 dark:bg-[#0f172a] p-3 rounded-2xl">
                                                    <div>
                                                        <span className="text-[10px] text-slate-400 block">التجمع والتحرك:</span>
                                                        <span>{ev.gatheringTime} - {ev.departureTime}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-[10px] text-slate-400 block">المكان:</span>
                                                        <span className="truncate block">{ev.gatheringLocation}</span>
                                                    </div>
                                                </div>

                                                {ev.description && (
                                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium line-clamp-2">
                                                        {ev.description}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                                                <div>
                                                    {isFull ? (
                                                        <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                                            ⚠️ اكتملت المقاعد ({confirmedCount}/{ev.capacity})
                                                        </span>
                                                    ) : (
                                                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                                            متبقي {remainingSeats} مقعد
                                                        </span>
                                                    )}
                                                </div>

                                                {ev.bookingMode === 'offline_only' ? (
                                                    <div className="text-right">
                                                        <span className="px-3 py-2 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-black inline-flex items-center gap-1.5 border border-purple-200 dark:border-purple-800">
                                                            <Users size={14} />
                                                            <span>الحجز مع خادم الفصل 👤</span>
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/student/events?eventId=${ev.id}`)}
                                                        className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition cursor-pointer"
                                                    >
                                                        <span>استعراض وحجز الرحلة 🎒</span>
                                                        <ChevronLeft size={15} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="bg-white dark:bg-[#1e293b] p-8 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                    <h3 className="text-2xl font-black mb-8 flex items-center gap-3 text-slate-800 dark:text-white">
                        <User size={24} className="text-blue-600 dark:text-blue-400" />
                        البيانات الشخصية
                    </h3>
                    
                    <div className="space-y-6">
                        {/* Student Photo Uploader */}
                        <div className="flex flex-col items-center justify-center mb-6 pb-6 border-b border-slate-100 dark:border-slate-800/80">
                            <div className="relative group cursor-pointer" onClick={() => setIsPhotoModalOpen(true)}>
                                <div className="w-32 h-32 bg-slate-50 dark:bg-[#0f172a] rounded-full flex items-center justify-center border-4 border-slate-200 dark:border-slate-800 shadow-md overflow-hidden transition-all duration-300 group-hover:border-blue-500 group-hover:scale-105">
                                    {student.photoUrl ? (
                                        <img 
                                            src={student.photoUrl} 
                                            alt="الصورة الشخصية" 
                                            className="w-full h-full object-cover" 
                                        />
                                    ) : (
                                        <User size={56} className="text-slate-400 dark:text-slate-555" />
                                    )}
                                </div>
                                <button 
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setIsPhotoModalOpen(true); }}
                                    className="absolute bottom-0 right-0 bg-blue-600 hover:bg-blue-700 text-white p-2.5 rounded-full shadow-lg cursor-pointer transition-all duration-200 hover:scale-110 flex items-center justify-center z-10"
                                    title="تحديث وضبط الصورة الشخصية"
                                >
                                    <Camera size={16} className="text-white" />
                                </button>
                            </div>
                            <p className="text-[10px] font-black text-slate-450 uppercase tracking-widest mt-3">عرض وتحديث الصورة الشخصية 📸</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-400 uppercase tracking-widest mb-2 mr-1">الاسم بالكامل</label>
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl font-black text-slate-500 dark:text-slate-450 border-2 border-transparent">{student.name}</div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-400 uppercase tracking-widest mb-2 mr-1">المرحلة الدراسية</label>
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl font-black text-slate-500 dark:text-slate-450 border-2 border-transparent">{student.schoolGrade || '-'}</div>
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-400 uppercase tracking-widest mb-2 mr-1">اسم الفصل</label>
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl font-black text-slate-500 dark:text-slate-450 border-2 border-transparent">{student.assignedClass || '-'}</div>
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-400 uppercase tracking-widest mb-2 mr-1">تاريخ الميلاد</label>
                                {(student.addedViaBulk === true && student.studentEditedBirthDate !== true) ? (
                                    <input 
                                        type="date"
                                        className="w-full p-4 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 transition-all outline-none" 
                                        value={formData.birthDate || ''}
                                        onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                                    />
                                ) : (
                                    <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl font-black text-slate-500 dark:text-slate-450 border-2 border-transparent flex items-center justify-between">
                                        <span>{student.birthDate || '-'}</span>
                                        <Lock size={14} className="text-slate-400 dark:text-slate-500" />
                                    </div>
                                )}
                            </div>
                        </div>

                        <div>
                            <label className="block text-[10px] font-black text-slate-400 dark:text-slate-400 uppercase tracking-widest mb-2 mr-1">أب الاعتراف</label>
                            <input 
                                className="w-full p-4 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 transition-all outline-none" 
                                value={formData.fatherOfConfession}
                                onChange={(e) => setFormData({ ...formData, fatherOfConfession: e.target.value })}
                                placeholder="اسم أب الاعتراف"
                            />
                        </div>

                        <div>
                            <label className="text-slate-400 dark:text-slate-400 text-sm font-semibold tracking-wide block mb-1.5 mr-1">أرقام التليفون</label>
                            <div className="space-y-3">
                                {formData.phones.map((phone, idx) => (
                                    <div key={idx} className="flex gap-2 group animate-in slide-in-from-right-2">
                                        <div className="flex-1 relative">
                                            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 dark:text-slate-600"><Smartphone size={16} /></div>
                                            <input 
                                                className="w-full p-4 pr-11 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-emerald-500 dark:focus:border-emerald-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 transition-all outline-none" 
                                                value={phone}
                                                onChange={(e) => {
                                                    const newPhones = [...formData.phones];
                                                    newPhones[idx] = e.target.value;
                                                    setFormData({ ...formData, phones: newPhones });
                                                }}
                                                placeholder="012XXXXXXXX"
                                                dir="ltr"
                                            />
                                        </div>
                                        {idx === formData.phones.length - 1 ? (
                                            <button onClick={() => setFormData({ ...formData, phones: [...formData.phones, ''] })} className="p-4 bg-emerald-50 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 border border-transparent dark:border-slate-700 rounded-2xl hover:bg-emerald-100 dark:hover:bg-slate-700 transition-colors">
                                                <Plus size={20} />
                                            </button>
                                        ) : (
                                            <button onClick={() => setFormData({ ...formData, phones: formData.phones.filter((_, i) => i !== idx) })} className="p-4 bg-rose-50 dark:bg-rose-955/20 text-rose-500 dark:text-rose-450 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors">
                                                <X size={20} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="text-slate-400 dark:text-slate-400 text-sm font-semibold tracking-wide block mb-1.5 mr-1">العنـاوين</label>
                            <div className="space-y-3">
                                {formData.addresses.map((address, idx) => (
                                    <div key={idx} className="flex gap-2 animate-in slide-in-from-left-2">
                                        <div className="flex-1 relative">
                                            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 dark:text-slate-600"><MapPin size={16} /></div>
                                            <input 
                                                className="w-full p-4 pr-11 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-emerald-500 dark:focus:border-emerald-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 transition-all outline-none" 
                                                value={address}
                                                onChange={(e) => {
                                                    const newAddresses = [...formData.addresses];
                                                    newAddresses[idx] = e.target.value;
                                                    setFormData({ ...formData, addresses: newAddresses });
                                                }}
                                                placeholder="المنطقة، الشارع، الشقة..."
                                            />
                                        </div>
                                        {idx === formData.addresses.length - 1 ? (
                                            <button onClick={() => setFormData({ ...formData, addresses: [...formData.addresses, ''] })} className="p-4 bg-emerald-50 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 border border-transparent dark:border-slate-700 rounded-2xl hover:bg-emerald-100 dark:hover:bg-slate-700 transition-colors">
                                                <Plus size={20} />
                                            </button>
                                        ) : (
                                            <button onClick={() => setFormData({ ...formData, addresses: formData.addresses.filter((_, i) => i !== idx) })} className="p-4 bg-rose-50 dark:bg-rose-955/20 text-rose-500 dark:text-rose-450 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors">
                                                <X size={20} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* GPS Location Registration Section */}
                        <div className="p-4 bg-blue-50 dark:bg-blue-950/20 border border-blue-150 dark:border-blue-900/40 rounded-2xl">
                            <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
                                <div className="text-right w-full sm:w-auto">
                                    <h4 className="font-black text-slate-800 dark:text-slate-200 text-sm flex items-center gap-1.5">
                                        <MapPin size={16} className="text-blue-600 dark:text-blue-400" />
                                        موقع المنزل الجغرافي (GPS)
                                    </h4>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-1 leading-relaxed">
                                        {student.homeLocation 
                                            ? `مسجل بنجاح (خط العرض: ${student.homeLocation.latitude.toFixed(4)}، خط الطول: ${student.homeLocation.longitude.toFixed(4)})`
                                            : 'لم يتم تسجيل موقع المنزل بعد. يرجى الضغط على الزر أثناء وجودك في المنزل لتسجيل الإحداثيات بدقة.'}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    disabled={gettingLocation}
                                    onClick={handleGetLocation}
                                    className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-black text-white transition-all flex items-center justify-center gap-2 cursor-pointer ${
                                        gettingLocation 
                                            ? 'bg-slate-400 dark:bg-slate-700 cursor-not-allowed'
                                            : student.homeLocation
                                                ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 shadow-md'
                                                : 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 shadow-md'
                                    }`}
                                >
                                    {gettingLocation ? (
                                        <>
                                            <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-white"></div>
                                            <span>جاري التحديد...</span>
                                        </>
                                    ) : student.homeLocation ? (
                                        <>
                                            <MapPin size={15} />
                                            <span>تحديث موقع المنزل 📍</span>
                                        </>
                                    ) : (
                                        <>
                                            <MapPin size={15} />
                                            <span>تحديد موقع المنزل 📍</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                        
                        <button onClick={handleUpdateInfo} className="w-full flex items-center justify-center gap-3 bg-slate-900 text-white font-bold text-base py-3 px-6 rounded-xl hover:bg-black dark:bg-blue-600 dark:hover:bg-blue-500 transition-all duration-200 shadow-md">
                            <Save size={20} /> حفظ التعديلات
                        </button>
                    </div>
                </div>

                <div className="space-y-8">
                    <div className="bg-white dark:bg-[#1e293b] p-8 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                        <h3 className="text-xl font-black mb-6 flex items-center gap-2 text-slate-800 dark:text-white">
                            <Lock size={20} className="text-amber-500" />
                            تغيير كلمة المرور
                        </h3>
                        
                        <div className="space-y-4 mb-6">
                            <input 
                                type="password"
                                className="w-full p-4 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-amber-500 dark:focus:border-amber-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 outline-none transition-all" 
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                placeholder="كلمة المرور الجديدة"
                            />
                            <input 
                                type="password"
                                className="w-full p-4 bg-slate-50 dark:bg-[#0f172a] border-2 border-transparent dark:border-slate-800 focus:border-amber-500 dark:focus:border-amber-500 rounded-2xl font-black text-slate-700 dark:text-slate-100 outline-none transition-all" 
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                placeholder="تأكيد كلمة المرور"
                            />
                        </div>
                        
                        <button onClick={handleUpdatePassword} className="w-full flex items-center justify-center gap-2 bg-amber-500 text-white py-4 rounded-2xl font-black hover:bg-amber-600 transition-all shadow-md">
                            <Lock size={18} /> تحديث كلمة السر
                        </button>
                    </div>

                    {/* كارت متابعة الاعترافات للمخدوم */}
                    <div className="bg-white dark:bg-[#1e293b] p-8 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                        <h3 className="text-xl font-black mb-6 flex items-center justify-between text-slate-800 dark:text-white">
                            <span className="flex items-center gap-2">
                                <BookOpen size={20} className="text-blue-600 dark:text-blue-400" />
                                متابعة اعترافاتي ⛪
                            </span>
                            <span className="bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-400 border border-transparent dark:border-purple-500/20 text-sm font-medium px-3 py-1 rounded-lg">
                                إجمالي الاعترافات: {Object.values(student.confessions || {}).filter(c => c && c.status === true).length}
                            </span>
                        </h3>

                        {(() => {
                            const today = new Date();
                            const monthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
                            const monthNameAr = today.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
                            const currentConfession = student.confessions?.[monthKey];
                            const isConfessed = currentConfession?.status === true;

                            return (
                                <div className="space-y-4">
                                    <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-150 dark:border-slate-800">
                                        <div className="flex justify-between items-center mb-4">
                                            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">اعتراف الشهر الحالي</span>
                                            <span className="text-sm font-black text-slate-800 dark:text-slate-100">{monthNameAr}</span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={handleToggleConfession}
                                            disabled={isMutatingConfession}
                                            className={`w-full py-3 px-4 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all border cursor-pointer active:scale-95 ${
                                                isConfessed
                                                ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border-emerald-250 dark:border-emerald-800/80 hover:bg-emerald-100/50 dark:hover:bg-emerald-950/30'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-750'
                                            }`}
                                        >
                                            {isConfessed ? (
                                                <>
                                                    <CheckCircle size={15} className="text-emerald-500" />
                                                    <span>أنا اعترفت الشهر ده (اضغط للإلغاء)</span>
                                                </>
                                            ) : (
                                                <>
                                                    <XCircle size={15} className="text-slate-450" />
                                                    <span>اضغط لتسجيل "أنا اعترفت الشهر ده"</span>
                                                </>
                                            )}
                                        </button>

                                        {isConfessed && currentConfession && (
                                            <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-800/70 text-[11px] font-bold text-slate-500 dark:text-slate-455 space-y-1">
                                                <div>
                                                    👤 سجل بواسطة: <span className="text-slate-700 dark:text-slate-200 font-black">{currentConfession.markedBy}</span>
                                                </div>
                                                {currentConfession.date && (
                                                    <div>
                                                        📅 بتاريخ: <span className="text-slate-700 dark:text-slate-200 font-black" dir="ltr">{new Date(currentConfession.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                    </div>

                    <div className="bg-white dark:bg-[#1e293b] p-8 rounded-3xl shadow-sm border border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                        <h3 className="text-xl font-black mb-6 flex items-center justify-between text-slate-800 dark:text-white">
                            <span className="flex items-center gap-2">
                                <Calendar size={20} className="text-blue-600 dark:text-blue-400" />
                                سجل الحضور
                            </span>
                            <span className="bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400 border border-transparent dark:border-blue-500/20 text-sm font-medium px-3 py-1 rounded-lg">
                                {student.attendance?.length || 0} حضور
                            </span>
                        </h3>
                        {student.attendance && student.attendance.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                                {student.attendance.slice(0, 8).map((date, index) => (
                                    <div key={index} className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 border border-slate-100 dark:border-slate-700 text-sm py-1 px-3 rounded-xl">
                                        {new Date(date).toLocaleDateString('ar-EG')}
                                    </div>
                                ))}
                                {student.attendance.length > 8 && (
                                    <div className="bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-400 border border-slate-100 dark:border-slate-700 text-sm py-1 px-3 rounded-xl">
                                        +{student.attendance.length - 8} أخرى
                                    </div>
                                )}
                            </div>
                        ) : (
                            <p className="text-center text-slate-300 dark:text-slate-650 py-10 font-bold text-sm">لا يوجد سجل حضور حالياً</p>
                        )}
                    </div>
                </div>
            </div>

            {/* Student Card Modal */}
            {showCardModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-950/60 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-100 dark:border-slate-800 shadow-2xl p-6 max-w-[548px] w-full relative animate-in zoom-in duration-300">
                        <button 
                            onClick={() => setShowCardModal(false)}
                            className="absolute top-4 left-4 p-2 text-slate-400 hover:text-slate-655 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer z-20"
                        >
                            <X size={20} />
                        </button>
                        <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 text-center">كارنيه مدارس الأحد الخاص بك</h3>
                        <StudentCard student={student} />
                    </div>
                </div>
            )}

            {/* ── BOOKING MODAL FOR STUDENT ── */}
            {isBookingModalOpen && selectedEventToBook && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 animate-in zoom-in duration-200">
                        {/* Header */}
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div>
                                <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest block flex items-center gap-1">
                                    <span>📩</span> طلب اشتراك في رحلة (موافقة ولي الأمر)
                                </span>
                                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                                    {selectedEventToBook.title}
                                </h3>
                            </div>
                            <button
                                onClick={() => setIsBookingModalOpen(false)}
                                className="p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmBooking} className="space-y-4">
                            {/* Notice Banner */}
                            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 rounded-2xl text-xs text-amber-900 dark:text-amber-200">
                                💡 <b>تنبيه:</b> سيتم إرسال طلب اشتراكك إلى ولي أمرك في حسابه للموافقة عليه واختيار طريقة السداد المناسبة واعتماد الحجز.
                            </div>

                            {/* Student Info Card */}
                            <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                                <div>
                                    <span className="text-slate-400 font-bold block">المشترك:</span>
                                    <span className="font-extrabold text-slate-900 dark:text-white">{student?.name}</span>
                                </div>
                                <div className="text-left">
                                    <span className="text-slate-400 font-bold block">المرحلة / الفصل:</span>
                                    <span className="font-bold text-slate-700 dark:text-slate-200">{student?.assignedClass || student?.schoolGrade}</span>
                                </div>
                            </div>

                            {/* Payment Options */}
                            <div className="space-y-2">
                                <label className="block text-xs font-black text-slate-700 dark:text-slate-300">
                                    طريقة السداد المقترحة
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setBookingForm(prev => ({ ...prev, paymentType: 'cash' }))}
                                        className={`p-3 rounded-2xl border text-right transition cursor-pointer flex items-center gap-2.5 ${
                                            bookingForm.paymentType === 'cash'
                                                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-950 dark:text-blue-200 shadow-sm ring-1 ring-blue-500'
                                                : 'bg-white dark:bg-[#0f172a] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-black">
                                            💵
                                        </div>
                                        <div>
                                            <div className="text-xs font-black">سداد نقدي (كاش)</div>
                                            <div className="text-[11px] text-slate-400 font-bold">{selectedEventToBook.priceCash} جنيه</div>
                                        </div>
                                    </button>

                                    {selectedEventToBook.allowPointsPayment && (
                                        <button
                                            type="button"
                                            disabled={(student?.points || 0) < Number(selectedEventToBook.pricePoints)}
                                            onClick={() => setBookingForm(prev => ({ ...prev, paymentType: 'points' }))}
                                            className={`p-3 rounded-2xl border text-right transition cursor-pointer flex items-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                                                bookingForm.paymentType === 'points'
                                                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-amber-950 dark:text-amber-200 shadow-sm ring-1 ring-amber-500'
                                                    : 'bg-white dark:bg-[#0f172a] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-black">
                                                🌟
                                            </div>
                                            <div>
                                                <div className="text-xs font-black">استبدال بالنقاط</div>
                                                <div className="text-[11px] text-slate-400 font-bold">
                                                    {selectedEventToBook.pricePoints} نقطة (رصيدك: {student?.points || 0})
                                                </div>
                                            </div>
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Emergency Phone */}
                            <div>
                                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                    رقم هاتف ولي الأمر للطوارئ والتواصل *
                                </label>
                                <input
                                    type="tel"
                                    required
                                    value={bookingForm.emergencyPhone}
                                    onChange={(e) => setBookingForm(prev => ({ ...prev, emergencyPhone: e.target.value }))}
                                    placeholder="012XXXXXXXX"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                    dir="ltr"
                                />
                            </div>

                            {/* Special Notes */}
                            <div>
                                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                    ملاحظات خاصة لخدام الرحلة (علاج، حساسية طعام...)
                                </label>
                                <textarea
                                    rows="2"
                                    value={bookingForm.notes}
                                    onChange={(e) => setBookingForm(prev => ({ ...prev, notes: e.target.value }))}
                                    placeholder="اكتب أي ملاحظة هامة لسلامتك..."
                                    className="w-full px-3.5 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none"
                                />
                            </div>

                            {/* Consent Checkbox */}
                            <label className="flex items-start gap-2.5 p-3 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 rounded-2xl cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={bookingForm.parentConsent}
                                    onChange={(e) => setBookingForm(prev => ({ ...prev, parentConsent: e.target.checked }))}
                                    className="w-4 h-4 text-blue-600 rounded mt-0.5"
                                />
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-snug">
                                    أقر بموافقة ولي أمري على الاشتراك بالرحلة والالتزام الكامل بتعليمات ومواعيد الخدمة.
                                </span>
                            </label>

                            {/* Submit & Cancel Buttons */}
                            <div className="flex items-center justify-end gap-2.5 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsBookingModalOpen(false)}
                                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                                >
                                    إلغاء
                                </button>
                                <button
                                    type="submit"
                                    disabled={bookingSubmitting}
                                    className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-black rounded-xl shadow-lg transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                >
                                    {bookingSubmitting ? 'جاري الإرسال...' : 'إرسال طلب اشتراك لولي الأمر 📩'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Student Photo Modal */}
            <StudentPhotoModal
                isOpen={isPhotoModalOpen}
                student={student}
                onClose={() => setIsPhotoModalOpen(false)}
                onPhotoUpdated={(newPhotoUrl) => {
                    setStudent(prev => ({ ...prev, photoUrl: newPhotoUrl }));
                }}
                canEdit={true}
            />
            </div>
        </PullToRefresh>
    );
}

import { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { collection, query, where, onSnapshot, doc, updateDoc, runTransaction, serverTimestamp, db } from '../firebase';
import { getStudentStage } from '../utils/storeConfig';
import { 
    Users, 
    User, 
    Calendar, 
    Award, 
    Phone, 
    PhoneCall, 
    MessageSquare, 
    CheckCircle2, 
    XCircle, 
    Clock, 
    Sparkles, 
    Star, 
    Shield, 
    BookOpen, 
    ChevronLeft, 
    ChevronDown,
    ChevronUp,
    Copy, 
    Check, 
    Home,
    AlertCircle,
    Lock,
    Key,
    Edit3,
    X,
    Bus,
    MapPin,
    Radio,
    ExternalLink,
    Users2,
    Plus,
    CheckCircle,
    CalendarDays,
    BarChart3,
    Eye,
    EyeOff,
    Smartphone
} from 'lucide-react';
import PullToRefresh from '../components/PullToRefresh';

const TRIP_STAGES = [
    { key: 'gathering', label: 'التجمع بالكنيسة', icon: '⛪', desc: 'تجمع المخدومين والخدام بفناء الكنيسة' },
    { key: 'on_the_way', label: 'الباصات في الطريق', icon: '🚌💨', desc: 'تحركت الباصات وبدأت الرحلة بسلام' },
    { key: 'arrived', label: 'الوصول للمكان', icon: '📍', desc: 'وصلنا بسلام وبدء تنفيذ البرنامج' },
    { key: 'activities_lunch', label: 'الأنشطة والغداء', icon: '🍽️🎉', desc: 'وقت الترفيه والوجبات والفقرات' },
    { key: 'returning', label: 'في طريق العودة', icon: '🚍', desc: 'انطلاق الباصات في طريق الرجوع للكنيسة' },
    { key: 'completed', label: 'الوصول بسلامة الله', icon: '✅', desc: 'وصل المخدومون للكنيسة بسلامة الله' }
];

export default function ParentDashboard() {
    const { parent, parentId, logout, appSettings, loading: authLoading } = useAuth();
    const navigate = useNavigate();

    const [children, setChildren] = useState([]);
    const [selectedChildIndex, setSelectedChildIndex] = useState(0);
    const [refreshTick, setRefreshTick] = useState(0);
    const [classServants, setClassServants] = useState([]);
    const [loading, setLoading] = useState(true);
    const [copiedPin, setCopiedPin] = useState(false);

    // ── Attendance View Mode: 'monthly' | 'weekly' ──
    const [attendanceView, setAttendanceView] = useState('monthly');
    const [selectedMonthKey, setSelectedMonthKey] = useState('');
    const [selectedWeekKey, setSelectedWeekKey] = useState('');
    const [pointsHistory, setPointsHistory] = useState([]);

    // ── Events & Live Trip Tracking States ──
    const [eventsList, setEventsList] = useState([]);
    const [allRegistrations, setAllRegistrations] = useState([]);
    const [childRegistrations, setChildRegistrations] = useState([]);
    const [allEventSquads, setAllEventSquads] = useState([]);

    // ── Password change states ──
    const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [passwordLoading, setPasswordLoading] = useState(false);
    const [passwordSuccess, setPasswordSuccess] = useState(false);

    // ── Child Password & Personal Details States ──
    const [showChildPassword, setShowChildPassword] = useState(false);
    const [copiedChildPin, setCopiedChildPin] = useState(false);
    const [showPersonalDetails, setShowPersonalDetails] = useState(true);

    const handleChangePassword = async (e) => {
        e.preventDefault();
        setPasswordError('');

        const trimmedNew = newPassword.trim();
        const trimmedConfirm = confirmPassword.trim();

        if (!trimmedNew || trimmedNew.length < 3) {
            setPasswordError('يرجى إدخال كلمة سر صالحة لا تقل عن 3 خانات 🔒');
            return;
        }

        if (trimmedNew !== trimmedConfirm) {
            setPasswordError('كلمة السر وتأكيدها غير متطابقين ⚠️');
            return;
        }

        setPasswordLoading(true);

        try {
            // Update all parent's children records in Firestore
            const updatePromises = children.map(child =>
                updateDoc(doc(db, 'students', child.id), {
                    parentPassword: trimmedNew
                })
            );
            await Promise.all(updatePromises);

            // Update local cache and savedAccounts in localStorage
            try {
                const cached = localStorage.getItem('cachedParentProfile');
                if (cached) {
                    const parsed = JSON.parse(cached);
                    parsed.password = trimmedNew;
                    localStorage.setItem('cachedParentProfile', JSON.stringify(parsed));
                }
                const saved = localStorage.getItem('savedAccounts');
                if (saved) {
                    const list = JSON.parse(saved);
                    const updated = list.map(acc => {
                        if (acc.type === 'parent' && (acc.phone === parentId || acc.id === parentId || acc.code === parentId)) {
                            return { ...acc, password: trimmedNew };
                        }
                        return acc;
                    });
                    localStorage.setItem('savedAccounts', JSON.stringify(updated));
                }
            } catch (e) {
                console.warn("Error updating cached parent password:", e);
            }

            setPasswordSuccess(true);
            setTimeout(() => {
                setPasswordSuccess(false);
                setIsPasswordModalOpen(false);
                setNewPassword('');
                setConfirmPassword('');
            }, 1500);
        } catch (err) {
            console.error("Error updating parent password:", err);
            setPasswordError('حدث خطأ أثناء حفظ كلمة السر، يرجى المحاولة مرة أخرى.');
        } finally {
            setPasswordLoading(false);
        }
    };

    const safeChildIndex = children.length > 0 ? Math.min(selectedChildIndex, children.length - 1) : 0;
    const activeChild = children[safeChildIndex] || null;

    // Normalizing Arabic strings for robust stage/class matching
    const normalizeArabic = (str) => {
        if (!str) return '';
        return str
            .replace(/[أإآا]/g, 'ا')
            .replace(/[ىي]/g, 'ي')
            .replace(/[ةه]/g, 'ه')
            .trim();
    };

    const cleanPhoneNumber = (raw) => {
        if (!raw) return '';
        let cleaned = String(raw).replace(/\D/g, '');
        if (cleaned.startsWith('20') && cleaned.length === 12) {
            cleaned = '0' + cleaned.substring(2);
        } else if (cleaned.length === 10 && cleaned.startsWith('1')) {
            cleaned = '0' + cleaned;
        }
        return cleaned;
    };

    const knownChildIds = useMemo(() => {
        const fromChildren = Array.isArray(parent?.children) ? parent.children.map(c => c?.id).filter(Boolean) : [];
        const fromIds = Array.isArray(parent?.childrenIds) ? parent.childrenIds.filter(Boolean) : [];
        return Array.from(new Set([...fromChildren, ...fromIds]));
    }, [parent?.children, parent?.childrenIds]);

    // ── 1. Listen to students associated with this parent ──
    useEffect(() => {
        if (authLoading) return undefined;
        if (!parentId) {
            navigate('/parent/login');
            return undefined;
        }

        // Scoped document listeners when known child IDs exist (avoids scanning the entire students collection)
        if (knownChildIds.length > 0) {
            const childMap = new Map();
            const unsubs = knownChildIds.map((cid) =>
                onSnapshot(doc(db, 'students', cid), (docSnap) => {
                    if (docSnap.exists()) {
                        childMap.set(cid, { id: docSnap.id, ...docSnap.data() });
                    } else {
                        childMap.delete(cid);
                    }
                    const list = Array.from(childMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
                    setChildren(list);
                    setLoading(false);
                }, (err) => {
                    console.error("Error listening to scoped child doc:", err);
                    setLoading(false);
                })
            );
            return () => unsubs.forEach(u => u());
        }

        const cleanParent = cleanPhoneNumber(parentId);
        const phoneVariations = [
            cleanParent,
            parentId,
            cleanParent.startsWith('0') ? cleanParent.substring(1) : '0' + cleanParent,
            cleanParent.startsWith('0') ? '2' + cleanParent : '20' + cleanParent
        ].filter(Boolean);

        const unsub = onSnapshot(collection(db, 'students'), (snapshot) => {
            const list = [];
            snapshot.forEach((docSnap) => {
                const data = docSnap.data();

                const explicitParentPhones = [];
                if (data.parentPhone && String(data.parentPhone).trim()) {
                    const p = cleanPhoneNumber(data.parentPhone);
                    if (p) explicitParentPhones.push(p);
                }
                if (Array.isArray(data.parentsContacts)) {
                    data.parentsContacts.forEach(c => {
                        if (c?.phone && String(c.phone).trim()) {
                            const cp = cleanPhoneNumber(c.phone);
                            if (cp) explicitParentPhones.push(cp);
                        }
                    });
                }

                let allowedParentPhones = [];
                if (explicitParentPhones.length > 0) {
                    allowedParentPhones = explicitParentPhones;
                } else {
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

                if (allowedParentPhones.some(p => phoneVariations.includes(p))) {
                    list.push({ id: docSnap.id, ...data });
                }
            });

            list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
            setChildren(list);
            setLoading(false);
        }, (err) => {
            console.error("Error listening to children data:", err);
            setLoading(false);
        });

        return () => unsub();
    }, [parentId, authLoading, knownChildIds, refreshTick, navigate]);

    // ── 2. Fetch servants responsible for the active child's class ──
    useEffect(() => {
        if (!activeChild) {
            setClassServants([]);
            return;
        }

        const childClass = normalizeArabic(activeChild.assignedClass || activeChild.schoolGrade || '');
        const childStage = normalizeArabic(getStudentStage(activeChild));

        const unsub = onSnapshot(collection(db, 'servants'), (snap) => {
            const servantsList = [];
            snap.forEach((docSnap) => {
                const data = docSnap.data();
                if (data.status !== 'approved' || data.isActive === false) return;

                const assignedClass = normalizeArabic(data.assignedClass || '');
                const myClasses = Array.isArray(data.myClasses) ? data.myClasses.map(c => normalizeArabic(c)) : [];
                const assignedStages = Array.isArray(data.assignedStages) ? data.assignedStages.map(s => normalizeArabic(s)) : [];
                const assignedStage = normalizeArabic(data.assignedStage || '');
                const managedStage = normalizeArabic(data.managedStage || '');
                const roleNorm = normalizeArabic(data.role || '');

                const matchesClass = Boolean(childClass) && (assignedClass === childClass || myClasses.includes(childClass));
                const matchesStage = Boolean(childStage) && (assignedStages.includes(childStage) || assignedStage === childStage || managedStage === childStage);

                if (matchesClass || (matchesStage && roleNorm.includes('مرحله'))) {
                    servantsList.push({ id: docSnap.id, ...data });
                }
            });

            servantsList.sort((a, b) => {
                const aIsClass = (a.role || '').includes('فصل') ? 1 : 0;
                const bIsClass = (b.role || '').includes('فصل') ? 1 : 0;
                return bIsClass - aIsClass;
            });

            setClassServants(servantsList);
        }, (err) => {
            console.error("Error fetching class servants:", err);
        });

        return () => unsub();
    }, [activeChild]);

    // ── 3. Listen to Events, Squads, Registrations ──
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
        if (!activeChild?.id) {
            setChildRegistrations([]);
            return;
        }

        const q = query(
            collection(db, 'event_registrations'),
            where('studentId', '==', activeChild.id)
        );

        const unsub = onSnapshot(q, (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setChildRegistrations(list);
        });

        return () => unsub();
    }, [activeChild?.id]);

    // ── Listen to child points/traits history in real-time ──
    useEffect(() => {
        if (!activeChild?.id) {
            setPointsHistory([]);
            return;
        }

        const q = query(
            collection(db, 'pointsHistory'),
            where('studentId', '==', activeChild.id)
        );

        const unsub = onSnapshot(q, (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setPointsHistory(list);
        }, (err) => {
            console.warn("Could not fetch points history for parent view:", err);
        });

        return () => unsub();
    }, [activeChild?.id]);

    // Compute active trips for this child
    const activeChildTrips = useMemo(() => {
        if (!activeChild || childRegistrations.length === 0) return [];

        return childRegistrations
            .filter(r => r.status !== 'cancelled')
            .map(reg => {
                const eventObj = eventsList.find(e => e.id === reg.eventId) || null;
                if (!eventObj) return null;

                const busObj = eventObj.buses?.find(b => b.id === reg.busId) || null;

                const squadObj = allEventSquads.find(
                    sq => sq.eventId === reg.eventId && (sq.studentIds || []).includes(activeChild.id)
                ) || null;

                return {
                    registration: reg,
                    event: eventObj,
                    bus: busObj,
                    squad: squadObj
                };
            }).filter(Boolean);
    }, [activeChild, childRegistrations, eventsList, allEventSquads]);

    // ── Pending Trip Requests from ALL Parent's Children Waiting for Approval ──
    const childrenIdsSet = useMemo(() => new Set(children.map(c => c.id)), [children]);

    const pendingChildTripRequests = useMemo(() => {
        if (children.length === 0 || allRegistrations.length === 0) return [];
        return allRegistrations.filter(r => 
            childrenIdsSet.has(r.studentId) && 
            (r.status === 'pending_parent_approval' || r.parentConsent === 'pending_parent_approval')
        ).map(r => {
            const eventObj = eventsList.find(e => e.id === r.eventId) || null;
            const childObj = children.find(c => c.id === r.studentId) || null;
            return {
                registration: r,
                event: eventObj,
                child: childObj
            };
        }).filter(item => item.event && item.child);
    }, [children, allRegistrations, eventsList, childrenIdsSet]);

    const [approvingReqId, setApprovingReqId] = useState(null);

    const handleApproveTripRequest = async (item, paymentType = 'cash') => {
        const { registration, event, child } = item;
        const isPoints = paymentType === 'points';
        const pointsRequired = Number(event.pricePoints) || 0;

        if (isPoints && (child.points || 0) < pointsRequired) {
            alert(`رصيد نقاط ${child.name} هو (${child.points || 0}) نقطة، وهو غير كافٍ للاستبدال بالنقاط (${pointsRequired} نقطة).`);
            return;
        }

        const eventConfirmedCount = allRegistrations.filter(r => r.eventId === event.id && r.status === 'confirmed').length;
        const isWaitlist = eventConfirmedCount >= (Number(event.capacity) || 100);

        // Find available bus
        let assignedBusId = null;
        let assignedBusName = null;
        if (!isWaitlist) {
            const buses = event.buses || [];
            for (const b of buses) {
                const busRegs = allRegistrations.filter(r => r.eventId === event.id && r.busId === b.id && r.status === 'confirmed').length;
                if (busRegs < (Number(b.capacity) || 50)) {
                    assignedBusId = b.id;
                    assignedBusName = b.name;
                    break;
                }
            }
            if (!assignedBusId && buses.length > 0) {
                assignedBusId = buses[0].id;
                assignedBusName = buses[0].name;
            }
        }

        try {
            setApprovingReqId(registration.id);
            const regRef = doc(db, 'event_registrations', registration.id);
            const studentRef = doc(db, 'students', child.id);

            await runTransaction(db, async (tx) => {
                const regSnap = await tx.get(regRef);
                if (!regSnap.exists()) {
                    throw new Error('لم يتم العثور على طلب الاشتراك.');
                }

                const shouldDeductPoints = isPoints && !isWaitlist && pointsRequired > 0;
                let livePoints = 0;
                if (shouldDeductPoints) {
                    const childSnap = await tx.get(studentRef);
                    livePoints = Number(childSnap.data()?.points) || 0;
                    if (livePoints < pointsRequired) {
                        throw new Error(`رصيد نقاط ${child.name} هو (${livePoints}) نقطة، وهو غير كافٍ للاستبدال بالنقاط (${pointsRequired} نقطة).`);
                    }
                }

                tx.update(regRef, {
                    status: isWaitlist ? 'waitlist' : 'confirmed',
                    approvalStatus: 'approved',
                    parentConsent: 'approved',
                    consentType: 'parent_approved_request',
                    consentTimestamp: new Date().toISOString(),
                    busId: isWaitlist ? null : assignedBusId,
                    busName: isWaitlist ? 'في قائمة الانتظار' : (assignedBusName || 'باص 1'),
                    paymentStatus: isWaitlist ? 'unpaid' : (isPoints ? 'points' : 'unpaid'),
                    paymentType: isPoints ? 'points' : 'cash',
                    remainingAmount: (isPoints && !isWaitlist) ? 0 : (Number(event.priceCash) || 0),
                    pointsUsed: shouldDeductPoints ? pointsRequired : 0
                });

                if (shouldDeductPoints) {
                    tx.update(studentRef, {
                        points: Math.max(0, livePoints - pointsRequired)
                    });
                    const historyRef = doc(collection(db, 'pointsHistory'));
                    tx.set(historyRef, {
                        studentId: child.id,
                        studentName: child.name || '',
                        amount: -pointsRequired,
                        points: -pointsRequired,
                        reason: `موافقة ولي الأمر على حجز رحلة: ${event.title}`,
                        performedBy: 'بوابة ولي الأمر',
                        createdAt: serverTimestamp()
                    });
                }
            });

            alert(`تمت الموافقة وتأكيد حجز الرحلة لـ (${child.name}) بنجاح 🎉`);
        } catch (err) {
            console.error("Error approving trip request:", err);
            alert("حدث خطأ أثناء الموافقة: " + err.message);
        } finally {
            setApprovingReqId(null);
        }
    };

    const handleRejectTripRequest = async (item) => {
        if (!window.confirm(`هل أنت متأكد من الاعتذار / رفض طلب اشتراك (${item.child.name}) في رحلة (${item.event.title})؟`)) return;

        try {
            setApprovingReqId(item.registration.id);
            const regRef = doc(db, 'event_registrations', item.registration.id);
            await updateDoc(regRef, {
                status: 'cancelled',
                approvalStatus: 'rejected',
                parentConsent: 'rejected',
                cancellationReason: 'اعتذار / رفض ولي الأمر',
                cancelledAt: new Date().toISOString(),
                cancelledBy: 'parent'
            });
            alert('تم تسجيل الاعتذار عن الرحلة بنجاح.');
        } catch (err) {
            console.error("Error rejecting trip request:", err);
            alert("حدث خطأ: " + err.message);
        } finally {
            setApprovingReqId(null);
        }
    };

    // Compute upcoming available events that child can book
    const availableEventsToBook = useMemo(() => {
        if (!activeChild) return [];
        const registeredEventIds = new Set(
            childRegistrations.filter(r => r.status !== 'cancelled').map(r => r.eventId)
        );
        const canonicalStage = normalizeArabic(getStudentStage(activeChild));
        const rawStageNorm = normalizeArabic(activeChild.assignedStage || activeChild.schoolGrade || '');
        const normClass = normalizeArabic(activeChild.assignedClass || '');

        return eventsList.filter(e => {
            if (e.status !== 'upcoming' && e.status !== 'active') return false;
            if (registeredEventIds.has(e.id)) return false;

            // Check target stages if specified
            if (e.targetStages && e.targetStages.length > 0 && (canonicalStage || rawStageNorm)) {
                const matchStage = e.targetStages.some(stg => {
                    const ns = normalizeArabic(stg);
                    return (
                        (canonicalStage && ns === canonicalStage) ||
                        (rawStageNorm && (rawStageNorm.includes(ns) || ns.includes(rawStageNorm)))
                    );
                });
                if (!matchStage) return false;
            }

            // Check target classes if specified
            if (e.targetClasses && e.targetClasses.length > 0 && normClass) {
                const matchClass = e.targetClasses.some(cls => {
                    const nc = normalizeArabic(cls);
                    return normClass === nc || normClass.includes(nc) || nc.includes(normClass);
                });
                if (!matchClass) return false;
            }

            return true;
        });
    }, [activeChild, childRegistrations, eventsList]);

    // ── 4. Comprehensive Attendance Calculation with Monthly & Weekly Breakdown ──
    const attendanceData = useMemo(() => {
        if (!activeChild) {
            return {
                overall: { attendedService: 0, attendedMass: 0, totalSessions: 0, streak: 0, rate: 0 },
                monthly: [],
                weekly: []
            };
        }

        // 1. Extract Service Attendance Dates (Array of date strings)
        let serviceDates = [];
        if (Array.isArray(activeChild.attendance)) {
            serviceDates = activeChild.attendance.map(d => String(d).trim()).filter(Boolean);
        } else if (activeChild.attendance && typeof activeChild.attendance === 'object') {
            serviceDates = Object.keys(activeChild.attendance).filter(k => isNaN(Number(k)) || k.includes('-'));
        }

        // 2. Extract Liturgy / Holy Mass Attendance Dates (Array of date strings)
        let liturgyDates = [];
        if (Array.isArray(activeChild.liturgyAttendance)) {
            liturgyDates = activeChild.liturgyAttendance.map(d => String(d).trim()).filter(Boolean);
        } else if (activeChild.liturgyAttendance && typeof activeChild.liturgyAttendance === 'object') {
            liturgyDates = Object.keys(activeChild.liturgyAttendance).filter(k => isNaN(Number(k)) || k.includes('-'));
        }

        // Helper to extract clean timestamp from pointsHistory
        const getLogTime = (log) => {
            if (log.date) {
                const d = new Date(log.date);
                if (!isNaN(d.getTime())) return d.getTime();
            }
            if (log.createdAt) {
                if (typeof log.createdAt.toDate === 'function') return log.createdAt.toDate().getTime();
                if (typeof log.createdAt.seconds === 'number') return log.createdAt.seconds * 1000;
                const d = new Date(log.createdAt);
                if (!isNaN(d.getTime())) return d.getTime();
            }
            if (log.timestamp) {
                const d = new Date(log.timestamp);
                if (!isNaN(d.getTime())) return d.getTime();
            }
            return 0;
        };

        // Helper to sanitize trait names and remove any servant names or technical suffixes
        const cleanTraitName = (raw) => {
            if (!raw) return '';
            let text = String(raw).trim();
            // 1. Remove parenthesized text (e.g. "(ميشيل)", "(الخادم جورج)", "(بواسطة ...)")
            text = text.replace(/\([^)]*\)/g, '');
            // 2. Remove bracketed text
            text = text.replace(/\[[^\]]*\]/g, '');
            // 3. Remove "بواسطة ..." or "خادم: ..." or "- خادم: ..."
            text = text.replace(/(بواسطة|تسجيل بواسطة|الخادم:|خادم:).*$/i, '');
            text = text.replace(/-\s*(خادم|الخادم).*$/i, '');
            // 4. Remove points text like "+5 نقاط"
            text = text.replace(/\+?\d+\s*نقا?ط?/g, '');
            // 5. Clean QR prefix if any
            text = text.replace(/حضور ذكي QR.*$/i, 'حضور بالباركود');
            // 6. Trim trailing dashes and spaces
            text = text.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim();
            return text;
        };

        const extractCleanTraits = (logs) => {
            const set = new Set();
            logs.forEach(l => {
                const raw = l.traitName || l.reason;
                const cleaned = cleanTraitName(raw);
                if (cleaned) set.add(cleaned);
            });
            return Array.from(set).filter(Boolean);
        };

        // 3. Collect only months where the student has recorded dates or the current active month
        const recordedMonthsSet = new Set();

        serviceDates.forEach(dStr => {
            if (typeof dStr === 'string' && dStr.length >= 7) {
                const ym = dStr.substring(0, 7);
                if (/^\d{4}-\d{2}$/.test(ym)) recordedMonthsSet.add(ym);
            }
        });

        liturgyDates.forEach(dStr => {
            if (typeof dStr === 'string' && dStr.length >= 7) {
                const ym = dStr.substring(0, 7);
                if (/^\d{4}-\d{2}$/.test(ym)) recordedMonthsSet.add(ym);
            }
        });

        pointsHistory.forEach(log => {
            const t = getLogTime(log);
            if (t > 0) {
                const d = new Date(t);
                const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                recordedMonthsSet.add(ym);
            }
        });

        // Always include current month if set is empty
        const now = new Date();
        const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        if (recordedMonthsSet.size === 0) {
            recordedMonthsSet.add(curMonthKey);
        }

        const sortedMonthKeys = Array.from(recordedMonthsSet).sort((a, b) => b.localeCompare(a));

        const allWeeksList = [];
        const monthlyList = sortedMonthKeys.map(monthKey => {
            const [yStr, mStr] = monthKey.split('-');
            const year = parseInt(yStr, 10);
            const monthIndex = parseInt(mStr, 10) - 1;

            const fridaysInMonth = [];
            const curDate = new Date(year, monthIndex, 1);
            while (curDate.getMonth() === monthIndex) {
                if (curDate.getDay() === 5) {
                    const y = curDate.getFullYear();
                    const m = String(curDate.getMonth() + 1).padStart(2, '0');
                    const d = String(curDate.getDate()).padStart(2, '0');
                    fridaysInMonth.push(`${y}-${m}-${d}`);
                }
                curDate.setDate(curDate.getDate() + 1);
            }

            // Include any non-Friday dates recorded in this month
            serviceDates.concat(liturgyDates).forEach(dStr => {
                if (dStr.startsWith(monthKey) && !fridaysInMonth.includes(dStr)) {
                    fridaysInMonth.push(dStr);
                }
            });

            fridaysInMonth.sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

            const parseLocalDate = (ds) => {
                const parts = String(ds || '').split('-').map(Number);
                return (parts.length === 3 && parts[0] && parts[1] && parts[2])
                    ? new Date(parts[0], parts[1] - 1, parts[2])
                    : new Date(ds);
            };

            const sessions = fridaysInMonth.map(dateStr => {
                const friDate = parseLocalDate(dateStr);
                const friTime = friDate.getTime();
                const weekEndTime = friTime + (7 * 24 * 60 * 60 * 1000) - 1;

                let formattedDate = dateStr;
                let dayOfWeek = 'الجمعة';
                let arabicMonthName = '';

                if (!isNaN(friTime)) {
                    formattedDate = friDate.toLocaleDateString('ar-EG', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                    });
                    dayOfWeek = friDate.toLocaleDateString('ar-EG', { weekday: 'long' });
                    arabicMonthName = friDate.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
                }

                const serviceAttended = serviceDates.some(dStr => {
                    if (dStr === dateStr) return true;
                    const dTime = parseLocalDate(dStr).getTime();
                    return dTime >= friTime && dTime <= weekEndTime;
                });

                const massAttended = liturgyDates.some(dStr => {
                    if (dStr === dateStr) return true;
                    const dTime = parseLocalDate(dStr).getTime();
                    return dTime >= friTime && dTime <= weekEndTime;
                });

                const weekLogs = pointsHistory.filter(log => {
                    const logT = getLogTime(log);
                    return logT >= friTime && logT <= weekEndTime && (Number(log.amount) > 0 || Number(log.points) > 0);
                });

                const pointsEarned = weekLogs.reduce((sum, l) => sum + (Number(l.amount || l.points) || 0), 0);
                const traitsList = extractCleanTraits(weekLogs);

                const sessionItem = {
                    date: dateStr,
                    formattedDate,
                    dayOfWeek,
                    monthKey,
                    arabicMonthName: arabicMonthName || monthKey,
                    serviceAttended,
                    massAttended,
                    pointsEarned,
                    traitsList
                };

                return sessionItem;
            });

            sessions.forEach(s => allWeeksList.push(s));

            const attendedService = sessions.filter(s => s.serviceAttended).length;
            const attendedMass = sessions.filter(s => s.massAttended).length;

            const monthLogs = pointsHistory.filter(log => {
                const logT = getLogTime(log);
                if (logT <= 0) return false;
                const d = new Date(logT);
                const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                return ym === monthKey && (Number(log.amount) > 0 || Number(log.points) > 0);
            });

            const monthPoints = monthLogs.reduce((sum, l) => sum + (Number(l.amount || l.points) || 0), 0);
            const monthTraits = extractCleanTraits(monthLogs);

            const sampleDate = new Date(year, monthIndex, 1);
            const monthName = !isNaN(sampleDate.getTime()) 
                ? sampleDate.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })
                : monthKey;

            const rate = fridaysInMonth.length > 0 ? Math.round((attendedService / fridaysInMonth.length) * 100) : 0;

            return {
                key: monthKey,
                monthName,
                weeks: sessions,
                totalFridays: fridaysInMonth.length,
                attendedService,
                attendedMass,
                monthPoints,
                traitsArray: monthTraits,
                rate
            };
        });

        // Deduplicate weeks list
        const uniqueWeeksMap = new Map();
        allWeeksList.forEach(w => {
            if (!uniqueWeeksMap.has(w.date)) {
                uniqueWeeksMap.set(w.date, w);
            }
        });
        const sortedWeeks = Array.from(uniqueWeeksMap.values()).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        const totalAttendedService = serviceDates.length;
        const totalAttendedMass = liturgyDates.length;

        return {
            overall: {
                attendedService: totalAttendedService,
                attendedMass: totalAttendedMass,
                streak: activeChild.currentStreak ?? activeChild.attendanceStreak ?? 0,
                totalPoints: activeChild.points || 0
            },
            monthly: monthlyList,
            weekly: sortedWeeks
        };
    }, [activeChild, pointsHistory]);

    // ── Keep selected month and week in sync ──
    useEffect(() => {
        if (attendanceData.monthly && attendanceData.monthly.length > 0) {
            if (!selectedMonthKey || !attendanceData.monthly.some(m => m.key === selectedMonthKey)) {
                setSelectedMonthKey(attendanceData.monthly[0].key);
            }
        } else {
            setSelectedMonthKey('');
        }

        if (attendanceData.weekly && attendanceData.weekly.length > 0) {
            if (!selectedWeekKey || !attendanceData.weekly.some(w => w.date === selectedWeekKey)) {
                setSelectedWeekKey(attendanceData.weekly[0].date);
            }
        } else {
            setSelectedWeekKey('');
        }
    }, [attendanceData, selectedMonthKey, selectedWeekKey]);

    const currentMonthData = useMemo(() => {
        if (!attendanceData.monthly || attendanceData.monthly.length === 0) return null;
        return attendanceData.monthly.find(m => m.key === selectedMonthKey) || attendanceData.monthly[0];
    }, [attendanceData.monthly, selectedMonthKey]);

    const currentWeekData = useMemo(() => {
        if (!attendanceData.weekly || attendanceData.weekly.length === 0) return null;
        return attendanceData.weekly.find(w => w.date === selectedWeekKey) || attendanceData.weekly[0];
    }, [attendanceData.weekly, selectedWeekKey]);

    if (loading) {
        return (
            <div className="min-h-[70vh] flex flex-col items-center justify-center gap-4" dir="rtl">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-600 dark:border-emerald-400"></div>
                <p className="text-sm font-bold text-slate-500 dark:text-slate-400">جاري تحميل بيانات الأبناء والخدمة...</p>
            </div>
        );
    }

    if (children.length === 0) {
        return (
            <div className="min-h-[75vh] flex items-center justify-center p-4" dir="rtl">
                <div className="w-full max-w-md bg-white dark:bg-[#1e293b] p-8 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 text-center space-y-5">
                    <div className="w-16 h-16 bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                        <AlertCircle size={32} />
                    </div>
                    <div className="space-y-2">
                        <h2 className="text-xl font-black text-slate-900 dark:text-white">لم يتم العثور على أبناء مرتبطين</h2>
                        <p className="text-sm font-bold text-slate-500 dark:text-slate-400 leading-relaxed">
                            رقم الهاتف المسجل ({parentId}) غير مرتبط حالياً بأي مخدوم في الكشوفات.
                        </p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
                        يرجى مراجعة خادم الفصل لإضافة أو تصحيح رقم الهاتف في بروفايل المخدوم.
                    </div>
                    <button
                        onClick={() => logout()}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm rounded-xl transition-all shadow-md cursor-pointer"
                    >
                        تسجيل الخروج والعودة
                    </button>
                </div>
            </div>
        );
    }

    const parentPin = activeChild?.parentPassword || 'غير محدد';

    return (
        <PullToRefresh onRefresh={async () => {
            setRefreshTick(t => t + 1);
            await new Promise(r => setTimeout(r, 400));
        }}>
            <div className="min-h-screen bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 pb-16 pt-4 px-3 sm:px-6 transition-colors duration-300" dir="rtl">
                <div className="max-w-5xl mx-auto space-y-6">

                    {/* ── 1. Top Header & Family Banner ─────────────────────────────────── */}
                    <div className="relative overflow-hidden bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 rounded-3xl shadow-xl p-6 sm:p-8 text-white">
                        <div className="absolute top-0 left-0 -translate-x-12 -translate-y-12 w-48 h-48 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
                        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1.5">
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/20 backdrop-blur-md rounded-full text-xs font-black">
                                    <Users size={14} />
                                    <span>بوابة ولي الأمر الذكية</span>
                                </div>
                                <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
                                    مرحباً بك، متابعة أسرة الخدمة
                                </h1>
                                <p className="text-xs sm:text-sm text-emerald-100 font-bold max-w-xl">
                                    {appSettings?.churchName ? `${appSettings.churchName} • ` : ''}
                                    متابعة حضور القداس ومدارس الأحد، رصيد النقاط، والفعاليات والرحلات
                                </p>
                            </div>

                            {/* Parent Password Card */}
                            <div className="bg-white/15 backdrop-blur-md border border-white/20 p-3.5 rounded-2xl flex items-center justify-between gap-4">
                                <div>
                                    <span className="text-[11px] font-black text-emerald-100 uppercase tracking-wider block">
                                        كلمة سر ولي الأمر
                                    </span>
                                    <span className="text-xl font-black tracking-widest text-amber-300" dir="ltr">
                                        {parentPin}
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (parentPin && parentPin !== 'غير محدد') {
                                                navigator.clipboard.writeText(parentPin);
                                                setCopiedPin(true);
                                                setTimeout(() => setCopiedPin(false), 2000);
                                            }
                                        }}
                                        className="p-2.5 bg-white/20 hover:bg-white/30 rounded-xl transition-all active:scale-95 text-white cursor-pointer"
                                        title="نسخ كلمة السر"
                                    >
                                        {copiedPin ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} />}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPasswordError('');
                                            setPasswordSuccess(false);
                                            setNewPassword('');
                                            setConfirmPassword('');
                                            setIsPasswordModalOpen(true);
                                        }}
                                        className="py-2.5 px-3 bg-white/20 hover:bg-white/30 rounded-xl transition-all active:scale-95 text-white flex items-center gap-1.5 text-xs font-black cursor-pointer"
                                        title="تغيير كلمة السر"
                                    >
                                        <Edit3 size={15} />
                                        <span>تغيير</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* ── 2. Children Switcher Bar (شريط التبديل بين الأبناء) ─────────────── */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                            <h3 className="text-sm font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                <Users size={18} className="text-emerald-600 dark:text-emerald-400" />
                                <span>الأبناء المسجلون ({children.length})</span>
                            </h3>
                            <span className="text-xs font-bold text-slate-400">
                                اضغط على اسم الابن للمعاينة
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                            {children.map((child, idx) => {
                                const isSelected = idx === selectedChildIndex;
                                return (
                                    <div
                                        key={child.id || idx}
                                        onClick={() => setSelectedChildIndex(idx)}
                                        className={`relative p-4 rounded-3xl border-2 transition-all cursor-pointer select-none flex items-center gap-3.5 ${
                                            isSelected
                                                ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-500 shadow-md shadow-emerald-500/10 scale-[1.01]'
                                                : 'bg-white dark:bg-[#1e293b] border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800 opacity-80 hover:opacity-100'
                                        }`}
                                    >
                                        <div className="relative w-12 h-12 rounded-2xl overflow-hidden bg-gradient-to-tr from-emerald-500 to-teal-600 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-800">
                                            {child.photoUrl ? (
                                                <img src={child.photoUrl} alt={child.name} className="w-full h-full object-cover" />
                                            ) : (
                                                <User size={24} className="text-white" />
                                            )}
                                        </div>

                                        <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="flex items-center gap-1.5">
                                                <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                                                    {child.name || 'ابن غير مسمى'}
                                                </h4>
                                                {isSelected && (
                                                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                                                )}
                                            </div>
                                            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 truncate">
                                                {child.schoolGrade || child.assignedClass || 'غير محدد'}
                                            </p>
                                        </div>

                                        <div className="text-left shrink-0">
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-xl text-xs font-black">
                                                <Star size={12} className="fill-amber-400 text-amber-400" />
                                                <span>{child.points || 0}</span>
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* ── 2.5 Pending Child Trip Requests Needing Parent Approval ── */}
                    {pendingChildTripRequests.length > 0 && (
                        <div className="bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 border-2 border-amber-500/40 rounded-3xl p-5 sm:p-6 space-y-4 shadow-lg backdrop-blur-xs animate-in fade-in zoom-in-95 duration-200">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md animate-bounce">
                                        🔔
                                    </div>
                                    <div>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white">
                                            طلبات اشتراك الأبناء في الرحلات (بانتظار موافقتك)
                                        </h3>
                                        <p className="text-xs text-amber-800 dark:text-amber-300 font-bold">
                                            يرجى مراجعة واعتماد طلبات الاشتراك المسجلة من أبنائك لتأكيد حجز مقاعدهم.
                                        </p>
                                    </div>
                                </div>
                                <span className="px-3 py-1 bg-amber-500 text-white text-xs font-black rounded-full shadow-xs">
                                    {pendingChildTripRequests.length} طلب معلق
                                </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                {pendingChildTripRequests.map(item => {
                                    const isSubmitting = approvingReqId === item.registration.id;
                                    return (
                                        <div
                                            key={item.registration.id}
                                            className="bg-white dark:bg-[#1e293b] p-4 rounded-2xl border border-amber-300/80 dark:border-amber-700/60 shadow-sm space-y-3"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 block uppercase tracking-wide">
                                                        طلب اشتراك من: {item.child.name}
                                                    </span>
                                                    <h4 className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
                                                        {item.event.title}
                                                    </h4>
                                                    <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-bold mt-1">
                                                        <span className="flex items-center gap-1">📍 {item.event.destination}</span>
                                                        <span className="flex items-center gap-1">📅 {item.event.startDate}</span>
                                                    </div>
                                                </div>
                                                <div className="text-left shrink-0">
                                                    <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 block">
                                                        {item.event.priceCash} ج
                                                    </span>
                                                    {item.event.allowPointsPayment && (
                                                        <span className="text-[11px] font-bold text-amber-500 block">
                                                            أو {item.event.pricePoints} نقطة
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {item.registration.notes && (
                                                <div className="p-2.5 bg-slate-50 dark:bg-[#0f172a] rounded-xl text-[11px] text-slate-600 dark:text-slate-300 font-medium">
                                                    <b>ملاحظات الابن:</b> {item.registration.notes}
                                                </div>
                                            )}

                                            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                <button
                                                    type="button"
                                                    disabled={isSubmitting}
                                                    onClick={() => handleRejectTripRequest(item)}
                                                    className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
                                                >
                                                    اعتذار / رفض ❌
                                                </button>

                                                {item.event.allowPointsPayment && (item.child.points || 0) >= Number(item.event.pricePoints) && (
                                                    <button
                                                        type="button"
                                                        disabled={isSubmitting}
                                                        onClick={() => handleApproveTripRequest(item, 'points')}
                                                        className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-black rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1"
                                                    >
                                                        <span>موافقة واستبدال بالنقاط ({item.event.pricePoints} ن) 🌟</span>
                                                    </button>
                                                )}

                                                <button
                                                    type="button"
                                                    disabled={isSubmitting}
                                                    onClick={() => handleApproveTripRequest(item, 'cash')}
                                                    className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer disabled:opacity-50 flex items-center gap-1"
                                                >
                                                    <span>موافقة وتأكيد الحجز نقداً ({item.event.priceCash} ج) ✅</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* ── 3. Active Child Profile & Main Dashboard ───────────────────────── */}
                    {activeChild && (
                        <div className="space-y-6 animate-in fade-in duration-300">

                            {/* Active Child Summary Card */}
                            <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                    <div className="flex items-center gap-4">
                                        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl overflow-hidden bg-gradient-to-tr from-emerald-500 to-teal-600 flex items-center justify-center shrink-0 border-2 border-emerald-500 shadow-md">
                                            {activeChild.photoUrl ? (
                                                <img src={activeChild.photoUrl} alt={activeChild.name} className="w-full h-full object-cover" />
                                            ) : (
                                                <User size={36} className="text-white" />
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-2">
                                                <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                                                    {activeChild.name}
                                                </h2>
                                                <Sparkles size={18} className="text-amber-400 shrink-0" />
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                                                <span className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-slate-700 dark:text-slate-300">
                                                    المرحلة: {activeChild.schoolGrade || 'غير مسجل'}
                                                </span>
                                                <span className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-slate-700 dark:text-slate-300">
                                                    الفصل: {activeChild.assignedClass || 'غير مسجل'}
                                                </span>
                                                {activeChild.code && (
                                                    <span className="px-2.5 py-0.5 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-lg">
                                                        كود المخدوم: #{activeChild.code}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Total Points Badge */}
                                    <div className="flex items-center gap-3 bg-gradient-to-br from-amber-50 to-amber-100/60 dark:from-amber-950/40 dark:to-amber-900/20 border border-amber-200 dark:border-amber-800 p-4 rounded-2xl shrink-0">
                                        <div className="w-12 h-12 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-md">
                                            <Star size={24} className="fill-white" />
                                        </div>
                                        <div>
                                            <span className="text-xs font-black text-amber-800 dark:text-amber-300 block">
                                                رصيد الصفات والنقاط
                                            </span>
                                            <span className="text-2xl font-black text-amber-900 dark:text-amber-200">
                                                {activeChild.points || 0} <span className="text-sm font-bold">صفة</span>
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* ── 3.0 Student Personal Details & Password Card (البيانات الشخصية للمخدوم) ── */}
                            <div className="bg-white dark:bg-[#1e293b] rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                                <div 
                                    onClick={() => setShowPersonalDetails(prev => !prev)}
                                    className="p-5 sm:p-6 flex items-center justify-between cursor-pointer select-none bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 hover:bg-slate-100/60 dark:hover:bg-slate-800/70 transition-colors"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-black">
                                            <User size={20} />
                                        </div>
                                        <div>
                                            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <span>البيانات الشخصية للمخدوم</span>
                                                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-0.5 rounded-full">
                                                    #{activeChild.code || '—'}
                                                </span>
                                            </h3>
                                            <p className="text-xs text-slate-400 font-bold">
                                                بيانات الحساب، كود وكلمة سر المخدوم، ومعلومات الخدمة
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl transition"
                                    >
                                        {showPersonalDetails ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                                    </button>
                                </div>

                                {showPersonalDetails && (
                                    <div className="p-6 space-y-6 animate-in fade-in duration-200">
                                        {/* Credentials Row: Code & Student Password */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-gradient-to-r from-blue-500/10 via-indigo-500/5 to-purple-500/10 border border-blue-200/80 dark:border-blue-800/60">
                                            {/* Student Code */}
                                            <div className="flex items-center justify-between p-3.5 bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                                                <div>
                                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                        كود دخول المخدوم
                                                    </span>
                                                    <span className="text-lg font-black text-blue-600 dark:text-blue-400" dir="ltr">
                                                        {activeChild.code || '—'}
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (activeChild.code) {
                                                            navigator.clipboard.writeText(String(activeChild.code));
                                                            alert('تم نسخ كود المخدوم ✅');
                                                        }
                                                    }}
                                                    className="p-2 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-xl transition cursor-pointer"
                                                    title="نسخ كود المخدوم"
                                                >
                                                    <Copy size={16} />
                                                </button>
                                            </div>

                                            {/* Student Password */}
                                            {(() => {
                                                const studentPass = activeChild.password || activeChild.code || 'غير محدد';
                                                return (
                                                    <div className="flex items-center justify-between p-3.5 bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                                                        <div>
                                                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                                كلمة سر دخول المخدوم 🔑
                                                            </span>
                                                            <span className="text-lg font-black text-purple-600 dark:text-purple-400 tracking-wider" dir="ltr">
                                                                {showChildPassword ? studentPass : '••••••••'}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowChildPassword(prev => !prev)}
                                                                className="p-2 text-slate-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/50 rounded-xl transition cursor-pointer"
                                                                title={showChildPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                                                            >
                                                                {showChildPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    if (studentPass && studentPass !== 'غير محدد') {
                                                                        navigator.clipboard.writeText(String(studentPass));
                                                                        setCopiedChildPin(true);
                                                                        setTimeout(() => setCopiedChildPin(false), 2000);
                                                                    }
                                                                }}
                                                                className="p-2 text-slate-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/50 rounded-xl transition cursor-pointer"
                                                                title="نسخ كلمة السر"
                                                            >
                                                                {copiedChildPin ? <Check size={16} className="text-emerald-500" /> : <Copy size={16} />}
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })()}
                                        </div>

                                        {/* Profile Details Grid */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                            {/* Full Name */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    الاسم بالكامل
                                                </span>
                                                <div className="text-sm font-black text-slate-800 dark:text-slate-200">
                                                    {activeChild.name || '—'}
                                                </div>
                                            </div>

                                            {/* School Grade */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    المرحلة الدراسية
                                                </span>
                                                <div className="text-sm font-black text-slate-800 dark:text-slate-200">
                                                    {activeChild.schoolGrade || activeChild.assignedStage || 'غير مسجل'}
                                                </div>
                                            </div>

                                            {/* Class */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    اسم الفصل
                                                </span>
                                                <div className="text-sm font-black text-slate-800 dark:text-slate-200">
                                                    {activeChild.assignedClass || 'غير مسجل'}
                                                </div>
                                            </div>

                                            {/* Birth Date */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    تاريخ الميلاد
                                                </span>
                                                <div className="text-sm font-black text-slate-800 dark:text-slate-200">
                                                    {activeChild.birthDate || 'غير مسجل'}
                                                </div>
                                            </div>

                                            {/* Father of Confession */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    أب الاعتراف
                                                </span>
                                                <div className="text-sm font-black text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                                                    <span>✝️</span>
                                                    <span>{activeChild.fatherOfConfession || 'غير محدد'}</span>
                                                </div>
                                            </div>

                                            {/* Phone Numbers */}
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    أرقام التليفون
                                                </span>
                                                <div className="text-sm font-bold text-slate-800 dark:text-slate-200" dir="ltr">
                                                    {((activeChild.phones && activeChild.phones.filter(Boolean)) || [activeChild.phone]).filter(Boolean).join(' • ') || 'غير مسجل'}
                                                </div>
                                            </div>

                                            {/* Address */}
                                            {activeChild.addresses && activeChild.addresses.filter(Boolean).length > 0 && (
                                                <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                        العنوان السكني
                                                    </span>
                                                    <div className="text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                                        <MapPin size={15} className="text-red-500 shrink-0" />
                                                        <span>{activeChild.addresses.filter(Boolean).join(' ، ')}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ── 3.1 Active Trips & Live Tracking Card (If child is enrolled) ── */}
                            {activeChildTrips.length > 0 && (
                                <div className="space-y-4">
                                    {activeChildTrips.map(({ registration, event, bus, squad }) => {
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
                                                                        🔔 بانتظار موافقتك على طلب الاشتراك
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
                                                            onClick={() => navigate(`/parent/events?eventId=${event.id}`)}
                                                            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md transition cursor-pointer"
                                                        >
                                                            <span>عرض التفاصيل الكاملة بالرحلة</span>
                                                            <ChevronLeft size={16} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Live Stage Progress Timeline (Active on Trip Day) */}
                                                {isTripDay ? (
                                                    <div className="space-y-2">
                                                        <div className="flex items-center justify-between text-xs font-black text-indigo-200">
                                                            <div className="flex items-center gap-2">
                                                                <Radio size={16} className="text-emerald-400 animate-ping" />
                                                                <span>خط سير ومحطات الرحلة المباشر:</span>
                                                            </div>
                                                            <span className="text-emerald-400 font-bold text-[11px]">
                                                                المرحلة الحالية: {TRIP_STAGES[currentIdx]?.label || 'التجمع'}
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
                                                                            {isCurrent ? '📍 نحن هنا الآن' : isPassed ? 'تمت ✅' : 'قادمة ⏳'}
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
                                                                سيبدأ البث المباشر ومتابعة خط سير الرحلة وموقعها على الخريطة لحظة بلحظة يوم تحرك الرحلة بإذن ربنا.
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Live Status Broadcast & Google Maps Link */}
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

                                                {/* Bus Allocation & Assigned Squad Servants */}
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                                                    {/* Bus Details Card */}
                                                    <div className="bg-white/10 rounded-2xl p-4 border border-white/10 space-y-2">
                                                        <div className="flex items-center gap-2 text-xs font-black text-indigo-300">
                                                            <Bus size={16} />
                                                            <span>بيانات الباص والمقعد:</span>
                                                        </div>
                                                        {registration.status === 'waitlist' ? (
                                                            <div className="text-xs font-bold text-amber-300">
                                                                ⏳ سيتم تخصيص الباص تلقائياً فور ترقية الحجز للمقاعد المؤكدة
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

                                                    {/* Assigned Mentorship Squad */}
                                                    <div className="bg-white/10 rounded-2xl p-4 border border-white/10 space-y-3">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2 text-xs font-black text-purple-300">
                                                                <Users2 size={16} />
                                                                <span>الخدام المشرفون على ابنك بالرحلة:</span>
                                                            </div>
                                                            {squad?.name && (
                                                                <span className="text-[11px] font-black px-2 py-0.5 bg-purple-500/30 text-purple-200 rounded-lg">
                                                                    {squad.name}
                                                                </span>
                                                            )}
                                                        </div>

                                                        {(!squad?.supervisors || squad.supervisors.length === 0) ? (
                                                            <p className="text-xs text-indigo-200/70 font-medium">
                                                                سيتم إعلان الخدام المشرفين على مجموعة ابنك قريباً.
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
                                                                            <span>اتصال مباشر</span>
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

                        {/* ── 3.2 Available Upcoming Trips Section ── */}
                        {availableEventsToBook.length > 0 && (
                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xl">🎒</span>
                                        <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                                            الرحلات والفعاليات المتاحة للحجز ({availableEventsToBook.length})
                                        </h3>
                                    </div>
                                    <Link 
                                        to="/parent/events"
                                        className="text-xs font-black text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                                    >
                                        <span>عرض صفحة الفعاليات بالكامل</span>
                                        <ChevronLeft size={14} />
                                    </Link>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {availableEventsToBook.map((ev) => {
                                        const confirmedCount = allRegistrations.filter(r => r.eventId === ev.id && (r.status === 'confirmed' || (!r.status && r.status !== 'waitlist' && r.status !== 'cancelled' && r.status !== 'pending_parent_approval'))).length;
                                        const isFull = confirmedCount >= (ev.capacity || 100);
                                        const remainingSeats = Math.max((ev.capacity || 100) - confirmedCount, 0);

                                        return (
                                            <div
                                                key={ev.id}
                                                onClick={() => navigate(`/parent/events?eventId=${ev.id}`)}
                                                className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4 hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all flex flex-col justify-between cursor-pointer group"
                                            >
                                                <div className="space-y-3">
                                                    {ev.posterUrl && (
                                                        <div className="w-full h-40 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 shadow-inner">
                                                            <img src={ev.posterUrl} alt={ev.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                                                        </div>
                                                    )}

                                                    <div className="flex items-start justify-between gap-2">
                                                        <div>
                                                            <h4 className="text-base font-black text-slate-900 dark:text-white group-hover:text-blue-600 transition-colors">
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
                                                            <span>{ev.gatheringTime || '06:30 ص'} - {ev.departureTime || '07:00 ص'}</span>
                                                        </div>
                                                        <div>
                                                            <span className="text-[10px] text-slate-400 block">المكان:</span>
                                                            <span className="truncate block">{ev.gatheringLocation || 'فناء الكنيسة'}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                                                    <div>
                                                        {isFull ? (
                                                            <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                                                ⚠️ اكتملت المقاعد
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                                                متبقي {remainingSeats} مقعد
                                                            </span>
                                                        )}
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            navigate(`/parent/events?eventId=${ev.id}`);
                                                        }}
                                                        className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition cursor-pointer"
                                                    >
                                                        <span>استعراض وحجز الرحلة</span>
                                                        <ChevronLeft size={15} />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* ── 3.3 Attendance & Statistics Hub (بالشهور / بالأسابيع) ────────── */}
                        <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 space-y-6">
                            
                            {/* Hub Header & View Switcher */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-150 dark:border-slate-800">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <BarChart3 className="text-emerald-600 dark:text-emerald-400" size={22} />
                                        <h3 className="text-lg font-black text-slate-900 dark:text-white">
                                            سجل وإحصائيات حضور {activeChild.name}
                                        </h3>
                                    </div>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">
                                        متابعة انتظام حضور القداس الإلهي وحصص مدارس الأحد
                                    </p>
                                </div>

                                {/* Toggle: Monthly vs Weekly */}
                                <div className="bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl flex items-center gap-1 self-start sm:self-auto border border-slate-200/60 dark:border-slate-700">
                                    <button
                                        type="button"
                                        onClick={() => setAttendanceView('monthly')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            attendanceView === 'monthly'
                                                ? 'bg-white dark:bg-[#1e293b] text-emerald-600 dark:text-emerald-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <CalendarDays size={14} />
                                        <span>عرض بالشهور 📅</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAttendanceView('weekly')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            attendanceView === 'weekly'
                                                ? 'bg-white dark:bg-[#1e293b] text-emerald-600 dark:text-emerald-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <Calendar size={14} />
                                        <span>عرض بالأسابيع 📆</span>
                                    </button>
                                </div>
                            </div>

                            {/* ── Interactive Selectors (تحديد الشهر أو الأسبوع المحدد) ── */}
                            {attendanceView === 'monthly' ? (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200/80 dark:border-slate-800">
                                    <div className="flex items-center gap-2">
                                        <CalendarDays size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                                        <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                                            اختر الشهر المراد عرض إحصائياته:
                                        </span>
                                    </div>

                                    {attendanceData.monthly.length > 0 ? (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {attendanceData.monthly.map((m) => {
                                                const isSelected = selectedMonthKey === m.key;
                                                return (
                                                    <button
                                                        key={m.key}
                                                        type="button"
                                                        onClick={() => setSelectedMonthKey(m.key)}
                                                        className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                                                            isSelected
                                                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                                                : 'bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                                                        }`}
                                                    >
                                                        {m.monthName}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <span className="text-xs font-bold text-slate-400">لا توجد شهور مسجلة بعد</span>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200/80 dark:border-slate-800">
                                    <div className="flex items-center gap-2">
                                        <Calendar size={18} className="text-blue-600 dark:text-blue-400 shrink-0" />
                                        <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                                            اختر الأسبوع / تاريخ الجمعة:
                                        </span>
                                    </div>

                                    {attendanceData.weekly.length > 0 ? (
                                        <div className="w-full sm:w-auto min-w-[240px]">
                                            <select
                                                value={selectedWeekKey}
                                                onChange={(e) => setSelectedWeekKey(e.target.value)}
                                                className="w-full px-3.5 py-2 rounded-xl text-xs font-black bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-blue-500 transition cursor-pointer shadow-xs"
                                            >
                                                {attendanceData.weekly.map((w, idx) => (
                                                    <option key={w.date || idx} value={w.date}>
                                                        {idx === 0 ? `⭐ ${w.formattedDate} (آخر أسبوع)` : w.formattedDate}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    ) : (
                                        <span className="text-xs font-bold text-slate-400">لا توجد أسابيع مسجلة بعد</span>
                                    )}
                                </div>
                            )}

                            {/* ── 5 Dynamic Metric Cards (تتغير تفاصيلها حسب الشهر أو الأسبوع المختار) ── */}
                            {attendanceView === 'monthly' ? (
                                /* Monthly 5 Cards */
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                                    {/* Sunday School in Selected Month */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                حضور مدارس الأحد
                                            </span>
                                            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                                                {currentMonthData ? `${currentMonthData.attendedService} من ${currentMonthData.totalFridays}` : '0'} <span className="text-xs font-bold text-slate-400">جمعة</span>
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                في شهر {currentMonthData?.monthName || 'الحالي'}
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                            <CheckCircle2 size={22} />
                                        </div>
                                    </div>

                                    {/* Holy Mass in Selected Month */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                حضور القداس الإلهي
                                            </span>
                                            <span className="text-2xl font-black text-blue-600 dark:text-blue-400">
                                                {currentMonthData ? `${currentMonthData.attendedMass} من ${currentMonthData.totalFridays}` : '0'} <span className="text-xs font-bold text-slate-400">قداس</span>
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                الانتظام في سر الإفخارستيا
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                            <BookOpen size={22} />
                                        </div>
                                    </div>

                                    {/* Commitment Rate in Selected Month */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                نسبة الالتزام بالشهر
                                            </span>
                                            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                                                {currentMonthData?.rate || 0}%
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                معدل المواظبة والانتظام
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                            <Award size={22} />
                                        </div>
                                    </div>

                                    {/* Points and Virtues in Selected Month */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                الصفات والنقاط بالشهر
                                            </span>
                                            <span className="text-2xl font-black text-amber-600 dark:text-amber-400">
                                                +{currentMonthData?.monthPoints || 0} <span className="text-xs font-bold text-slate-400">نقطة</span>
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                {currentMonthData?.traitsArray?.length || 0} صفة مكتسبة هذا الشهر
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                            <Star size={22} className="fill-amber-500" />
                                        </div>
                                    </div>

                                    {/* Confession in Selected Month (الاعتراف في الشهر) */}
                                    {(() => {
                                        const isMonthConfessed = activeChild?.confessions?.[selectedMonthKey]?.status === true;
                                        return (
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                                <div className="space-y-1">
                                                    <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                        الاعتراف في الشهر
                                                    </span>
                                                    <span className={`text-lg font-black ${isMonthConfessed ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400'}`}>
                                                        {isMonthConfessed ? 'معترف هذا الشهر ✅' : 'لم يسجل بعد ⚪'}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-slate-400 block truncate max-w-[130px]">
                                                        أب الاعتراف: {activeChild?.fatherOfConfession || 'غير محدد'}
                                                    </span>
                                                </div>
                                                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                                    isMonthConfessed
                                                        ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400'
                                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                                                }`}>
                                                    <BookOpen size={22} />
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            ) : (
                                /* Weekly 5 Cards */
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                                    {/* Sunday School in Selected Week */}
                                    <div className={`p-4 rounded-2xl border flex items-center justify-between ${
                                        currentWeekData?.serviceAttended
                                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                                            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                                    }`}>
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-500 dark:text-slate-400 block">
                                                حضور مدارس الأحد
                                            </span>
                                            <span className={`text-xl font-black ${
                                                currentWeekData?.serviceAttended ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                            }`}>
                                                {currentWeekData?.serviceAttended ? 'حاضر ✅' : 'غائب ❌'}
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                لقاء حصة مدارس الأحد
                                            </span>
                                        </div>
                                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                            currentWeekData?.serviceAttended
                                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                                        }`}>
                                            {currentWeekData?.serviceAttended ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
                                        </div>
                                    </div>

                                    {/* Holy Mass in Selected Week */}
                                    <div className={`p-4 rounded-2xl border flex items-center justify-between ${
                                        currentWeekData?.massAttended
                                            ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800'
                                            : 'bg-slate-50 dark:bg-[#0f172a] border-slate-200 dark:border-slate-800'
                                    }`}>
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-500 dark:text-slate-400 block">
                                                حضور القداس الإلهي
                                            </span>
                                            <span className={`text-xl font-black ${
                                                currentWeekData?.massAttended ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                                            }`}>
                                                {currentWeekData?.massAttended ? 'حاضر ⛪' : 'لم يسجل ⚪'}
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                المشاركة في الإفخارستيا
                                            </span>
                                        </div>
                                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                            currentWeekData?.massAttended
                                                ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                                        }`}>
                                            <BookOpen size={22} />
                                        </div>
                                    </div>

                                    {/* Streak */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                المواظبة المتتالية (استريك)
                                            </span>
                                            <span className="text-2xl font-black text-orange-500 dark:text-orange-400">
                                                🔥 {activeChild.currentStreak ?? activeChild.attendanceStreak ?? 0} <span className="text-xs font-bold text-slate-400">أسابيع</span>
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block">
                                                الاستمرار بدون انقطاع
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                                            <Award size={22} />
                                        </div>
                                    </div>

                                    {/* Points and Virtues in Selected Week */}
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                صفات ونقاط الأسبوع
                                            </span>
                                            <span className="text-2xl font-black text-amber-600 dark:text-amber-400">
                                                +{currentWeekData?.pointsEarned || 0} <span className="text-xs font-bold text-slate-400">صفة</span>
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-400 block truncate max-w-[130px]">
                                                {currentWeekData?.traitsList?.length > 0 ? currentWeekData.traitsList.join('، ') : 'تشجيع السلوك'}
                                            </span>
                                        </div>
                                        <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                            <Star size={22} className="fill-amber-500" />
                                        </div>
                                    </div>

                                    {/* Confession in Month (الاعتراف في الشهر) */}
                                    {(() => {
                                        const isMonthConfessed = activeChild?.confessions?.[selectedMonthKey]?.status === true;
                                        return (
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between">
                                                <div className="space-y-1">
                                                    <span className="text-xs font-black text-slate-400 dark:text-slate-500 block">
                                                        الاعتراف في الشهر
                                                    </span>
                                                    <span className={`text-lg font-black ${isMonthConfessed ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400'}`}>
                                                        {isMonthConfessed ? 'معترف هذا الشهر ✅' : 'لم يسجل بعد ⚪'}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-slate-400 block truncate max-w-[130px]">
                                                        أب الاعتراف: {activeChild?.fatherOfConfession || 'غير محدد'}
                                                    </span>
                                                </div>
                                                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                                    isMonthConfessed
                                                        ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400'
                                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                                                }`}>
                                                    <BookOpen size={22} />
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}

                            {/* ── View 1: Detailed Breakdown for Selected Month ── */}
                            {attendanceView === 'monthly' && currentMonthData && (
                                <div className="space-y-4 pt-2">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider">
                                            تفاصيل جمعات وأسابيع شهر {currentMonthData.monthName} ({currentMonthData.weeks.length} جمعة)
                                        </h4>
                                    </div>

                                    {currentMonthData.weeks.length === 0 ? (
                                        <div className="p-8 text-center text-xs font-bold text-slate-400 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                                            لم يتم تسجيل جمعات حضور بعد لهذا الشهر.
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                {currentMonthData.weeks.map((week, wIdx) => (
                                                    <div
                                                        key={week.date || wIdx}
                                                        className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3 shadow-xs"
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div>
                                                                <div className="text-sm font-black text-slate-900 dark:text-white">
                                                                    {week.formattedDate}
                                                                </div>
                                                                <div className="text-[11px] text-slate-400 font-bold">
                                                                    التاريخ: {week.date}
                                                                </div>
                                                            </div>

                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <span className={`px-2.5 py-1 rounded-xl text-xs font-black border ${
                                                                    week.massAttended
                                                                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                                                        : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 border-slate-200 dark:border-slate-700'
                                                                }`}>
                                                                    {week.massAttended ? '⛪ حضر القداس' : 'لم يسجل بالقداس'}
                                                                </span>

                                                                <span className={`px-2.5 py-1 rounded-xl text-xs font-black border ${
                                                                    week.serviceAttended
                                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                                                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                                                }`}>
                                                                    {week.serviceAttended ? 'حاضر الخدمة ✅' : 'غائب عن الخدمة ❌'}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {/* Week traits/points if any */}
                                                        {week.pointsEarned > 0 && (
                                                            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-xs font-black text-amber-600 dark:text-amber-400">
                                                                <span>🌟 صفات الأسبوع: {week.traitsList.join('، ') || 'نشاط والتزام'}</span>
                                                                <span>+{week.pointsEarned} نقطة</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Traits acquired during the month */}
                                            {currentMonthData.traitsArray.length > 0 && (
                                                <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 space-y-2">
                                                    <span className="text-xs font-black text-amber-800 dark:text-amber-300 block">
                                                        🌟 الصفات المكتسبة خلال شهر {currentMonthData.monthName}:
                                                    </span>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {currentMonthData.traitsArray.map((trait, tIdx) => (
                                                            <span 
                                                                key={tIdx}
                                                                className="px-3 py-1 bg-white dark:bg-[#1e293b] text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-black shadow-xs flex items-center gap-1"
                                                            >
                                                                <span>🌟</span>
                                                                <span>{trait}</span>
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ── View 2: Detailed Breakdown for Selected Week ── */}
                            {attendanceView === 'weekly' && currentWeekData && (
                                <div className="space-y-4 pt-2">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider">
                                            تفاصيل أسبوع {currentWeekData.formattedDate}:
                                        </h4>
                                        <span className="text-xs font-bold text-slate-400">
                                            التاريخ المسجل: {currentWeekData.date}
                                        </span>
                                    </div>

                                    <div className="p-5 rounded-3xl bg-slate-50 dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 space-y-4">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/60 dark:border-slate-800">
                                            <div>
                                                <h5 className="text-base font-black text-slate-900 dark:text-white">
                                                    {currentWeekData.formattedDate}
                                                </h5>
                                                <p className="text-xs font-bold text-slate-400">
                                                    بيانات الحضور والصفات المكتسبة المسجلة لهذا الأسبوع
                                                </p>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <span className={`px-3 py-1.5 rounded-xl text-xs font-black border ${
                                                    currentWeekData.massAttended
                                                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                                        : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 border-slate-200 dark:border-slate-700'
                                                }`}>
                                                    {currentWeekData.massAttended ? '⛪ حضر القداس الإلهي' : 'لم يسجل بالقداس'}
                                                </span>

                                                <span className={`px-3 py-1.5 rounded-xl text-xs font-black border ${
                                                    currentWeekData.serviceAttended
                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                                }`}>
                                                    {currentWeekData.serviceAttended ? 'حاضر مدارس الأحد ✅' : 'غائب عن الخدمة ❌'}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Week Points and Virtues Details */}
                                        <div className="space-y-2">
                                            <span className="text-xs font-black text-slate-500 dark:text-slate-400 block">
                                                🌟 الصفات والنقاط المحتسبة في هذا الأسبوع:
                                            </span>
                                            {currentWeekData.traitsList.length > 0 ? (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {currentWeekData.traitsList.map((t, idx) => (
                                                        <span key={idx} className="px-3 py-1.5 bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 rounded-xl text-xs font-black border border-amber-200 dark:border-amber-800 flex items-center gap-1.5 shadow-xs">
                                                            <span>🌟</span>
                                                            <span>{t}</span>
                                                        </span>
                                                    ))}
                                                    <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                                        (+{currentWeekData.pointsEarned} نقطة)
                                                    </span>
                                                </div>
                                            ) : (
                                                <div className="text-xs font-bold text-slate-400 bg-white dark:bg-[#1e293b] p-3 rounded-xl border border-slate-200/60 dark:border-slate-800">
                                                    لم يتم تسجيل صفات خاصة إضافية في هذا اليوم، تم تسجيل الحضور الأساسي.
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                        </div>

                        {/* ── 3.4 Class Servants & Direct Contact ─────────────────────────── */}
                        <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 space-y-4">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Shield size={20} className="text-emerald-600 dark:text-emerald-400" />
                                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                                        خدام فصل {activeChild.assignedClass || activeChild.name} للتواصل السريع
                                    </h3>
                                </div>
                                <span className="text-xs font-bold text-slate-400">
                                    {classServants.length} خادم
                                </span>
                            </div>

                            {classServants.length === 0 ? (
                                <div className="p-6 text-center text-xs font-bold text-slate-400 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                                    لم يتم تعيين خدام لهذا الفصل بعد أو بيانات التواصل قيد التحديث.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {classServants.map((srv) => {
                                        const srvPhone = srv.phone || srv.phoneNumber || '';
                                        const cleanSrvPhone = cleanPhoneNumber(srvPhone);

                                        return (
                                            <div
                                                key={srv.id}
                                                className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-150 dark:border-slate-800 flex items-center justify-between gap-3"
                                            >
                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                    <div className="w-11 h-11 rounded-full overflow-hidden bg-gradient-to-tr from-blue-500 to-indigo-600 flex items-center justify-center shrink-0 text-white font-black text-sm">
                                                        {srv.photoUrl ? (
                                                            <img src={srv.photoUrl} alt={srv.name} className="w-full h-full object-cover" />
                                                        ) : (
                                                            (srv.name || 'خ')[0]
                                                        )}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                                                            {srv.name || 'خادم غير مسمى'}
                                                        </h4>
                                                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block truncate">
                                                            {srv.role || 'خادم الفصل'}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Contact Action Buttons */}
                                                {cleanSrvPhone && (
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        {/* Phone Call */}
                                                        <a
                                                            href={`tel:${cleanSrvPhone}`}
                                                            className="p-2.5 bg-blue-100 dark:bg-blue-950/60 hover:bg-blue-200 text-blue-600 dark:text-blue-400 rounded-xl transition-colors cursor-pointer"
                                                            title="اتصال هاتفي"
                                                        >
                                                            <PhoneCall size={16} />
                                                        </a>

                                                        {/* WhatsApp */}
                                                        <a
                                                            href={`https://api.whatsapp.com/send?phone=2${cleanSrvPhone}&text=${encodeURIComponent(`سلام ونعمة يا خادم، أنا ولي أمر المخدوم ${activeChild.name} 🌸`)}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="p-2.5 bg-emerald-100 dark:bg-emerald-950/60 hover:bg-emerald-200 text-emerald-600 dark:text-emerald-400 rounded-xl transition-colors cursor-pointer"
                                                            title="مراسلة عبر واتساب"
                                                        >
                                                            <MessageSquare size={16} />
                                                        </a>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                    </div>
                )}

                {/* ── 4. Change Password Modal (نافذة تغيير كلمة السر) ────────────────── */}
                {isPasswordModalOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" dir="rtl">
                        <div className="w-full max-w-md bg-white dark:bg-[#1e293b] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-slate-800 dark:text-slate-100 animate-in zoom-in-95 duration-200">
                            
                            {/* Modal Header */}
                            <div className="flex items-center justify-between pb-4 border-b border-slate-150 dark:border-slate-800">
                                <div className="flex items-center gap-2.5">
                                    <div className="p-2.5 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                                        <Lock size={20} />
                                    </div>
                                    <div>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white">
                                            تغيير كلمة سر ولي الأمر
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">
                                            تُطبق كلمة السر على جميع أبنائك المسجلين
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setIsPasswordModalOpen(false)}
                                    className="p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {/* Password Form */}
                            <form onSubmit={handleChangePassword} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        كلمة السر الجديدة
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="password"
                                            required
                                            value={newPassword}
                                            onChange={(e) => setNewPassword(e.target.value)}
                                            placeholder="أدخل كلمة السر الجديدة"
                                            className="w-full pl-4 pr-10 py-3 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-center tracking-wider"
                                            dir="ltr"
                                        />
                                        <Key size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        تأكيد كلمة السر الجديدة
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="password"
                                            required
                                            value={confirmPassword}
                                            onChange={(e) => setConfirmPassword(e.target.value)}
                                            placeholder="أعد إدخال كلمة السر للتأكيد"
                                            className="w-full pl-4 pr-10 py-3 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-center tracking-wider"
                                            dir="ltr"
                                        />
                                        <Lock size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                    </div>
                                </div>

                                {passwordError && (
                                    <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-300 text-center animate-shake">
                                        {passwordError}
                                    </div>
                                )}

                                {passwordSuccess && (
                                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-600 dark:text-emerald-300 text-center flex items-center justify-center gap-2">
                                        <CheckCircle size={16} />
                                        <span>تم حفظ كلمة السر بنجاح!</span>
                                    </div>
                                )}

                                <div className="flex items-center justify-end gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsPasswordModalOpen(false)}
                                        className="w-1/2 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-2xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={passwordLoading || passwordSuccess}
                                        className="w-1/2 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-sm rounded-2xl shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {passwordLoading ? (
                                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                        ) : (
                                            <span>حفظ الكلمة الجديدة</span>
                                        )}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

            </div>
        </div>
    </PullToRefresh>
    );
}

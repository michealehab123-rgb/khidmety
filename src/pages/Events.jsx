import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { 
    collection, 
    onSnapshot, 
    doc, 
    addDoc, 
    updateDoc, 
    deleteDoc, 
    setDoc, 
    query, 
    orderBy, 
    runTransaction,
    serverTimestamp, 
    db 
} from '../firebase';
import { useAuth } from '../context/AuthContext';
import { 
    Bus, 
    Calendar, 
    Clock, 
    MapPin, 
    Users, 
    Plus, 
    Edit2, 
    Trash2, 
    Search, 
    Filter, 
    DollarSign, 
    Star, 
    CheckCircle2, 
    XCircle, 
    AlertCircle, 
    Printer, 
    FileSpreadsheet, 
    ChevronLeft, 
    ChevronRight, 
    UserPlus, 
    Phone, 
    ShieldCheck, 
    Sparkles, 
    Image as ImageIcon, 
    X, 
    Save, 
    ArrowRight, 
    ExternalLink, 
    Info, 
    Check, 
    Layers, 
    CheckSquare, 
    Square, 
    HelpCircle,
    UserCheck,
    Coins,
    Banknote,
    Radio,
    Navigation,
    Share2,
    Copy,
    PhoneCall,
    MessageSquare,
    Users2,
    RotateCcw,
    Undo2,
    Shield,
    CreditCard,
    ArrowUpDown,
    UserMinus,
    Receipt,
    AlertTriangle
} from 'lucide-react';
import { STAGE_CLASSES } from '../constants';
import { exportToExcelGeneric } from '../utils/excelExport';
import { normalizeArabic, matchArabicText } from '../utils/arabicSearch';
import { playSuccessSound, triggerHapticSuccess } from '../utils/feedback';
import { logAuditEvent, AUDIT_CATEGORIES } from '../services/auditLogger';
import BusPrintManifest from '../components/events/BusPrintManifest';
import PullToRefresh from '../components/PullToRefresh';

const TRIP_STAGES = [
    { key: 'gathering', label: 'التجمع بالكنيسة', icon: '⛪', color: 'blue', desc: 'تجمع المخدومين والخدام بفناء الكنيسة ومراجعة الكشوف' },
    { key: 'on_the_way', label: 'الباصات في الطريق', icon: '🚌💨', color: 'amber', desc: 'تحركت الباصات وبدأت الرحلة بسلامة الله' },
    { key: 'arrived', label: 'الوصول للمكان', icon: '📍', color: 'emerald', desc: 'وصلنا بسلام وبدء تنفيذ البرنامج والأنشطة' },
    { key: 'activities_lunch', label: 'الأنشطة والغداء', icon: '🍽️🎉', color: 'purple', desc: 'وقت الترفيه، الوجبات، والفقرات الروحية' },
    { key: 'returning', label: 'في طريق العودة', icon: '🚍', color: 'indigo', desc: 'انطلاق الباصات في طريق الرجوع للكنيسة' },
    { key: 'completed', label: 'الوصول بسلامة الله', icon: '✅', color: 'emerald', desc: 'وصل المخدومون للكنيسة بسلامة الله وانتهت الرحلة' }
];

const resolveServantStages = (servantObj) => {
    if (!servantObj) return [];
    const stages = new Set();
    const collect = (raw) => {
        const n = normalizeArabic(String(raw || ''));
        if (!n) return;
        if (n.includes('ابتدائي') || n.includes('حضانه') || n.includes('ملائكه')) stages.add('ابتدائي');
        if (n.includes('اعدادي')) stages.add('اعدادي');
        if (n.includes('ثانوي')) stages.add('ثانوي');
    };
    if (Array.isArray(servantObj.assignedStages)) servantObj.assignedStages.forEach(collect);
    collect(servantObj.assignedStage);
    collect(servantObj.managedStage);
    if (Array.isArray(servantObj.myClasses)) servantObj.myClasses.forEach(collect);
    collect(servantObj.assignedClass);
    collect(servantObj.role);
    return Array.from(stages);
};

const compressImage = (file, maxWidth = 900, maxHeight = 900) => {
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
                const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                resolve(dataUrl);
            };
            img.onerror = (err) => reject(err);
        };
        reader.onerror = (err) => reject(err);
    });
};

export default function Events() {
    const { 
        isGeneralAdmin, 
        isStageServant, 
        isClassServant, 
        isServant, 
        isStudent, 
        isParent, 
        servant, 
        student, 
        parent, 
        appSettings 
    } = useAuth();

    // ── Permissions ──
    // 1. Can create, edit, or delete full event configurations (General Admin & Stage Servants only)
    const canCreateOrEditEvent = isGeneralAdmin || isStageServant;
    const servantStages = useMemo(() => resolveServantStages(servant), [servant]);
    const canEditSpecificEvent = (ev) => {
        if (isGeneralAdmin) return true;
        if (!isStageServant || !ev) return false;
        const targetNorms = Array.isArray(ev.targetStages) ? ev.targetStages.map(normalizeArabic).filter(Boolean) : [];
        if (targetNorms.length === 0) return false;
        return targetNorms.some(stg => servantStages.includes(stg));
    };

    // 2. Can manage participants, update payments, manage consents, view & assign buses (General Admin, Stage Servants, and Class Servants)
    const canManageParticipants = isGeneralAdmin || isStageServant || isClassServant || isServant;

    // ── Data States ──
    const [events, setEvents] = useState([]);
    const [registrations, setRegistrations] = useState([]);
    const [eventServants, setEventServants] = useState([]);
    const [eventSquads, setEventSquads] = useState([]);
    const [allStudents, setAllStudents] = useState([]);
    const [allServants, setAllServants] = useState([]);
    const [loading, setLoading] = useState(true);

    // ── Navigation & Selection States ──
    const [selectedEventId, setSelectedEventId] = useState(null);
    const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'participants' | 'waitlist' | 'cancellations' | 'servants_squads' | 'buses'
    const [statusFilter, setStatusFilter] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [stageFilter, setStageFilter] = useState('all');

    // ── Modals State ──
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [editingEvent, setEditingEvent] = useState(null);
    const [isAddStudentModalOpen, setIsAddStudentModalOpen] = useState(false);

    // Excuse / Cancellation Modal State
    const [isExcuseModalOpen, setIsExcuseModalOpen] = useState(false);
    const [excuseTargetReg, setExcuseTargetReg] = useState(null);
    const [excuseReason, setExcuseReason] = useState('ظرف طارئ');

    // Quick Exact Payment Modal State
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [paymentModalReg, setPaymentModalReg] = useState(null);
    const [paymentInputAmount, setPaymentInputAmount] = useState(0);

    // Bus Management Modal State
    const [isBusModalOpen, setIsBusModalOpen] = useState(false);
    const [editingBusIndex, setEditingBusIndex] = useState(-1);
    const [busFormData, setBusFormData] = useState({
        id: '',
        name: '',
        capacity: 50,
        supervisorServantId: '',
        supervisorName: '',
        supervisorPhone: ''
    });

    // Waitlist Promotion Modal State
    const [isPromoteModalOpen, setIsPromoteModalOpen] = useState(false);
    const [promotingWaitlistReg, setPromotingWaitlistReg] = useState(null);
    const [promoteBusId, setPromoteBusId] = useState('');

    // Waitlist search & filter
    const [waitlistSearchTerm, setWaitlistSearchTerm] = useState('');

    // Mentorship Squads Modal State
    const [isSquadModalOpen, setIsSquadModalOpen] = useState(false);
    const [editingSquad, setEditingSquad] = useState(null);
    const [squadStudentSearch, setSquadStudentSearch] = useState('');
    const [squadFormData, setSquadFormData] = useState({
        name: '',
        supervisorIds: [],
        studentIds: [],
        notes: '',
        color: 'blue'
    });

    // Bus Manifest Print Modal State
    const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
    const [selectedBusForPrint, setSelectedBusForPrint] = useState(null);

    // Live Trip Status Updating State (for quick edits)
    const [liveLocationInput, setLiveLocationInput] = useState('');
    const [liveNoteInput, setLiveNoteInput] = useState('');
    const [isEditingLiveStatus, setIsEditingLiveStatus] = useState(false);

    // ── Forms States ──
    const initialEventForm = {
        title: '',
        destination: '',
        locationMapUrl: '',
        description: '',
        posterUrl: '',
        isMultiDay: false,
        startDate: '',
        endDate: '',
        gatheringTime: '06:30 ص',
        gatheringLocation: 'فناء الكنيسة الرئيسي',
        departureTime: '07:00 ص',
        returnTime: '09:00 م',
        targetStages: ['ابتدائي', 'اعدادي', 'ثانوي'],
        targetClasses: [],
        capacity: 100,
        priceCash: 150,
        allowPointsPayment: false,
        pricePoints: 50,
        bookingMode: 'online', // 'online' (حجز متاح للجميع بالبوابة) | 'offline_only' (حجز يدوي عن طريق الخدام فقط)
        allowWaitlist: true, // تفعيل قائمة الانتظار عند اكتمال العدد
        status: 'upcoming', // 'upcoming' | 'active' | 'completed' | 'closed' | 'cancelled'
        currentTripStage: 'gathering', // 'gathering' | 'on_the_way' | 'arrived' | 'activities_lunch' | 'returning' | 'completed'
        liveLocationUrl: '',
        liveStatusNote: '',
        buses: [
            { id: 'bus_1', name: 'باص 1', capacity: 50, supervisorServantId: '', supervisorName: '', supervisorPhone: '' },
            { id: 'bus_2', name: 'باص 2', capacity: 50, supervisorServantId: '', supervisorName: '', supervisorPhone: '' }
        ]
    };
    const [eventFormData, setEventFormData] = useState(initialEventForm);
    const [imageUploading, setImageUploading] = useState(false);

    const location = useLocation();

    // ── Auto-Select Event from URL (e.g. from Parent or Student Dashboard) ──
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const eventIdParam = params.get('eventId');
        if (eventIdParam && events.some(e => e.id === eventIdParam)) {
            setSelectedEventId(eventIdParam);
            setActiveTab('overview');
        }
    }, [location.search, events]);

    // ── Resolve Parent's Children ──
    const parentChildren = useMemo(() => {
        if (!isParent) return [];
        if (parent?.children && Array.isArray(parent.children) && parent.children.length > 0) {
            return parent.children;
        }
        const cleanP = (raw) => String(raw || '').replace(/\D/g, '');
        const currentPhone = cleanP(parent?.phone || parent?.id);

        if (allStudents.length > 0) {
            const matched = allStudents.filter(st => {
                const p1 = cleanP(st.parentPhone);
                const p2 = Array.isArray(st.parentsContacts) ? st.parentsContacts.map(c => cleanP(c?.phone)) : [];
                const p3 = cleanP(st.phone);
                const phoneMatch = currentPhone && (
                    (p1 && (p1.includes(currentPhone) || currentPhone.includes(p1))) ||
                    p2.some(p => p && (p.includes(currentPhone) || currentPhone.includes(p))) ||
                    (p3 && (p3.includes(currentPhone) || currentPhone.includes(p3)))
                );
                const idMatch = Array.isArray(parent?.childrenIds) && parent.childrenIds.includes(st.id);
                return phoneMatch || idMatch;
            });
            if (matched.length > 0) return matched;
        }

        // Fallback from cache
        try {
            const cached = localStorage.getItem('cachedParentProfile');
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed.children) && parsed.children.length > 0) return parsed.children;
                if (Array.isArray(parsed.childrenList) && parsed.childrenList.length > 0) return parsed.childrenList;
            }
        } catch { /* ignore malformed cachedParentProfile */ }

        return [];
    }, [isParent, parent, allStudents]);

    // ── Booking Modal State (for Parent & Student Portal Booking) ──
    const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
    const [selectedEventToBook, setSelectedEventToBook] = useState(null);
    const [bookingTargetStudentIds, setBookingTargetStudentIds] = useState([]);
    const [bookingForm, setBookingForm] = useState({
        paymentType: 'cash',
        parentConsent: true,
        emergencyPhone: '',
        notes: ''
    });
    const [bookingSubmitting, setBookingSubmitting] = useState(false);

    const handleOpenBookingModal = (ev, targetStudent = null) => {
        setSelectedEventToBook(ev);
        let initialSelected = [];
        let defaultPhone = '';

        if (isStudent && student) {
            initialSelected = [student.id];
            defaultPhone = (student.phones && student.phones.find(Boolean)) || student.phone || '';
        } else if (isParent) {
            if (targetStudent?.id) {
                initialSelected = [targetStudent.id];
                defaultPhone = (targetStudent.phones && targetStudent.phones.find(Boolean)) || targetStudent.phone || parent?.phone || '';
            } else if (parentChildren.length > 0) {
                // Pre-select children who are not yet booked
                const existingBookedIds = new Set(
                    registrations.filter(r => r.eventId === ev.id && r.status !== 'cancelled').map(r => r.studentId)
                );
                const available = parentChildren.filter(c => !existingBookedIds.has(c.id));
                initialSelected = available.length > 0 ? [available[0].id] : [parentChildren[0].id];
                defaultPhone = parent?.phone || (parentChildren[0]?.phones && parentChildren[0].phones[0]) || '';
            }
        }

        setBookingTargetStudentIds(initialSelected);
        setBookingForm({
            paymentType: 'cash',
            parentConsent: true,
            emergencyPhone: defaultPhone,
            notes: ''
        });
        setIsBookingModalOpen(true);
    };

    const handleConfirmBooking = async (e) => {
        e.preventDefault();
        if (!selectedEventToBook) return;

        let targetStudentsList = [];
        if (isStudent) {
            if (student) targetStudentsList = [student];
        } else if (isParent) {
            targetStudentsList = parentChildren.filter(c => bookingTargetStudentIds.includes(c.id));
        }

        if (targetStudentsList.length === 0) {
            alert('يرجى اختيار مخدوم واحد على الأقل للاشتراك بالرحلة.');
            return;
        }

        if (!bookingForm.parentConsent) {
            alert('يرجى تأكيد إقرار وموافقة ولي الأمر لإتمام العملية.');
            return;
        }

        const isPoints = bookingForm.paymentType === 'points';
        const pointsPerStudent = Number(selectedEventToBook.pricePoints) || 0;
        const totalPointsRequired = pointsPerStudent * targetStudentsList.length;

        // Check points for each student if points chosen
        if (isPoints) {
            for (const st of targetStudentsList) {
                const pts = st.points || 0;
                if (pts < pointsPerStudent) {
                    alert(`رصيد نقاط المخدوم (${st.name}) هو (${pts}) نقطة، وهو غير كافٍ للاستبدال بالنقاط (${pointsPerStudent} نقطة).`);
                    return;
                }
            }
        }

        const eventWaitlistCount = registrations.filter(r => r.eventId === selectedEventToBook.id && r.status === 'waitlist').length;
        const capacity = Number(selectedEventToBook.capacity) || 100;

        setBookingSubmitting(true);
        try {
            const bookedNames = [];
            let currentWaitlistNum = eventWaitlistCount;

            for (const targetStudent of targetStudentsList) {
                const currentTotalConfirmed = registrations.filter(r => r.eventId === selectedEventToBook.id && (r.status === 'confirmed' || (!r.status && r.status !== 'waitlist' && r.status !== 'cancelled' && r.status !== 'pending_parent_approval'))).length + bookedNames.length;
                const isFull = currentTotalConfirmed >= capacity;

                let assignedBusId = null;
                let assignedBusName = null;
                let isWaitlist = false;

                if (isFull) {
                    if (selectedEventToBook.allowWaitlist === false) {
                        alert(`عذراً، اكتمل العدد ولا تتوفر قائمة انتظار للمخدوم (${targetStudent.name}).`);
                        continue;
                    }
                    isWaitlist = true;
                    currentWaitlistNum += 1;
                } else {
                    const buses = selectedEventToBook.buses || [];
                    for (const b of buses) {
                        const busRegs = registrations.filter(r => r.eventId === selectedEventToBook.id && r.busId === b.id && r.status === 'confirmed').length;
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

                // If isStudent, status is 'pending_parent_approval'
                const isStudentPortal = isStudent && !isParent;
                const regStatus = isStudentPortal ? 'pending_parent_approval' : (isWaitlist ? 'waitlist' : 'confirmed');
                const parentConsentStatus = isStudentPortal ? 'pending_parent_approval' : 'approved';
                const shouldDeductPoints = isPoints && pointsPerStudent > 0 && !isStudentPortal && !isWaitlist;

                const regDocId = `${selectedEventToBook.id}_${targetStudent.id}`;
                const newRegRef = doc(db, 'event_registrations', regDocId);
                const regPayload = {
                    eventId: selectedEventToBook.id,
                    eventTitle: selectedEventToBook.title || '',
                    studentId: targetStudent.id,
                    studentName: targetStudent.name || 'مخدوم',
                    studentCode: targetStudent.code || '',
                    studentPhone: targetStudent.phone || targetStudent.phones?.[0] || '',
                    studentStage: targetStudent.schoolGrade || targetStudent.stage || targetStudent.assignedStage || '',
                    studentClass: targetStudent.assignedClass || '',
                    status: regStatus,
                    approvalStatus: isStudentPortal ? 'pending_parent_approval' : 'approved',
                    waitlistOrder: isWaitlist ? currentWaitlistNum : null,
                    busId: isWaitlist || isStudentPortal ? null : assignedBusId,
                    busName: isWaitlist ? 'في قائمة الانتظار' : (isStudentPortal ? 'بانتظار موافقة ولي الأمر' : (assignedBusName || 'باص 1')),
                    paymentStatus: (isStudentPortal || isWaitlist) ? 'unpaid' : (isPoints ? 'points' : 'unpaid'),
                    paymentType: isPoints ? 'points' : 'cash',
                    paidAmount: 0,
                    remainingAmount: (isPoints && !isStudentPortal && !isWaitlist) ? 0 : (Number(selectedEventToBook.priceCash) || 0),
                    pointsUsed: shouldDeductPoints ? pointsPerStudent : 0,
                    parentConsent: parentConsentStatus,
                    consentType: isStudentPortal ? 'student_request' : 'parent_portal',
                    consentTimestamp: new Date().toISOString(),
                    emergencyPhone: bookingForm.emergencyPhone || '',
                    notes: bookingForm.notes || '',
                    bookedBy: isParent ? 'parent_portal' : 'student_portal',
                    bookedByName: isParent ? 'ولي الأمر' : (student?.name || 'المخدوم'),
                    registeredAt: new Date().toISOString(),
                    createdAt: serverTimestamp()
                };

                if (shouldDeductPoints) {
                    const studentRef = doc(db, 'students', targetStudent.id);
                    await runTransaction(db, async (tx) => {
                        const studentSnap = await tx.get(studentRef);
                        const livePts = Number(studentSnap.data()?.points) || 0;
                        if (livePts < pointsPerStudent) {
                            throw new Error(`رصيد نقاط المخدوم (${targetStudent.name}) هو (${livePts}) نقطة، وهو غير كافٍ للاستبدال بالنقاط (${pointsPerStudent} نقطة).`);
                        }
                        tx.set(newRegRef, regPayload);
                        tx.update(studentRef, { points: Math.max(0, livePts - pointsPerStudent) });
                        const historyRef = doc(collection(db, 'pointsHistory'));
                        tx.set(historyRef, {
                            studentId: targetStudent.id,
                            studentName: targetStudent.name || '',
                            amount: -pointsPerStudent,
                            points: -pointsPerStudent,
                            reason: `حجز رحلة: ${selectedEventToBook.title}`,
                            performedBy: 'بوابة ولي الأمر',
                            createdAt: serverTimestamp()
                        });
                    });
                } else {
                    await setDoc(newRegRef, regPayload);
                }

                bookedNames.push(targetStudent.name);
            }

            setIsBookingModalOpen(false);
            playSuccessSound();
            triggerHapticSuccess();

            if (isStudent && !isParent) {
                alert(`تم إرسال طلب الاشتراك لولي أمرك بنجاح يا ${student?.name?.split(' ')[0] || ''} 📨✨\nسيتم إشعار ولي أمرك لاعتماد وتأكيد الحجز.`);
            } else {
                const totalCash = (Number(selectedEventToBook.priceCash) || 0) * targetStudentsList.length;
                alert(`تم بنجاح حجز الرحلة للأبناء: (${bookedNames.join('، ')}) 🎉\n${isPoints ? `تم استبدال ${totalPointsRequired} نقطة` : `إجمالي المبلغ المطلوب سداده: ${totalCash} ج`}\nنتمنى لكم رحلة مباركة وممتعة!`);
            }
        } catch (err) {
            console.error("Booking error:", err);
            alert("فشل تأكيد الحجز: " + err.message);
        } finally {
            setBookingSubmitting(false);
        }
    };

    // Add Student Manual Form
    const [studentSearchTerm, setStudentSearchTerm] = useState('');
    const [selectedStudentToAdd, setSelectedStudentToAdd] = useState(null);
    const [addStudentForm, setAddStudentForm] = useState({
        registrationType: 'confirmed', // 'confirmed' | 'waitlist'
        paymentStatus: 'paid', // 'paid' | 'deposit' | 'unpaid' | 'points'
        paidAmount: 150,
        remainingAmount: 0,
        pointsUsed: 0,
        parentConsent: 'approved', // 'approved' | 'pending' | 'rejected'
        consentType: 'manual', // 'electronic' | 'manual'
        busId: 'bus_1',
        notes: '',
        emergencyPhone: ''
    });

    // ── 1. Listen to Events Realtime ──
    useEffect(() => {
        const q = query(collection(db, 'events'), orderBy('createdAt', 'desc'));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }));
            setEvents(list);
            setLoading(false);
        }, (err) => {
            console.error("Error listening to events:", err);
            setLoading(false);
        });

        return () => unsubscribe();
    }, []);

    // ── 2. Listen to Registrations Realtime ──
    useEffect(() => {
        const q = query(collection(db, 'event_registrations'), orderBy('registeredAt', 'desc'));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }));
            setRegistrations(list);
        }, (err) => {
            console.error("Error listening to registrations:", err);
        });

        return () => unsubscribe();
    }, []);

    // ── 3. Listen to Servants RSVPs Realtime ──
    useEffect(() => {
        const q = query(collection(db, 'event_servants'));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }));
            setEventServants(list);
        }, (err) => {
            console.error("Error listening to event servants:", err);
        });

        return () => unsubscribe();
    }, []);

    // ── 4. Listen to Mentorship Squads Realtime ──
    useEffect(() => {
        const q = query(collection(db, 'event_squads'));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }));
            setEventSquads(list);
        }, (err) => {
            console.error("Error listening to event squads:", err);
        });

        return () => unsubscribe();
    }, []);

    // ── 5. Listen to Students & Servants (For Admins/Servants/Parents) ──
    useEffect(() => {
        if (!canManageParticipants && !isParent) return;

        const unsubStudents = onSnapshot(collection(db, 'students'), (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setAllStudents(list);
        });

        let unsubServants = () => {};
        if (canManageParticipants) {
            unsubServants = onSnapshot(collection(db, 'servants'), (snap) => {
                const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                setAllServants(list);
            });
        }

        return () => {
            unsubStudents();
            unsubServants();
        };
    }, [canManageParticipants, isParent]);

    // Active selected event object
    const selectedEvent = useMemo(() => {
        return events.find(e => e.id === selectedEventId) || null;
    }, [events, selectedEventId]);

    // All registrations for the selected event (raw)
    const eventAllRegistrations = useMemo(() => {
        if (!selectedEventId) return [];
        return registrations.filter(r => r.eventId === selectedEventId);
    }, [registrations, selectedEventId]);

    // Confirmed registered participants for the selected event (excluding waitlist, cancelled, pending_parent_approval)
    const eventRegistrations = useMemo(() => {
        return eventAllRegistrations.filter(r => r.status === 'confirmed' || (!r.status && r.status !== 'waitlist' && r.status !== 'cancelled' && r.status !== 'pending_parent_approval'));
    }, [eventAllRegistrations]);

    // Waitlist participants for the selected event (FIFO ordered by registration timestamp)
    const eventWaitlist = useMemo(() => {
        return eventAllRegistrations
            .filter(r => r.status === 'waitlist')
            .sort((a, b) => (a.registeredAt || '').localeCompare(b.registeredAt || ''));
    }, [eventAllRegistrations]);

    // Filtered Waitlist for search/stage filter
    const filteredEventWaitlist = useMemo(() => {
        return eventWaitlist.filter(r => {
            if (!waitlistSearchTerm.trim()) return true;
            const q = waitlistSearchTerm.trim();
            return (
                matchArabicText(r.studentName || '', q) ||
                String(r.studentCode || '').includes(q) ||
                matchArabicText(r.studentClass || '', q) ||
                matchArabicText(r.studentStage || '', q) ||
                (r.parentPhone || '').includes(q)
            );
        });
    }, [eventWaitlist, waitlistSearchTerm]);

    // Cancellations and Excused List
    const eventCancellations = useMemo(() => {
        return eventAllRegistrations
            .filter(r => r.status === 'cancelled')
            .sort((a, b) => (b.cancelledAt || '').localeCompare(a.cancelledAt || ''));
    }, [eventAllRegistrations]);

    // Filtered events list
    const filteredEvents = useMemo(() => {
        return events.filter(e => {
            if (statusFilter !== 'all' && e.status !== statusFilter) return false;
            if (stageFilter !== 'all') {
                const targetNorms = Array.isArray(e.targetStages) ? e.targetStages.map(normalizeArabic) : [];
                if (!targetNorms.includes(normalizeArabic(stageFilter))) return false;
            }
            if (searchQuery.trim()) {
                const q = searchQuery.trim();
                const matchTitle = matchArabicText(e.title || '', q);
                const matchDest = matchArabicText(e.destination || '', q);
                return matchTitle || matchDest;
            }
            return true;
        });
    }, [events, statusFilter, stageFilter, searchQuery]);

    // ── Helpers & Calculations ──
    const getEventStats = (eventId, eventCapacity = 0) => {
        const activeRegs = registrations.filter(
            r => r.eventId === eventId && (r.status === 'confirmed' || (!r.status && r.status !== 'waitlist' && r.status !== 'cancelled' && r.status !== 'pending_parent_approval'))
        );
        const waitlistCount = registrations.filter(r => r.eventId === eventId && r.status === 'waitlist').length;
        const cancelledCount = registrations.filter(r => r.eventId === eventId && r.status === 'cancelled').length;
        
        const totalRegistered = activeRegs.length;
        const totalPaidCount = activeRegs.filter(r => r.paymentStatus === 'paid').length;
        const totalDepositCount = activeRegs.filter(r => r.paymentStatus === 'deposit').length;
        const totalUnpaidCount = activeRegs.filter(r => r.paymentStatus === 'unpaid').length;
        const totalPointsCount = activeRegs.filter(r => r.paymentStatus === 'points').length;

        const totalCashCollected = activeRegs.reduce((sum, r) => sum + (Number(r.paidAmount) || 0), 0);
        const totalRemainingCash = activeRegs.reduce((sum, r) => sum + (Number(r.remainingAmount) || 0), 0);
        const totalPointsUsed = activeRegs.reduce((sum, r) => sum + (Number(r.pointsUsed) || 0), 0);

        const pendingRefundCash = registrations
            .filter(r => r.eventId === eventId && r.status === 'cancelled' && r.refundStatus === 'pending')
            .reduce((sum, r) => sum + (Number(r.refundAmount || r.paidAmount) || 0), 0);

        const occupancyPercent = eventCapacity > 0 ? Math.min(Math.round((totalRegistered / eventCapacity) * 100), 100) : 0;

        return {
            totalRegistered,
            waitlistCount,
            cancelledCount,
            totalPaidCount,
            totalDepositCount,
            totalUnpaidCount,
            totalPointsCount,
            totalCashCollected,
            totalRemainingCash,
            totalPointsUsed,
            pendingRefundCash,
            occupancyPercent
        };
    };

    // ── Open Event Modal for Create / Edit (Admin & Stage Servant only) ──
    const handleOpenCreateModal = (ev = null) => {
        if (!canCreateOrEditEvent) {
            alert('عذراً، صلاحية إنشاء وتعديل الرحلات مخصصة للأمين العام وأمين المرحلة فقط.');
            return;
        }

        if (ev) {
            if (!canEditSpecificEvent(ev)) {
                alert('عذراً، صلاحياتك تسمح بتعديل رحلات مرحلتك فقط.');
                return;
            }
            setEditingEvent(ev);
            setEventFormData({
                title: ev.title || '',
                destination: ev.destination || '',
                locationMapUrl: ev.locationMapUrl || '',
                description: ev.description || '',
                posterUrl: ev.posterUrl || '',
                isMultiDay: !!(ev.isMultiDay || (ev.endDate && ev.endDate !== ev.startDate)),
                startDate: ev.startDate || '',
                endDate: ev.endDate || ev.startDate || '',
                gatheringTime: ev.gatheringTime || '06:30 ص',
                gatheringLocation: ev.gatheringLocation || 'فناء الكنيسة الرئيسي',
                departureTime: ev.departureTime || '07:00 ص',
                returnTime: ev.returnTime || '09:00 م',
                targetStages: ev.targetStages || ['ابتدائي', 'اعدادي', 'ثانوي'],
                targetClasses: ev.targetClasses || [],
                capacity: ev.capacity || 100,
                priceCash: ev.priceCash || 150,
                allowPointsPayment: ev.allowPointsPayment || false,
                pricePoints: ev.pricePoints || 50,
                bookingMode: ev.bookingMode || 'online',
                allowWaitlist: ev.allowWaitlist !== false,
                status: ev.status || 'upcoming',
                currentTripStage: ev.currentTripStage || 'gathering',
                liveLocationUrl: ev.liveLocationUrl || '',
                liveStatusNote: ev.liveStatusNote || '',
                buses: ev.buses && ev.buses.length > 0 ? ev.buses : initialEventForm.buses
            });
        } else {
            setEditingEvent(null);
            setEventFormData({
                ...initialEventForm,
                targetStages: (!isGeneralAdmin && servantStages.length > 0) ? servantStages : initialEventForm.targetStages
            });
        }
        setIsCreateModalOpen(true);
    };

    // ── Save Event (Create or Update) ──
    const handleSaveEvent = async (e) => {
        e.preventDefault();
        if (!canCreateOrEditEvent) {
            alert('عذراً، لا تملك صلاحية حفظ أو تعديل الرحلات.');
            return;
        }
        if (editingEvent && !canEditSpecificEvent(editingEvent)) {
            alert('عذراً، صلاحياتك تسمح بتعديل رحلات مرحلتك فقط.');
            return;
        }

        if (!eventFormData.title.trim()) {
            alert('يرجى كتابة اسم الفعالية / الرحلة');
            return;
        }

        try {
            const payload = {
                ...eventFormData,
                capacity: Number(eventFormData.capacity) || 0,
                priceCash: Number(eventFormData.priceCash) || 0,
                pricePoints: Number(eventFormData.pricePoints) || 0,
                updatedAt: serverTimestamp(),
            };

            if (editingEvent) {
                await updateDoc(doc(db, 'events', editingEvent.id), payload);
                logAuditEvent({
                    action: `تعديل فعالية / رحلة: ${payload.title}`,
                    category: AUDIT_CATEGORIES.SETTINGS,
                    details: `تم تحديث بيانات الفعالية`,
                    targetName: payload.title,
                    targetId: editingEvent.id,
                    performerName: servant?.name || 'مسؤول',
                    performerId: servant?.id || 'admin'
                });
            } else {
                payload.createdAt = serverTimestamp();
                payload.createdBy = {
                    id: servant?.id || 'admin',
                    name: servant?.name || 'مسؤول',
                    role: servant?.role || 'مسؤول'
                };
                const docRef = await addDoc(collection(db, 'events'), payload);
                logAuditEvent({
                    action: `إنشاء فعالية / رحلة جديدة: ${payload.title}`,
                    category: AUDIT_CATEGORIES.SETTINGS,
                    details: `السعة: ${payload.capacity} - السعر: ${payload.priceCash} ج`,
                    targetName: payload.title,
                    targetId: docRef.id,
                    performerName: servant?.name || 'مسؤول',
                    performerId: servant?.id || 'admin'
                });
            }

            playSuccessSound();
            triggerHapticSuccess();
            setIsCreateModalOpen(false);
            setEditingEvent(null);
        } catch (err) {
            console.error("Error saving event:", err);
            alert("حدث خطأ أثناء حفظ الفعالية: " + err.message);
        }
    };

    // ── Delete Event ──
    const handleDeleteEvent = async (eventId, title) => {
        const targetEv = events.find(x => x.id === eventId);
        if (!canCreateOrEditEvent || (targetEv && !canEditSpecificEvent(targetEv))) {
            alert('عذراً، صلاحية حذف هذه الرحلة غير متوفرة لحسابك.');
            return;
        }

        if (!window.confirm(`هل أنت متأكد من حذف الفعالية "${title}" نهائياً؟ سيتم حذف جميع كشوف الحجز التابعة لها.`)) {
            return;
        }

        try {
            await deleteDoc(doc(db, 'events', eventId));
            
            // Cleanup related registrations
            const regsToDelete = registrations.filter(r => r.eventId === eventId);
            for (const r of regsToDelete) {
                await deleteDoc(doc(db, 'event_registrations', r.id));
            }

            if (selectedEventId === eventId) {
                setSelectedEventId(null);
            }

            playSuccessSound();
            logAuditEvent({
                action: `حذف فعالية: ${title}`,
                category: AUDIT_CATEGORIES.SETTINGS,
                details: `تم حذف الفعالية وجميع كشوفها`,
                targetName: title,
                targetId: eventId,
                performerName: servant?.name || 'مسؤول',
                performerId: servant?.id || 'admin'
            });
        } catch (err) {
            console.error("Error deleting event:", err);
            alert("فشل حذف الفعالية: " + err.message);
        }
    };

    // ── Handle Poster Upload ──
    const handlePosterUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            setImageUploading(true);
            const base64 = await compressImage(file, 900, 900);
            setEventFormData(prev => ({ ...prev, posterUrl: base64 }));
        } catch (err) {
            console.error("Error compressing image:", err);
            alert("فشل في معالجة الصورة، يرجى المحاولة بصورة أخرى.");
        } finally {
            setImageUploading(false);
        }
    };

    // ── Add Student Manually to Selected Event ──
    const handleOpenAddStudentModal = () => {
        if (!selectedEvent) return;
        setStudentSearchTerm('');
        setSelectedStudentToAdd(null);
        const defaultBus = selectedEvent.buses?.[0]?.id || 'bus_1';
        const isFull = eventRegistrations.length >= (selectedEvent.capacity || 100);
        setAddStudentForm({
            registrationType: isFull ? 'waitlist' : 'confirmed',
            paymentStatus: 'paid',
            paidAmount: selectedEvent.priceCash || 0,
            remainingAmount: 0,
            pointsUsed: 0,
            parentConsent: 'approved',
            consentType: 'manual',
            busId: defaultBus,
            notes: '',
            emergencyPhone: ''
        });
        setIsAddStudentModalOpen(true);
    };

    // Filter available students to add
    const searchableStudents = useMemo(() => {
        const existingStudentIds = new Set(
            eventAllRegistrations.filter(r => r.status !== 'cancelled').map(r => r.studentId)
        );

        if (!studentSearchTerm.trim()) {
            // For class servants, proactively suggest students from their own class
            if (isClassServant && servant) {
                const servantClasses = servant.myClasses || (servant.assignedClass ? [servant.assignedClass] : []);
                if (servantClasses.length > 0) {
                    return allStudents.filter(s => {
                        if (existingStudentIds.has(s.id)) return false;
                        return servantClasses.includes(s.assignedClass);
                    }).slice(0, 15);
                }
            }
            return [];
        }

        const q = studentSearchTerm.trim();
        return allStudents.filter(s => {
            if (existingStudentIds.has(s.id)) return false;
            const matchName = matchArabicText(s.name || '', q);
            const matchCode = String(s.code || '').includes(q);
            const matchPhone = (s.phone || '').includes(q) || (s.phones && s.phones.some(p => p.includes(q)));
            const matchClass = matchArabicText(s.assignedClass || '', q) || matchArabicText(s.schoolGrade || s.assignedStage || '', q);
            return matchName || matchCode || matchPhone || matchClass;
        }).slice(0, 20);
    }, [allStudents, studentSearchTerm, eventAllRegistrations, isClassServant, servant]);

    const handleSelectStudentToAdd = (st) => {
        setSelectedStudentToAdd(st);
        const phone = (st.phones && st.phones.find(Boolean)) || st.phone || '';
        setAddStudentForm(prev => ({
            ...prev,
            emergencyPhone: phone,
            paidAmount: selectedEvent?.priceCash || 0,
            remainingAmount: 0
        }));
    };

    const handleSaveStudentRegistration = async (e) => {
        e.preventDefault();
        if (!selectedEvent || !selectedStudentToAdd) {
            alert('يرجى اختيار مخدوم من القائمة أولاً');
            return;
        }

        try {
            const isWaitlist = addStudentForm.registrationType === 'waitlist';
            const busObj = selectedEvent.buses?.find(b => b.id === addStudentForm.busId);
            const busName = isWaitlist ? 'في قائمة الانتظار' : (busObj ? busObj.name : 'باص 1');
            const isPointsPayment = !isWaitlist && addStudentForm.paymentStatus === 'points';
            const ptsToDeduct = isPointsPayment ? (Number(addStudentForm.pointsUsed || selectedEvent.pricePoints) || 0) : 0;

            const regDocId = `${selectedEvent.id}_${selectedStudentToAdd.id}`;
            const regRef = doc(db, 'event_registrations', regDocId);
            const payload = {
                eventId: selectedEvent.id,
                eventTitle: selectedEvent.title,
                studentId: selectedStudentToAdd.id,
                studentName: selectedStudentToAdd.name || '',
                studentCode: selectedStudentToAdd.code || '',
                studentStage: selectedStudentToAdd.schoolGrade || selectedStudentToAdd.assignedStage || '',
                studentClass: selectedStudentToAdd.assignedClass || '',
                studentPhone: (selectedStudentToAdd.phones && selectedStudentToAdd.phones.find(Boolean)) || selectedStudentToAdd.phone || '',
                parentPhone: addStudentForm.emergencyPhone || (selectedStudentToAdd.phones && selectedStudentToAdd.phones.find(Boolean)) || selectedStudentToAdd.phone || '',
                status: isWaitlist ? 'waitlist' : 'confirmed',
                waitlistOrder: isWaitlist ? eventWaitlist.length + 1 : null,
                paymentStatus: isWaitlist ? 'unpaid' : addStudentForm.paymentStatus,
                paymentType: addStudentForm.paymentStatus === 'points' ? 'points' : 'cash',
                paidAmount: (isWaitlist || isPointsPayment) ? 0 : (Number(addStudentForm.paidAmount) || 0),
                remainingAmount: isWaitlist ? (selectedEvent.priceCash || 0) : (isPointsPayment ? 0 : (Number(addStudentForm.remainingAmount) || 0)),
                pointsUsed: ptsToDeduct,
                parentConsent: addStudentForm.parentConsent,
                consentType: addStudentForm.consentType,
                busId: isWaitlist ? '' : addStudentForm.busId,
                busName: busName,
                notes: addStudentForm.notes || '',
                attended: false,
                registeredAt: new Date().toISOString(),
                registeredBy: {
                    id: servant?.id || 'admin',
                    name: servant?.name || 'خادم',
                    role: servant?.role || 'مسؤول'
                }
            };

            if (isPointsPayment && ptsToDeduct > 0) {
                const studentRef = doc(db, 'students', selectedStudentToAdd.id);
                await runTransaction(db, async (tx) => {
                    const studentSnap = await tx.get(studentRef);
                    const livePts = Number(studentSnap.data()?.points) || 0;
                    if (livePts < ptsToDeduct) {
                        throw new Error(`رصيد نقاط المخدوم (${livePts}) غير كافٍ للاستبدال بالنقاط (${ptsToDeduct} نقطة).`);
                    }
                    tx.set(regRef, payload);
                    tx.update(studentRef, { points: Math.max(0, livePts - ptsToDeduct) });
                    const historyRef = doc(collection(db, 'pointsHistory'));
                    tx.set(historyRef, {
                        studentId: selectedStudentToAdd.id,
                        studentName: selectedStudentToAdd.name || '',
                        amount: -ptsToDeduct,
                        points: -ptsToDeduct,
                        reason: `حجز رحلة (بواسطة الخادم): ${selectedEvent.title}`,
                        performedBy: servant?.name || 'خادم',
                        createdAt: serverTimestamp()
                    });
                });
            } else {
                await setDoc(regRef, payload);
            }

            playSuccessSound();
            triggerHapticSuccess();
            setIsAddStudentModalOpen(false);
            setSelectedStudentToAdd(null);
            if (isWaitlist) {
                alert(`تمت إضافة المخدوم (${selectedStudentToAdd.name}) بنجاح إلى قائمة الانتظار (الدور رقم #${eventWaitlist.length + 1}) ⏳`);
            }
        } catch (err) {
            console.error("Error registering student:", err);
            alert("فشل إضافة المشترك: " + err.message);
        }
    };

    // ── Waitlist Promotion Modal Handler ──
    const handleOpenPromoteModal = (reg) => {
        if (!selectedEvent) return;
        setPromotingWaitlistReg(reg);
        // Default to first bus that has available capacity
        const buses = selectedEvent.buses || [];
        let bestBusId = buses[0]?.id || 'bus_1';
        for (const b of buses) {
            const busCount = eventRegistrations.filter(r => r.busId === b.id).length;
            if (busCount < (Number(b.capacity) || 50)) {
                bestBusId = b.id;
                break;
            }
        }
        setPromoteBusId(bestBusId);
        setIsPromoteModalOpen(true);
    };

    const handleConfirmPromoteWithBus = async (e) => {
        e?.preventDefault?.();
        if (!selectedEvent || !promotingWaitlistReg) return;

        try {
            const busObj = selectedEvent.buses?.find(b => b.id === promoteBusId);
            const busName = busObj ? busObj.name : 'باص 1';

            await updateDoc(doc(db, 'event_registrations', promotingWaitlistReg.id), {
                status: 'confirmed',
                busId: promoteBusId || 'bus_1',
                busName: busName,
                promotedAt: new Date().toISOString(),
                promotedBy: {
                    id: servant?.id || 'admin',
                    name: servant?.name || 'خادم',
                    role: servant?.role || 'مسؤول'
                }
            });

            playSuccessSound();
            triggerHapticSuccess();
            setIsPromoteModalOpen(false);
            setPromotingWaitlistReg(null);
            alert(`تمت ترقية المخدوم (${promotingWaitlistReg.studentName}) بنجاح إلى قائمة المشتركين المؤكدين في (${busName}) 🎉`);

            await logAuditEvent({
                action: `ترقية مخدوم من قائمة الانتظار: ${promotingWaitlistReg.studentName}`,
                category: AUDIT_CATEGORIES.SETTINGS,
                details: `تمت ترقية المخدوم ${promotingWaitlistReg.studentName} وتسكينه في ${busName}`,
                targetName: promotingWaitlistReg.studentName,
                targetId: promotingWaitlistReg.studentId,
                performerName: servant?.name || 'مسؤول',
                performerId: servant?.id || 'admin'
            });
        } catch (err) {
            console.error("Error promoting from waitlist:", err);
            alert("فشل ترقية المخدوم من قائمة الانتظار: " + err.message);
        }
    };

    // ── Export Waitlist to Excel ──
    const handleExportWaitlistToExcel = () => {
        if (!selectedEvent || eventWaitlist.length === 0) {
            alert('لا يوجد مخدومين في قائمة الانتظار لتصديرهم.');
            return;
        }

        const headers = [
            'ترتيب الدور',
            'كود المخدوم',
            'اسم المخدوم',
            'المرحلة',
            'الفصل',
            'هاتف ولي الأمر',
            'تاريخ ووقت التسجيل',
            'ملاحظات'
        ];

        const rows = eventWaitlist.map((r, index) => [
            index + 1,
            r.studentCode || '—',
            r.studentName || '',
            r.studentStage || '—',
            r.studentClass || '—',
            r.parentPhone || r.studentPhone || '—',
            r.registeredAt ? new Date(r.registeredAt).toLocaleString('ar-EG') : '—',
            r.notes || '—'
        ]);

        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers,
            rows,
            'قائمة الانتظار',
            `قائمة_انتظار_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    // ── Excuse / Cancellation Handlers ──
    const handleOpenExcuseModal = (reg) => {
        setExcuseTargetReg(reg);
        setExcuseReason('ظرف طارئ');
        setIsExcuseModalOpen(true);
    };

    const handleConfirmExcuseParticipant = async (e) => {
        e?.preventDefault?.();
        if (!selectedEvent || !excuseTargetReg) return;

        const isConfirmed = excuseTargetReg.status === 'confirmed' || (!excuseTargetReg.status && excuseTargetReg.status !== 'waitlist');
        const paid = Number(excuseTargetReg.paidAmount) || 0;
        const pts = Number(excuseTargetReg.pointsUsed) || 0;

        try {
            await updateDoc(doc(db, 'event_registrations', excuseTargetReg.id), {
                status: 'cancelled',
                cancellationReason: excuseReason || 'اعتذار عن الحضور',
                cancelledAt: new Date().toISOString(),
                cancelledBy: {
                    id: servant?.id || 'admin',
                    name: servant?.name || 'خادم',
                    role: servant?.role || 'مسؤول'
                },
                refundAmount: paid,
                refundStatus: paid > 0 ? 'pending' : 'none',
                pointsRefundAmount: pts,
                pointsRefundStatus: pts > 0 ? 'pending' : 'none'
            });

            playSuccessSound();
            triggerHapticSuccess();
            setIsExcuseModalOpen(false);
            setExcuseTargetReg(null);

            await logAuditEvent({
                action: `تسجيل اعتذار مشترك: ${excuseTargetReg.studentName}`,
                category: AUDIT_CATEGORIES.SETTINGS,
                details: `السبب: ${excuseReason} - المبلغ المستحق للاسترداد: ${paid} ج`,
                targetName: excuseTargetReg.studentName,
                targetId: excuseTargetReg.studentId,
                performerName: servant?.name || 'مسؤول',
                performerId: servant?.id || 'admin'
            });

            // If a confirmed registration was excused and there are students in waitlist, prompt for auto-promotion!
            if (isConfirmed && eventWaitlist.length > 0) {
                const nextWaitlistStudent = eventWaitlist[0];
                const shouldPromote = window.confirm(
                    `تم تسجيل اعتذار المشترك بنجاح.\n\nيوجد (${eventWaitlist.length}) مخدومين في قائمة الانتظار.\nالأول في الدور: "${nextWaitlistStudent.studentName}".\n\nهل ترغب في ترقيته لحجز مؤكد مكانه الآن؟`
                );
                if (shouldPromote) {
                    handleOpenPromoteModal(nextWaitlistStudent);
                }
            }
        } catch (err) {
            console.error("Error excusing participant:", err);
            alert("فشل تسجيل الاعتذار: " + err.message);
        }
    };

    // Mark Cash as Refunded to Parent
    const handleMarkCashRefunded = async (reg) => {
        if (!window.confirm(`هل تم تسليم المبلغ المسترد (${reg.refundAmount || reg.paidAmount} ج) لولي أمر المخدوم "${reg.studentName}"؟`)) {
            return;
        }

        try {
            await updateDoc(doc(db, 'event_registrations', reg.id), {
                refundStatus: 'refunded',
                refundedAt: new Date().toISOString(),
                refundedBy: servant?.name || 'خادم'
            });
            playSuccessSound();
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error marking refunded:", err);
            alert("فشل تحديث حالة الاسترداد: " + err.message);
        }
    };

    // Refund Points back to student balance
    const handleRefundPointsToStudent = async (reg) => {
        const pts = Number(reg.pointsRefundAmount || reg.pointsUsed) || 0;
        if (pts <= 0 || reg.pointsRefundStatus === 'refunded') return;

        if (!window.confirm(`هل ترغب في استرجاع (${pts}) نقطة لرصيد المخدوم "${reg.studentName}"؟`)) {
            return;
        }

        try {
            const regRef = doc(db, 'event_registrations', reg.id);
            const studentRef = doc(db, 'students', reg.studentId);

            await runTransaction(db, async (tx) => {
                const regSnap = await tx.get(regRef);
                if (!regSnap.exists()) {
                    throw new Error('لم يتم العثور على سجل الحجز.');
                }
                if (regSnap.data()?.pointsRefundStatus === 'refunded') {
                    throw new Error('تم استرجاع النقاط لهذا الحجز مسبقاً.');
                }

                const studentSnap = await tx.get(studentRef);
                const livePts = Number(studentSnap.data()?.points) || 0;

                tx.update(studentRef, {
                    points: livePts + pts
                });

                const historyRef = doc(collection(db, 'pointsHistory'));
                tx.set(historyRef, {
                    studentId: reg.studentId,
                    studentName: reg.studentName || '',
                    amount: pts,
                    points: pts,
                    reason: `استرداد نقاط رحلة ملغاة: ${selectedEvent?.title || reg.eventTitle || ''}`,
                    performedBy: servant?.name || 'مسؤول',
                    createdAt: serverTimestamp()
                });

                tx.update(regRef, {
                    pointsRefundStatus: 'refunded',
                    pointsRefundedAt: new Date().toISOString()
                });
            });

            playSuccessSound();
            triggerHapticSuccess();
            alert(`تم استرجاع (${pts}) نقطة بنجاح لرصيد المخدوم (${reg.studentName}) 🌟`);
        } catch (err) {
            console.error("Error refunding points:", err);
            alert("فشل استرجاع النقاط: " + err.message);
        }
    };

    // Restore Cancelled Registration back to active
    const handleRestoreRegistration = async (reg) => {
        if (!selectedEvent) return;
        const defaultBus = selectedEvent.buses?.[0]?.id || 'bus_1';
        const busObj = selectedEvent.buses?.find(b => b.id === defaultBus);

        if (!window.confirm(`هل ترغب في إعادة تفعيل حجز المخدوم "${reg.studentName}" بالرحلة؟`)) {
            return;
        }

        try {
            const wasCashRefunded = reg.refundStatus === 'refunded';
            const wasPointsRefunded = reg.pointsRefundStatus === 'refunded';
            const resetPayment = wasCashRefunded || wasPointsRefunded;

            const restorePayload = {
                status: 'confirmed',
                cancellationReason: null,
                cancelledAt: null,
                refundStatus: 'none',
                pointsRefundStatus: 'none',
                busId: reg.busId || defaultBus,
                busName: reg.busName && reg.busName !== 'في قائمة الانتظار' ? reg.busName : (busObj ? busObj.name : 'باص 1')
            };

            if (resetPayment) {
                restorePayload.paymentStatus = 'unpaid';
                restorePayload.paymentType = 'cash';
                restorePayload.paidAmount = 0;
                restorePayload.pointsUsed = 0;
                restorePayload.remainingAmount = Number(selectedEvent.priceCash) || 0;
            }

            await updateDoc(doc(db, 'event_registrations', reg.id), restorePayload);
            playSuccessSound();
            triggerHapticSuccess();
            alert(`تمت إعادة تفعيل حجز المخدوم (${reg.studentName}) بنجاح 🟢`);
        } catch (err) {
            console.error("Error restoring registration:", err);
            alert("فشل إعادة تفعيل الحجز: " + err.message);
        }
    };

    // Export Cancellations to Excel
    const handleExportCancellationsToExcel = () => {
        if (!selectedEvent || eventCancellations.length === 0) {
            alert('لا توجد اعتذارات لتصديرها.');
            return;
        }

        const headers = [
            'م',
            'كود المخدوم',
            'اسم المخدوم',
            'المرحلة',
            'الفصل',
            'هاتف ولي الأمر',
            'سبب الاعتذار',
            'تاريخ الاعتذار',
            'المبلغ المسدد (ج)',
            'حالة استرداد المبلغ',
            'النقاط المستخدمة',
            'حالة استرداد النقاط'
        ];

        const rows = eventCancellations.map((r, idx) => [
            idx + 1,
            r.studentCode || '—',
            r.studentName || '',
            r.studentStage || '—',
            r.studentClass || '—',
            r.parentPhone || r.studentPhone || '—',
            r.cancellationReason || '—',
            r.cancelledAt ? new Date(r.cancelledAt).toLocaleString('ar-EG') : '—',
            r.paidAmount || 0,
            r.refundStatus === 'refunded' ? 'تم الرد' : (r.refundStatus === 'pending' ? 'مستحق استرداد' : 'لا يوجد'),
            r.pointsUsed || 0,
            r.pointsRefundStatus === 'refunded' ? 'تم استرجاع النقاط' : '—'
        ]);

        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers,
            rows,
            'كشف الاعتذارات',
            `كشف_اعتذارات_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    // ── Quick Exact Payment Handlers ──
    const handleOpenPaymentModal = (reg) => {
        setPaymentModalReg(reg);
        setPaymentInputAmount(reg.paidAmount !== undefined ? reg.paidAmount : (selectedEvent?.priceCash || 0));
        setIsPaymentModalOpen(true);
    };

    const handleSaveExactPayment = async (e) => {
        e?.preventDefault?.();
        if (!selectedEvent || !paymentModalReg) return;

        const val = Number(paymentInputAmount) || 0;
        const fullPrice = selectedEvent.priceCash || 0;
        const rem = Math.max(fullPrice - val, 0);

        let newStatus = 'unpaid';
        if (val >= fullPrice && fullPrice > 0) {
            newStatus = 'paid';
        } else if (val > 0) {
            newStatus = 'deposit';
        }

        try {
            await updateDoc(doc(db, 'event_registrations', paymentModalReg.id), {
                paidAmount: val,
                remainingAmount: rem,
                paymentStatus: newStatus
            });
            playSuccessSound();
            triggerHapticSuccess();
            setIsPaymentModalOpen(false);
            setPaymentModalReg(null);
        } catch (err) {
            console.error("Error updating exact payment:", err);
            alert("فشل حفظ المبلغ: " + err.message);
        }
    };

    // ── Bus Management Handlers (Add, Edit, Delete, Assign) ──
    const handleOpenBusModal = (bus = null, idx = -1) => {
        if (bus) {
            setEditingBusIndex(idx);
            setBusFormData({
                id: bus.id,
                name: bus.name || '',
                capacity: bus.capacity || 50,
                supervisorServantId: bus.supervisorServantId || '',
                supervisorName: bus.supervisorName || '',
                supervisorPhone: bus.supervisorPhone || ''
            });
        } else {
            setEditingBusIndex(-1);
            const currentBuses = selectedEvent?.buses || [];
            const nextNum = currentBuses.length + 1;
            setBusFormData({
                id: `bus_${Date.now()}`,
                name: `باص ${nextNum}`,
                capacity: 50,
                supervisorServantId: '',
                supervisorName: '',
                supervisorPhone: ''
            });
        }
        setIsBusModalOpen(true);
    };

    const handleSaveBus = async (e) => {
        e?.preventDefault?.();
        if (!selectedEvent) return;

        if (!busFormData.name.trim()) {
            alert('يرجى كتابة اسم أو رقم الباص');
            return;
        }

        const currentBuses = [...(selectedEvent.buses || [])];
        const newBusObj = {
            id: busFormData.id || `bus_${Date.now()}`,
            name: busFormData.name.trim(),
            capacity: Number(busFormData.capacity) || 50,
            supervisorServantId: busFormData.supervisorServantId || '',
            supervisorName: busFormData.supervisorName || '',
            supervisorPhone: busFormData.supervisorPhone || ''
        };

        if (editingBusIndex >= 0 && editingBusIndex < currentBuses.length) {
            currentBuses[editingBusIndex] = newBusObj;
        } else {
            currentBuses.push(newBusObj);
        }

        try {
            await updateDoc(doc(db, 'events', selectedEvent.id), {
                buses: currentBuses
            });
            playSuccessSound();
            triggerHapticSuccess();
            setIsBusModalOpen(false);
        } catch (err) {
            console.error("Error saving bus:", err);
            alert("فشل حفظ بيانات الباص: " + err.message);
        }
    };

    const handleDeleteBus = async (busId, busName) => {
        if (!selectedEvent) return;
        const currentBuses = selectedEvent.buses || [];
        if (currentBuses.length <= 1) {
            alert('لا يمكن حذف الباص الأخير. يجب أن تحتوي الرحلة على باص واحد على الأقل.');
            return;
        }

        if (!window.confirm(`هل أنت متأكد من حذف "${busName}"؟ سيتم إلغاء تسكين الركاب المسجلين فيه.`)) {
            return;
        }

        const updatedBuses = currentBuses.filter(b => b.id !== busId);

        try {
            await updateDoc(doc(db, 'events', selectedEvent.id), {
                buses: updatedBuses
            });

            // Unassign passengers of this bus
            const assignedRegs = eventRegistrations.filter(r => r.busId === busId);
            for (const r of assignedRegs) {
                await updateDoc(doc(db, 'event_registrations', r.id), {
                    busId: '',
                    busName: 'غير محدد'
                });
            }

            playSuccessSound();
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error deleting bus:", err);
            alert("فشل حذف الباص: " + err.message);
        }
    };

    const handleAssignStudentToBus = async (reg, newBusId) => {
        if (!selectedEvent) return;
        try {
            const busObj = selectedEvent.buses?.find(b => b.id === newBusId);
            const busName = busObj ? busObj.name : 'غير محدد';
            await updateDoc(doc(db, 'event_registrations', reg.id), {
                busId: newBusId || '',
                busName: busName
            });
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error assigning student to bus:", err);
            alert("فشل تخصيص الباص: " + err.message);
        }
    };

    // ── Quick Update Registration / Attendance ──
    const handleToggleAttendance = async (reg) => {
        try {
            await updateDoc(doc(db, 'event_registrations', reg.id), {
                attended: !reg.attended
            });
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error toggling attendance:", err);
        }
    };

    const handleUpdateRegistrationBus = async (reg, newBusId) => {
        try {
            const busObj = selectedEvent.buses?.find(b => b.id === newBusId);
            const busName = busObj ? busObj.name : 'باص';
            await updateDoc(doc(db, 'event_registrations', reg.id), {
                busId: newBusId,
                busName: busName
            });
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error updating bus:", err);
        }
    };

    const handleRemoveRegistration = async (reg) => {
        const isWaitlist = reg.status === 'waitlist';
        if (!window.confirm(`هل أنت متأكد من ${isWaitlist ? 'حذف المخدوم من قائمة الانتظار' : 'حذف سجل حجز المخدوم'} "${reg.studentName}"؟`)) {
            return;
        }

        try {
            await deleteDoc(doc(db, 'event_registrations', reg.id));
            playSuccessSound();

            // If a confirmed registration was removed and there are students in waitlist, prompt for auto-promotion!
            if (!isWaitlist && eventWaitlist.length > 0) {
                const nextWaitlistStudent = eventWaitlist[0];
                const shouldPromote = window.confirm(
                    `تم حذف حجز المشترك بنجاح.\n\nيوجد (${eventWaitlist.length}) مخدومين في قائمة الانتظار.\nالأول في الدور: "${nextWaitlistStudent.studentName}".\n\nهل ترغب في ترقيته لحجز مؤكد مكانه الآن؟`
                );
                if (shouldPromote) {
                    handleOpenPromoteModal(nextWaitlistStudent);
                }
            }
        } catch (err) {
            console.error("Error removing registration:", err);
            alert("فشل حذف الحجز: " + err.message);
        }
    };

    // ── Export Participants to Excel ──
    const handleExportParticipantsToExcel = () => {
        if (!selectedEvent || eventRegistrations.length === 0) {
            alert('لا توجد بيانات مشتركين لتصديرها');
            return;
        }

        const headers = [
            'م',
            'كود المخدوم',
            'اسم المخدوم',
            'المرحلة',
            'الفصل',
            'أرقام الطوارئ والتواصل',
            'حالة السداد',
            'المبلغ المدفوع (ج)',
            'المبلغ المتبقي (ج)',
            'النقاط المستخدمة',
            'موافقة ولي الأمر',
            'توزيع الباص',
            'حالة الصعود والحضور',
            'ملاحظات'
        ];

        const rows = eventRegistrations.map((r, idx) => {
            const payStatusLabel = 
                r.paymentStatus === 'paid' ? 'مدفوع بالكامل' :
                r.paymentStatus === 'deposit' ? 'عربون' :
                r.paymentStatus === 'points' ? 'مدفوع بنقاط' : 'غير مدفوع';

            const consentLabel = 
                r.parentConsent === 'approved' ? (r.consentType === 'electronic' ? 'موافقة إلكترونية' : 'موافقة موثقة يدوياً') :
                r.parentConsent === 'rejected' ? 'مرفوض' : 'في الانتظار';

            return [
                idx + 1,
                r.studentCode || '',
                r.studentName || '',
                r.studentStage || '',
                r.studentClass || '',
                r.parentPhone || r.studentPhone || '',
                payStatusLabel,
                r.paidAmount || 0,
                r.remainingAmount || 0,
                r.pointsUsed || 0,
                consentLabel,
                r.busName || r.busId || 'لم يحدد',
                r.attended ? 'حاضر ✅' : 'لم يصعد ❌',
                r.notes || ''
            ];
        });

        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers, 
            rows, 
            'كشف المشتركين', 
            `كشف_مشتركي_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    // ── Export Bus Manifest to Excel ──
    const handleExportBusToExcel = (bus) => {
        if (!selectedEvent || !bus) return;
        const busPassengers = eventRegistrations.filter(r => r.busId === bus.id);

        const headers = [
            'م',
            'الكود',
            'اسم المخدوم',
            'الفصل والمرحلة',
            'أرقام طوارئ ولي الأمر',
            'حالة السداد',
            'حالة الصعود',
            'ملاحظات'
        ];

        const rows = busPassengers.map((r, idx) => [
            idx + 1,
            r.studentCode || '',
            r.studentName || '',
            r.studentClass || r.studentStage || '',
            r.parentPhone || r.studentPhone || '',
            r.paymentStatus === 'paid' ? 'مدفوع بالكامل' : (r.paymentStatus === 'deposit' ? `عربون (${r.paidAmount})` : 'غير مدفوع'),
            r.attended ? 'صعد الباص ✅' : 'لم يصعد',
            r.notes || ''
        ]);

        const safeBusName = (bus.name || 'باص').replace(/[\\/:*?"<>|]/g, '_');
        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers,
            rows,
            bus.name || 'الباص',
            `كشف_${safeBusName}_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    // ── Servants RSVP Memos & Calculations ──
    const selectedEventServants = useMemo(() => {
        if (!selectedEventId) return [];
        return eventServants.filter(s => s.eventId === selectedEventId);
    }, [eventServants, selectedEventId]);

    const currentServantRSVP = useMemo(() => {
        if (!servant || !selectedEventId) return null;
        return selectedEventServants.find(s => s.servantId === servant.id) || null;
    }, [servant, selectedEventId, selectedEventServants]);

    const attendingServants = useMemo(() => {
        return selectedEventServants.filter(s => s.rsvpStatus === 'attending');
    }, [selectedEventServants]);

    const apologizedServants = useMemo(() => {
        return selectedEventServants.filter(s => s.rsvpStatus === 'apologized');
    }, [selectedEventServants]);

    const pendingServants = useMemo(() => {
        return selectedEventServants.filter(s => s.rsvpStatus === 'pending');
    }, [selectedEventServants]);

    // ── Squads Memo ──
    const selectedEventSquads = useMemo(() => {
        if (!selectedEventId) return [];
        return eventSquads.filter(sq => sq.eventId === selectedEventId);
    }, [eventSquads, selectedEventId]);

    // ── Servant RSVP Handler ──
    const handleUpdateServantRSVP = async (status, noteText = '') => {
        if (!selectedEvent || !servant) return;
        try {
            const docId = `${selectedEvent.id}_${servant.id}`;
            await setDoc(doc(db, 'event_servants', docId), {
                eventId: selectedEvent.id,
                eventTitle: selectedEvent.title,
                servantId: servant.id,
                servantName: servant.name || 'خادم',
                servantRole: servant.role || 'خادم',
                servantPhone: servant.phone || servant.phoneNumber || '',
                servantPhotoUrl: servant.photoUrl || null,
                assignedStage: servant.assignedStage || '',
                assignedClass: servant.assignedClass || '',
                myClasses: servant.myClasses || [],
                rsvpStatus: status, // 'attending' | 'apologized' | 'pending'
                notes: noteText !== undefined ? noteText : (currentServantRSVP?.notes || ''),
                updatedAt: new Date().toISOString()
            }, { merge: true });

            playSuccessSound();
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error updating servant RSVP:", err);
            alert("فشل تحديث موقف المشاركة: " + err.message);
        }
    };

    // ── Live Trip Status Handlers ──
    const handleUpdateLiveTripStage = async (stageKey) => {
        if (!selectedEvent) return;
        try {
            await updateDoc(doc(db, 'events', selectedEvent.id), {
                currentTripStage: stageKey,
                liveStatusUpdatedAt: new Date().toISOString()
            });
            playSuccessSound();
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error updating live trip stage:", err);
            alert("فشل تحديث مرحلة خط السير: " + err.message);
        }
    };

    const handleSaveLiveLocationAndNote = async () => {
        if (!selectedEvent) return;
        try {
            await updateDoc(doc(db, 'events', selectedEvent.id), {
                liveLocationUrl: liveLocationInput.trim(),
                liveStatusNote: liveNoteInput.trim(),
                liveStatusUpdatedAt: new Date().toISOString()
            });
            setIsEditingLiveStatus(false);
            playSuccessSound();
            triggerHapticSuccess();
        } catch (err) {
            console.error("Error saving live status details:", err);
            alert("فشل حفظ تفاصيل الموقع: " + err.message);
        }
    };

    // ── Mentorship Squads Handlers ──
    const handleOpenSquadModal = (sq = null) => {
        if (sq) {
            setEditingSquad(sq);
            setSquadFormData({
                name: sq.name || '',
                supervisorIds: sq.supervisorIds || [],
                studentIds: sq.studentIds || [],
                notes: sq.notes || '',
                color: sq.color || 'blue'
            });
        } else {
            setEditingSquad(null);
            const count = selectedEventSquads.length + 1;
            setSquadFormData({
                name: `مجموعة ${count}`,
                supervisorIds: [],
                studentIds: [],
                notes: '',
                color: 'blue'
            });
        }
        setSquadStudentSearch('');
        setIsSquadModalOpen(true);
    };

    const handleSaveSquad = async (e) => {
        e.preventDefault();
        if (!selectedEvent || !squadFormData.name.trim()) {
            alert('يرجى تحديد اسم للمجموعة');
            return;
        }

        try {
            const supervisors = allServants
                .filter(s => squadFormData.supervisorIds.includes(s.id))
                .map(s => ({
                    id: s.id,
                    name: s.name || '',
                    phone: s.phone || s.phoneNumber || '',
                    role: s.role || 'خادم',
                    photoUrl: s.photoUrl || null
                }));

            const studentsList = eventRegistrations
                .filter(r => squadFormData.studentIds.includes(r.studentId))
                .map(r => ({
                    id: r.studentId,
                    name: r.studentName,
                    code: r.studentCode || '',
                    class: r.studentClass || r.studentStage || '',
                    parentPhone: r.parentPhone || r.studentPhone || ''
                }));

            const payload = {
                eventId: selectedEvent.id,
                name: squadFormData.name.trim(),
                supervisorIds: squadFormData.supervisorIds,
                supervisors,
                studentIds: squadFormData.studentIds,
                students: studentsList,
                notes: squadFormData.notes || '',
                color: squadFormData.color || 'blue',
                updatedAt: new Date().toISOString()
            };

            if (editingSquad) {
                await updateDoc(doc(db, 'event_squads', editingSquad.id), payload);
            } else {
                payload.createdAt = new Date().toISOString();
                await addDoc(collection(db, 'event_squads'), payload);
            }

            playSuccessSound();
            triggerHapticSuccess();
            setIsSquadModalOpen(false);
            setEditingSquad(null);
        } catch (err) {
            console.error("Error saving squad:", err);
            alert("فشل حفظ مجموعة الرعاية: " + err.message);
        }
    };

    const handleDeleteSquad = async (squadId, squadName) => {
        if (!window.confirm(`هل أنت متأكد من حذف ${squadName}؟`)) return;
        try {
            await deleteDoc(doc(db, 'event_squads', squadId));
            playSuccessSound();
        } catch (err) {
            console.error("Error deleting squad:", err);
        }
    };

    const handleExportSquadsToExcel = () => {
        if (!selectedEvent || selectedEventSquads.length === 0) {
            alert('لا توجد مجموعات لتصديرها');
            return;
        }

        const headers = [
            'م',
            'اسم المجموعة',
            'الخدام المشرفون',
            'أرقام هواتف المشرفين',
            'اسم المخدوم',
            'كود المخدوم',
            'المرحلة والفصل',
            'هاتف ولي الأمر',
            'ملاحظات المجموعة'
        ];

        const rows = [];
        let counter = 1;

        selectedEventSquads.forEach(sq => {
            const supervisorsNames = (sq.supervisors || []).map(s => s.name).join(' & ');
            const supervisorsPhones = (sq.supervisors || []).map(s => s.phone).filter(Boolean).join(' / ');
            const assignedStudents = eventRegistrations.filter(r => (sq.studentIds || []).includes(r.studentId));

            if (assignedStudents.length === 0) {
                rows.push([
                    counter++,
                    sq.name,
                    supervisorsNames || 'لم يحدد',
                    supervisorsPhones || '—',
                    '— (لا يوجد مخدومين)',
                    '—',
                    '—',
                    '—',
                    sq.notes || ''
                ]);
            } else {
                assignedStudents.forEach(st => {
                    rows.push([
                        counter++,
                        sq.name,
                        supervisorsNames || 'لم يحدد',
                        supervisorsPhones || '—',
                        st.studentName || '',
                        st.studentCode || '',
                        st.studentClass || st.studentStage || '',
                        st.parentPhone || st.studentPhone || '',
                        sq.notes || ''
                    ]);
                });
            }
        });

        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers,
            rows,
            'مجموعات_الرعاية',
            `مجموعات_رعاية_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    const handleExportServantsToExcel = () => {
        if (!selectedEvent || selectedEventServants.length === 0) {
            alert('لا توجد بيانات خدام مسجلة لتصديرها');
            return;
        }

        const headers = [
            'م',
            'اسم الخادم',
            'الدور / المسؤولية',
            'المرحلة / الفصل',
            'رقم الهاتف',
            'موقف المشاركة',
            'ملاحظات الخادم'
        ];

        const rows = selectedEventServants.map((srv, idx) => {
            const statusLabel = 
                srv.rsvpStatus === 'attending' ? 'مشارك بالرحلة ✅' :
                srv.rsvpStatus === 'apologized' ? 'معتذر عن الحضور ❌' : 'في الانتظار ⏳';

            return [
                idx + 1,
                srv.servantName || '',
                srv.servantRole || '',
                srv.assignedClass || srv.assignedStage || '',
                srv.servantPhone || '',
                statusLabel,
                srv.notes || ''
            ];
        });

        const safeTitle = (selectedEvent.title || 'الفعالية').replace(/[\\/:*?"<>|]/g, '_');
        exportToExcelGeneric(
            headers,
            rows,
            'كشف_الخدام',
            `كشف_خدام_${safeTitle}_${new Date().toISOString().split('T')[0]}`
        );
    };

    // Check if the currently logged in student has an active registration
    const currentStudentRegistration = useMemo(() => {
        if (!student || !selectedEventId) return null;
        return registrations.find(r => r.studentId === student.id && r.eventId === selectedEventId && r.status !== 'cancelled') || null;
    }, [student, registrations, selectedEventId]);

    return (
        <PullToRefresh onRefresh={async () => {}}>
            <div className="space-y-6 px-3 sm:px-6 py-4 max-w-7xl mx-auto pb-24" dir="rtl">
                
                {/* ── Top Header Banner ── */}
                <div className="bg-gradient-to-r from-blue-700 via-indigo-600 to-teal-500 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-80 h-80 bg-white/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
                    <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div className="space-y-2">
                            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/15 backdrop-blur-md rounded-full text-xs font-black border border-white/20">
                                <Bus size={15} className="text-amber-300" />
                                <span>قطاع الأنشطة والرحلات الكنسية 🚌</span>
                            </div>
                            <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
                                نظام إدارة الفعاليات والرحلات
                            </h1>
                            <p className="text-blue-100 text-xs sm:text-sm max-w-2xl font-medium">
                                تنظيم الرحلات، متابعة الحجوزات والسداد، وتوزيع الباصات مع طباعة الكشوف الرسمية والتصدير الذكي.
                            </p>
                        </div>

                        {canCreateOrEditEvent && (
                            <button
                                onClick={() => handleOpenCreateModal()}
                                className="flex items-center justify-center gap-2 px-5 py-3.5 bg-white text-blue-700 hover:bg-blue-50 font-black rounded-2xl shadow-lg transition-all transform active:scale-95 cursor-pointer shrink-0"
                            >
                                <Plus size={20} className="stroke-[3]" />
                                <span>إنشاء رحلة / فعالية جديدة</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* ── Main Layout: Catalog or Selected Event Detail Console ── */}
                {!selectedEventId ? (
                    // ═════════════════════════════════════════════════════════════
                    // ── 1. EVENTS CATALOG VIEW ──
                    // ═════════════════════════════════════════════════════════════
                    <div className="space-y-6">
                        {/* Filters & Search Toolbar */}
                        <div className="bg-white dark:bg-[#1e293b] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                            <div className="relative flex-1">
                                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="بحث باسم الرحلة، الوجهة، أو المكان..."
                                    className="w-full pl-4 pr-10 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                                {/* Status Filter */}
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                                >
                                    <option value="all">كل الحالات 🌐</option>
                                    <option value="upcoming">قادمة ⏳</option>
                                    <option value="active">جارية الآن 🚀</option>
                                    <option value="completed">منتهية ✅</option>
                                    <option value="closed">الحجز مغلق 🔒</option>
                                </select>

                                {/* Stage Filter */}
                                <select
                                    value={stageFilter}
                                    onChange={(e) => setStageFilter(e.target.value)}
                                    className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                                >
                                    <option value="all">كل المراحل 🎒</option>
                                    <option value="ابتدائي">ابتدائي</option>
                                    <option value="اعدادي">اعدادي</option>
                                    <option value="ثانوي">ثانوي</option>
                                </select>
                            </div>
                        </div>

                        {/* Events Grid */}
                        {loading ? (
                            <div className="py-20 text-center space-y-3">
                                <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-blue-600 mx-auto" />
                                <p className="text-sm font-bold text-slate-500">جاري تحميل الفعاليات والرحلات...</p>
                            </div>
                        ) : filteredEvents.length === 0 ? (
                            <div className="bg-white dark:bg-[#1e293b] rounded-3xl p-12 text-center border border-dashed border-slate-300 dark:border-slate-700 space-y-4">
                                <div className="w-16 h-16 bg-blue-50 dark:bg-blue-950/50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
                                    <Bus size={32} />
                                </div>
                                <h3 className="text-lg font-black text-slate-800 dark:text-slate-100">
                                    لا توجد فعاليات أو رحلات مسجلة حالياً
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                                    {canCreateOrEditEvent ? 'ابدأ الآن بإنشاء رحلة جديدة وتحديد مواعيد التجمع والتسعير وتوزيع الباصات.' : 'تابع هذه الصفحة باستمرار للإعلان عن الرحلات والأنشطة القادمة!'}
                                </p>
                                {canCreateOrEditEvent && (
                                    <button
                                        onClick={() => handleOpenCreateModal()}
                                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow transition cursor-pointer"
                                    >
                                        + إنشاء أول رحلة
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                {filteredEvents.map((ev) => {
                                    const stats = getEventStats(ev.id, ev.capacity);
                                    const studentActiveReg = student
                                        ? registrations.find(r => r.studentId === student.id && r.eventId === ev.id && r.status !== 'cancelled')
                                        : null;
                                    const isRegisteredStudent = Boolean(studentActiveReg);

                                    return (
                                        <div
                                            key={ev.id}
                                            className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col hover:shadow-xl transition-all duration-300 group"
                                        >
                                            {/* Poster Image */}
                                            <div className="relative h-48 bg-gradient-to-tr from-slate-800 to-slate-900 overflow-hidden">
                                                {ev.posterUrl ? (
                                                    <img
                                                        src={ev.posterUrl}
                                                        alt={ev.title}
                                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                                    />
                                                ) : (
                                                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                                                        <Bus size={40} className="text-slate-500" />
                                                        <span className="text-xs font-bold">بدون بوستر</span>
                                                    </div>
                                                )}

                                                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                                                {/* Status Badge */}
                                                <div className="absolute top-3 right-3">
                                                    <span className={`px-3 py-1 rounded-full text-[11px] font-black backdrop-blur-md shadow-sm ${
                                                        ev.status === 'active' ? 'bg-emerald-500/90 text-white' :
                                                        ev.status === 'upcoming' ? 'bg-blue-500/90 text-white' :
                                                        ev.status === 'completed' ? 'bg-slate-700/90 text-slate-200' :
                                                        'bg-rose-500/90 text-white'
                                                    }`}>
                                                        {ev.status === 'active' ? '🚀 جارية الآن' :
                                                         ev.status === 'upcoming' ? '⏳ قادمة' :
                                                         ev.status === 'completed' ? '✅ منتهية' : '🔒 مغلقة'}
                                                    </span>
                                                </div>

                                                {/* Target Stages Chips */}
                                                <div className="absolute top-3 left-3 flex flex-wrap gap-1">
                                                    {(ev.targetStages || []).map((stg) => (
                                                        <span key={stg} className="px-2 py-0.5 bg-black/60 backdrop-blur-md text-white rounded-lg text-[10px] font-bold">
                                                            {stg}
                                                        </span>
                                                    ))}
                                                </div>

                                                {/* Title & Location in Poster */}
                                                <div className="absolute bottom-3 right-3 left-3 text-white">
                                                    <h3 className="text-lg font-black leading-snug line-clamp-1">
                                                        {ev.title}
                                                    </h3>
                                                    {ev.destination && (
                                                        <p className="text-xs text-slate-300 font-semibold flex items-center gap-1 mt-0.5 line-clamp-1">
                                                            <MapPin size={13} className="text-red-400 shrink-0" />
                                                            {ev.destination}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Content Area */}
                                            <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                                                {/* Schedule & Price Row */}
                                                <div className="space-y-2.5">
                                                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                                                        <span className="flex items-center gap-1.5">
                                                            <Calendar size={14} className="text-blue-500" />
                                                            {ev.startDate || 'موعد لم يُحدد'}
                                                        </span>
                                                        <span className="flex items-center gap-1.5">
                                                            <Clock size={14} className="text-amber-500" />
                                                            التجمع: {ev.gatheringTime || '06:30 ص'}
                                                        </span>
                                                    </div>

                                                    {/* Price Tags */}
                                                    <div className="flex items-center justify-between pt-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <div className="p-1.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg">
                                                                <Banknote size={16} />
                                                            </div>
                                                            <div>
                                                                <span className="text-xs text-slate-400 font-medium block">التسعير</span>
                                                                <span className="text-sm font-black text-slate-800 dark:text-slate-100">
                                                                    {ev.priceCash} ج
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {ev.allowPointsPayment && (
                                                            <div className="flex items-center gap-1.5">
                                                                <div className="p-1.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-lg">
                                                                    <Star size={16} />
                                                                </div>
                                                                <div>
                                                                    <span className="text-xs text-slate-400 font-medium block">أو بالنقاط</span>
                                                                    <span className="text-sm font-black text-purple-600 dark:text-purple-400">
                                                                        {ev.pricePoints} نقطة
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Capacity Progress Bar */}
                                                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                    <div className="flex justify-between text-[11px] font-bold">
                                                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                            <Users size={12} />
                                                            المشتركين: {stats.totalRegistered} من {ev.capacity || '—'}
                                                        </span>
                                                        <span className="text-blue-600 dark:text-blue-400 font-black">
                                                            {stats.occupancyPercent}%
                                                        </span>
                                                    </div>
                                                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full transition-all duration-500 ${
                                                                stats.occupancyPercent >= 90 ? 'bg-red-500' :
                                                                stats.occupancyPercent >= 70 ? 'bg-amber-500' : 'bg-blue-600'
                                                            }`}
                                                            style={{ width: `${stats.occupancyPercent}%` }}
                                                        />
                                                    </div>
                                                </div>

                                                {/* Student Registered Banner */}
                                                {isRegisteredStudent && (
                                                    <div className={`border rounded-xl p-2.5 text-center text-xs font-black flex items-center justify-center gap-1.5 ${
                                                        studentActiveReg?.status === 'waitlist'
                                                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                                                            : studentActiveReg?.status === 'pending_parent_approval'
                                                            ? 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400'
                                                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                                    }`}>
                                                        <CheckCircle2 size={16} />
                                                        <span>
                                                            {studentActiveReg?.status === 'waitlist'
                                                                ? 'مسجل في قائمة الانتظار ⏳'
                                                                : studentActiveReg?.status === 'pending_parent_approval'
                                                                ? 'بانتظار موافقة ولي الأمر 📩'
                                                                : 'أنت مسجل في هذه الرحلة ✅'}
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Actions Bottom Bar */}
                                                <div className="flex items-center gap-2 pt-2">
                                                    <button
                                                        onClick={() => {
                                                            setSelectedEventId(ev.id);
                                                            setActiveTab('overview');
                                                        }}
                                                        className={`${!canManageParticipants ? 'flex-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200' : 'flex-1 bg-blue-600 hover:bg-blue-700 text-white'} py-2.5 text-xs font-black rounded-xl shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer`}
                                                    >
                                                        <span>{canManageParticipants ? 'لوحة إدارة الفعالية' : 'استعراض التفاصيل'}</span>
                                                        <ChevronLeft size={16} />
                                                    </button>

                                                    {!canManageParticipants && !isRegisteredStudent && (ev.status === 'upcoming' || ev.status === 'active') && (
                                                        ev.bookingMode === 'offline_only' ? (
                                                            <span className="py-2.5 px-3 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-black inline-flex items-center gap-1 border border-purple-200 dark:border-purple-800 shrink-0">
                                                                <span>الحجز مع الخادم 👤</span>
                                                            </span>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenBookingModal(ev)}
                                                                className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                                                            >
                                                                <Plus size={15} />
                                                                <span>حجز الرحلة 🎒</span>
                                                            </button>
                                                        )
                                                    )}

                                                    {canEditSpecificEvent(ev) && (
                                                        <>
                                                            <button
                                                                onClick={() => handleOpenCreateModal(ev)}
                                                                className="p-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition cursor-pointer"
                                                                title="تعديل الفعالية"
                                                            >
                                                                <Edit2 size={16} />
                                                            </button>
                                                            <button
                                                                onClick={() => handleDeleteEvent(ev.id, ev.title)}
                                                                className="p-2.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 rounded-xl transition cursor-pointer"
                                                                title="حذف الفعالية"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                ) : (
                    // ═════════════════════════════════════════════════════════════
                    // ── 2. SELECTED EVENT DETAILED CONSOLE & MANAGEMENT ──
                    // ═════════════════════════════════════════════════════════════
                    <div className="space-y-6">
                        {/* Header with Back Button */}
                        <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#1e293b] p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                            <div className="flex items-center gap-3.5">
                                <button
                                    onClick={() => setSelectedEventId(null)}
                                    className="p-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-2xl text-slate-700 dark:text-slate-200 transition cursor-pointer"
                                    title="رجوع لكل الفعاليات"
                                >
                                    <ArrowRight size={20} />
                                </button>
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                                            {selectedEvent.title}
                                        </h2>
                                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                                            selectedEvent.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                                            selectedEvent.status === 'upcoming' ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-800'
                                        }`}>
                                            {selectedEvent.status === 'active' ? 'جارية' : selectedEvent.status === 'upcoming' ? 'قادمة' : 'منتهية'}
                                        </span>
                                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                                            selectedEvent.bookingMode === 'offline_only' 
                                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300' 
                                                : 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                                        }`}>
                                            {selectedEvent.bookingMode === 'offline_only' ? 'حجز أوفلاين (خدام فقط) 👤' : 'حجز أونلاين بالبوابة 🌐'}
                                        </span>
                                    </div>
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                        {selectedEvent.destination} • {selectedEvent.startDate}
                                    </p>
                                </div>
                            </div>

                            {/* Tabs Switcher */}
                            <div className="flex flex-wrap items-center bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl gap-1">
                                <button
                                    onClick={() => setActiveTab('overview')}
                                    className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                                        activeTab === 'overview'
                                            ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                    }`}
                                >
                                    التفاصيل والبرنامج
                                </button>

                                {!isParent && !isStudent && (
                                    <button
                                        onClick={() => setActiveTab('participants')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            activeTab === 'participants'
                                                ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <span>كشف المشتركين</span>
                                        <span className="bg-blue-500 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                                            {eventRegistrations.length}
                                        </span>
                                    </button>
                                )}

                                {canManageParticipants && (
                                    <button
                                        onClick={() => setActiveTab('waitlist')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            activeTab === 'waitlist'
                                                ? 'bg-white dark:bg-[#1e293b] text-amber-600 dark:text-amber-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <Clock size={15} />
                                        <span>قائمة الانتظار</span>
                                        {eventWaitlist.length > 0 && (
                                            <span className="bg-amber-500 text-white text-[10px] px-1.5 py-0.2 rounded-full animate-pulse font-bold">
                                                {eventWaitlist.length}
                                            </span>
                                        )}
                                    </button>
                                )}

                                {canManageParticipants && (
                                    <button
                                        onClick={() => setActiveTab('cancellations')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            activeTab === 'cancellations'
                                                ? 'bg-white dark:bg-[#1e293b] text-rose-600 dark:text-rose-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <UserMinus size={15} />
                                        <span>قائمة الاعتذارات</span>
                                        {eventCancellations.length > 0 && (
                                            <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                                                {eventCancellations.length}
                                            </span>
                                        )}
                                    </button>
                                )}

                                {canManageParticipants && (
                                    <button
                                        onClick={() => setActiveTab('servants_squads')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            activeTab === 'servants_squads'
                                                ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <Users2 size={15} />
                                        <span>الخدام ومجموعات الرعاية</span>
                                        <span className="bg-purple-600 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                                            {selectedEventSquads.length}
                                        </span>
                                    </button>
                                )}

                                {canManageParticipants && (
                                    <button
                                        onClick={() => setActiveTab('buses')}
                                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                                            activeTab === 'buses'
                                                ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        <Bus size={15} />
                                        <span>توزيع الباصات</span>
                                        <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                                            {selectedEvent.buses?.length || 0}
                                        </span>
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* ── TAB 1: OVERVIEW & PROGRAM ── */}
                        {activeTab === 'overview' && (
                            <div className="space-y-6">
                                {/* ── LIVE TRIP LOCATION & STATUS TRACKER ── */}
                                <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white border border-indigo-500/30 shadow-2xl relative overflow-hidden space-y-6">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                        <div className="flex items-center gap-3">
                                            <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                                                <Radio size={24} className="animate-pulse text-emerald-400" />
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-lg font-black tracking-tight">
                                                        خط سير وموقع الرحلة المباشر 🛰️
                                                    </h3>
                                                    <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-full text-[10px] font-black animate-pulse">
                                                        بث مباشر للأهالي
                                                    </span>
                                                </div>
                                                <p className="text-xs text-indigo-200/80 font-medium">
                                                    متابعة لحظية لمحطات تحرك الباصات والوصول للأماكن المحددة
                                                </p>
                                            </div>
                                        </div>

                                        {canCreateOrEditEvent && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setLiveLocationInput(selectedEvent.liveLocationUrl || '');
                                                    setLiveNoteInput(selectedEvent.liveStatusNote || '');
                                                    setIsEditingLiveStatus(!isEditingLiveStatus);
                                                }}
                                                className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl text-xs font-black transition cursor-pointer text-white flex items-center gap-1.5 self-start sm:self-auto"
                                            >
                                                <Navigation size={14} />
                                                <span>{isEditingLiveStatus ? 'إغلاق التعديل' : 'تحديث الموقع والرسالة'}</span>
                                            </button>
                                        )}
                                    </div>

                                    {/* Stages Visual Progression Timeline */}
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
                                        {TRIP_STAGES.map((stage, sIdx) => {
                                            const currentStageKey = selectedEvent.currentTripStage || 'gathering';
                                            const currentIdx = TRIP_STAGES.findIndex(s => s.key === currentStageKey);
                                            const isPassed = sIdx < currentIdx;
                                            const isCurrent = sIdx === currentIdx;

                                            return (
                                                <button
                                                    key={stage.key}
                                                    type="button"
                                                    disabled={!canCreateOrEditEvent}
                                                    onClick={() => canCreateOrEditEvent && handleUpdateLiveTripStage(stage.key)}
                                                    className={`p-3 rounded-2xl text-right transition-all relative overflow-hidden border ${
                                                        isCurrent
                                                            ? 'bg-gradient-to-b from-blue-600 to-indigo-700 border-white/40 shadow-lg scale-102 ring-2 ring-blue-400'
                                                            : isPassed
                                                            ? 'bg-white/10 border-white/15 opacity-80 hover:opacity-100'
                                                            : 'bg-white/5 border-white/5 opacity-50 hover:opacity-75'
                                                    } ${canCreateOrEditEvent ? 'cursor-pointer hover:border-white/30' : 'cursor-default'}`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <span className="text-xl">{stage.icon}</span>
                                                        {isCurrent && (
                                                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                                                        )}
                                                    </div>
                                                    <div className="text-xs font-black leading-snug">
                                                        {stage.label}
                                                    </div>
                                                    <div className="text-[10px] text-white/70 font-medium line-clamp-1 mt-0.5">
                                                        {isCurrent ? '📍 المرحلة الحالية' : isPassed ? 'تمت ✅' : 'قادمة ⏳'}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Live Note & Map Link Bar */}
                                    {(selectedEvent.liveStatusNote || selectedEvent.liveLocationUrl || selectedEvent.liveStatusUpdatedAt) && (
                                        <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                                            <div className="space-y-1">
                                                {selectedEvent.liveStatusNote && (
                                                    <div className="text-xs font-black text-white flex items-center gap-1.5">
                                                        <MessageSquare size={14} className="text-amber-300 shrink-0" />
                                                        <span>{selectedEvent.liveStatusNote}</span>
                                                    </div>
                                                )}
                                                {selectedEvent.liveStatusUpdatedAt && (
                                                    <div className="text-[10px] text-indigo-200">
                                                        آخر تحديث: {new Date(selectedEvent.liveStatusUpdatedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                                                    </div>
                                                )}
                                            </div>

                                            {selectedEvent.liveLocationUrl && (
                                                <a
                                                    href={selectedEvent.liveLocationUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs rounded-xl flex items-center gap-1.5 shadow-md transition"
                                                >
                                                    <MapPin size={15} />
                                                    <span>فتح موقع الباص المباشر على Google Maps 📍</span>
                                                    <ExternalLink size={12} />
                                                </a>
                                            )}
                                        </div>
                                    )}

                                    {/* Edit Live Status Controls */}
                                    {isEditingLiveStatus && canCreateOrEditEvent && (
                                        <div className="bg-white/15 backdrop-blur-md rounded-2xl p-4 border border-white/20 space-y-3">
                                            <div className="text-xs font-black text-amber-300">
                                                تحديث بيانات البث المباشر للأهالي والمخدومين:
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-[11px] font-bold text-slate-200 mb-1">
                                                        رسالة أو تنبيه فوري للأهالي
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={liveNoteInput}
                                                        onChange={(e) => setLiveNoteInput(e.target.value)}
                                                        placeholder="مثال: وصلنا بسلامة الله للدير والشباب مبسوطين جداً..."
                                                        className="w-full px-3 py-2 bg-black/40 border border-white/20 rounded-xl text-xs font-bold text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-blue-400"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[11px] font-bold text-slate-200 mb-1">
                                                        رابط مشاركة الموقع المباشر (Google Maps Live Location)
                                                    </label>
                                                    <input
                                                        type="url"
                                                        value={liveLocationInput}
                                                        onChange={(e) => setLiveLocationInput(e.target.value)}
                                                        placeholder="https://maps.app.goo.gl/..."
                                                        className="w-full px-3 py-2 bg-black/40 border border-white/20 rounded-xl text-xs font-bold text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-blue-400"
                                                        dir="ltr"
                                                    />
                                                </div>
                                            </div>
                                            <div className="flex justify-end gap-2 pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setIsEditingLiveStatus(false)}
                                                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-xs font-bold rounded-lg cursor-pointer"
                                                >
                                                    إلغاء
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleSaveLiveLocationAndNote}
                                                    className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black rounded-lg shadow cursor-pointer"
                                                >
                                                    حفظ وبث للأهالي 🚀
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* ── SERVANT RSVP CARD (FOR SERVANTS) ── */}
                                {servant && (
                                    <div className="bg-white dark:bg-[#1e293b] p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-11 h-11 rounded-2xl bg-purple-500/10 text-purple-600 flex items-center justify-center font-black text-xl">
                                                    🎒
                                                </div>
                                                <div>
                                                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                                                        موقفك كخادم من الرحلة
                                                    </h3>
                                                    <p className="text-xs text-slate-400 font-bold">
                                                        مرحب بك يا أ/ {servant.name}، يرجى تأكيد مشاركتك لترتيب مجموعات الرعاية والباصات
                                                    </p>
                                                </div>
                                            </div>

                                            {currentServantRSVP && (
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-3 py-1 rounded-full text-xs font-black ${
                                                        currentServantRSVP.rsvpStatus === 'attending' ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' :
                                                        currentServantRSVP.rsvpStatus === 'apologized' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700'
                                                    }`}>
                                                        {currentServantRSVP.rsvpStatus === 'attending' ? 'مشارك في الرحلة ✅' :
                                                         currentServantRSVP.rsvpStatus === 'apologized' ? 'معتذر عن الحضور ❌' : 'في الانتظار ⏳'}
                                                    </span>
                                                </div>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                                            <button
                                                type="button"
                                                onClick={() => handleUpdateServantRSVP('attending')}
                                                className={`py-3 px-4 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                                                    currentServantRSVP?.rsvpStatus === 'attending'
                                                        ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-500/30'
                                                        : 'bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border border-slate-200 dark:border-slate-800'
                                                }`}
                                            >
                                                <CheckCircle2 size={16} />
                                                <span>سأشارك بالرحلة 🎒</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => handleUpdateServantRSVP('apologized')}
                                                className={`py-3 px-4 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                                                    currentServantRSVP?.rsvpStatus === 'apologized'
                                                        ? 'bg-rose-600 text-white shadow-lg shadow-rose-500/30'
                                                        : 'bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200 dark:border-slate-800'
                                                }`}
                                            >
                                                <XCircle size={16} />
                                                <span>معتذر عن الحضور ❌</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => handleUpdateServantRSVP('pending')}
                                                className={`py-3 px-4 rounded-2xl font-black text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                                                    currentServantRSVP?.rsvpStatus === 'pending'
                                                        ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/30'
                                                        : 'bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 border border-slate-200 dark:border-slate-800'
                                                }`}
                                            >
                                                <Clock size={16} />
                                                <span>في انتظار التأكيد ⏳</span>
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Summary Stats Cards (For Admins/Servants) */}
                                {canManageParticipants && (() => {
                                    const stats = getEventStats(selectedEvent.id, selectedEvent.capacity);
                                    return (
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                            <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 mb-1">
                                                    <Users size={18} />
                                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">إجمالي المشتركين</span>
                                                </div>
                                                <div className="text-2xl font-black text-slate-800 dark:text-slate-100">
                                                    {stats.totalRegistered} <span className="text-xs font-bold text-slate-400">/ {selectedEvent.capacity}</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-blue-600">نسبة الإشغال {stats.occupancyPercent}%</span>
                                            </div>

                                            <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-1">
                                                    <Banknote size={18} />
                                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">المحصل نقداً</span>
                                                </div>
                                                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                                                    {stats.totalCashCollected} <span className="text-xs font-bold text-slate-400">ج.م</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-400">{stats.totalPaidCount} خالص • {stats.totalDepositCount} عربون</span>
                                            </div>

                                            <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                                <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 mb-1">
                                                    <Coins size={18} />
                                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">المتبقي للتحصيل</span>
                                                </div>
                                                <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                                                    {stats.totalRemainingCash} <span className="text-xs font-bold text-slate-400">ج.م</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-400">{stats.totalUnpaidCount} غير مسدد</span>
                                            </div>

                                            <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                                <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 mb-1">
                                                    <Star size={18} />
                                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">استبدال النقاط</span>
                                                </div>
                                                <div className="text-2xl font-black text-purple-600 dark:text-purple-400">
                                                    {stats.totalPointsUsed} <span className="text-xs font-bold text-slate-400">نقطة</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-400">{stats.totalPointsCount} حجز بالنقاط</span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Main Details & Poster Card */}
                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                    {/* Left (Poster) */}
                                    <div className="lg:col-span-1 space-y-4">
                                        <div className="bg-white dark:bg-[#1e293b] p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                                            {selectedEvent.posterUrl ? (
                                                <img
                                                    src={selectedEvent.posterUrl}
                                                    alt={selectedEvent.title}
                                                    className="w-full h-auto rounded-2xl object-cover shadow-md"
                                                />
                                            ) : (
                                                <div className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center text-slate-400 gap-2">
                                                    <ImageIcon size={48} />
                                                    <span className="text-xs font-bold">لا يوجد بوستر مرفوع</span>
                                                </div>
                                            )}

                                            {/* Location Google Maps Button */}
                                            {selectedEvent.locationMapUrl && (
                                                <a
                                                    href={selectedEvent.locationMapUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="mt-4 w-full py-2.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-black rounded-xl flex items-center justify-center gap-2 transition"
                                                >
                                                    <MapPin size={16} />
                                                    <span>فتح موقع الرحلة على Google Maps</span>
                                                    <ExternalLink size={14} />
                                                </a>
                                            )}
                                        </div>
                                    </div>

                                    {/* Right (Specs & Description) */}
                                    <div className="lg:col-span-2 space-y-6">
                                        {/* Specs Grid */}
                                        <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
                                            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <Info size={18} className="text-blue-600" />
                                                <span>بيانات ومواعيد الرحلة</span>
                                            </h3>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">مكان ووجهة الرحلة</span>
                                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                                        <MapPin size={15} className="text-red-500 shrink-0" />
                                                        {selectedEvent.destination || 'لم يحدد'}
                                                    </span>
                                                </div>

                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">
                                                        {selectedEvent.isMultiDay && selectedEvent.endDate && selectedEvent.endDate !== selectedEvent.startDate ? 'فترة وموعد الرحلة' : 'تاريخ التحرك'}
                                                    </span>
                                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                                        <Calendar size={15} className="text-blue-500 shrink-0" />
                                                        {selectedEvent.isMultiDay && selectedEvent.endDate && selectedEvent.endDate !== selectedEvent.startDate ? (
                                                            <span>من {selectedEvent.startDate} إلى {selectedEvent.endDate} 🏕️</span>
                                                        ) : (
                                                            selectedEvent.startDate || 'لم يحدد'
                                                        )}
                                                    </span>
                                                </div>

                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">ميعاد ومكان التجمع</span>
                                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                                        <Clock size={15} className="text-amber-500 shrink-0" />
                                                        {selectedEvent.gatheringTime} ({selectedEvent.gatheringLocation})
                                                    </span>
                                                </div>

                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">ميعاد العودة المتوقع</span>
                                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                                        <Clock size={15} className="text-teal-500 shrink-0" />
                                                        {selectedEvent.returnTime}
                                                    </span>
                                                </div>

                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">الفئات المستهدفة</span>
                                                    <div className="flex flex-wrap gap-1.5 mt-1">
                                                        {(selectedEvent.targetStages || []).map(st => (
                                                            <span key={st} className="px-2 py-0.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-lg text-xs font-black">
                                                                {st}
                                                            </span>
                                                        ))}
                                                        {(selectedEvent.targetClasses || []).map(cls => (
                                                            <span key={cls} className="px-2 py-0.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-lg text-xs font-bold">
                                                                فصل: {cls}
                                                            </span>
                                                        ))}
                                                        {(!selectedEvent.targetStages?.length && !selectedEvent.targetClasses?.length) && (
                                                            <span className="text-xs font-bold text-slate-500">متاحة لجميع المراحل والفصول 🌟</span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                                                    <span className="text-xs text-slate-400 font-bold block">قيمة الاشتراك</span>
                                                    <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                                                        {selectedEvent.priceCash} جنيه
                                                        {selectedEvent.allowPointsPayment && ` أو ${selectedEvent.pricePoints} نقطة`}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Program / Description */}
                                        <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                                            <h3 className="text-base font-black text-slate-900 dark:text-white">
                                                برنامج الفعالية والتعليمات 📋
                                            </h3>
                                            <div className="text-sm font-medium text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                                                {selectedEvent.description || 'لم يتم إضافة تفاصيل للبرنامج بعد.'}
                                            </div>
                                        </div>

                                        {/* ── PROMINENT BLUE BOOKING BUTTON ── */}
                                        <div className="pt-2">
                                            {(isParent || isStudent) ? (
                                                (selectedEvent.status !== 'upcoming' && selectedEvent.status !== 'active') ? (
                                                    <div className="w-full py-3.5 px-5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-black text-sm rounded-2xl border border-slate-200 dark:border-slate-700 text-center">
                                                        الحجز مغلق لهذه الفعالية حالياً 🔒
                                                    </div>
                                                ) : selectedEvent.bookingMode === 'offline_only' ? (
                                                    <div className="w-full py-3.5 px-5 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-black text-sm rounded-2xl border border-purple-200 dark:border-purple-800 text-center">
                                                        الحجز لهذه الرحلة متاح فقط عن طريق خادم الفصل 👤
                                                    </div>
                                                ) : isStudent && currentStudentRegistration ? (
                                                    <div className="w-full py-3.5 px-5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black text-sm rounded-2xl border border-emerald-200 dark:border-emerald-800 text-center">
                                                        {currentStudentRegistration.status === 'pending_parent_approval'
                                                            ? 'تم إرسال طلبك وهو الآن بانتظار موافقة ولي الأمر 📩'
                                                            : currentStudentRegistration.status === 'waitlist'
                                                            ? 'أنت مسجل في قائمة انتظار هذه الرحلة ⏳'
                                                            : 'أنت مسجل بالفعل في هذه الرحلة ✅'}
                                                    </div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenBookingModal(selectedEvent)}
                                                        className="w-full py-4 px-6 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:via-indigo-700 hover:to-blue-800 text-white font-black text-base sm:text-lg rounded-2xl shadow-xl shadow-blue-500/25 transition-all transform active:scale-[0.99] flex items-center justify-center gap-3 cursor-pointer border border-blue-400/30"
                                                    >
                                                        <span className="text-2xl">🎒</span>
                                                        <span>حجز الرحلة الآن</span>
                                                        <ArrowRight size={20} className="rotate-180" />
                                                    </button>
                                                )
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenAddStudentModal()}
                                                    className="w-full py-4 px-6 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:via-indigo-700 hover:to-blue-800 text-white font-black text-base sm:text-lg rounded-2xl shadow-xl shadow-blue-500/25 transition-all transform active:scale-[0.99] flex items-center justify-center gap-3 cursor-pointer border border-blue-400/30"
                                                >
                                                    <span className="text-2xl">🎒</span>
                                                    <span>إضافة مشترك للرحلة</span>
                                                    <ArrowRight size={20} className="rotate-180" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── TAB 2: PARTICIPANTS & FINANCES ── */}
                        {activeTab === 'participants' && (
                            <div className="space-y-6">
                                {/* Toolbar */}
                                <div className="bg-white dark:bg-[#1e293b] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-500/10 text-blue-600 rounded-xl">
                                            <Users size={20} />
                                        </div>
                                        <div>
                                            <h3 className="text-base font-black text-slate-900 dark:text-white">
                                                كشف المشتركين ({eventRegistrations.length})
                                            </h3>
                                            <p className="text-xs font-bold text-slate-400">
                                                متابعة السداد، موافقة ولي الأمر، وتوزيع الباصات
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        {canManageParticipants && (
                                            <>
                                                <button
                                                    onClick={handleOpenAddStudentModal}
                                                    className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                                >
                                                    <UserPlus size={16} />
                                                    <span>إضافة مخدوم يدوياً</span>
                                                </button>

                                                <button
                                                    onClick={handleExportParticipantsToExcel}
                                                    className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                                >
                                                    <FileSpreadsheet size={16} />
                                                    <span>تصدير إلى Excel 📊</span>
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {/* Participants Table */}
                                <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-right border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-50 dark:bg-[#0f172a] text-slate-500 dark:text-slate-400 font-black border-b border-slate-200 dark:border-slate-800">
                                                    <th className="p-3.5 text-center w-12">#</th>
                                                    <th className="p-3.5">اسم المخدوم</th>
                                                    <th className="p-3.5">المرحلة والفصل</th>
                                                    <th className="p-3.5">رقم ولي الأمر</th>
                                                    <th className="p-3.5 text-center">حالة السداد</th>
                                                    <th className="p-3.5 text-center">موافقة ولي الأمر</th>
                                                    <th className="p-3.5 text-center">الباص المخصص</th>
                                                    <th className="p-3.5 text-center">حضور / صعود</th>
                                                    {canManageParticipants && <th className="p-3.5 text-center w-16">إجراء</th>}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {eventRegistrations.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={canManageParticipants ? 9 : 8} className="p-12 text-center text-slate-400 font-bold">
                                                            لا يوجد مخدومين مسجلين في هذه الفعالية حتى الآن.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    eventRegistrations.map((reg, idx) => (
                                                        <tr key={reg.id || idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                                                            <td className="p-3.5 text-center font-bold text-slate-400">
                                                                {idx + 1}
                                                            </td>
                                                            <td className="p-3.5">
                                                                <div className="font-extrabold text-slate-900 dark:text-white">
                                                                    {reg.studentName}
                                                                </div>
                                                                {reg.studentCode && (
                                                                    <div className="text-[10px] font-mono text-slate-400">
                                                                        كود: {reg.studentCode}
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="p-3.5 text-slate-700 dark:text-slate-300 font-medium">
                                                                {reg.studentClass || reg.studentStage || '—'}
                                                            </td>
                                                            <td className="p-3.5" dir="ltr">
                                                                {reg.parentPhone || reg.studentPhone ? (
                                                                    <a
                                                                        href={`tel:${reg.parentPhone || reg.studentPhone}`}
                                                                        className="font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                                                                    >
                                                                        <Phone size={12} />
                                                                        {reg.parentPhone || reg.studentPhone}
                                                                    </a>
                                                                ) : '—'}
                                                            </td>

                                                            {/* Payment Status */}
                                                            <td className="p-3.5 text-center">
                                                                {canManageParticipants ? (
                                                                    <div className="flex flex-col items-center gap-1">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenPaymentModal(reg)}
                                                                            className={`px-3 py-1 rounded-xl text-xs font-black border transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                                                                                reg.paymentStatus === 'paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400' :
                                                                                reg.paymentStatus === 'deposit' ? 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-400' :
                                                                                reg.paymentStatus === 'points' ? 'bg-purple-50 text-purple-700 border-purple-300 hover:bg-purple-100 dark:bg-purple-950/40 dark:text-purple-400' :
                                                                                'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400'
                                                                            }`}
                                                                            title="انقر لتعديل المبلغ المسدد بالأرقام"
                                                                        >
                                                                            <DollarSign size={13} />
                                                                            <span>
                                                                                {reg.paymentStatus === 'paid' ? 'مدفوع بالكامل 🟢' :
                                                                                 reg.paymentStatus === 'deposit' ? `عربون: ${reg.paidAmount || 0} ج 🟡` :
                                                                                 reg.paymentStatus === 'points' ? `نقاط (${reg.pointsUsed || 0}) 🌟` : 'غير مدفوع 🔴'}
                                                                            </span>
                                                                        </button>
                                                                        {reg.paymentStatus === 'deposit' && (
                                                                            <span className="text-[10px] font-bold text-slate-400">
                                                                                متبقي: {reg.remainingAmount || 0} ج
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                                                                        reg.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' :
                                                                        reg.paymentStatus === 'deposit' ? 'bg-amber-100 text-amber-800' :
                                                                        reg.paymentStatus === 'points' ? 'bg-purple-100 text-purple-800' :
                                                                        'bg-rose-100 text-rose-800'
                                                                    }`}>
                                                                        {reg.paymentStatus === 'paid' ? 'مدفوع بالكامل' :
                                                                         reg.paymentStatus === 'deposit' ? `عربون (${reg.paidAmount} ج)` :
                                                                         reg.paymentStatus === 'points' ? 'نقاط' : 'غير مدفوع'}
                                                                    </span>
                                                                )}
                                                            </td>

                                                            {/* Parent Consent */}
                                                            <td className="p-3.5 text-center">
                                                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                                                    reg.parentConsent === 'approved' ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400' :
                                                                    reg.parentConsent === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'
                                                                }`}>
                                                                    {reg.parentConsent === 'approved' ? (
                                                                        <>
                                                                            <CheckCircle2 size={13} />
                                                                            <span>{reg.consentType === 'electronic' ? 'إلكتروني' : 'موثق'}</span>
                                                                        </>
                                                                    ) : 'في الانتظار'}
                                                                </span>
                                                            </td>

                                                            {/* Bus Allocation */}
                                                            <td className="p-3.5 text-center">
                                                                {canManageParticipants ? (
                                                                    <select
                                                                        value={reg.busId || ''}
                                                                        onChange={(e) => handleUpdateRegistrationBus(reg, e.target.value)}
                                                                        className="px-2.5 py-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                                                                    >
                                                                        <option value="">غير محدد</option>
                                                                        {(selectedEvent.buses || []).map(b => (
                                                                            <option key={b.id} value={b.id}>{b.name}</option>
                                                                        ))}
                                                                    </select>
                                                                ) : (
                                                                    <span className="font-bold text-slate-700 dark:text-slate-300">
                                                                        {reg.busName || 'لم يحدد'}
                                                                    </span>
                                                                )}
                                                            </td>

                                                            {/* Attendance */}
                                                            <td className="p-3.5 text-center">
                                                                {canManageParticipants ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleToggleAttendance(reg)}
                                                                        className={`p-1.5 rounded-xl transition cursor-pointer ${
                                                                            reg.attended 
                                                                                ? 'bg-emerald-500 text-white' 
                                                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-slate-600'
                                                                        }`}
                                                                        title={reg.attended ? 'تم الصعود والحضور' : 'انقر لتأكيد صعود الباص'}
                                                                    >
                                                                        <CheckSquare size={16} />
                                                                    </button>
                                                                ) : (
                                                                    <span>{reg.attended ? '✅' : '—'}</span>
                                                                )}
                                                            </td>

                                                            {/* Actions */}
                                                            {canManageParticipants && (
                                                                <td className="p-3.5 text-center">
                                                                    <div className="flex items-center justify-center gap-1.5">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenExcuseModal(reg)}
                                                                            className="p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 rounded-lg transition cursor-pointer"
                                                                            title="تسجيل اعتذار عن الرحلة 🛑"
                                                                        >
                                                                            <UserMinus size={15} />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleRemoveRegistration(reg)}
                                                                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                                                                            title="حذف الحجز 🗑️"
                                                                        >
                                                                            <Trash2 size={15} />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            )}
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── TAB: SERVANTS & MENTORSHIP SQUADS ── */}
                        {activeTab === 'servants_squads' && canManageParticipants && (
                            <div className="space-y-8">
                                {/* Top Stats for Servants & Squads */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-1">
                                            <UserCheck size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">خدام مؤكد حضورهم</span>
                                        </div>
                                        <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                                            {attendingServants.length} <span className="text-xs font-bold text-slate-400">خادم</span>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-rose-600 mb-1">
                                            <XCircle size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">خدام معتذرين</span>
                                        </div>
                                        <div className="text-2xl font-black text-rose-600">
                                            {apologizedServants.length} <span className="text-xs font-bold text-slate-400">خادم</span>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-amber-600 mb-1">
                                            <Clock size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">في انتظار التأكيد</span>
                                        </div>
                                        <div className="text-2xl font-black text-amber-600">
                                            {pendingServants.length} <span className="text-xs font-bold text-slate-400">خادم</span>
                                        </div>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 mb-1">
                                            <Users2 size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">مجموعات الرعاية</span>
                                        </div>
                                        <div className="text-2xl font-black text-purple-600 dark:text-purple-400">
                                            {selectedEventSquads.length} <span className="text-xs font-bold text-slate-400">مجموعة</span>
                                        </div>
                                    </div>
                                </div>

                                {/* ── PART 1: MENTORSHIP SQUADS SECTION ── */}
                                <div className="space-y-4">
                                    <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                        <div>
                                            <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <Users2 size={20} className="text-purple-600" />
                                                <span>مجموعات الرعاية والمتابعة (سرب الخدام والمخدومين)</span>
                                            </h3>
                                            <p className="text-xs font-bold text-slate-400 mt-0.5">
                                                تقسيم كل خادم أو اثنين لرعاية عدد مخصص من المخدومين طوال يوم الرحلة
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {canCreateOrEditEvent && (
                                                <button
                                                    onClick={() => handleOpenSquadModal()}
                                                    className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                                >
                                                    <Plus size={16} />
                                                    <span>+ إنشاء مجموعة رعاية جديدة</span>
                                                </button>
                                            )}

                                            <button
                                                onClick={handleExportSquadsToExcel}
                                                className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                            >
                                                <FileSpreadsheet size={16} />
                                                <span>تصدير المجموعات إلى Excel 📊</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Squads Cards Grid */}
                                    {selectedEventSquads.length === 0 ? (
                                        <div className="p-12 text-center bg-white dark:bg-[#1e293b] rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
                                            <div className="w-14 h-14 rounded-2xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 flex items-center justify-center mx-auto text-2xl">
                                                👥
                                            </div>
                                            <h4 className="text-base font-black text-slate-800 dark:text-slate-200">
                                                لم يتم إنشاء مجموعات رعاية بعد لهذه الرحلة
                                            </h4>
                                            <p className="text-xs text-slate-400 max-w-md mx-auto">
                                                يمكنك تقسيم المخدومين إلى مجموعات صغيرة وتعيين خادم أو اثنين مشرفين لكل مجموعة لمتابعة حضورهم وسلامتهم.
                                            </p>
                                            {canCreateOrEditEvent && (
                                                <button
                                                    onClick={() => handleOpenSquadModal()}
                                                    className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow transition cursor-pointer"
                                                >
                                                    + إنشاء أول مجموعة
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                            {selectedEventSquads.map((sq) => {
                                                const assignedStudents = eventRegistrations.filter(r => (sq.studentIds || []).includes(r.studentId));

                                                return (
                                                    <div
                                                        key={sq.id}
                                                        className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-6 space-y-5 flex flex-col justify-between"
                                                    >
                                                        <div className="space-y-4">
                                                            {/* Top Squad Bar */}
                                                            <div className="flex items-start justify-between">
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center font-black text-sm">
                                                                            👥
                                                                        </div>
                                                                        <h4 className="text-base font-black text-slate-900 dark:text-white">
                                                                            {sq.name}
                                                                        </h4>
                                                                    </div>
                                                                    {sq.notes && (
                                                                        <p className="text-xs text-slate-400 font-medium mt-1">
                                                                            {sq.notes}
                                                                        </p>
                                                                    )}
                                                                </div>

                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="px-3 py-1 bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 rounded-full text-xs font-black border border-purple-200 dark:border-purple-800">
                                                                        {assignedStudents.length} مخدومين
                                                                    </span>
                                                                    {canCreateOrEditEvent && (
                                                                        <>
                                                                            <button
                                                                                onClick={() => handleOpenSquadModal(sq)}
                                                                                className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                                                                                title="تعديل المجموعة"
                                                                            >
                                                                                <Edit2 size={15} />
                                                                            </button>
                                                                            <button
                                                                                onClick={() => handleDeleteSquad(sq.id, sq.name)}
                                                                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                                                                                title="حذف المجموعة"
                                                                            >
                                                                                <Trash2 size={15} />
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Supervisors (1 or 2 Servants) */}
                                                            <div className="space-y-2">
                                                                <span className="text-[11px] font-black text-slate-400 block uppercase">
                                                                    الخدام المشرفون على المجموعة ({sq.supervisors?.length || 0}):
                                                                </span>
                                                                {(!sq.supervisors || sq.supervisors.length === 0) ? (
                                                                    <div className="p-3 bg-slate-50 dark:bg-[#0f172a] rounded-xl text-xs font-bold text-slate-400 text-center">
                                                                        لم يتم تعيين خدام مشرفين لهذه المجموعة بعد.
                                                                    </div>
                                                                ) : (
                                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                                        {sq.supervisors.map(srv => (
                                                                            <div
                                                                                key={srv.id}
                                                                                className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                                                                            >
                                                                                <div className="flex items-center gap-2.5 min-w-0">
                                                                                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-black shrink-0 overflow-hidden">
                                                                                        {srv.photoUrl ? (
                                                                                            <img src={srv.photoUrl} alt={srv.name} className="w-full h-full object-cover" />
                                                                                        ) : (
                                                                                            (srv.name || 'خ')[0]
                                                                                        )}
                                                                                    </div>
                                                                                    <div className="min-w-0">
                                                                                        <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                                                            {srv.name}
                                                                                        </div>
                                                                                        <div className="text-[10px] font-bold text-slate-400 truncate">
                                                                                            {srv.role || 'خادم'}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>

                                                                                {srv.phone && (
                                                                                    <a
                                                                                        href={`tel:${srv.phone}`}
                                                                                        className="p-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 rounded-xl transition shrink-0"
                                                                                        title={`اتصال هاتفي بـ ${srv.name}`}
                                                                                    >
                                                                                        <PhoneCall size={14} />
                                                                                    </a>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Students List in Squad */}
                                                            <div className="space-y-2">
                                                                <span className="text-[11px] font-black text-slate-400 block uppercase">
                                                                    المخدومون في هذه المجموعة:
                                                                </span>
                                                                {assignedStudents.length === 0 ? (
                                                                    <div className="p-3 bg-slate-50 dark:bg-[#0f172a] rounded-xl text-xs font-bold text-slate-400 text-center">
                                                                        لا يوجد مخدومين مخصصين لهذه المجموعة حتى الآن.
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                                                                        {assignedStudents.map(st => (
                                                                            <span
                                                                                key={st.id}
                                                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold"
                                                                            >
                                                                                <span>{st.studentName}</span>
                                                                                <span className="text-[10px] font-mono text-slate-400">({st.studentClass || st.studentStage || ''})</span>
                                                                            </span>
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
                                </div>

                                {/* ── PART 2: SERVANTS ATTENDANCE ROSTER ── */}
                                <div className="space-y-4">
                                    <div className="bg-white dark:bg-[#1e293b] p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                        <div>
                                            <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <UserCheck size={20} className="text-blue-600" />
                                                <span>كشف حضور واعتذار الخدام ({selectedEventServants.length})</span>
                                            </h3>
                                            <p className="text-xs font-bold text-slate-400 mt-0.5">
                                                سجل استجابة وتأكيدات مشاركة الخدام وملاحظاتهم
                                            </p>
                                        </div>

                                        <button
                                            onClick={handleExportServantsToExcel}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                        >
                                            <FileSpreadsheet size={16} />
                                            <span>تصدير كشف الخدام إلى Excel 📊</span>
                                        </button>
                                    </div>

                                    {/* Servants Table */}
                                    <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-right border-collapse text-xs">
                                                <thead>
                                                    <tr className="bg-slate-50 dark:bg-[#0f172a] text-slate-500 dark:text-slate-400 font-black border-b border-slate-200 dark:border-slate-800">
                                                        <th className="p-3.5 text-center w-12">#</th>
                                                        <th className="p-3.5">اسم الخادم</th>
                                                        <th className="p-3.5">الدور / المسؤولية</th>
                                                        <th className="p-3.5">المرحلة / الفصل</th>
                                                        <th className="p-3.5">رقم الهاتف</th>
                                                        <th className="p-3.5 text-center">موقف المشاركة</th>
                                                        <th className="p-3.5">ملاحظات</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {selectedEventServants.length === 0 ? (
                                                        <tr>
                                                            <td colSpan={7} className="p-12 text-center text-slate-400 font-bold">
                                                                لم يسجل أي خادم موقفه من الرحلة حتى الآن.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        selectedEventServants.map((srv, idx) => (
                                                            <tr key={srv.id || idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                                                                <td className="p-3.5 text-center font-bold text-slate-400">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="p-3.5">
                                                                    <div className="font-extrabold text-slate-900 dark:text-white">
                                                                        {srv.servantName}
                                                                    </div>
                                                                </td>
                                                                <td className="p-3.5 text-slate-600 dark:text-slate-300 font-medium">
                                                                    {srv.servantRole || 'خادم'}
                                                                </td>
                                                                <td className="p-3.5 text-slate-600 dark:text-slate-300 font-medium">
                                                                    {srv.assignedClass || srv.assignedStage || '—'}
                                                                </td>
                                                                <td className="p-3.5" dir="ltr">
                                                                    {srv.servantPhone ? (
                                                                        <a
                                                                            href={`tel:${srv.servantPhone}`}
                                                                            className="font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                                                                        >
                                                                            <Phone size={12} />
                                                                            {srv.servantPhone}
                                                                        </a>
                                                                    ) : '—'}
                                                                </td>
                                                                <td className="p-3.5 text-center">
                                                                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                                                                        srv.rsvpStatus === 'attending' ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' :
                                                                        srv.rsvpStatus === 'apologized' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700'
                                                                    }`}>
                                                                        {srv.rsvpStatus === 'attending' ? 'مشارك بالرحلة ✅' :
                                                                         srv.rsvpStatus === 'apologized' ? 'معتذر عن الحضور ❌' : 'في الانتظار ⏳'}
                                                                    </span>
                                                                </td>
                                                                <td className="p-3.5 text-slate-500 font-medium">
                                                                    {srv.notes || '—'}
                                                                </td>
                                                            </tr>
                                                        ))
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── TAB: WAITLIST (قائمة الانتظار) ── */}
                        {activeTab === 'waitlist' && canManageParticipants && (
                            <div className="space-y-6">
                                {/* Top Stats for Waitlist */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-amber-600 mb-1">
                                            <Clock size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">في قائمة الانتظار</span>
                                        </div>
                                        <div className="text-2xl font-black text-amber-600">
                                            {eventWaitlist.length} <span className="text-xs font-bold text-slate-400">مخدوم</span>
                                        </div>
                                        <span className="text-[11px] font-bold text-slate-400">الأسبقية حسب وقت التسجيل (FIFO)</span>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 mb-1">
                                            <Users size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">المحجوز الفعلي</span>
                                        </div>
                                        <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
                                            {eventRegistrations.length} <span className="text-xs font-bold text-slate-400">/ {selectedEvent.capacity || 0}</span>
                                        </div>
                                        <span className="text-[11px] font-bold text-emerald-600">
                                            {eventRegistrations.length >= (selectedEvent.capacity || 0) ? 'المقاعد مكتملة تماماً' : `متبقي ${Math.max((selectedEvent.capacity || 0) - eventRegistrations.length, 0)} مقعد`}
                                        </span>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 mb-1">
                                            <Shield size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">طريقة الحجز</span>
                                        </div>
                                        <div className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">
                                            {selectedEvent.bookingMode === 'offline_only' ? 'أوفلاين (خدام فقط)' : 'أونلاين (متاح للجميع)'}
                                        </div>
                                        <span className="text-[11px] font-bold text-slate-400">
                                            {selectedEvent.bookingMode === 'offline_only' ? 'عن طريق خادم الفصل' : 'متاح عبر البوابة'}
                                        </span>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-1">
                                            <CheckCircle2 size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">حالة قائمة الانتظار</span>
                                        </div>
                                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                                            {selectedEvent.allowWaitlist !== false ? 'مفعلة وتستقبل طلبات' : 'معطلة'}
                                        </div>
                                        <span className="text-[11px] font-bold text-slate-400">استبدال فوري عند الاعتذار</span>
                                    </div>
                                </div>

                                {/* Waitlist Controls Toolbar */}
                                <div className="bg-white dark:bg-[#1e293b] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                                    <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-3">
                                        <div className="relative flex-1 max-w-sm">
                                            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                                            <input
                                                type="text"
                                                value={waitlistSearchTerm}
                                                onChange={(e) => setWaitlistSearchTerm(e.target.value)}
                                                placeholder="بحث في قائمة الانتظار (اسم، كود، فصل)..."
                                                className="w-full pl-4 pr-10 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-500"
                                            />
                                        </div>
                                        <span className="text-xs font-bold text-slate-500">
                                            العدد في الانتظار: {filteredEventWaitlist.length}
                                        </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            onClick={() => {
                                                setStudentSearchTerm('');
                                                setSelectedStudentToAdd(null);
                                                setAddStudentForm({
                                                    registrationType: 'waitlist',
                                                    paymentStatus: 'unpaid',
                                                    paidAmount: 0,
                                                    remainingAmount: selectedEvent.priceCash || 0,
                                                    pointsUsed: 0,
                                                    parentConsent: 'approved',
                                                    consentType: 'manual',
                                                    busId: '',
                                                    notes: '',
                                                    emergencyPhone: ''
                                                });
                                                setIsAddStudentModalOpen(true);
                                            }}
                                            className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-black rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Plus size={16} />
                                            <span>+ إضافة لقائمة الانتظار</span>
                                        </button>

                                        <button
                                            onClick={handleExportWaitlistToExcel}
                                            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <FileSpreadsheet size={16} />
                                            <span>تصدير Excel 📊</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Waitlist Table */}
                                <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-right border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-50 dark:bg-[#0f172a] text-slate-500 dark:text-slate-400 font-black border-b border-slate-200 dark:border-slate-800">
                                                    <th className="p-3.5 text-center w-16">ترتيب الدور</th>
                                                    <th className="p-3.5">اسم المخدوم</th>
                                                    <th className="p-3.5">المرحلة / الفصل</th>
                                                    <th className="p-3.5">هاتف ولي الأمر</th>
                                                    <th className="p-3.5">تاريخ ووقت الطلب</th>
                                                    <th className="p-3.5">ملاحظات</th>
                                                    <th className="p-3.5 text-center">إجراءات</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {filteredEventWaitlist.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={7} className="p-12 text-center text-slate-400 font-bold">
                                                            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center mx-auto mb-2 text-xl">
                                                                ⏳
                                                            </div>
                                                            {waitlistSearchTerm ? 'لا توجد نتائج تطابق بحثك.' : 'لا يوجد مخدومين في قائمة الانتظار حالياً.'}
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    filteredEventWaitlist.map((reg, idx) => (
                                                        <tr key={reg.id || idx} className="hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition">
                                                            {/* Waitlist Order Badge */}
                                                            <td className="p-3.5 text-center">
                                                                <span className="w-8 h-8 rounded-full bg-amber-500 text-white font-black text-xs inline-flex items-center justify-center shadow-sm">
                                                                    #{idx + 1}
                                                                </span>
                                                            </td>

                                                            {/* Student Name */}
                                                            <td className="p-3.5">
                                                                <div className="font-extrabold text-slate-900 dark:text-white">
                                                                    {reg.studentName}
                                                                </div>
                                                                {reg.studentCode && (
                                                                    <div className="text-[10px] font-mono text-slate-400">
                                                                        كود: #{reg.studentCode}
                                                                    </div>
                                                                )}
                                                            </td>

                                                            {/* Class / Grade */}
                                                            <td className="p-3.5 text-slate-600 dark:text-slate-300 font-medium">
                                                                {reg.studentClass || reg.studentStage || '—'}
                                                            </td>

                                                            {/* Parent Phone */}
                                                            <td className="p-3.5" dir="ltr">
                                                                {reg.parentPhone || reg.studentPhone ? (
                                                                    <a
                                                                        href={`tel:${reg.parentPhone || reg.studentPhone}`}
                                                                        className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                                                                    >
                                                                        <PhoneCall size={12} />
                                                                        <span>{reg.parentPhone || reg.studentPhone}</span>
                                                                    </a>
                                                                ) : '—'}
                                                            </td>

                                                            {/* Registered Timestamp */}
                                                            <td className="p-3.5 text-slate-500 font-medium">
                                                                {reg.registeredAt ? new Date(reg.registeredAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                                                            </td>

                                                            {/* Notes */}
                                                            <td className="p-3.5 text-slate-500 font-medium max-w-xs truncate">
                                                                {reg.notes || '—'}
                                                            </td>

                                                            {/* Actions */}
                                                            <td className="p-3.5 text-center">
                                                                <div className="flex items-center justify-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenPromoteModal(reg)}
                                                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm flex items-center gap-1 transition cursor-pointer"
                                                                        title="ترقية لحجز مؤكد مع اختيار الباص"
                                                                    >
                                                                        <CheckCircle2 size={14} />
                                                                        <span>ترقية لحجز مؤكد 🟢</span>
                                                                    </button>

                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleRemoveRegistration(reg)}
                                                                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                                                                        title="حذف من قائمة الانتظار"
                                                                    >
                                                                        <Trash2 size={15} />
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── TAB: CANCELLATIONS & REFUNDS (قائمة الاعتذارات والمستردات) ── */}
                        {activeTab === 'cancellations' && canManageParticipants && (
                            <div className="space-y-6">
                                {/* Top Stats for Cancellations */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-rose-600 mb-1">
                                            <UserMinus size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">إجمالي المعتذرين</span>
                                        </div>
                                        <div className="text-2xl font-black text-rose-600">
                                            {eventCancellations.length} <span className="text-xs font-bold text-slate-400">مخدوم</span>
                                        </div>
                                        <span className="text-[11px] font-bold text-slate-400">تم تسجيل اعتذارهم عن الحضور</span>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-amber-600 mb-1">
                                            <DollarSign size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">مبالغ مستحقة للاسترداد كاش</span>
                                        </div>
                                        <div className="text-2xl font-black text-amber-600">
                                            {eventCancellations.filter(r => r.refundStatus === 'pending').reduce((sum, r) => sum + (Number(r.refundAmount || r.paidAmount) || 0), 0)} <span className="text-xs font-bold text-slate-400">ج.م</span>
                                        </div>
                                        <span className="text-[11px] font-bold text-amber-700">بانتظار تسليمها للأهالي</span>
                                    </div>

                                    <div className="bg-white dark:bg-[#1e293b] p-4.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                        <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 mb-1">
                                            <Star size={18} />
                                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">نقاط مستحقة للاسترداد</span>
                                        </div>
                                        <div className="text-2xl font-black text-purple-600 dark:text-purple-400">
                                            {eventCancellations.filter(r => r.pointsRefundStatus === 'pending').reduce((sum, r) => sum + (Number(r.pointsRefundAmount || r.pointsUsed) || 0), 0)} <span className="text-xs font-bold text-slate-400">نقطة</span>
                                        </div>
                                        <span className="text-[11px] font-bold text-purple-600">يمكن استرجاعها لرصيد الطالب</span>
                                    </div>
                                </div>

                                {/* Cancellations Toolbar */}
                                <div className="bg-white dark:bg-[#1e293b] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-4">
                                    <div>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                            <UserMinus size={20} className="text-rose-500" />
                                            <span>كشف المشتركين المعتذرين والمستحقات المالية ({eventCancellations.length})</span>
                                        </h3>
                                        <p className="text-xs font-bold text-slate-400 mt-0.5">
                                            متابعة تسليم المبالغ المستردة واسترجاع النقاط وإعادة تفعيل الحجوزات
                                        </p>
                                    </div>

                                    <button
                                        onClick={handleExportCancellationsToExcel}
                                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <FileSpreadsheet size={16} />
                                        <span>تصدير Excel 📊</span>
                                    </button>
                                </div>

                                {/* Cancellations Table */}
                                <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-right border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-50 dark:bg-[#0f172a] text-slate-500 dark:text-slate-400 font-black border-b border-slate-200 dark:border-slate-800">
                                                    <th className="p-3.5 text-center w-12">#</th>
                                                    <th className="p-3.5">اسم المخدوم</th>
                                                    <th className="p-3.5">المرحلة والفصل</th>
                                                    <th className="p-3.5">سبب الاعتذار</th>
                                                    <th className="p-3.5">تاريخ الاعتذار</th>
                                                    <th className="p-3.5 text-center">المبلغ المسدد</th>
                                                    <th className="p-3.5 text-center">حالة استرداد الكاش</th>
                                                    <th className="p-3.5 text-center">استرداد النقاط</th>
                                                    <th className="p-3.5 text-center">إجراءات</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {eventCancellations.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={9} className="p-12 text-center text-slate-400 font-bold">
                                                            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center mx-auto mb-2 text-xl">
                                                                🎉
                                                            </div>
                                                            لا يوجد أي اعتذارات مسجلة لهذه الفعالية.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    eventCancellations.map((reg, idx) => {
                                                        const paid = Number(reg.refundAmount !== undefined ? reg.refundAmount : reg.paidAmount) || 0;
                                                        const pts = Number(reg.pointsRefundAmount !== undefined ? reg.pointsRefundAmount : reg.pointsUsed) || 0;

                                                        return (
                                                            <tr key={reg.id || idx} className="hover:bg-rose-50/30 dark:hover:bg-rose-950/20 transition">
                                                                <td className="p-3.5 text-center font-bold text-slate-400">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="p-3.5">
                                                                    <div className="font-extrabold text-slate-900 dark:text-white">
                                                                        {reg.studentName}
                                                                    </div>
                                                                    {reg.studentCode && (
                                                                        <div className="text-[10px] font-mono text-slate-400">
                                                                            كود: #{reg.studentCode}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="p-3.5 text-slate-700 dark:text-slate-300 font-medium">
                                                                    {reg.studentClass || reg.studentStage || '—'}
                                                                </td>
                                                                <td className="p-3.5 text-rose-600 dark:text-rose-400 font-bold max-w-xs truncate">
                                                                    {reg.cancellationReason || 'اعتذار عن الحضور'}
                                                                </td>
                                                                <td className="p-3.5 text-slate-500 font-medium">
                                                                    {reg.cancelledAt ? new Date(reg.cancelledAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                                                                </td>
                                                                <td className="p-3.5 text-center font-black text-slate-800 dark:text-slate-100">
                                                                    {paid > 0 ? `${paid} ج` : '—'}
                                                                </td>
                                                                <td className="p-3.5 text-center">
                                                                    {paid > 0 ? (
                                                                        reg.refundStatus === 'refunded' ? (
                                                                            <span className="px-2.5 py-1 bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 rounded-full text-[11px] font-black inline-flex items-center gap-1">
                                                                                <CheckCircle2 size={13} />
                                                                                <span>تم رد المبلغ 🟢</span>
                                                                            </span>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleMarkCashRefunded(reg)}
                                                                                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[11px] font-black shadow-sm transition flex items-center gap-1 mx-auto cursor-pointer"
                                                                            >
                                                                                <Banknote size={13} />
                                                                                <span>تسليم المبلغ كاش 💰</span>
                                                                            </button>
                                                                        )
                                                                    ) : (
                                                                        <span className="text-slate-400 font-bold">لا يوجد مبالغ</span>
                                                                    )}
                                                                </td>
                                                                <td className="p-3.5 text-center">
                                                                    {pts > 0 ? (
                                                                        reg.pointsRefundStatus === 'refunded' ? (
                                                                            <span className="px-2.5 py-1 bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-400 rounded-full text-[11px] font-black inline-flex items-center gap-1">
                                                                                <CheckCircle2 size={13} />
                                                                                <span>تم استرجاع {pts} نقطة</span>
                                                                            </span>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleRefundPointsToStudent(reg)}
                                                                                className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[11px] font-black shadow-sm transition flex items-center gap-1 mx-auto cursor-pointer"
                                                                            >
                                                                                <RotateCcw size={13} />
                                                                                <span>استرجاع {pts} نقطة 🌟</span>
                                                                            </button>
                                                                        )
                                                                    ) : (
                                                                        <span className="text-slate-400 font-bold">—</span>
                                                                    )}
                                                                </td>
                                                                <td className="p-3.5 text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleRestoreRegistration(reg)}
                                                                        className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-xl text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1"
                                                                        title="إعادة تفعيل حجز المخدوم"
                                                                    >
                                                                        <RotateCcw size={13} />
                                                                        <span>إعادة تفعيل ↩️</span>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── TAB: BUS ALLOCATION & MANAGEMENT (توزيع وإدارة الباصات) ── */}
                        {activeTab === 'buses' && canManageParticipants && (
                            <div className="space-y-8">
                                {/* Header & Add Bus Button */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#1e293b] p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                                    <div>
                                        <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                                            <Bus size={22} className="text-blue-600" />
                                            <span>إدارة وتسكين الباصات ({selectedEvent.buses?.length || 0} باص)</span>
                                        </h3>
                                        <p className="text-xs font-bold text-slate-400 mt-0.5">
                                            تحديد سعة كل باص، المشرف المسؤول ورقم هاتفه، وتسكين ونقل الركاب
                                        </p>
                                    </div>

                                    {canCreateOrEditEvent && (
                                        <button
                                            type="button"
                                            onClick={() => handleOpenBusModal()}
                                            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-black rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer shrink-0"
                                        >
                                            <Plus size={16} />
                                            <span>+ إضافة باص جديد للرحلة</span>
                                        </button>
                                    )}
                                </div>

                                {/* Bus Cards Grid */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {(selectedEvent.buses || []).map((bus, busIdx) => {
                                        const busPassengers = eventRegistrations.filter(r => r.busId === bus.id);
                                        const busCapacity = Number(bus.capacity) || 50;
                                        const busOccupancy = busCapacity > 0 ? Math.min(Math.round((busPassengers.length / busCapacity) * 100), 100) : 0;

                                        return (
                                            <div
                                                key={bus.id || busIdx}
                                                className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-6 space-y-5 flex flex-col justify-between"
                                            >
                                                <div className="space-y-4">
                                                    <div className="flex items-start justify-between">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-xl shadow-md">
                                                                🚌
                                                            </div>
                                                            <div>
                                                                <h4 className="text-lg font-black text-slate-900 dark:text-white">
                                                                    {bus.name}
                                                                </h4>
                                                                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                                                    <span>المشرف:</span>
                                                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                                                        {bus.supervisorName || 'لم يُحدد'}
                                                                    </span>
                                                                    {bus.supervisorPhone && (
                                                                        <a
                                                                            href={`tel:${bus.supervisorPhone}`}
                                                                            className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 font-mono font-bold mr-1"
                                                                            dir="ltr"
                                                                        >
                                                                            <PhoneCall size={12} />
                                                                            <span>{bus.supervisorPhone}</span>
                                                                        </a>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="text-left">
                                                            <span className="text-xs font-bold text-slate-400 block">السعة</span>
                                                            <span className="text-base font-black text-slate-800 dark:text-slate-100">
                                                                {busPassengers.length} / {busCapacity}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {/* Occupancy Bar */}
                                                    <div className="space-y-1">
                                                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                                                            <div
                                                                className={`h-full rounded-full transition-all duration-500 ${
                                                                    busOccupancy >= 100 ? 'bg-red-500' :
                                                                    busOccupancy >= 80 ? 'bg-amber-500' : 'bg-emerald-500'
                                                                }`}
                                                                style={{ width: `${busOccupancy}%` }}
                                                            />
                                                        </div>
                                                        <div className="flex justify-between text-[11px] font-bold text-slate-400">
                                                            <span>نسبة الامتلاء {busOccupancy}%</span>
                                                            <span className={busPassengers.length > busCapacity ? 'text-rose-500 font-bold' : ''}>
                                                                {busPassengers.length > busCapacity
                                                                    ? `⚠️ زيادة ${busPassengers.length - busCapacity} ركاب!`
                                                                    : `المقاعد المتبقية: ${Math.max(busCapacity - busPassengers.length, 0)}`}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Actions Toolbar for this Bus */}
                                                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedBusForPrint(bus);
                                                            setIsPrintModalOpen(true);
                                                        }}
                                                        className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
                                                    >
                                                        <Printer size={15} />
                                                        <span>طباعة الكشف 🖨️</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleExportBusToExcel(bus)}
                                                        className="p-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 rounded-xl transition cursor-pointer"
                                                        title="تصدير كشف الباص إلى Excel"
                                                    >
                                                        <FileSpreadsheet size={16} />
                                                    </button>

                                                    {canCreateOrEditEvent && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenBusModal(bus, busIdx)}
                                                                className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl transition cursor-pointer"
                                                                title="تعديل سعة ومسؤول الباص ✏️"
                                                            >
                                                                <Edit2 size={16} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteBus(bus.id, bus.name)}
                                                                className="p-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 rounded-xl transition cursor-pointer"
                                                                title="حذف الباص 🗑️"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* ── SEAT ALLOCATION MATRIX (تسكين الركاب غير الموزعين وركاب كل باص) ── */}
                                <div className="space-y-6">
                                    {/* 1. Unassigned Passengers Section */}
                                    {(() => {
                                        const unassignedRegs = eventRegistrations.filter(r => !r.busId || r.busId === 'unassigned');
                                        return (
                                            <div className="bg-white dark:bg-[#1e293b] rounded-3xl border border-amber-200/80 dark:border-amber-900/40 shadow-sm p-5 space-y-4">
                                                <div className="flex items-center justify-between">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                                                            ⚠️
                                                        </div>
                                                        <div>
                                                            <h4 className="text-sm font-black text-slate-900 dark:text-white">
                                                                مشتركون مؤكدون بانتظار التسكين بالباصات ({unassignedRegs.length})
                                                            </h4>
                                                            <p className="text-[11px] font-bold text-slate-400">
                                                                اختر الباص لتسكين المخدوم مباشرة
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>

                                                {unassignedRegs.length === 0 ? (
                                                    <div className="text-center py-4 text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl">
                                                        ✨ جميع المشتركين المؤكدين مسكنون في الباصات بنجاح!
                                                    </div>
                                                ) : (
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {unassignedRegs.map(r => (
                                                            <div key={r.id} className="p-3 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                                                <div>
                                                                    <div className="font-extrabold text-xs text-slate-900 dark:text-white">
                                                                        {r.studentName}
                                                                    </div>
                                                                    <div className="text-[10px] font-bold text-slate-400">
                                                                        {r.studentClass || r.studentStage || '—'}
                                                                    </div>
                                                                </div>

                                                                <select
                                                                    value=""
                                                                    onChange={(e) => handleAssignStudentToBus(r, e.target.value)}
                                                                    className="px-2.5 py-1.5 bg-blue-600 text-white rounded-xl text-xs font-bold focus:outline-none cursor-pointer"
                                                                >
                                                                    <option value="" disabled>تسكين في باص...</option>
                                                                    {(selectedEvent.buses || []).map(b => (
                                                                        <option key={b.id} value={b.id}>{b.name}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* 2. Passengers per bus expandable lists */}
                                    <div className="space-y-4">
                                        <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                            <Users size={18} className="text-blue-600" />
                                            <span>كشوف ركاب الباصات وإمكانية النقل والتبديل</span>
                                        </h4>

                                        <div className="grid grid-cols-1 gap-4">
                                            {(selectedEvent.buses || []).map((b) => {
                                                const passengers = eventRegistrations.filter(r => r.busId === b.id);
                                                return (
                                                    <div key={b.id} className="bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-5 space-y-3">
                                                        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                                                            <div className="flex items-center gap-2.5">
                                                                <span className="text-lg">🚌</span>
                                                                <span className="font-black text-sm text-slate-900 dark:text-white">
                                                                    {b.name} ({passengers.length} راكب)
                                                                </span>
                                                                {b.supervisorName && (
                                                                    <span className="text-xs text-slate-500 font-bold mr-2">
                                                                        (المشرف: {b.supervisorName})
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {passengers.length === 0 ? (
                                                            <div className="text-center py-4 text-xs font-bold text-slate-400">
                                                                لا يوجد ركاب مسكنون في هذا الباص حتى الآن.
                                                            </div>
                                                        ) : (
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                                                {passengers.map((p, pIdx) => (
                                                                    <div key={p.id || pIdx} className="p-2.5 bg-slate-50 dark:bg-[#0f172a] rounded-xl border border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2">
                                                                        <div className="flex items-center gap-2 truncate">
                                                                            <span className="text-xs font-bold text-slate-400 shrink-0">#{pIdx + 1}</span>
                                                                            <div className="truncate">
                                                                                <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                                                    {p.studentName}
                                                                                </div>
                                                                                <div className="text-[10px] text-slate-400 font-bold truncate">
                                                                                    {p.studentClass || p.studentStage || '—'}
                                                                                </div>
                                                                            </div>
                                                                        </div>

                                                                        <div className="flex items-center gap-1 shrink-0">
                                                                            <select
                                                                                value={p.busId || ''}
                                                                                onChange={(e) => handleAssignStudentToBus(p, e.target.value)}
                                                                                className="px-2 py-1 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                                                                title="نقل لباص آخر"
                                                                            >
                                                                                <option value="">إلغاء التسكين</option>
                                                                                {(selectedEvent.buses || []).map(targetBus => (
                                                                                    <option key={targetBus.id} value={targetBus.id}>
                                                                                        {targetBus.name}
                                                                                    </option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: CREATE / EDIT EVENT ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isCreateModalOpen && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800">
                            {/* Header */}
                            <div className="px-6 py-4.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between shrink-0">
                                <div className="flex items-center gap-2.5">
                                    <Bus size={22} />
                                    <h3 className="text-lg font-black">
                                        {editingEvent ? 'تعديل بيانات الفعالية / الرحلة' : 'إنشاء فعالية / رحلة جديدة'}
                                    </h3>
                                </div>
                                <button
                                    onClick={() => setIsCreateModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            {/* Form Content */}
                            <form onSubmit={handleSaveEvent} className="p-6 overflow-y-auto space-y-5 flex-1">
                                {/* Basic Info */}
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                            اسم الفعالية / الرحلة *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={eventFormData.title}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, title: e.target.value }))}
                                            placeholder="مثال: رحلة دير الشهيد مارمينا العجائبي وكينج مريوط"
                                            className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                المكان والوجهة *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                value={eventFormData.destination}
                                                onChange={(e) => setEventFormData(prev => ({ ...prev, destination: e.target.value }))}
                                                placeholder="مثال: دير مارمينا - كينج مريوط"
                                                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                رابط الموقع على Google Maps (اختياري)
                                            </label>
                                            <input
                                                type="url"
                                                value={eventFormData.locationMapUrl}
                                                onChange={(e) => setEventFormData(prev => ({ ...prev, locationMapUrl: e.target.value }))}
                                                placeholder="https://maps.app.goo.gl/..."
                                                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Poster Upload */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        صورة البوستر الإعلاني
                                    </label>
                                    <div className="flex items-center gap-4">
                                        {eventFormData.posterUrl ? (
                                            <div className="relative w-24 h-24 rounded-2xl overflow-hidden border-2 border-blue-500 shadow-sm shrink-0">
                                                <img src={eventFormData.posterUrl} alt="بوستر" className="w-full h-full object-cover" />
                                                <button
                                                    type="button"
                                                    onClick={() => setEventFormData(prev => ({ ...prev, posterUrl: '' }))}
                                                    className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded-full cursor-pointer"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ) : null}

                                        <label className="flex-1 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 rounded-2xl p-4 text-center cursor-pointer transition">
                                            <ImageIcon size={24} className="mx-auto text-slate-400 mb-1" />
                                            <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                                                {imageUploading ? 'جاري ضغط ومعالجة الصورة...' : 'انقر لرفع صورة بوستر الرحلة'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                onChange={handlePosterUpload}
                                                className="hidden"
                                                disabled={imageUploading}
                                            />
                                        </label>
                                    </div>
                                </div>

                                {/* Multi-day / Single day Trip Selector */}
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                                                نوع وفترة الرحلة *
                                            </span>
                                            <span className="text-[11px] text-slate-400 font-medium">
                                                حدد ما إذا كانت الرحلة يوم واحد أو معسكر لعدة أيام
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-2 bg-white dark:bg-[#1e293b] p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                            <button
                                                type="button"
                                                onClick={() => setEventFormData(prev => ({ ...prev, isMultiDay: false, endDate: prev.startDate }))}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                                    !eventFormData.isMultiDay
                                                        ? 'bg-blue-600 text-white shadow-sm'
                                                        : 'text-slate-600 dark:text-slate-400'
                                                }`}
                                            >
                                                يوم واحد ☀️
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEventFormData(prev => ({ ...prev, isMultiDay: true }))}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                                    eventFormData.isMultiDay
                                                        ? 'bg-blue-600 text-white shadow-sm'
                                                        : 'text-slate-600 dark:text-slate-400'
                                                }`}
                                            >
                                                عدة أيام / معسكر 🏕️
                                            </button>
                                        </div>
                                    </div>

                                    {/* Dates */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                                        <div>
                                            <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                                                {eventFormData.isMultiDay ? 'تاريخ بداية الرحلة / الانطلاق *' : 'تاريخ الرحلة *'}
                                            </label>
                                            <input
                                                type="date"
                                                required
                                                value={eventFormData.startDate}
                                                onChange={(e) => setEventFormData(prev => ({ 
                                                    ...prev, 
                                                    startDate: e.target.value,
                                                    endDate: !prev.isMultiDay ? e.target.value : (prev.endDate || e.target.value)
                                                }))}
                                                className="w-full px-3 py-2 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            />
                                        </div>

                                        {eventFormData.isMultiDay && (
                                            <div>
                                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                                                    تاريخ نهاية الرحلة / العودة *
                                                </label>
                                                <input
                                                    type="date"
                                                    required
                                                    min={eventFormData.startDate}
                                                    value={eventFormData.endDate}
                                                    onChange={(e) => setEventFormData(prev => ({ ...prev, endDate: e.target.value }))}
                                                    className="w-full px-3 py-2 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Times */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            موعد التجمع *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={eventFormData.gatheringTime}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, gatheringTime: e.target.value }))}
                                            placeholder="06:30 ص"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            موعد التحرك
                                        </label>
                                        <input
                                            type="text"
                                            value={eventFormData.departureTime}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, departureTime: e.target.value }))}
                                            placeholder="07:00 ص"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            موعد العودة
                                        </label>
                                        <input
                                            type="text"
                                            value={eventFormData.returnTime}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, returnTime: e.target.value }))}
                                            placeholder="09:00 م"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>
                                </div>

                                {/* Gathering Location & Status */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                            مكان التجمع
                                        </label>
                                        <input
                                            type="text"
                                            value={eventFormData.gatheringLocation}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, gatheringLocation: e.target.value }))}
                                            placeholder="فناء الكنيسة الرئيسي"
                                            className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                            حالة الفعالية
                                        </label>
                                        <select
                                            value={eventFormData.status}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, status: e.target.value }))}
                                            className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        >
                                            <option value="upcoming">قادمة ⏳</option>
                                            <option value="active">جارية الآن 🚀</option>
                                            <option value="completed">منتهية ✅</option>
                                            <option value="closed">الحجز مغلق 🔒</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Capacity & Pricing */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800">
                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            سعة المقاعد الكلية *
                                        </label>
                                        <input
                                            type="number"
                                            required
                                            min="1"
                                            value={eventFormData.capacity}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, capacity: e.target.value }))}
                                            className="w-full px-3 py-2 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            السعر نقداً (جنيه) *
                                        </label>
                                        <input
                                            type="number"
                                            required
                                            min="0"
                                            value={eventFormData.priceCash}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, priceCash: e.target.value }))}
                                            className="w-full px-3 py-2 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                                            <span>استبدال بالنقاط</span>
                                            <input
                                                type="checkbox"
                                                checked={eventFormData.allowPointsPayment}
                                                onChange={(e) => setEventFormData(prev => ({ ...prev, allowPointsPayment: e.target.checked }))}
                                                className="w-4 h-4 text-blue-600 rounded"
                                            />
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            disabled={!eventFormData.allowPointsPayment}
                                            value={eventFormData.pricePoints}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, pricePoints: e.target.value }))}
                                            placeholder="عدد النقاط"
                                            className="w-full px-3 py-2 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none disabled:opacity-50"
                                        />
                                    </div>
                                </div>

                                {/* ── Target Stages & Fine-Grained Classes Selector ── */}
                                <div className="space-y-4 p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <label className="text-xs font-black text-slate-800 dark:text-slate-200">
                                                المراحل المستهدفة (يمكنك اختيار أكثر من مرحلة)
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const allStages = ['حضانة/ملائكة', 'ابتدائي', 'اعدادي', 'ثانوي', 'جامعة/خريجين'];
                                                    const allSelected = allStages.every(s => (eventFormData.targetStages || []).includes(s));
                                                    setEventFormData(prev => ({
                                                        ...prev,
                                                        targetStages: allSelected ? [] : allStages
                                                    }));
                                                }}
                                                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                            >
                                                {['حضانة/ملائكة', 'ابتدائي', 'اعدادي', 'ثانوي', 'جامعة/خريجين'].every(s => (eventFormData.targetStages || []).includes(s)) ? 'إلغاء تحديد الكل' : 'تحديد كل المراحل'}
                                            </button>
                                        </div>

                                        <div className="flex flex-wrap gap-2">
                                            {['حضانة/ملائكة', 'ابتدائي', 'اعدادي', 'ثانوي', 'جامعة/خريجين'].map(stg => {
                                                const isSelected = (eventFormData.targetStages || []).includes(stg);
                                                return (
                                                    <button
                                                        key={stg}
                                                        type="button"
                                                        onClick={() => {
                                                            const current = eventFormData.targetStages || [];
                                                            if (isSelected) {
                                                                setEventFormData(prev => ({ ...prev, targetStages: current.filter(s => s !== stg) }));
                                                            } else {
                                                                setEventFormData(prev => ({ ...prev, targetStages: [...current, stg] }));
                                                            }
                                                        }}
                                                        className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                                                            isSelected
                                                                ? 'bg-blue-600 text-white shadow-sm'
                                                                : 'bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {stg} {isSelected && '✓'}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Specific Classes under chosen stages */}
                                    {(eventFormData.targetStages || []).some(s => STAGE_CLASSES[s] && STAGE_CLASSES[s].length > 0) && (
                                        <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <label className="text-xs font-black text-slate-700 dark:text-slate-300">
                                                    تخصيص فصول معينة (اختياري - اتركها فارغة لتشمل كل فصول المراحل المختارة):
                                                </label>
                                                {eventFormData.targetClasses?.length > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setEventFormData(prev => ({ ...prev, targetClasses: [] }))}
                                                        className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                                    >
                                                        مسح تحديد الفصول
                                                    </button>
                                                )}
                                            </div>

                                            <div className="flex flex-wrap gap-1.5">
                                                {(eventFormData.targetStages || []).map(stg => {
                                                    const classes = STAGE_CLASSES[stg] || [];
                                                    return classes.map(cls => {
                                                        const isClsSelected = (eventFormData.targetClasses || []).includes(cls);
                                                        return (
                                                            <button
                                                                key={cls}
                                                                type="button"
                                                                onClick={() => {
                                                                    const current = eventFormData.targetClasses || [];
                                                                    if (isClsSelected) {
                                                                        setEventFormData(prev => ({ ...prev, targetClasses: current.filter(c => c !== cls) }));
                                                                    } else {
                                                                        setEventFormData(prev => ({ ...prev, targetClasses: [...current, cls] }));
                                                                    }
                                                                }}
                                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                                                    isClsSelected
                                                                        ? 'bg-purple-600 text-white shadow-sm'
                                                                        : 'bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                                                }`}
                                                            >
                                                                {cls} {isClsSelected && '✓'}
                                                            </button>
                                                        );
                                                    });
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* ── Buses Configuration in Create / Edit Modal ── */}
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                                                تجهيز باصات الرحلة وتحديد سعة كل باص ({eventFormData.buses?.length || 0} باص)
                                            </span>
                                            <span className="text-[11px] text-slate-400 font-medium">
                                                يمكنك تحديد سعة ومسؤول كل باص (ورقم هاتفه للتواصل)
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const current = eventFormData.buses || [];
                                                const nextNum = current.length + 1;
                                                setEventFormData(prev => ({
                                                    ...prev,
                                                    buses: [
                                                        ...current,
                                                        {
                                                            id: `bus_${Date.now()}`,
                                                            name: `باص ${nextNum}`,
                                                            capacity: 50,
                                                            supervisorServantId: '',
                                                            supervisorName: '',
                                                            supervisorPhone: ''
                                                        }
                                                    ]
                                                }));
                                            }}
                                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1 cursor-pointer"
                                        >
                                            <Plus size={14} />
                                            <span>+ إضافة باص</span>
                                        </button>
                                    </div>

                                    <div className="space-y-2.5 max-h-56 overflow-y-auto">
                                        {(eventFormData.buses || []).map((b, idx) => (
                                            <div key={b.id || idx} className="p-3 bg-white dark:bg-[#1e293b] rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap sm:flex-nowrap items-center gap-2">
                                                <span className="text-xs font-black text-slate-400 w-6 text-center">#{idx + 1}</span>
                                                <input
                                                    type="text"
                                                    value={b.name}
                                                    onChange={(e) => {
                                                        const updated = [...eventFormData.buses];
                                                        updated[idx].name = e.target.value;
                                                        setEventFormData(prev => ({ ...prev, buses: updated }));
                                                    }}
                                                    placeholder="اسم الباص"
                                                    className="w-24 px-2 py-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                                />
                                                <div className="flex items-center gap-1">
                                                    <span className="text-[11px] font-bold text-slate-400">سعة:</span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={b.capacity}
                                                        onChange={(e) => {
                                                            const updated = [...eventFormData.buses];
                                                            updated[idx].capacity = Number(e.target.value) || 50;
                                                            setEventFormData(prev => ({ ...prev, buses: updated }));
                                                        }}
                                                        className="w-16 px-2 py-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-center"
                                                    />
                                                </div>
                                                <input
                                                    type="text"
                                                    value={b.supervisorName}
                                                    onChange={(e) => {
                                                        const updated = [...eventFormData.buses];
                                                        updated[idx].supervisorName = e.target.value;
                                                        setEventFormData(prev => ({ ...prev, buses: updated }));
                                                    }}
                                                    placeholder="اسم المشرف المسؤول"
                                                    className="flex-1 min-w-[120px] px-2 py-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                                />
                                                <input
                                                    type="tel"
                                                    value={b.supervisorPhone}
                                                    onChange={(e) => {
                                                        const updated = [...eventFormData.buses];
                                                        updated[idx].supervisorPhone = e.target.value;
                                                        setEventFormData(prev => ({ ...prev, buses: updated }));
                                                    }}
                                                    placeholder="رقم تليفون المشرف"
                                                    className="w-28 px-2 py-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                                    dir="ltr"
                                                />
                                                {eventFormData.buses.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const updated = eventFormData.buses.filter((_, i) => i !== idx);
                                                            setEventFormData(prev => ({ ...prev, buses: updated }));
                                                        }}
                                                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                                                        title="حذف هذا الباص"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* ── Booking Mode & Waitlist Settings ── */}
                                <div className="p-4 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                                    <label className="block text-xs font-black text-slate-800 dark:text-slate-200">
                                        طريقة ونوع حجز الرحلة *
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setEventFormData(prev => ({ ...prev, bookingMode: 'online' }))}
                                            className={`p-3.5 rounded-2xl border text-right transition cursor-pointer flex items-start gap-3 ${
                                                eventFormData.bookingMode === 'online'
                                                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-950 dark:text-blue-200 shadow-sm ring-1 ring-blue-500'
                                                    : 'bg-white dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                                            }`}
                                        >
                                            <div className="text-2xl shrink-0">🌐</div>
                                            <div>
                                                <div className="text-xs font-black">حجز إلكتروني أونلاين</div>
                                                <div className="text-[11px] text-slate-400 font-medium mt-0.5 leading-snug">
                                                    متاح للمخدومين وأولياء الأمور الحجز وتسجيل البيانات إلكترونياً من البوابة
                                                </div>
                                            </div>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setEventFormData(prev => ({ ...prev, bookingMode: 'offline_only' }))}
                                            className={`p-3.5 rounded-2xl border text-right transition cursor-pointer flex items-start gap-3 ${
                                                eventFormData.bookingMode === 'offline_only'
                                                    ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-500 text-purple-950 dark:text-purple-200 shadow-sm ring-1 ring-purple-500'
                                                    : 'bg-white dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                                            }`}
                                        >
                                            <div className="text-2xl shrink-0">👤</div>
                                            <div>
                                                <div className="text-xs font-black">حجز يدوي أوفلاين (خدام فقط)</div>
                                                <div className="text-[11px] text-slate-400 font-medium mt-0.5 leading-snug">
                                                    الحجز يتم عن طريق خدام الفصول والأدمن يدوياً (تظهر للأهالي للعلم فقط دون حجز مباشر)
                                                </div>
                                            </div>
                                        </button>
                                    </div>

                                    {/* Waitlist Toggle */}
                                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                                        <div>
                                            <div className="text-xs font-black text-slate-800 dark:text-slate-200">
                                                تفعيل نظام قائمة الانتظار (Waitlist) عند اكتمال المقاعد
                                            </div>
                                            <div className="text-[11px] text-slate-400 font-medium">
                                                تسمح باستقبال طلبات احتياطية وترقيتها فور سحب اشتراك أو اعتذار أي مخدوم
                                            </div>
                                        </div>
                                        <input
                                            type="checkbox"
                                            checked={eventFormData.allowWaitlist !== false}
                                            onChange={(e) => setEventFormData(prev => ({ ...prev, allowWaitlist: e.target.checked }))}
                                            className="w-5 h-5 text-blue-600 rounded cursor-pointer"
                                        />
                                    </div>
                                </div>

                                {/* Program Description */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        برنامج الرحلة والتعليمات للمخدومين
                                    </label>
                                    <textarea
                                        rows="4"
                                        value={eventFormData.description}
                                        onChange={(e) => setEventFormData(prev => ({ ...prev, description: e.target.value }))}
                                        placeholder="اكتب البرنامج بالتفصيل والفقرات والمستلزمات المطلوبة..."
                                        className="w-full p-4 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none"
                                    />
                                </div>

                                {/* Modal Footer */}
                                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsCreateModalOpen(false)}
                                        className="px-5 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-lg transition cursor-pointer"
                                    >
                                        <Save size={16} />
                                        <span>{editingEvent ? 'حفظ التعديلات' : 'إنشاء الرحلة الآن'}</span>
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: ADD STUDENT MANUALLY ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isAddStudentModalOpen && selectedEvent && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800">
                            <div className="px-6 py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between shrink-0">
                                <div className="flex items-center gap-2">
                                    <UserPlus size={20} />
                                    <h3 className="text-base font-black">
                                        إضافة مخدوم يدوياً للرحلة ({selectedEvent.title})
                                    </h3>
                                </div>
                                <button
                                    onClick={() => setIsAddStudentModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleSaveStudentRegistration} className="p-6 overflow-y-auto space-y-5 flex-1">
                                {/* Search Student */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        البحث عن مخدوم من قاعدة البيانات (بالاسم أو الكود) *
                                    </label>
                                    <div className="relative">
                                        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                                        <input
                                            type="text"
                                            value={studentSearchTerm}
                                            onChange={(e) => setStudentSearchTerm(e.target.value)}
                                            placeholder="اكتب اسم المخدوم أو كوده..."
                                            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>

                                    {/* Search Results Dropdown */}
                                    {searchableStudents.length > 0 && !selectedStudentToAdd && (
                                        <div className="mt-2 max-h-48 overflow-y-auto bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                                            {searchableStudents.map((st) => (
                                                <button
                                                    key={st.id}
                                                    type="button"
                                                    onClick={() => handleSelectStudentToAdd(st)}
                                                    className="w-full p-3 text-right hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between transition cursor-pointer"
                                                >
                                                    <div>
                                                        <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                                                            {st.name}
                                                        </div>
                                                        <div className="text-xs text-slate-400">
                                                            كود: {st.code || '—'} • {st.schoolGrade || st.assignedStage || ''} - {st.assignedClass || ''}
                                                        </div>
                                                    </div>
                                                    <span className="text-xs font-black text-blue-600">اختيار +</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Selected Student Card */}
                                {selectedStudentToAdd && (
                                    <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl flex items-center justify-between">
                                        <div className="space-y-0.5">
                                            <span className="text-[10px] font-black text-blue-600 dark:text-blue-400 uppercase">المخدوم المختار</span>
                                            <div className="text-sm font-black text-slate-900 dark:text-white">
                                                {selectedStudentToAdd.name}
                                            </div>
                                            <div className="text-xs text-slate-500">
                                                {selectedStudentToAdd.schoolGrade || selectedStudentToAdd.assignedStage || ''} - {selectedStudentToAdd.assignedClass || ''}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedStudentToAdd(null)}
                                            className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                                        >
                                            تغيير
                                        </button>
                                    </div>
                                )}

                                {/* Registration Type & Capacity Notice */}
                                <div className="space-y-2">
                                    {eventRegistrations.length >= (selectedEvent.capacity || 0) && (
                                        <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-2xl flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                                            <AlertCircle size={16} className="shrink-0 text-amber-600" />
                                            <span>
                                                سعة مقاعد الرحلة مكتملة ({eventRegistrations.length}/{selectedEvent.capacity}). سيتم تسجيل المخدوم في قائمة الانتظار.
                                            </span>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                                        <button
                                            type="button"
                                            onClick={() => setAddStudentForm(prev => ({ ...prev, registrationType: 'confirmed' }))}
                                            className={`py-2 px-3 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                                addStudentForm.registrationType === 'confirmed'
                                                    ? 'bg-white dark:bg-[#1e293b] text-emerald-600 dark:text-emerald-400 shadow-sm'
                                                    : 'text-slate-600 dark:text-slate-400'
                                            }`}
                                        >
                                            <CheckCircle2 size={14} />
                                            <span>حجز مؤكد بالرحلة 🟢</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setAddStudentForm(prev => ({ ...prev, registrationType: 'waitlist' }))}
                                            className={`py-2 px-3 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                                addStudentForm.registrationType === 'waitlist'
                                                    ? 'bg-white dark:bg-[#1e293b] text-amber-600 dark:text-amber-400 shadow-sm'
                                                    : 'text-slate-600 dark:text-slate-400'
                                            }`}
                                        >
                                            <Clock size={14} />
                                            <span>قائمة الانتظار ⏳</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Payment & Consent Fields */}
                                {addStudentForm.registrationType === 'confirmed' ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                حالة السداد
                                            </label>
                                            <select
                                                value={addStudentForm.paymentStatus}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    const fullPrice = selectedEvent.priceCash || 0;
                                                    let paid = fullPrice;
                                                    let rem = 0;
                                                    if (val === 'unpaid') { paid = 0; rem = fullPrice; }
                                                    else if (val === 'deposit') { paid = Math.round(fullPrice / 2); rem = fullPrice - paid; }
                                                    else if (val === 'points') { paid = 0; rem = 0; }
                                                    setAddStudentForm(prev => ({
                                                        ...prev,
                                                        paymentStatus: val,
                                                        paidAmount: paid,
                                                        remainingAmount: rem,
                                                        pointsUsed: val === 'points' ? (selectedEvent.pricePoints || 0) : 0
                                                    }));
                                                }}
                                                className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            >
                                                <option value="paid">مدفوع بالكامل 🟢</option>
                                                <option value="deposit">عربون 🟡</option>
                                                <option value="unpaid">غير مدفوع 🔴</option>
                                                {selectedEvent.allowPointsPayment && <option value="points">استبدال بنقاط 🌟</option>}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                المبلغ المدفوع (ج)
                                            </label>
                                            <input
                                                type="number"
                                                value={addStudentForm.paidAmount}
                                                onChange={(e) => {
                                                    const val = Number(e.target.value) || 0;
                                                    const rem = Math.max((selectedEvent.priceCash || 0) - val, 0);
                                                    setAddStudentForm(prev => ({ ...prev, paidAmount: val, remainingAmount: rem }));
                                                }}
                                                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                تخصيص الباص
                                            </label>
                                            <select
                                                value={addStudentForm.busId}
                                                onChange={(e) => setAddStudentForm(prev => ({ ...prev, busId: e.target.value }))}
                                                className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            >
                                                {(selectedEvent.buses || []).map(b => (
                                                    <option key={b.id} value={b.id}>{b.name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                                موافقة ولي الأمر
                                            </label>
                                            <select
                                                value={addStudentForm.parentConsent}
                                                onChange={(e) => setAddStudentForm(prev => ({ ...prev, parentConsent: e.target.value }))}
                                                className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            >
                                                <option value="approved">تمت الموافقة وتوثيقها ✅</option>
                                                <option value="pending">في انتظار تأكيد ولي الأمر ⏳</option>
                                            </select>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="p-4 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl text-xs font-bold text-amber-800 dark:text-amber-200 space-y-1">
                                        <div className="flex items-center gap-1.5 font-black text-amber-700 dark:text-amber-300">
                                            <Clock size={16} />
                                            <span>تسجيل في قائمة الانتظار</span>
                                        </div>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                            سيتم إدراج المخدوم في قائمة الانتظار برقم دور تسلسلي، وعند توفر مقعد أو اعتذار أي مخدوم يمكنك ترقيته لحجز مؤكد بضغطة واحدة مع تحصيل الرسوم وتعيين الباص.
                                        </p>
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        رقم طوارئ ولي الأمر للتواصل
                                    </label>
                                    <input
                                        type="tel"
                                        value={addStudentForm.emergencyPhone}
                                        onChange={(e) => setAddStudentForm(prev => ({ ...prev, emergencyPhone: e.target.value }))}
                                        placeholder="01234567890"
                                        className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        ملاحظات خاصة أو صحية (اختياري)
                                    </label>
                                    <input
                                        type="text"
                                        value={addStudentForm.notes}
                                        onChange={(e) => setAddStudentForm(prev => ({ ...prev, notes: e.target.value }))}
                                        placeholder="مثال: يركب بجوار النافذة / حساسية من أطعمة معينة..."
                                        className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsAddStudentModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={!selectedStudentToAdd}
                                        className="px-6 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        تأكيد الإضافة
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MENTORSHIP SQUAD CREATION / EDIT MODAL ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isSquadModalOpen && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-6">
                            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-purple-500/10 text-purple-600 flex items-center justify-center font-black text-xl">
                                        👥
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-black text-slate-900 dark:text-white">
                                            {editingSquad ? 'تعديل مجموعة الرعاية' : 'إنشاء مجموعة رعاية جديدة'}
                                        </h3>
                                        <p className="text-xs font-bold text-slate-400">
                                            تخصيص الخدام المشرفين وتوزيع المخدومين على المجموعة
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setIsSquadModalOpen(false)}
                                    className="p-2 text-slate-400 hover:text-slate-600 rounded-full cursor-pointer"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <form onSubmit={handleSaveSquad} className="space-y-5">
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        اسم المجموعة *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={squadFormData.name}
                                        onChange={(e) => setSquadFormData(prev => ({ ...prev, name: e.target.value }))}
                                        placeholder="مثال: مجموعة 1 / مجموعة القديس مارمينا..."
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                                    />
                                </div>

                                {/* Supervisors Selection (1 or 2 Servants) */}
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300">
                                            الخدام المشرفون على المجموعة (اختر 1 أو 2 خادم)
                                        </label>
                                        <span className="text-[11px] font-bold text-purple-600">
                                            {squadFormData.supervisorIds.length} خادم مختار
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1 border border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-[#0f172a]">
                                        {allServants.length === 0 ? (
                                            <div className="p-4 text-center text-xs font-bold text-slate-400 col-span-2">
                                                لا توجد بيانات خدام مسجلة.
                                            </div>
                                        ) : (
                                            allServants.map(srv => {
                                                const isSelected = squadFormData.supervisorIds.includes(srv.id);
                                                const rsvp = selectedEventServants.find(s => s.servantId === srv.id);
                                                const isAttending = rsvp?.rsvpStatus === 'attending';

                                                return (
                                                    <button
                                                        key={srv.id}
                                                        type="button"
                                                        onClick={() => {
                                                            const current = squadFormData.supervisorIds;
                                                            if (isSelected) {
                                                                setSquadFormData(prev => ({ ...prev, supervisorIds: current.filter(id => id !== srv.id) }));
                                                            } else {
                                                                setSquadFormData(prev => ({ ...prev, supervisorIds: [...current, srv.id] }));
                                                            }
                                                        }}
                                                        className={`p-2.5 rounded-xl text-right flex items-center justify-between transition cursor-pointer border ${
                                                            isSelected
                                                                ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-500 text-purple-900 dark:text-purple-200'
                                                                : 'bg-white dark:bg-[#1e293b] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                                                        }`}
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="text-xs font-black truncate flex items-center gap-1.5">
                                                                <span>{srv.name}</span>
                                                                {isAttending && <span className="text-[10px] text-emerald-600">✅ مؤكد</span>}
                                                            </div>
                                                            <div className="text-[10px] text-slate-400 truncate">
                                                                {srv.role || 'خادم'} {srv.assignedClass ? `(${srv.assignedClass})` : ''}
                                                            </div>
                                                        </div>
                                                        <div className={`w-5 h-5 rounded-lg flex items-center justify-center text-xs font-black ${
                                                            isSelected ? 'bg-purple-600 text-white' : 'border border-slate-300 dark:border-slate-600'
                                                        }`}>
                                                            {isSelected && '✓'}
                                                        </div>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>

                                {/* Students Allocation */}
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300">
                                            المخدومون المخصصون لهذه المجموعة ({eventRegistrations.length} مشترك بالفعالية)
                                        </label>
                                        <span className="text-[11px] font-bold text-purple-600">
                                            {squadFormData.studentIds.length} مخدوم محدد
                                        </span>
                                    </div>

                                    {/* Student Search */}
                                    <div className="relative mb-2">
                                        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                                        <input
                                            type="text"
                                            value={squadStudentSearch}
                                            onChange={(e) => setSquadStudentSearch(e.target.value)}
                                            placeholder="تصفية المشتركين بالاسم، الكود، أو الفصل..."
                                            className="w-full pl-3 pr-9 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1 border border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-[#0f172a]">
                                        {eventRegistrations.length === 0 ? (
                                            <div className="p-4 text-center text-xs font-bold text-slate-400 col-span-2">
                                                لا يوجد مخدومين مسجلين في الفعالية بعد.
                                            </div>
                                        ) : (
                                            eventRegistrations
                                                .filter(r => {
                                                    if (!squadStudentSearch.trim()) return true;
                                                    const q = squadStudentSearch.trim();
                                                    return (
                                                        matchArabicText(r.studentName || '', q) ||
                                                        String(r.studentCode || '').includes(q) ||
                                                        matchArabicText(r.studentClass || '', q)
                                                    );
                                                })
                                                .map(r => {
                                                    const isSelected = squadFormData.studentIds.includes(r.studentId);

                                                    return (
                                                        <button
                                                            key={r.id || r.studentId}
                                                            type="button"
                                                            onClick={() => {
                                                                const current = squadFormData.studentIds;
                                                                if (isSelected) {
                                                                    setSquadFormData(prev => ({ ...prev, studentIds: current.filter(id => id !== r.studentId) }));
                                                                } else {
                                                                    setSquadFormData(prev => ({ ...prev, studentIds: [...current, r.studentId] }));
                                                                }
                                                            }}
                                                            className={`p-2.5 rounded-xl text-right flex items-center justify-between transition cursor-pointer border ${
                                                                isSelected
                                                                    ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-500 text-purple-900 dark:text-purple-200'
                                                                    : 'bg-white dark:bg-[#1e293b] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                                                            }`}
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <div className="text-xs font-black truncate">
                                                                    {r.studentName}
                                                                </div>
                                                                <div className="text-[10px] text-slate-400 truncate">
                                                                    كود: {r.studentCode || '—'} • {r.studentClass || r.studentStage || ''}
                                                                </div>
                                                            </div>
                                                            <div className={`w-5 h-5 rounded-lg flex items-center justify-center text-xs font-black ${
                                                                isSelected ? 'bg-purple-600 text-white' : 'border border-slate-300 dark:border-slate-600'
                                                            }`}>
                                                                {isSelected && '✓'}
                                                            </div>
                                                        </button>
                                                    );
                                                })
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        ملاحظات خاصة بالمجموعة (اختياري)
                                    </label>
                                    <input
                                        type="text"
                                        value={squadFormData.notes}
                                        onChange={(e) => setSquadFormData(prev => ({ ...prev, notes: e.target.value }))}
                                        placeholder="مثال: طلاب فصل أولى إعدادي بنين / ركاب باص 1..."
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsSquadModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-6 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        {editingSquad ? 'حفظ التعديلات' : 'تأكيد إنشاء المجموعة'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: PARENT & STUDENT EVENT BOOKING ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isBookingModalOpen && selectedEventToBook && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-200">
                            <div className="px-6 py-4 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2.5">
                                    <Bus size={22} className="text-amber-300" />
                                    <div>
                                        <h3 className="text-base font-black">
                                            {isStudent && !isParent ? 'طلب اشتراك في رحلة (موافقة ولي الأمر)' : 'حجز مقعد بالرحلة للأبناء'}
                                        </h3>
                                        <p className="text-[11px] text-blue-100 font-bold">{selectedEventToBook.title}</p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setIsBookingModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmBooking} className="p-6 space-y-5">
                                {/* Trip Info Quick Glance */}
                                <div className="bg-slate-50 dark:bg-[#0f172a] p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                                        <span className="flex items-center gap-1"><MapPin size={13} className="text-red-500" /> {selectedEventToBook.destination}</span>
                                        <span className="flex items-center gap-1"><Calendar size={13} className="text-blue-500" /> {selectedEventToBook.startDate}</span>
                                    </div>
                                    <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800 text-xs">
                                        <span className="font-bold text-slate-500">التسعير للفرد الواحد:</span>
                                        <div className="flex items-center gap-2 font-black">
                                            <span className="text-emerald-600 dark:text-emerald-400">{selectedEventToBook.priceCash} ج نقداً</span>
                                            {selectedEventToBook.allowPointsPayment && (
                                                <span className="text-amber-600 dark:text-amber-400">أو {selectedEventToBook.pricePoints} نقطة</span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Student Request Notice */}
                                {isStudent && !isParent && (
                                    <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 rounded-2xl text-xs space-y-1">
                                        <div className="font-black text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                            <span>📩 إرسال طلب اشتراك لولي الأمر</span>
                                        </div>
                                        <p className="text-amber-800/90 dark:text-amber-300 font-medium text-[11px] leading-relaxed">
                                            عند تأكيد الطلب، سيصل إشعار فوري لولي أمرك في حسابه للموافقة على اشتراكك واختيار طريقة السداد المناسبة.
                                        </p>
                                    </div>
                                )}

                                {/* Parent: Multi-Child Selection */}
                                {isParent && (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="block text-xs font-black text-slate-700 dark:text-slate-300">
                                                اختر الأبناء المراد حجز الرحلة لهم: *
                                            </label>
                                            <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                                                (تم تحديد {bookingTargetStudentIds.length} من {parentChildren.length})
                                            </span>
                                        </div>

                                        {parentChildren.length === 0 ? (
                                            <div className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-2xl text-xs text-rose-700 dark:text-rose-300 font-bold text-center">
                                                لم يتم العثور على أبناء مسجلين برقم هاتفك. يرجى مراجعة إدارة الخدمة.
                                            </div>
                                        ) : (
                                            <div className="space-y-2">
                                                {parentChildren.map(c => {
                                                    const existingReg = registrations.find(
                                                        r => r.eventId === selectedEventToBook.id && r.studentId === c.id && r.status !== 'cancelled'
                                                    );
                                                    const isAlreadyBooked = !!existingReg;
                                                    const isSelected = bookingTargetStudentIds.includes(c.id);

                                                    const toggleChild = () => {
                                                        if (isAlreadyBooked) return;
                                                        if (isSelected) {
                                                            setBookingTargetStudentIds(prev => prev.filter(id => id !== c.id));
                                                        } else {
                                                            setBookingTargetStudentIds(prev => [...prev, c.id]);
                                                        }
                                                    };

                                                    return (
                                                        <div
                                                            key={c.id}
                                                            onClick={toggleChild}
                                                            className={`p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                                                                isAlreadyBooked
                                                                    ? 'bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 opacity-70 cursor-not-allowed'
                                                                    : isSelected
                                                                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500 cursor-pointer'
                                                                    : 'bg-white dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 hover:border-slate-300 cursor-pointer'
                                                            }`}
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                <input
                                                                    type="checkbox"
                                                                    disabled={isAlreadyBooked}
                                                                    checked={isSelected || isAlreadyBooked}
                                                                    onChange={toggleChild}
                                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                                                                />
                                                                <div>
                                                                    <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                                        <span>{c.name}</span>
                                                                        {isAlreadyBooked && (
                                                                            <span className="text-[10px] font-black px-2 py-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 rounded-full">
                                                                                {existingReg.status === 'waitlist' ? 'في الانتظار ⏳' : existingReg.status === 'pending_parent_approval' ? 'طلب معلق 🔔' : 'مشترك بالفعل ✅'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                                                                        {c.assignedClass || c.schoolGrade || 'فصل الخدمة'}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="text-left">
                                                                <span className="text-xs font-black text-amber-500">{c.points || 0} نقطة</span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {/* Dynamic Total Cost Box */}
                                        {bookingTargetStudentIds.length > 0 && (
                                            <div className="p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/40 border border-emerald-300/80 dark:border-emerald-700/60 rounded-2xl flex items-center justify-between text-xs animate-in fade-in duration-200">
                                                <div>
                                                    <span className="font-bold text-emerald-900 dark:text-emerald-200 block">
                                                        إجمالي عدد التذاكر: <b>{bookingTargetStudentIds.length} مخدوم</b>
                                                    </span>
                                                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                                        {bookingTargetStudentIds.length} × {selectedEventToBook.priceCash} ج
                                                    </span>
                                                </div>
                                                <div className="text-left">
                                                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 block">الإجمالي المطلوب:</span>
                                                    <span className="text-base font-black text-emerald-600 dark:text-emerald-400">
                                                        {bookingTargetStudentIds.length * (Number(selectedEventToBook.priceCash) || 0)} جنيه 💵
                                                    </span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Payment Method Selector */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-2">
                                        طريقة السداد المفضلة:
                                    </label>
                                    <div className="grid grid-cols-2 gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setBookingForm(prev => ({ ...prev, paymentType: 'cash' }))}
                                            className={`p-3.5 rounded-2xl border text-center transition cursor-pointer flex flex-col items-center gap-1.5 ${
                                                bookingForm.paymentType === 'cash'
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-black ring-2 ring-emerald-500/20'
                                                    : 'bg-slate-50 dark:bg-[#0f172a] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                            }`}
                                        >
                                            <Banknote size={20} className="text-emerald-500" />
                                            <span className="text-xs font-black">
                                                نقداً للخادم ({isParent ? `${bookingTargetStudentIds.length * (Number(selectedEventToBook.priceCash) || 0)} ج` : `${selectedEventToBook.priceCash} ج`})
                                            </span>
                                        </button>

                                        {selectedEventToBook.allowPointsPayment && (
                                            <button
                                                type="button"
                                                onClick={() => setBookingForm(prev => ({ ...prev, paymentType: 'points' }))}
                                                className={`p-3.5 rounded-2xl border text-center transition cursor-pointer flex flex-col items-center gap-1.5 ${
                                                    bookingForm.paymentType === 'points'
                                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-700 dark:text-amber-300 font-black ring-2 ring-amber-500/20'
                                                        : 'bg-slate-50 dark:bg-[#0f172a] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                                }`}
                                            >
                                                <Star size={20} className="text-amber-500 fill-amber-500" />
                                                <span className="text-xs font-black">
                                                    استبدال بالنقاط ({isParent ? `${bookingTargetStudentIds.length * (Number(selectedEventToBook.pricePoints) || 0)} نقطة` : `${selectedEventToBook.pricePoints} نقطة`})
                                                </span>
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Emergency Phone */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        رقم هاتف ولي الأمر للطوارئ والتواصل أثناء الرحلة: *
                                    </label>
                                    <input
                                        type="tel"
                                        required
                                        value={bookingForm.emergencyPhone}
                                        onChange={(e) => setBookingForm(prev => ({ ...prev, emergencyPhone: e.target.value }))}
                                        placeholder="01XXXXXXXXX"
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        dir="ltr"
                                    />
                                </div>

                                {/* Notes for servants */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        ملاحظات خاصة للخدام المشرفين (حالة صحية، علاج، إلخ):
                                    </label>
                                    <textarea
                                        value={bookingForm.notes}
                                        onChange={(e) => setBookingForm(prev => ({ ...prev, notes: e.target.value }))}
                                        placeholder="أي ملاحظات هامة تخص المخدوم..."
                                        rows={2}
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>

                                {/* Parent Consent Checkbox */}
                                <label className="flex items-start gap-2.5 p-3.5 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={bookingForm.parentConsent}
                                        onChange={(e) => setBookingForm(prev => ({ ...prev, parentConsent: e.target.checked }))}
                                        className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                                    />
                                    <span className="text-xs font-bold text-blue-900 dark:text-blue-200 leading-relaxed">
                                        {isStudent && !isParent
                                            ? 'أقر بموافقة ولي أمري على الاشتراك بالرحلة والالتزام الكامل بمواعيد وتعليمات الخدمة.'
                                            : 'أوافق بصفتي ولي أمر المخدومين المحددين على اشتراكهم بالرحلة والالتزام بتعليمات ومواعيد الخدام المشرفين.'}
                                    </span>
                                </label>

                                {/* Action Buttons */}
                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-150 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsBookingModalOpen(false)}
                                        className="px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={bookingSubmitting || (isParent && bookingTargetStudentIds.length === 0)}
                                        className="px-6 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-black rounded-xl shadow-lg transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                    >
                                        {bookingSubmitting
                                            ? 'جاري الإرسال...'
                                            : isStudent && !isParent
                                            ? 'إرسال طلب اشتراك لولي الأمر 📩'
                                            : `تأكيد حجز الرحلة (${bookingTargetStudentIds.length * (Number(selectedEventToBook.priceCash) || 0)} ج) 🎒`}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: EXCUSE / CANCELLATION ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isExcuseModalOpen && excuseTargetReg && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                            <div className="px-6 py-4 bg-gradient-to-r from-rose-600 to-amber-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <UserMinus size={20} />
                                    <h3 className="text-base font-black">تسجيل اعتذار عن الرحلة</h3>
                                </div>
                                <button
                                    onClick={() => setIsExcuseModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmExcuseParticipant} className="p-6 space-y-4">
                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                                    <div className="text-xs text-slate-400 font-bold">اسم المخدوم</div>
                                    <div className="text-sm font-black text-slate-900 dark:text-white">
                                        {excuseTargetReg.studentName}
                                    </div>
                                    <div className="text-xs text-slate-500">
                                        {excuseTargetReg.studentClass || excuseTargetReg.studentStage || '—'}
                                    </div>
                                </div>

                                {/* Financial notice */}
                                {(Number(excuseTargetReg.paidAmount) > 0 || Number(excuseTargetReg.pointsUsed) > 0) && (
                                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-2xl text-xs space-y-1 text-amber-900 dark:text-amber-300">
                                        <div className="font-black flex items-center gap-1">
                                            <AlertTriangle size={15} className="text-amber-600" />
                                            <span>مستحقات مالية للاسترداد:</span>
                                        </div>
                                        {Number(excuseTargetReg.paidAmount) > 0 && (
                                            <div>• مبلغ كاش مسدد: <span className="font-black">{excuseTargetReg.paidAmount} ج</span> (سيتم إدراجه في قائمة المستردات)</div>
                                        )}
                                        {Number(excuseTargetReg.pointsUsed) > 0 && (
                                            <div>• نقاط مستخدمة: <span className="font-black">{excuseTargetReg.pointsUsed} نقطة</span> (يمكن استرجاعها لرصيد الطالب)</div>
                                        )}
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        سبب الاعتذار *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={excuseReason}
                                        onChange={(e) => setExcuseReason(e.target.value)}
                                        placeholder="مثال: ظرف طارئ / مرض / سفر..."
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsExcuseModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        تأكيد تسجيل الاعتذار 🛑
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: QUICK EXACT PAYMENT ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isPaymentModalOpen && paymentModalReg && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                            <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <DollarSign size={20} />
                                    <h3 className="text-base font-black">تسجيل وتحصيل المبلغ المسدد</h3>
                                </div>
                                <button
                                    onClick={() => setIsPaymentModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleSaveExactPayment} className="p-6 space-y-4">
                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                                    <div className="text-xs text-slate-400 font-bold">اسم المخدوم</div>
                                    <div className="text-sm font-black text-slate-900 dark:text-white">
                                        {paymentModalReg.studentName}
                                    </div>
                                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                        إجمالي سعر الرحلة: {selectedEvent?.priceCash || 0} ج
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        المبلغ المدفوع بالجنيه (عربون أو سداد كامل) *
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            min="0"
                                            required
                                            value={paymentInputAmount}
                                            onChange={(e) => setPaymentInputAmount(e.target.value)}
                                            className="w-full px-4 py-3 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-lg font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                        />
                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">
                                            جنيه مصري
                                        </span>
                                    </div>
                                </div>

                                {/* Quick Presets */}
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setPaymentInputAmount(selectedEvent?.priceCash || 0)}
                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-bold transition cursor-pointer"
                                    >
                                        سداد كامل ({selectedEvent?.priceCash || 0} ج)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentInputAmount(50)}
                                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold transition cursor-pointer"
                                    >
                                        عربون 50 ج
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentInputAmount(100)}
                                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold transition cursor-pointer"
                                    >
                                        عربون 100 ج
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPaymentInputAmount(0)}
                                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-bold transition cursor-pointer"
                                    >
                                        غير مدفوع (0 ج)
                                    </button>
                                </div>

                                {/* Live Balance Calculation */}
                                {(() => {
                                    const val = Number(paymentInputAmount) || 0;
                                    const fullPrice = selectedEvent?.priceCash || 0;
                                    const remaining = Math.max(fullPrice - val, 0);
                                    return (
                                        <div className="p-3 bg-slate-50 dark:bg-[#0f172a] rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
                                            <span className="text-slate-500">المبلغ المتبقي للتحصيل:</span>
                                            <span className={`font-black ${remaining === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                {remaining === 0 ? 'خالص بالكامل 🟢' : `${remaining} جنيه`}
                                            </span>
                                        </div>
                                    );
                                })()}

                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsPaymentModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        حفظ المبلغ 💾
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: BUS CREATE / EDIT ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isBusModalOpen && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                            <div className="px-6 py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Bus size={20} />
                                    <h3 className="text-base font-black">
                                        {editingBusIndex >= 0 ? 'تعديل بيانات الباص' : 'إضافة باص جديد للرحلة'}
                                    </h3>
                                </div>
                                <button
                                    onClick={() => setIsBusModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleSaveBus} className="p-6 space-y-4">
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        اسم أو رقم الباص *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={busFormData.name}
                                        onChange={(e) => setBusFormData(prev => ({ ...prev, name: e.target.value }))}
                                        placeholder="مثال: باص 1 / باص ابتدائي بنين"
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        سعة مقاعد هذا الباص *
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={busFormData.capacity}
                                        onChange={(e) => setBusFormData(prev => ({ ...prev, capacity: e.target.value }))}
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>

                                {/* Pick from servants */}
                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        اختيار الخادم المشرف على الباص
                                    </label>
                                    <select
                                        value={busFormData.supervisorServantId || ''}
                                        onChange={(e) => {
                                            const srvId = e.target.value;
                                            const srvObj = allServants.find(s => s.id === srvId);
                                            const srvPhone = srvObj?.phone || (srvObj?.phones && srvObj.phones.find(Boolean)) || '';
                                            setBusFormData(prev => ({
                                                ...prev,
                                                supervisorServantId: srvId,
                                                supervisorName: srvObj ? srvObj.name : prev.supervisorName,
                                                supervisorPhone: srvPhone || prev.supervisorPhone
                                            }));
                                        }}
                                        className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none mb-2"
                                    >
                                        <option value="">اختيار من قائمة الخدام المسجلين...</option>
                                        {allServants.map(s => (
                                            <option key={s.id} value={s.id}>{s.name} ({s.role || 'خادم'})</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            اسم المشرف
                                        </label>
                                        <input
                                            type="text"
                                            value={busFormData.supervisorName}
                                            onChange={(e) => setBusFormData(prev => ({ ...prev, supervisorName: e.target.value }))}
                                            placeholder="اسم المشرف المسؤول"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                            رقم تليفون المشرف
                                        </label>
                                        <input
                                            type="tel"
                                            value={busFormData.supervisorPhone}
                                            onChange={(e) => setBusFormData(prev => ({ ...prev, supervisorPhone: e.target.value }))}
                                            placeholder="01234567890"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                                            dir="ltr"
                                        />
                                    </div>
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsBusModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        حفظ بيانات الباص 💾
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── MODAL: WAITLIST PROMOTION WITH BUS SELECTION ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                {isPromoteModalOpen && promotingWaitlistReg && (
                    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                            <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <CheckCircle2 size={20} />
                                    <h3 className="text-base font-black">ترقية وتسكين المخدوم</h3>
                                </div>
                                <button
                                    onClick={() => setIsPromoteModalOpen(false)}
                                    className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmPromoteWithBus} className="p-6 space-y-4">
                                <div className="p-3.5 bg-slate-50 dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                                    <div className="text-xs text-slate-400 font-bold">اسم المخدوم</div>
                                    <div className="text-sm font-black text-slate-900 dark:text-white">
                                        {promotingWaitlistReg.studentName}
                                    </div>
                                    <div className="text-xs text-slate-500">
                                        {promotingWaitlistReg.studentClass || promotingWaitlistReg.studentStage || '—'}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                                        اختر الباص المخصص لتسكين المخدوم فيه: *
                                    </label>
                                    <select
                                        value={promoteBusId}
                                        onChange={(e) => setPromoteBusId(e.target.value)}
                                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    >
                                        {(selectedEvent?.buses || []).map(b => {
                                            const count = eventRegistrations.filter(r => r.busId === b.id).length;
                                            return (
                                                <option key={b.id} value={b.id}>
                                                    {b.name} (مشغول: {count} / سعة: {b.capacity || 50})
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setIsPromoteModalOpen(false)}
                                        className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                                    >
                                        إلغاء
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer"
                                    >
                                        تأكيد الترقية والتسكين 🎉
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════ */}
                {/* ── PRINTABLE BUS MANIFEST MODAL ── */}
                {/* ═════════════════════════════════════════════════════════════ */}
                <BusPrintManifest
                    isOpen={isPrintModalOpen}
                    onClose={() => setIsPrintModalOpen(false)}
                    event={selectedEvent}
                    bus={selectedBusForPrint}
                    passengers={eventRegistrations.filter(r => r.busId === selectedBusForPrint?.id)}
                    churchName={appSettings?.churchName || 'كنيسة السيدة العذراء مريم ببنها'}
                />

            </div>
        </PullToRefresh>
    );
}

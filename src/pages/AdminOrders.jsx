import { useState, useEffect, useMemo, useRef } from 'react';
import { collection, query, orderBy, onSnapshot, doc, updateDoc, deleteDoc, deleteField, runTransaction, serverTimestamp, db } from '../firebase';
import { ShoppingCart, Check, Printer, Undo, RotateCcw } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { STAGE_CLASS_MAP } from '../constants';
import { normalizeArabic } from '../utils/dashboardHelpers';
import { logAuditEvent, AUDIT_CATEGORIES } from '../services/auditLogger';

const getDeliveredAtTime = (order, fallbackNowMs) => {
    if (!order) return 0;
    if (order.deliveredAt === null || typeof order.deliveredAt === 'undefined') {
        return fallbackNowMs; // Newly delivered under cache sync
    }

    let t = 0;
    if (typeof order.deliveredAt.toDate === 'function') {
        t = order.deliveredAt.toDate().getTime();
    } else if (order.deliveredAt && typeof order.deliveredAt.seconds === 'number') {
        t = order.deliveredAt.seconds * 1000;
    } else {
        t = new Date(order.deliveredAt).getTime();
    }

    if (Number.isNaN(t) || t === 0) {
        return fallbackNowMs; // Fallback for local placeholders to keep in "delivered" tab
    }
    return t;
};

export default function AdminOrders() {
    const { user, isGeneralAdmin, isStageServant, isServant, servant, loading: authLoading, authorizedClasses } = useAuth();
    const [orders, setOrders] = useState([]);
    const [studentsMap, setStudentsMap] = useState({});
    const [productsMap, setProductsMap] = useState({});
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('pending'); // 'pending' | 'delivered' | 'archived' | 'all'
    const [filterOverrides, setFilterOverrides] = useState({ forUserId: null, stage: undefined, className: undefined });
    const [nowMs, setNowMs] = useState(() => Date.now());
    const autoDeletedRef = useRef(new Set());

    const allowedStages = useMemo(() => {
        if (isGeneralAdmin) return Object.keys(STAGE_CLASS_MAP);
        if (!servant) return [];
        if (Array.isArray(servant.assignedStages) && servant.assignedStages.length > 0) {
            const stages = servant.assignedStages.filter(st => Object.keys(STAGE_CLASS_MAP).includes(st));
            if (stages.length > 0) return stages;
        }
        const rawStage = servant.assignedStage || servant.grade || '';
        const stages = [];
        if (rawStage.includes('ابتدائي') || rawStage.includes('ابتدائى')) stages.push('ابتدائي');
        if (rawStage.includes('اعدادي') || rawStage.includes('اعدادى')) stages.push('اعدادي');
        if (rawStage.includes('ثانوي') || rawStage.includes('ثانوى')) stages.push('ثانوي');
        
        const allClasses = [
            ...(Array.isArray(servant.managedClasses) ? servant.managedClasses : []),
            ...(Array.isArray(servant.myClasses) ? servant.myClasses : []),
            servant.assignedClass,
            servant.assignment,
            ...(authorizedClasses || [])
        ].filter(Boolean);
        
        if (stages.length === 0 && allClasses.length > 0) {
            Object.entries(STAGE_CLASS_MAP).forEach(([st, classes]) => {
                if (classes.some(c => allClasses.includes(c))) stages.push(st);
            });
        }
        return stages.length > 0 ? stages : Object.keys(STAGE_CLASS_MAP);
    }, [isGeneralAdmin, servant, authorizedClasses]);

    const allAuthorizedClasses = useMemo(() => {
        if (isGeneralAdmin) return Object.values(STAGE_CLASS_MAP).flat();
        if (!servant) return [];
        const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
        if (isStageServant || roleNorm.includes('مرحله')) {
            const managed = Array.isArray(servant.managedClasses) && servant.managedClasses.length > 0
                ? servant.managedClasses
                : [];
            if (managed.length > 0) return managed;
            return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
        }
        const myClassesList = authorizedClasses && authorizedClasses.length > 0
            ? authorizedClasses
            : (servant.myClasses && servant.myClasses.length > 0
                ? servant.myClasses
                : (servant.assignedClass || servant.assignment ? [servant.assignedClass || servant.assignment] : []));
        if (myClassesList.length > 0) return myClassesList;
        return allowedStages.flatMap(st => STAGE_CLASS_MAP[st] || []);
    }, [isGeneralAdmin, isStageServant, servant, allowedStages, authorizedClasses]);

    const currentUserId = (isGeneralAdmin && user?.uid) || servant?.id || 'guest';

    const defaultFilters = useMemo(() => {
        const storedStage = localStorage.getItem('selectedStageFilter');
        const storedClass = localStorage.getItem('selectedClassFilter');

        const stageToUse = (storedStage && (storedStage === '' || allowedStages.includes(storedStage)))
            ? storedStage
            : (allowedStages.length > 1 ? '' : (allowedStages[0] || ''));

        const stageCls = stageToUse ? (STAGE_CLASS_MAP[stageToUse] || []) : allAuthorizedClasses;
        const validClasses = allAuthorizedClasses.filter(c => !stageToUse || stageCls.includes(c));

        let classToUse = 'all';
        if (storedClass && (storedClass === 'all' || storedClass === '' || validClasses.includes(storedClass))) {
            classToUse = storedClass === '' ? 'all' : storedClass;
        } else if (validClasses.length === 1 && !isGeneralAdmin) {
            classToUse = validClasses[0];
        }

        return { stage: stageToUse, className: classToUse };
    }, [allowedStages, allAuthorizedClasses, isGeneralAdmin]);

    const stageFilter = filterOverrides.forUserId === currentUserId && filterOverrides.stage !== undefined
        ? filterOverrides.stage
        : defaultFilters.stage;

    const classFilter = filterOverrides.forUserId === currentUserId && filterOverrides.className !== undefined
        ? filterOverrides.className
        : defaultFilters.className;

    useEffect(() => {
        const interval = setInterval(() => {
            setNowMs(Date.now());
        }, 60000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        if ((!user && !isServant) || authLoading) return undefined;

        const unsubStudents = onSnapshot(collection(db, 'students'), (snapshot) => {
            const sm = {};
            snapshot.docs.forEach(docSnap => { sm[docSnap.id] = docSnap.data(); });
            setStudentsMap(sm);
        });

        const unsubProducts = onSnapshot(collection(db, 'products'), (snapshot) => {
            const pm = {};
            snapshot.docs.forEach(docSnap => { pm[docSnap.id] = docSnap.data(); });
            setProductsMap(pm);
        });

        const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
        const unsubOrders = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
            setOrders(list);
            setLoading(false);

            // Clean up archived orders older than 15 days (General Admin only to avoid cross-class mutation)
            if (isGeneralAdmin) {
                const cleanupNow = Date.now();
                list.forEach(async (order) => {
                    if (order.status === 'delivered' && order.deliveredAt && !autoDeletedRef.current.has(order.id)) {
                        let deliveredTime = 0;
                        if (typeof order.deliveredAt.toDate === 'function') {
                            deliveredTime = order.deliveredAt.toDate().getTime();
                        } else if (order.deliveredAt && typeof order.deliveredAt.seconds === 'number') {
                            deliveredTime = order.deliveredAt.seconds * 1000;
                        } else {
                            deliveredTime = new Date(order.deliveredAt).getTime();
                        }
                        if (deliveredTime && (cleanupNow - deliveredTime > 15 * 24 * 60 * 60 * 1000)) {
                            autoDeletedRef.current.add(order.id);
                            try {
                                await deleteDoc(doc(db, 'orders', order.id));
                                logAuditEvent({
                                    action: 'حذف تلقائي لطلب مؤرشف منتهي الصلاحية',
                                    category: AUDIT_CATEGORIES.STORE,
                                    details: `تم حذف طلب الطالب "${order.studentName || order.studentId}" تلقائياً بعد مرور أكثر من 15 يوماً على تسليمه`,
                                    targetName: order.studentName || order.id,
                                    targetId: order.id
                                });
                            } catch (err) {
                                console.error("Auto-delete expired order error:", err);
                            }
                        }
                    }
                });
            }
        }, (error) => {
            console.error("Error fetching orders:", error);
            setLoading(false);
        });

        return () => { unsubStudents(); unsubProducts(); unsubOrders(); };
    }, [user, isServant, isGeneralAdmin, authLoading]);

    const normAuthorizedClasses = useMemo(
        () => new Set(allAuthorizedClasses.map(c => normalizeArabic(c))),
        [allAuthorizedClasses]
    );

    const { scopedOrders, tabCounts, filteredOrders } = useMemo(() => {
        const getOrderClass = (order) => {
            const studentDoc = studentsMap[order.studentId];
            return studentDoc?.assignedClass || order.assignedClass || order.className || 'غير محدد';
        };

        const stageAllowedSet = stageFilter
            ? new Set((STAGE_CLASS_MAP[stageFilter] || []).map(c => normalizeArabic(c)))
            : null;
        const normClassFilter = classFilter !== 'all' ? normalizeArabic(classFilter) : '';

        const scoped = orders.filter(o => {
            const orderClassNorm = normalizeArabic(getOrderClass(o));
            if (!isGeneralAdmin && !normAuthorizedClasses.has(orderClassNorm)) {
                return false;
            }
            if (stageAllowedSet && !stageAllowedSet.has(orderClassNorm)) {
                return false;
            }
            if (normClassFilter && orderClassNorm !== normClassFilter) {
                return false;
            }
            return true;
        });

        let pending = 0;
        let delivered = 0;
        let archived = 0;
        const visible = [];

        for (const o of scoped) {
            const isPending = (o.status === 'pending' || o.status === 'completed');
            const isDelivered = (o.status === 'delivered');
            const deliveredTime = getDeliveredAtTime(o, nowMs);
            const isOld = isDelivered && (nowMs - deliveredTime > 24 * 60 * 60 * 1000);
            const isExpired = isDelivered && (nowMs - deliveredTime > 15 * 24 * 60 * 60 * 1000);

            if (isPending) pending += 1;
            else if (isDelivered && !isOld) delivered += 1;
            else if (isDelivered && isOld && !isExpired) archived += 1;

            const matchesFilter =
                (filter === 'all' && !isExpired) ||
                (filter === 'pending' && isPending) ||
                (filter === 'delivered' && isDelivered && !isOld) ||
                (filter === 'archived' && isOld && !isExpired);

            if (matchesFilter) visible.push(o);
        }

        return {
            scopedOrders: scoped,
            tabCounts: { pending, delivered, archived },
            filteredOrders: visible
        };
    }, [orders, studentsMap, stageFilter, classFilter, filter, nowMs, isGeneralAdmin, normAuthorizedClasses]);

    if (authLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 dark:border-blue-400"></div>
                <p className="text-lg font-medium text-gray-600 dark:text-slate-400">جاري التحقق من الصلاحيات...</p>
            </div>
        );
    }

    if (!user && !isServant) return <Navigate to="/admin/login" replace />;

    const refundAndDeleteOrder = async (orderId, auditAction) => {
        await runTransaction(db, async (transaction) => {
            const orderRef = doc(db, 'orders', orderId);
            const orderSnap = await transaction.get(orderRef);
            if (!orderSnap.exists()) throw new Error("الطلب غير موجود");
            const orderData = orderSnap.data();

            const studentRef = doc(db, 'students', orderData.studentId);
            const studentSnap = await transaction.get(studentRef);
            if (!studentSnap.exists()) throw new Error("بيانات المخدوم غير موجودة");

            const items = orderData.items || [];
            const productEntries = [];
            for (const item of items) {
                const pid = item.productId || item.id;
                if (!pid) continue;
                const pRef = doc(db, 'products', pid);
                const pSnap = await transaction.get(pRef);
                productEntries.push({
                    ref: pRef,
                    snap: pSnap,
                    quantity: Number(item.quantity) || 1
                });
            }

            const refundAmount = Number(orderData.totalCost) || 0;
            const currentPoints = Number(studentSnap.data().points) || 0;
            transaction.update(studentRef, { points: currentPoints + refundAmount });

            productEntries.forEach(({ ref, snap, quantity }) => {
                if (snap.exists()) {
                    const newStock = (Number(snap.data().stock) || 0) + quantity;
                    transaction.update(ref, { stock: newStock });
                }
            });

            if (refundAmount > 0) {
                const itemsSummary = items
                    .map(it => `${it.name || 'منتج'}${Number(it.quantity) > 1 ? ` (×${it.quantity})` : ''}`)
                    .join('، ');
                const historyRef = doc(collection(db, 'pointsHistory'));
                transaction.set(historyRef, {
                    studentId: orderData.studentId,
                    amount: refundAmount,
                    points: refundAmount,
                    reason: `استرداد صفات لإلغاء طلب من المعرض${itemsSummary ? `: ${itemsSummary}` : ''}`,
                    type: 'store_refund',
                    orderId,
                    createdAt: serverTimestamp()
                });
            }

            transaction.delete(orderRef);

            logAuditEvent({
                action: auditAction,
                category: AUDIT_CATEGORIES.STORE,
                details: `تم إلغاء طلب الطالب "${orderData.studentName || orderData.studentId}" واسترداد ${refundAmount} نقطة`,
                targetName: orderData.studentName || orderData.studentId,
                targetId: orderId
            });
        });
    };

    const markDelivered = async (orderId) => {
        const order = orders.find(o => o.id === orderId);
        if (window.confirm("هل أنت متأكد من تسليم هذا الطلب للمخدوم؟")) {
            try {
                await updateDoc(doc(db, 'orders', orderId), { 
                    status: 'delivered',
                    deliveredAt: serverTimestamp() 
                });
                logAuditEvent({
                    action: 'تسليم طلب من معرض الصفات',
                    category: AUDIT_CATEGORIES.STORE,
                    details: `تم تسليم طلب الطالب "${order?.studentName || orderId}" بإجمالي ${order?.totalCost || 0} نقطة`,
                    targetName: order?.studentName || orderId,
                    targetId: orderId
                });
            } catch (error) {
                console.error("Error updating order status:", error);
                alert("حدث خطأ أثناء تحديث حالة الطلب");
            }
        }
    };

    const deleteOrder = async (orderId) => {
        const order = orders.find(o => o.id === orderId);
        if (!order) return;
        const isDelivered = order.status === 'delivered';
        const confirmMsg = isDelivered
            ? "هل أنت متأكد من حذف هذا الطلب المؤرشف نهائياً؟"
            : "هل أنت متأكد من حذف الطلب؟ سيتم استرداد النقاط للمخدوم وإعادة اللعبة للمخزن آلياً.";

        if (window.confirm(confirmMsg)) {
            try {
                if (isDelivered) {
                    await deleteDoc(doc(db, 'orders', orderId));
                    logAuditEvent({
                        action: 'حذف طلب مؤرشف نهائياً',
                        category: AUDIT_CATEGORIES.STORE,
                        details: `تم حذف طلب مؤرشف للطالب "${order.studentName || order.studentId}"`,
                        targetName: order.studentName || orderId,
                        targetId: orderId
                    });
                } else {
                    await refundAndDeleteOrder(orderId, 'حذف طلب معلق واسترداد النقاط');
                }
                alert("تم تنفيذ العملية بنجاح.");
            } catch (error) {
                console.error("Error deleting order:", error);
                alert("حدث خطأ أثناء حذف الطلب: " + (error.message || ""));
            }
        }
    };

    const handleReturnOrder = async (orderId) => {
        const order = orders.find(o => o.id === orderId);
        if (!order) return;
        if (window.confirm('هل تريد إلغاء هذا الطلب تماماً؟ سيتم استرداد جميع النقاط للمخدوم وإعادة اللعبة للمخزن فوراً.')) {
            try {
                await refundAndDeleteOrder(orderId, 'إرجاع طلب مسلم واسترداد النقاط');
                alert("تم إلغاء الطلب واسترداد النقاط بنجاح.");
            } catch (error) {
                console.error("Error processing refund:", error);
                alert("حدث خطأ أثناء معالجة الاسترداد: " + (error.message || ""));
            }
        }
    };

    const moveToWaiting = async (orderId) => {
        const order = orders.find(o => o.id === orderId);
        if (window.confirm("هل تريد إعادة هذا الطلب لقائمة الانتظار؟")) {
            try {
                await updateDoc(doc(db, 'orders', orderId), {
                    status: 'pending',
                    deliveredAt: deleteField()
                });
                logAuditEvent({
                    action: 'إعادة طلب لقائمة الانتظار',
                    category: AUDIT_CATEGORIES.STORE,
                    details: `تمت إعادة طلب الطالب "${order?.studentName || orderId}" إلى قائمة الانتظار`,
                    targetName: order?.studentName || orderId,
                    targetId: orderId
                });
                alert("تمت الإعادة لقائمة الانتظار");
            } catch (error) {
                console.error("Error moving to waiting:", error);
                alert("حدث خطأ أثناء تحديث حالة الطلب");
            }
        }
    };

    const getEffectiveGrade = (order) => {
        const studentDoc = studentsMap[order.studentId];
        if (studentDoc?.schoolGrade) return studentDoc.schoolGrade;
        
        let recordedGrade = order.schoolGrade || order.grade || order.studentGrade;
        if (recordedGrade === 'ملائكة') return 'حضانة/ملائكة';
        return recordedGrade || 'غير محدد';
    };

    const getEffectiveClass = (order) => {
        const studentDoc = studentsMap[order.studentId];
        return studentDoc?.assignedClass || order.assignedClass || order.className || 'غير محدد';
    };

    const getRepresentativeImage = (order) => {
        if (order.itemImage) return order.itemImage;
        if (order.items?.[0]?.images?.[0]) return order.items[0].images[0];
        const productId = order.itemId || order.items?.[0]?.productId || order.items?.[0]?.id;
        if (productId && productsMap[productId]?.images?.[0]) return productsMap[productId].images[0];
        return 'https://via.placeholder.com/150?text=No+Image';
    };

    const handlePrint = () => window.print();

    return (
        <div className="max-w-6xl mx-auto px-4 py-8 mb-8" dir="rtl">
            <style>
                {`
                @media print {
                    .no-print { display: none !important; }
                    body { background: white !important; font-size: 11pt; }
                    .order-card { 
                        break-inside: avoid; 
                        border: 1px solid #ddd !important; 
                        margin-bottom: 10px !important; 
                        padding: 10px !important;
                    }
                    .print-header { display: block !important; text-align: center; margin-bottom: 20px; border-bottom: 2px solid #000; padding-bottom: 10px; }
                }
                .print-header { display: none; }
                `}
            </style>

            <div className="print-header">
                <h1 className="text-2xl font-bold">كشف طلبات معرض الصفات</h1>
                <p>المرحلة: {stageFilter || 'الكل'} | الفصل: {classFilter === 'all' ? 'الكل' : classFilter} | الحالة: {filter}</p>
            </div>

            <div className="no-print flex flex-col md:flex-row justify-between items-center gap-6 mb-10 pb-6 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-4">
                    <ShoppingCart size={32} className="text-blue-600 dark:text-blue-400" />
                    <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-100">طلبات معرض الصفات</h1>
                </div>
                <button onClick={handlePrint} className="bg-slate-800 dark:bg-slate-800 text-white px-6 py-3 rounded-lg font-bold shadow-md hover:bg-slate-900 dark:hover:bg-slate-700 flex items-center gap-2 cursor-pointer">
                    <Printer size={20} /> طباعة الكشوف
                </button>
            </div>
            
            <div className="no-print space-y-6 mb-10">
                <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-lg gap-1 max-w-lg">
                    {[
                        { id: 'pending', label: `الانتظار (${tabCounts.pending})` }, 
                        { id: 'delivered', label: `طلبات معرض الصفات المستلمة (${tabCounts.delivered})` }, 
                        { id: 'archived', label: `أرشيف طلبات معرض الصفات المستلمة (${tabCounts.archived})` },
                        { id: 'all', label: `الكل (${tabCounts.pending + tabCounts.delivered + tabCounts.archived})` }
                    ].map(btn => (
                        <button 
                            key={btn.id}
                            onClick={() => setFilter(btn.id)}
                            className={`flex-1 py-2 px-3 rounded-md font-bold text-xs transition-all cursor-pointer ${filter === btn.id ? 'bg-white dark:bg-[#1e293b] text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                        >
                            {btn.label}
                        </button>
                    ))}
                </div>

                {isGeneralAdmin || isServant ? (
                    <div className="flex flex-col sm:flex-row items-start gap-4 bg-white dark:bg-[#1e293b] p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                        <label className="font-bold text-slate-600 dark:text-slate-400 pt-2.5">تصفية طلبات معرض الصفات:</label>
                        <div className="flex flex-col sm:flex-row gap-3 flex-1 w-full">
                            {/* Stage Selector */}
                            <select
                                value={stageFilter}
                                onChange={e => {
                                    const nextStage = e.target.value;
                                    setFilterOverrides({ forUserId: currentUserId, stage: nextStage, className: 'all' });
                                    localStorage.setItem('selectedStageFilter', nextStage);
                                    localStorage.setItem('selectedClassFilter', '');
                                }}
                                disabled={!isGeneralAdmin && allowedStages.length <= 1}
                                className="w-full sm:w-44 p-2 bg-white dark:bg-[#1e293b] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75 disabled:cursor-not-allowed"
                            >
                                {allowedStages.length > 1 && <option value="">كل المراحل</option>}
                                {allowedStages.map(s => (
                                    <option key={s} value={s}>{s}</option>
                                ))}
                            </select>

                            {/* Class Selector */}
                            <select
                                value={classFilter}
                                onChange={e => {
                                    const nextClass = e.target.value;
                                    setFilterOverrides(prev => ({
                                        forUserId: currentUserId,
                                        stage: prev.forUserId === currentUserId ? prev.stage : stageFilter,
                                        className: nextClass
                                    }));
                                    localStorage.setItem('selectedClassFilter', nextClass === 'all' ? '' : nextClass);
                                }}
                                disabled={!isGeneralAdmin && ((stageFilter ? (STAGE_CLASS_MAP[stageFilter] || []).filter(cls => isGeneralAdmin || normAuthorizedClasses.has(normalizeArabic(cls))) : allAuthorizedClasses).length <= 1)}
                                className="w-full sm:w-56 p-2 bg-white dark:bg-[#1e293b] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg font-bold outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75 disabled:cursor-not-allowed"
                            >
                                <option value="all">{stageFilter ? 'كل فصول المرحلة' : 'كل الفصول'}</option>
                                {(
                                    stageFilter 
                                        ? (STAGE_CLASS_MAP[stageFilter] || []).filter(cls => isGeneralAdmin || normAuthorizedClasses.has(normalizeArabic(cls)))
                                        : allAuthorizedClasses
                                ).map(cls => (
                                    <option key={cls} value={cls}>{cls}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                ) : null}
                {scopedOrders.length !== orders.length && isGeneralAdmin && (
                    <span className="sr-only">{scopedOrders.length}</span>
                )}
            </div>

            {loading ? (
                <div className="text-center py-20 font-bold text-slate-400 dark:text-slate-500">جاري التحميل...</div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {filteredOrders.length === 0 ? (
                        <div className="col-span-full text-center py-20 font-bold text-slate-400 dark:text-slate-500 bg-white dark:bg-[#1e293b] rounded-2xl border border-slate-200 dark:border-slate-800">
                            لا توجد طلبات لعرضها في هذه التصفية.
                        </div>
                    ) : (
                        filteredOrders.map(order => (
                            <div key={order.id} className="order-card bg-white dark:bg-[#1e293b] p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col">
                                <div className="mb-4">
                                    <h3 className="font-bold text-lg text-slate-800 dark:text-white">{order.studentName}</h3>
                                    <div className="mt-1 flex items-center gap-2 flex-wrap">
                                        <span className="inline-block bg-slate-100 dark:bg-transparent text-slate-600 dark:text-white text-base font-medium px-2 py-0.5 rounded border border-slate-200 dark:border-none dark:p-0">
                                            {getEffectiveGrade(order)}
                                        </span>
                                        <span className="inline-block bg-blue-50 dark:bg-transparent text-blue-600 dark:text-white text-base font-medium px-2.5 py-1 rounded-full border border-blue-100 dark:border-none dark:p-0">
                                            فصل: {getEffectiveClass(order)}
                                        </span>
                                        {order.status === 'pending' && (
                                            <span className="inline-block bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 text-sm font-semibold tracking-wide px-3 py-1 rounded-full border border-amber-200 dark:border-amber-500/20">
                                                معلق
                                            </span>
                                        )}
                                        {order.status === 'delivered' && (
                                            <span className="inline-block bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-sm font-semibold tracking-wide px-3 py-1 rounded-full border border-emerald-200 dark:border-emerald-500/20">
                                                تم التسليم
                                            </span>
                                        )}
                                        {order.status !== 'pending' && order.status !== 'delivered' && (
                                            <span className="inline-block bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 text-sm font-semibold tracking-wide px-3 py-1 rounded-full border border-rose-200 dark:border-rose-500/20">
                                                ملغي
                                            </span>
                                        )}
                                    </div>
                                    {order.createdAt && (
                                        <div className="text-base text-slate-300 dark:text-slate-200 font-medium mt-2">
                                            تاريخ الطلب: {order.createdAt.toDate ? order.createdAt.toDate().toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : new Date(order.createdAt).toLocaleDateString('ar-EG')}
                                        </div>
                                    )}
                                </div>

                                <div className="grid grid-cols-2 gap-2 mb-4">
                                    {order.items?.map((item, i) => {
                                        const pid = item.productId || item.id;
                                        const img = item.images?.[0] || productsMap[pid]?.images?.[0] || 'https://via.placeholder.com/150?text=No+Image';
                                        return (
                                            <div key={i} className="h-24 bg-slate-50 dark:bg-slate-900 rounded-lg overflow-hidden border border-slate-100 dark:border-slate-800 relative group">
                                                <img src={img} alt={item.name} className="w-full h-full object-cover transition-transform group-hover:scale-110" title={item.name} />
                                                {item.quantity > 1 && (
                                                    <div className="absolute top-1 left-1 bg-blue-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded shadow-sm">
                                                        × {item.quantity}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                    {/* Fallback if no items but have legacy single image */}
                                    {(!order.items || order.items.length === 0) && (
                                        <div className="col-span-2 h-32 bg-slate-50 dark:bg-slate-900 rounded-lg overflow-hidden border border-slate-100 dark:border-slate-800">
                                            <img src={getRepresentativeImage(order)} alt="Product" className="w-full h-full object-cover" />
                                        </div>
                                    )}
                                </div>

                                <div className="flex-1 space-y-2 mb-6">
                                    {order.items?.map((item, i) => (
                                        <div key={i} className="text-sm font-bold flex justify-between border-b border-slate-50 dark:border-slate-800/50 pb-1 text-slate-700 dark:text-slate-200 animate-none">
                                            <span className="text-lg font-semibold dark:text-slate-100">{item.name} (x{item.quantity})</span>
                                            <span className="text-xl font-bold text-amber-500 dark:text-amber-400">{item.price * item.quantity} ص</span>
                                        </div>
                                    ))}
                                    <div className="pt-2 font-bold flex justify-between text-slate-800 dark:text-slate-200 border-t border-slate-100 dark:border-slate-800">
                                        <span className="text-lg font-semibold">الإجمالي</span>
                                        <span className="text-xl font-bold text-amber-500 dark:text-amber-400">{order.totalCost} صفة</span>
                                    </div>
                                </div>

                                <div className="no-print mt-auto flex gap-2">
                                    {order.status !== 'delivered' ? (
                                        <>
                                            <button onClick={() => markDelivered(order.id)} className="flex-1 bg-emerald-500 dark:bg-emerald-600 text-white py-2 rounded-lg font-bold hover:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors flex items-center justify-center gap-1 cursor-pointer">
                                                <Check size={16} /> تسليم
                                            </button>
                                            <button onClick={() => deleteOrder(order.id)} className="p-2 bg-rose-50 dark:bg-slate-800 text-rose-500 dark:text-rose-400 rounded-lg hover:bg-rose-100 border border-transparent dark:border-slate-700 hover:dark:bg-slate-700 cursor-pointer"><RotateCcw size={16}/></button>
                                        </>
                                    ) : (
                                        <div className="flex gap-2 w-full">
                                            <button onClick={() => moveToWaiting(order.id)} className="flex-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 py-2 rounded-lg font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-all flex items-center justify-center gap-1 cursor-pointer">
                                                <Undo size={16} /> إعادة للانتظار
                                            </button>
                                            <button onClick={() => handleReturnOrder(order.id)} className="p-2 bg-amber-50 dark:bg-slate-800 text-amber-600 dark:text-amber-400 rounded-lg hover:bg-amber-100 dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 cursor-pointer" title="إرجاع اللعبة واسترداد النقاط">
                                                <RotateCcw size={16} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

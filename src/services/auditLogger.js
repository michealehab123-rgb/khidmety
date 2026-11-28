/**
 * auditLogger.js
 * ─────────────────────────────────────────────────────────────────────────────
 * خدمة تسجيل الأنشطة والعمليات الحساسة (Security & Audit Logging Engine)
 * • تسجيل تلقائي لأي تغيير في النقاط، الحضور المتأخر، حذف المنتجات، تصعيد المراحل، وتغيير الإعدادات
 * • تُخزن السجلات في collection 'audit_logs' ببيانات الفاعل والمستهدف والتاريخ
 */

import { collection, addDoc, serverTimestamp, db } from '../firebase';

export const AUDIT_CATEGORIES = Object.freeze({
    POINTS: 'points',         // تعديل أو منح النقاط والبونص
    ATTENDANCE: 'attendance', // الحضور المتأخر أو التعديل الجماعي
    STORE: 'store',           // إضافة، تعديل، أو حذف المنتجات والطلبات
    STUDENTS: 'students',     // إضافة، تعديل، حذف، أو تصعيد المخدومين
    SERVANTS: 'servants',     // تعديل صلاحيات أو بيانات الخدام
    SETTINGS: 'settings',     // قفل الصفحات، تصفير السجلات، وضبط المصنع
    SECURITY: 'security'      // تسجيل الدخول الحساس وتغيير كلمات المرور
});

/**
 * تسجيل عملية في سجل التدقيق
 * @param {Object} params
 * @param {string} params.action - اسم العملية بالعربية (مثل: 'تعديل نقاط طالب')
 * @param {string} params.category - تصنيف العملية من AUDIT_CATEGORIES
 * @param {string} params.details - تفاصيل العملية والتغييرات
 * @param {string} [params.targetName] - اسم المخدوم أو المنتج أو العنصر المستهدف
 * @param {string} [params.targetId] - المعرف الخاص بالعنصر
 * @param {string} [params.performerName] - اسم الخادم أو الأدمن الفاعل
 * @param {string} [params.performerId] - معرف الخادم الفاعل
 * @param {string} [params.performerRole] - دور الفاعل (أمين عام، أمين مرحلة، خادم فصل)
 * @param {Object} [params.metadata] - أي بيانات إضافية
 */
export async function logAuditEvent({
    action,
    category = AUDIT_CATEGORIES.SETTINGS,
    details = '',
    targetName = '',
    targetId = '',
    performerName = '',
    performerId = '',
    performerRole = '',
    metadata = {}
}) {
    try {
        const auditRef = collection(db, 'audit_logs');
        
        const logEntry = {
            action,
            category,
            details,
            targetName,
            targetId,
            performerName: performerName || 'مسؤول غير معروف',
            performerId: performerId || 'system',
            performerRole: performerRole || 'Admin',
            metadata,
            createdAt: serverTimestamp(),
            clientTimestamp: new Date().toISOString(),
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : ''
        };

        await addDoc(auditRef, logEntry);
    } catch (error) {
        // نلتقط الخطأ بهدوء حتى لا تتأثر العملية الأصلية التي قام بها المستخدم
        console.warn('[AuditLogger] Failed to write audit log:', error);
    }
}

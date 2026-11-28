/**
 * feedback.js
 * ─────────────────────────────────────────────────────────────────────────────
 * نظام التغذية الراجعة الصوتية والحسية (Haptic & Audio Feedback Engine)
 * • صوت تأكيد مسح الـ QR والعمليات الناجحة عبر Web Audio API (يعمل 100% أوفلاين بدون ملفات)
 * • اهتزازات حسية بالموبايل عبر Capacitor Haptics مع دعم الرجوع لـ navigator.vibrate
 */

import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

// ── Sound Functions (Disabled as requested) ───────────────────────────────────

/**
 * تم تعطيل أصوات التنبيه والمسح بالكامل
 */
export function playScanSuccessSound() {
    // Sound disabled
}

export function playSuccessSound() {
    // Sound disabled
}

export function playErrorSound() {
    // Sound disabled
}

// ── Haptic Vibration Engine ──────────────────────────────────────────────────

/**
 * اهتزاز تأكيد نجاح مسح الـ QR أو تسجيل الحضور
 */
export async function triggerHapticSuccess() {
    try {
        if (Haptics) {
            await Haptics.notification({ type: NotificationType.Success });
            return;
        }
    } catch {
        // Fallback to web vibration
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
            navigator.vibrate([40, 50, 40]);
        } catch {}
    }
}

/**
 * اهتزاز خفيف جداً لنقاط السحب للتحديث (Tick)
 */
export async function triggerHapticTick() {
    try {
        if (Haptics) {
            await Haptics.impact({ style: ImpactStyle.Light });
            return;
        }
    } catch {
        // Fallback
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
            navigator.vibrate(15);
        } catch {}
    }
}

/**
 * اهتزاز تحذير أو خطأ
 */
export async function triggerHapticWarning() {
    try {
        if (Haptics) {
            await Haptics.notification({ type: NotificationType.Warning });
            return;
        }
    } catch {
        // Fallback
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
            navigator.vibrate([80, 60, 80]);
        } catch {}
    }
}

/**
 * PullToRefresh.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * مكون السحب للتحديث للموبايل والشاشات التي تعمل باللمس
 * • مقاومة فيزيائية ناعمة أثناء السحب (Rubber-band physics)
 * • اهتزاز حسي خفيف (Haptic Tick) عند وصول حد التحديث (Threshold = 70px)
 * • مؤشر دوران أنيق مع دعم الوضع الليلي
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { triggerHapticTick } from '../utils/feedback';

const THRESHOLD = 70; // مسافة السحب المطلوبة بالبيكسل
const MAX_PULL = 110;  // أقصى مسافة تمدد

export default function PullToRefresh({ children, onRefresh, className = '' }) {
    const [pullDistance, setPullDistance] = useState(0);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [hasPassedThreshold, setHasPassedThreshold] = useState(false);

    const startY = useRef(0);
    const isDragging = useRef(false);
    const containerRef = useRef(null);

    const handleTouchStart = useCallback((e) => {
        if (isRefreshing) return;
        // فقط إذا كان المستخدم في أعلى الصفحة تماماً
        const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        if (scrollTop <= 1) {
            startY.current = e.touches[0].clientY;
            isDragging.current = true;
        }
    }, [isRefreshing]);

    const handleTouchMove = useCallback((e) => {
        if (!isDragging.current || isRefreshing) return;

        const currentY = e.touches[0].clientY;
        const deltaY = currentY - startY.current;

        const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        if (scrollTop > 1) {
            isDragging.current = false;
            setPullDistance(0);
            return;
        }

        if (deltaY > 0) {
            // معادلة المقاومة الفيزيائية
            const distance = Math.min(MAX_PULL, deltaY * 0.45);
            setPullDistance(distance);

            if (distance >= THRESHOLD && !hasPassedThreshold) {
                setHasPassedThreshold(true);
                triggerHapticTick();
            } else if (distance < THRESHOLD && hasPassedThreshold) {
                setHasPassedThreshold(false);
            }
        }
    }, [isRefreshing, hasPassedThreshold]);

    const handleTouchEnd = useCallback(async () => {
        if (!isDragging.current) return;
        isDragging.current = false;

        if (pullDistance >= THRESHOLD && onRefresh && !isRefreshing) {
            setIsRefreshing(true);
            setPullDistance(50); // تثبيت المؤشر أثناء التحميل

            try {
                await onRefresh();
            } catch (err) {
                console.error('[PullToRefresh] Refresh failed:', err);
            } finally {
                setIsRefreshing(false);
                setPullDistance(0);
                setHasPassedThreshold(false);
            }
        } else {
            setPullDistance(0);
            setHasPassedThreshold(false);
        }
    }, [pullDistance, onRefresh, isRefreshing]);

    const handleTouchCancel = useCallback(() => {
        if (!isDragging.current) return;
        isDragging.current = false;
        setPullDistance(0);
        setHasPassedThreshold(false);
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        el.addEventListener('touchstart', handleTouchStart, { passive: true });
        el.addEventListener('touchmove', handleTouchMove, { passive: true });
        el.addEventListener('touchend', handleTouchEnd);
        el.addEventListener('touchcancel', handleTouchCancel);

        return () => {
            el.removeEventListener('touchstart', handleTouchStart);
            el.removeEventListener('touchmove', handleTouchMove);
            el.removeEventListener('touchend', handleTouchEnd);
            el.removeEventListener('touchcancel', handleTouchCancel);
        };
    }, [handleTouchStart, handleTouchMove, handleTouchEnd, handleTouchCancel]);

    const rotation = Math.min(360, (pullDistance / THRESHOLD) * 360);

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            {/* مؤشر السحب للتحديث */}
            <div
                className="w-full flex items-center justify-center overflow-hidden transition-all duration-200 pointer-events-none"
                style={{
                    height: `${pullDistance}px`,
                    opacity: pullDistance > 10 ? 1 : 0
                }}
            >
                <div
                    className={`flex items-center justify-center p-2 rounded-full shadow-md transition-transform duration-150 ${
                        hasPassedThreshold || isRefreshing
                            ? 'bg-blue-600 text-white scale-110 shadow-blue-500/30'
                            : 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700'
                    }`}
                >
                    <RefreshCw
                        size={18}
                        className={isRefreshing ? 'animate-spin' : ''}
                        style={{
                            transform: !isRefreshing ? `rotate(${rotation}deg)` : undefined
                        }}
                    />
                </div>
            </div>

            {/* محتوى الصفحة */}
            {children}
        </div>
    );
}

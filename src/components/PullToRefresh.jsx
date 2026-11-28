/**
 * PullToRefresh.jsx — نسخة مبسّطة وموثوقة
 * يعتمد على touch events على document مع overscroll-behavior مفعّل
 */

import { useState, useRef, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { triggerHapticTick } from '../utils/feedback';

const THRESHOLD = 65;
const MAX_PULL  = 100;

export default function PullToRefresh({ children, onRefresh, className = '' }) {
    const [pullY, setPullY]               = useState(0);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [passed, setPassed]             = useState(false);

    const startYRef     = useRef(0);
    const draggingRef   = useRef(false);
    const refreshingRef = useRef(false);
    const pullYRef      = useRef(0);
    const passedRef     = useRef(false);
    const onRefreshRef  = useRef(onRefresh);

    useEffect(() => { onRefreshRef.current = onRefresh; }, [onRefresh]);

    useEffect(() => {
        const setDist = (v) => { pullYRef.current = v; setPullY(v); };
        const setPass = (v) => { passedRef.current = v; setPassed(v); };

        const onStart = (e) => {
            if (refreshingRef.current) return;
            const top = window.scrollY ?? document.documentElement.scrollTop ?? 0;
            if (top <= 1) {
                startYRef.current = e.touches[0].clientY;
                draggingRef.current = true;
            }
        };

        const onMove = (e) => {
            if (!draggingRef.current || refreshingRef.current) return;
            const top = window.scrollY ?? document.documentElement.scrollTop ?? 0;
            if (top > 1) { draggingRef.current = false; setDist(0); setPass(false); return; }

            const delta = e.touches[0].clientY - startYRef.current;
            if (delta > 0) {
                e.preventDefault();
                const dist = Math.min(MAX_PULL, delta * 0.45);
                setDist(dist);
                if (dist >= THRESHOLD && !passedRef.current) { setPass(true); triggerHapticTick(); }
                else if (dist < THRESHOLD && passedRef.current) { setPass(false); }
            } else {
                if (pullYRef.current > 0) { setDist(0); setPass(false); }
            }
        };

        const onEnd = async () => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            const dist = pullYRef.current;
            const cb   = onRefreshRef.current;
            if (dist >= THRESHOLD && cb && !refreshingRef.current) {
                refreshingRef.current = true;
                setIsRefreshing(true);
                setDist(50);
                try { await cb(); } catch (err) { console.error('[PTR]', err); }
                finally { refreshingRef.current = false; setIsRefreshing(false); setDist(0); setPass(false); }
            } else {
                setDist(0); setPass(false);
            }
        };

        // passive:false ضروري على touchmove عشان e.preventDefault() تشتغل
        document.addEventListener('touchstart', onStart, { passive: true });
        document.addEventListener('touchmove',  onMove,  { passive: false });
        document.addEventListener('touchend',   onEnd,   { passive: true });

        return () => {
            document.removeEventListener('touchstart', onStart);
            document.removeEventListener('touchmove',  onMove);
            document.removeEventListener('touchend',   onEnd);
        };
    }, []);

    const rotation = Math.min(360, (pullY / THRESHOLD) * 360);

    return (
        <div className={`relative ${className}`}>
            {/* مؤشر السحب */}
            <div
                className="w-full flex items-center justify-center overflow-hidden pointer-events-none"
                style={{
                    height:  `${pullY}px`,
                    opacity: pullY > 8 ? 1 : 0,
                    transition: draggingRef.current ? 'none' : 'height 0.25s ease, opacity 0.2s ease',
                }}
            >
                <div className={`flex items-center justify-center p-2 rounded-full shadow-md transition-all duration-150 ${
                    passed || isRefreshing
                        ? 'bg-blue-600 text-white scale-110 shadow-blue-500/30'
                        : 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700'
                }`}>
                    <RefreshCw
                        size={18}
                        className={isRefreshing ? 'animate-spin' : ''}
                        style={{ transform: !isRefreshing ? `rotate(${rotation}deg)` : undefined }}
                    />
                </div>
            </div>
            {children}
        </div>
    );
}

import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        console.error('[ErrorBoundary caught error]:', error, errorInfo);
        this.setState({ errorInfo });

        const errorMsg = (error?.message || error?.toString() || '').toLowerCase();
        const isChunkError = 
            errorMsg.includes('failed to fetch dynamically imported module') ||
            errorMsg.includes('importing a module script failed') ||
            errorMsg.includes('error loading dynamically imported module') ||
            errorMsg.includes('loading chunk');

        if (isChunkError) {
            const hasAutoReloaded = sessionStorage.getItem('auto_reloaded_for_chunk') === 'true';
            if (!hasAutoReloaded) {
                sessionStorage.setItem('auto_reloaded_for_chunk', 'true');
                setTimeout(() => {
                    window.location.reload();
                }, 400);
            }
        }
    }

    componentDidUpdate(prevProps) {
        if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
            this.setState({ hasError: false, error: null, errorInfo: null });
        }
    }

    handleReload = () => {
        sessionStorage.removeItem('page-has-force-refreshed');
        sessionStorage.removeItem('auto_reloaded_for_chunk');
        window.location.reload();
    };

    handleReset = () => {
        sessionStorage.removeItem('page-has-force-refreshed');
        sessionStorage.removeItem('auto_reloaded_for_chunk');
        this.setState({ hasError: false, error: null, errorInfo: null });
    };

    render() {
        if (this.state.hasError) {
            const errorMsg = (this.state.error?.message || this.state.error?.toString() || '').toLowerCase();
            const isChunkError = 
                errorMsg.includes('failed to fetch dynamically imported module') ||
                errorMsg.includes('importing a module script failed') ||
                errorMsg.includes('error loading dynamically imported module') ||
                errorMsg.includes('loading chunk');

            return (
                <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center" dir="rtl">
                    <div className="bg-white dark:bg-[#1e293b] border border-rose-200 dark:border-rose-900/50 rounded-3xl p-8 max-w-xl shadow-xl">
                        <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto mb-4">
                            <AlertTriangle size={32} />
                        </div>
                        <h2 className="text-xl font-black text-slate-800 dark:text-white mb-2">
                            {isChunkError ? 'جاري تحديث ملفات الصفحة...' : 'حدث خطأ غير متوقع أثناء عرض هذه الصفحة'}
                        </h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
                            {isChunkError 
                                ? 'تم تحديث أجزاء من الموقع أو انقطع الاتصال بسيرفر التطوير، اضغط على إعادة تحميل لتحميل أحدث نسخة.' 
                                : 'نعتذر عن هذا الخطأ. يمكنك إعادة تحميل الصفحة أو الرجوع للشاشة السابقة.'}
                        </p>

                        {import.meta.env.DEV && this.state.error && (
                            <details className="mb-6 text-right bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-3 text-xs font-mono text-rose-700 dark:text-rose-300 overflow-x-auto">
                                <summary className="cursor-pointer font-bold select-none font-sans mb-1 text-rose-800 dark:text-rose-200">
                                    🔍 تفاصيل الخطأ البرمجي (اضغط للعرض): {this.state.error.message || this.state.error.toString()}
                                </summary>
                                <pre className="mt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-left" dir="ltr">
                                    {this.state.error.stack || this.state.error.toString()}
                                    {this.state.errorInfo?.componentStack}
                                </pre>
                            </details>
                        )}

                        <div className="flex gap-3 justify-center">
                            <button
                                onClick={this.handleReload}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow transition active:scale-95 cursor-pointer"
                            >
                                <RefreshCw size={16} />
                                <span>إعادة تحميل الصفحة الآن</span>
                            </button>
                            {!isChunkError && (
                                <button
                                    onClick={this.handleReset}
                                    className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 px-4 py-2.5 rounded-xl font-bold text-sm transition cursor-pointer"
                                >
                                    محاولة مجدداً
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
